package api

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"sozhiteli.internal/matching/internal/compare"
	"sozhiteli.internal/matching/internal/store"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
)

// Server implements the public Matching API (StrictServerInterface, generated
// from contracts/openapi/matching.v1.yaml).
type Server struct {
	queries    *store.Queries
	exclusions func(context.Context, uuid.UUID) (CandidateExclusions, error)
	now        func() time.Time
}

// CandidateExclusions contains hidden candidates and the caller's own blocks.
type CandidateExclusions struct {
	Hidden []uuid.UUID
	Owned  []uuid.UUID
}

// NewServer returns the public API implementation.
func NewServer(queries *store.Queries, exclusions func(context.Context, uuid.UUID) (CandidateExclusions, error)) *Server {
	return &Server{queries: queries, exclusions: exclusions, now: time.Now}
}

var _ StrictServerInterface = (*Server)(nil)

const (
	defaultPageSize = 20
	// profileNotReadyRetry is when a client should ask again after saving its
	// profile: a little more than the default synchronisation interval.
	profileNotReadyRetry = 5 * time.Second
)

// viewer loads the caller's own profile from the projection. A profile that
// is missing there is either not created yet or not synchronised yet; both
// are answered with 409 profile_not_ready and Retry-After.
func (s *Server) viewer(ctx context.Context) (profile, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return profile{}, err
	}
	row, err := s.queries.GetCandidate(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		e := problem.Conflict("profile_not_ready", "profile is not created yet or not synchronised yet")
		e.RetryAfter = profileNotReadyRetry
		return profile{}, e
	}
	if err != nil {
		return profile{}, fmt.Errorf("load viewer profile: %w", err)
	}
	return decodeProfile(row)
}

// ListCandidates returns one page of candidates that pass the viewer's hard
// conditions, ordered by freshness or household compatibility.
func (s *Server) ListCandidates(ctx context.Context, request ListCandidatesRequestObject) (ListCandidatesResponseObject, error) {
	recommended := request.Params.Sort != nil && *request.Params.Sort == "recommended"
	after := feedStart
	if request.Params.Cursor != nil {
		var err error
		if after, err = decodeFeedCursor(*request.Params.Cursor); err != nil || after.Recommended != recommended {
			return nil, problem.InvalidRequest("cursor is not valid")
		}
	}
	pageSize := int32(defaultPageSize)
	if request.Params.Limit != nil {
		pageSize = *request.Params.Limit
	}

	viewer, err := s.viewer(ctx)
	if err != nil {
		return nil, err
	}
	v := viewer.row
	params := request.Params
	var minimum, maximum pgtype.Int4
	var moveIn pgtype.Date
	var scenario pgtype.Text
	if params.BudgetMin != nil && params.BudgetMax != nil && *params.BudgetMin > *params.BudgetMax {
		return nil, problem.InvalidRequest("budget_min must not exceed budget_max")
	}
	if params.BudgetMin != nil {
		minimum = pgtype.Int4{Int32: *params.BudgetMin, Valid: true}
	}
	if params.BudgetMax != nil {
		maximum = pgtype.Int4{Int32: *params.BudgetMax, Valid: true}
	}
	if params.MoveIn != nil {
		moveIn = pgtype.Date{Time: params.MoveIn.Time, Valid: true}
	}
	if params.Scenario != nil {
		scenario = pgtype.Text{String: string(*params.Scenario), Valid: true}
	}
	excluded, err := s.exclusions(ctx, v.UserID)
	if err != nil {
		return nil, err
	}

	// One row more than the page tells whether another page exists.
	rows, err := s.queries.ListFeed(ctx, store.ListFeedParams{
		CityID:               v.CityID,
		ViewerID:             v.UserID,
		BudgetMinRub:         v.BudgetMinRub,
		BudgetMaxRub:         v.BudgetMaxRub,
		MoveInFrom:           v.MoveInFrom,
		MoveInTo:             v.MoveInTo,
		ViewerGender:         v.Gender,
		ViewerRoommateGender: v.RoommateGender,
		ViewerScenario:       v.Scenario,
		ViewerAcceptsRoom:    v.AcceptsRoom,
		ViewerRequired:       v.RequiredHabits,
		ViewerHabits:         v.Habits,
		ExcludedUserIds:      excluded.Hidden,
		District:             district(request.Params.District),
		FilterBudgetMin:      minimum,
		FilterBudgetMax:      maximum,
		FilterMoveIn:         moveIn,
		FilterScenario:       scenario,
		Recommended:          recommended,
		AfterScore:           after.Score,
		AfterUpdatedAt:       after.UpdatedAt,
		AfterUserID:          after.UserID,
		PageSize:             pageSize + 1,
	})
	if err != nil {
		return nil, fmt.Errorf("list candidates: %w", err)
	}

	var next *string
	if len(rows) > int(pageSize) {
		rows = rows[:pageSize]
		last := rows[len(rows)-1]
		cursor := encodeFeedCursor(feedPosition{
			UpdatedAt: last.Candidate.ProfileUpdatedAt, UserID: last.Candidate.UserID,
			Score: last.Score, Recommended: recommended,
		})
		next = &cursor
	}

	now := s.now()
	items := make([]CandidateCard, 0, len(rows))
	for _, row := range rows {
		candidate, err := decodeProfile(row.Candidate)
		if err != nil {
			return nil, err
		}
		items = append(items, card(viewer, candidate, now))
	}
	return ListCandidates200JSONResponse{Items: items, NextCursor: next}, nil
}

