// Package internalapi exposes Interaction operations to trusted services.
package internalapi

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/httpserver"
	"sozhiteli.internal/platform/openapi"
	"sozhiteli.internal/platform/problem"
)

type server struct {
	queries *store.Queries
}

func NewHandler(logger *slog.Logger, verifier *auth.Verifier, queries *store.Queries) (http.Handler, error) {
	spec, err := GetSpec()
	if err != nil {
		return nil, err
	}
	if err := openapi.Prepare(context.Background(), spec); err != nil {
		return nil, err
	}
	router := chi.NewRouter()
	router.NotFound(httpserver.NotFound)
	router.MethodNotAllowed(httpserver.MethodNotAllowed)
	router.Use(verifier.Middleware(), openapi.RequestValidator(spec))
	strict := NewStrictHandlerWithOptions(server{queries: queries}, nil, StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, _ error) {
			problem.Write(w, r, problem.InvalidRequest("request cannot be decoded"))
		},
		ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			httpserver.WriteError(logger, w, r, err)
		},
	})
	return HandlerWithOptions(strict, ChiServerOptions{
		BaseRouter: router,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, _ error) {
			problem.Write(w, r, problem.InvalidRequest("request parameters cannot be decoded"))
		},
	}), nil
}

func (s server) ListCandidateExclusions(ctx context.Context, req ListCandidateExclusionsRequestObject) (ListCandidateExclusionsResponseObject, error) {
	principal, ok := auth.PrincipalFrom(ctx)
	if !ok || principal.ClientID != "matching-service" {
		return nil, problem.Forbidden()
	}
	rows, err := s.queries.ListCandidateExclusions(ctx, req.Params.ViewerId)
	if err != nil {
		return nil, fmt.Errorf("list candidate exclusions: %w", err)
	}
	result := ListCandidateExclusions200JSONResponse{UserIds: []uuid.UUID{}, BlockedByViewer: []uuid.UUID{}}
	seen := make(map[uuid.UUID]bool, len(rows))
	for _, row := range rows {
		if !seen[row.UserID] {
			seen[row.UserID] = true
			result.UserIds = append(result.UserIds, row.UserID)
		}
		if row.ByViewer {
			result.BlockedByViewer = append(result.BlockedByViewer, row.UserID)
		}
	}
	return result, nil
}
