package api

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/problem"
)

func (s *Server) RecordWebAnalyticsEvent(ctx context.Context, request RecordWebAnalyticsEventRequestObject) (RecordWebAnalyticsEventResponseObject, error) {
	event := request.Body
	if event == nil || event.EventId.Version() != 4 || event.BrowserId.Version() != 4 ||
		event.SessionId.Version() != 4 || !event.Name.Valid() || !event.Page.Valid() || !event.Source.Valid() {
		return nil, problem.InvalidRequest("invalid analytics event")
	}
	isSearch := event.Name == AnalyticsEventNameSearch
	if isSearch && (event.Page != AnalyticsPageSearch || event.SearchStatus == nil || !event.SearchStatus.Valid() || event.SearchFiltered == nil) ||
		!isSearch && (event.SearchStatus != nil || event.SearchFiltered != nil) {
		return nil, problem.InvalidRequest("search details are required only for a search event")
	}
	params := store.RecordWebAnalyticsEventParams{
		ID: uuid.UUID(event.EventId), BrowserID: uuid.UUID(event.BrowserId), SessionID: uuid.UUID(event.SessionId),
		Name: string(event.Name), Page: string(event.Page), Source: string(event.Source),
	}
	if event.Campaign != nil {
		params.Campaign = *event.Campaign
	}
	if isSearch {
		params.SearchStatus = string(*event.SearchStatus)
		params.SearchFiltered = *event.SearchFiltered
	}
	if err := s.queries.RecordWebAnalyticsEvent(ctx, params); err != nil {
		return nil, fmt.Errorf("record analytics event: %w", err)
	}
	return RecordWebAnalyticsEvent204Response{}, nil
}

func (s *Server) GetAdminAnalytics(ctx context.Context, request GetAdminAnalyticsRequestObject) (GetAdminAnalyticsResponseObject, error) {
	if err := requireAdmin(ctx); err != nil {
		return nil, err
	}
	from, to := request.Params.From.Time.UTC(), request.Params.To.Time.UTC()
	if from.After(to) || !to.Before(from.AddDate(0, 0, 90)) || to.After(time.Now().UTC().Truncate(24*time.Hour)) {
		return nil, problem.InvalidRequest("choose up to 90 UTC calendar days ending no later than today")
	}
	end := to.AddDate(0, 0, 1)
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, fmt.Errorf("start analytics snapshot: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := s.queries.WithTx(tx)

	web, err := q.AdminWebAnalytics(ctx, store.AdminWebAnalyticsParams{StartAt: from, EndAt: end})
	if err != nil {
		return nil, fmt.Errorf("read web analytics: %w", err)
	}
	product, err := q.AdminAnalyticsProduct(ctx, store.AdminAnalyticsProductParams{StartAt: from, EndAt: end})
	if err != nil {
		return nil, fmt.Errorf("read product analytics: %w", err)
	}
	pages, err := q.AdminAnalyticsPages(ctx, store.AdminAnalyticsPagesParams{StartAt: from, EndAt: end})
	if err != nil {
		return nil, fmt.Errorf("read page analytics: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("finish analytics snapshot: %w", err)
	}

	result := GetAdminAnalytics200JSONResponse{
		From: request.Params.From, To: request.Params.To,
		Daily: make([]AnalyticsDaily, 0), Sources: make([]AnalyticsAcquisition, 0),
		Pages: make([]AnalyticsPageCounts, 0, len(pages)),
	}
	days := make(map[string]int)
	for date := from; date.Before(end); date = date.AddDate(0, 0, 1) {
		days[date.Format(time.DateOnly)] = len(result.Daily)
		result.Daily = append(result.Daily, AnalyticsDaily{Date: openapi_types.Date{Time: date}})
	}
	for _, row := range web {
		counts := WebAnalyticsCounts{
			Browsers: row.Browsers, Sessions: row.Sessions, PageViews: row.PageViews,
			SignInStarts: row.SignInStarts, SignIns: row.SignIns, ProfilesCreated: row.ProfilesCreated,
			Searches: row.Searches, SearchSessions: row.SearchSessions, SearchResults: row.SearchResults,
			SearchEmpty: row.SearchEmpty, SearchProfileRequired: row.SearchProfileRequired,
			SearchErrors: row.SearchErrors, FilteredSearches: row.FilteredSearches,
			CandidateViews: row.CandidateViews, CandidateSessions: row.CandidateSessions, RequestSessions: row.RequestSessions,
		}
		switch row.Scope {
		case "total":
			result.Web = counts
		case "day":
			result.Daily[days[row.Day]].Web = counts
		case "source":
			if len(result.Sources) < 100 {
				result.Sources = append(result.Sources, AnalyticsAcquisition{
					Source: AnalyticsSource(row.Source), Campaign: row.Campaign, Web: counts,
				})
			}
		}
	}
	for _, row := range product {
		result.Daily[days[row.Day]].Product = AnalyticsProductCounts{
			RequestsSent: row.RequestsSent, RequestsAccepted: row.RequestsAccepted,
			MessagesSent: row.MessagesSent, TwoWayChats: row.TwoWayChats,
		}
		result.Product.RequestsSent += row.RequestsSent
		result.Product.RequestsAccepted += row.RequestsAccepted
		result.Product.MessagesSent += row.MessagesSent
		result.Product.TwoWayChats += row.TwoWayChats
	}
	for _, row := range pages {
		result.Pages = append(result.Pages, AnalyticsPageCounts{
			Page: AnalyticsPage(row.Page), PageViews: row.PageViews, Browsers: row.Browsers,
		})
	}
	return result, nil
}
