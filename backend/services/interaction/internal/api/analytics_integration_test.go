//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"sozhiteli.internal/interaction/internal/api"
	"sozhiteli.internal/platform/auth/authtest"
	"sozhiteli.internal/platform/openapi/openapitest"
)

func TestAnalyticsAggregationAndAccess(t *testing.T) {
	f := newDBFixture(t, 20)
	ctx := context.Background()
	today := time.Now().UTC().Truncate(24 * time.Hour)
	yesterday := today.AddDate(0, 0, -1)

	browser, session := uuid.New(), uuid.New()
	event := api.WebAnalyticsEvent{
		EventId: uuid.New(), BrowserId: browser, SessionId: session, Name: "page_view", Page: "home",
		Source: "telegram", Campaign: new("ekb_dec"),
	}
	sendEvent := func(event api.WebAnalyticsEvent, want int) {
		t.Helper()
		body, err := json.Marshal(event)
		if err != nil {
			t.Fatal(err)
		}
		req, rec := f.doAs("", http.MethodPost, "/v1/web-analytics/events", string(body))
		expect(t, rec, want, "")
		openapitest.AssertResponse(t, f.spec, req, rec)
	}

	sendEvent(event, http.StatusNoContent)
	sendEvent(event, http.StatusNoContent)

	event.EventId, event.Name, event.Page = uuid.New(), "search", "search"
	sendEvent(event, http.StatusBadRequest)
	event.SearchStatus, event.SearchFiltered = new(api.AnalyticsSearchStatus("empty")), new(true)
	sendEvent(event, http.StatusNoContent)

	event.EventId, event.SessionId, event.SearchStatus = uuid.New(), uuid.New(), new(api.AnalyticsSearchStatus("results"))
	event.Source, event.Campaign, event.SearchFiltered = "direct", nil, new(false)
	sendEvent(event, http.StatusNoContent)

	if _, err := f.pool.Exec(ctx, "UPDATE web_analytics_event SET recorded_at = $1 WHERE name = 'page_view'", yesterday.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	first, second := f.person(t), f.person(t)
	var chat uuid.UUID
	err := f.pool.QueryRow(ctx, `
		INSERT INTO contact_request (sender_id, recipient_id, status, created_at, responded_at)
		VALUES ($1, $2, 'accepted', $3, $3) RETURNING id
	`, first.id, second.id, yesterday.Add(time.Hour)).Scan(&chat)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `
		INSERT INTO chat_message (request_id, author_id, client_id, body, created_at)
		VALUES ($1, $2, $3, 'first', $6), ($1, $4, $5, 'reply', $7)
	`, chat, first.id, uuid.New(), second.id, uuid.New(), yesterday.Add(2*time.Hour), today); err != nil {
		t.Fatal(err)
	}

	admin := f.issuer.Mint(authtest.Token{Subject: userID, Audience: audience, Roles: []string{"sozhiteli-admin"}})
	url := "/v1/admin/analytics?from=" + yesterday.Format(time.DateOnly) + "&to=" + today.Format(time.DateOnly)
	_, anonymous := f.doAs("", http.MethodGet, url, "")
	expect(t, anonymous, http.StatusUnauthorized, "unauthorized")
	_, regular := f.doAs(f.token, http.MethodGet, url, "")
	expect(t, regular, http.StatusForbidden, "forbidden")
	_, invalid := f.doAs(admin, http.MethodGet, "/v1/admin/analytics?from="+today.AddDate(0, 0, -90).Format(time.DateOnly)+"&to="+today.Format(time.DateOnly), "")
	expect(t, invalid, http.StatusBadRequest, "invalid_request")

	req, response := f.doAs(admin, http.MethodGet, url, "")
	expect(t, response, http.StatusOK, "")
	openapitest.AssertResponse(t, f.spec, req, response)
	if response.Header().Get("Cache-Control") != "no-store" || strings.Contains(response.Body.String(), browser.String()) {
		t.Fatalf("admin report must be uncached and omit browser IDs")
	}
	got := decode[api.AdminAnalytics](t, response)
	if got.Web.Browsers != 1 || got.Web.Sessions != 2 || got.Web.PageViews != 1 || got.Web.Searches != 2 ||
		got.Web.SearchResults != 1 || got.Web.SearchEmpty != 1 || got.Web.FilteredSearches != 1 ||
		len(got.Sources) != 2 || len(got.Pages) != 1 || got.Pages[0].Page != "home" {
		t.Fatalf("unexpected web analytics: %+v", got)
	}
	if got.Product.RequestsSent != 1 || got.Product.RequestsAccepted != 1 || got.Product.MessagesSent != 2 ||
		got.Product.TwoWayChats != 1 || len(got.Daily) != 2 || got.Daily[0].Product.TwoWayChats != 0 ||
		got.Daily[1].Product.TwoWayChats != 1 || got.Daily[0].Web.Sessions != 1 || got.Daily[1].Web.Sessions != 2 {
		t.Fatalf("unexpected daily or product analytics: %+v", got)
	}

	url = "/v1/admin/analytics?from=" + today.Format(time.DateOnly) + "&to=" + today.Format(time.DateOnly)
	_, response = f.doAs(admin, http.MethodGet, url, "")
	expect(t, response, http.StatusOK, "")
	todayOnly := decode[api.AdminAnalytics](t, response)
	if todayOnly.Product.TwoWayChats != 1 || todayOnly.Product.MessagesSent != 1 || todayOnly.Product.RequestsSent != 0 {
		t.Fatalf("unexpected product analytics for a chat crossing midnight: %+v", todayOnly.Product)
	}
}