// GetCandidate returns one candidate with the comparison of conditions and
// habits, and records that the viewer saw it.
func (s *Server) GetCandidate(ctx context.Context, request GetCandidateRequestObject) (GetCandidateResponseObject, error) {
	viewer, err := s.viewer(ctx)
	if err != nil {
		return nil, err
	}
	notFound := problem.NotFound("candidate_not_found", "no such candidate")
	if request.UserId == viewer.row.UserID {
		return nil, notFound
	}
	excluded, err := s.exclusions(ctx, viewer.row.UserID)
	if err != nil {
		return nil, err
	}
	if slices.Contains(excluded.Hidden, request.UserId) {
		return nil, notFound
	}
	row, err := s.queries.GetCandidate(ctx, request.UserId)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound
	}
	if err != nil {
		return nil, fmt.Errorf("load candidate: %w", err)
	}
	candidate, err := decodeProfile(row)
	if err != nil {
		return nil, err
	}

	c := card(viewer, candidate, s.now())
	// Record views for auxiliary product analytics. Research outcomes require
	// participant reports; a view alone does not establish household influence.
	err = s.queries.RecordCandidateView(ctx, store.RecordCandidateViewParams{
		ViewerID:      viewer.row.UserID,
		CandidateID:   row.UserID,
		MatchedCount:  int16(c.Compatibility.MatchedCount),
		ComparedCount: int16(c.Compatibility.ComparedCount),
	})
	if err != nil {
		return nil, fmt.Errorf("record candidate view: %w", err)
	}

	conditions := compare.CompareConditions(viewer.conditions(), candidate.conditions())
	return GetCandidate200JSONResponse{
		Card: c,
		Conditions: ConditionsComparison{
			SameCity:         conditions.SameCity,
			BudgetOverlap:    conditions.BudgetOverlap,
			MoveInOverlap:    conditions.MoveInOverlap,
			RoommateGenderOk: conditions.RoommateGenderOK,
			ScenarioOk:       conditions.ScenarioOK,
			RequiredHabitsOk: conditions.RequiredHabitsOK,
		},
		Habits: habitComparisons(viewer, candidate),
	}, nil
}

// LookupCandidates returns cards for the given users, in the order asked,
// without applying the hard conditions. Unknown identifiers and the
// caller's own identifier are silently left out.
func (s *Server) LookupCandidates(ctx context.Context, request LookupCandidatesRequestObject) (LookupCandidatesResponseObject, error) {
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	viewer, err := s.viewer(ctx)
	if err != nil {
		return nil, err
	}

	excluded, err := s.exclusions(ctx, viewer.row.UserID)
	if err != nil {
		return nil, err
	}
	ids := slices.DeleteFunc(slices.Clone(request.Body.UserIds), func(id uuid.UUID) bool {
		return id == viewer.row.UserID || slices.Contains(excluded.Hidden, id)
	})
	rows, err := s.queries.ListCandidatesByID(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("look up candidates: %w", err)
	}
	byID := make(map[uuid.UUID]store.Candidate, len(rows))
	for _, row := range rows {
		byID[row.UserID] = row
	}

	now := s.now()
	items := make([]CandidateCard, 0, len(rows))
	for _, id := range ids {
		row, ok := byID[id]
		if !ok {
			continue
		}
		candidate, err := decodeProfile(row)
		if err != nil {
			return nil, err
		}
		items = append(items, card(viewer, candidate, now))
	}
	return LookupCandidates200JSONResponse{Items: items}, nil
}

// ListBlockedNames identifies the caller's own blocks without returning cards.
func (s *Server) ListBlockedNames(ctx context.Context, _ ListBlockedNamesRequestObject) (ListBlockedNamesResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	excluded, err := s.exclusions(ctx, userID)
	if err != nil {
		return nil, err
	}
	rows, err := s.queries.ListCandidatesByID(ctx, excluded.Owned)
	if err != nil {
		return nil, fmt.Errorf("list blocked names: %w", err)
	}
	items := make([]BlockedName, 0, len(rows))
	for _, row := range rows {
		items = append(items, BlockedName{UserId: row.UserID, DisplayName: row.DisplayName})
	}
	return ListBlockedNames200JSONResponse{Items: items}, nil
}

func district(filter *string) pgtype.Text {
	if filter == nil || strings.TrimSpace(*filter) == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: strings.TrimSpace(*filter), Valid: true}
}
