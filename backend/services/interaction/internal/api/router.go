// Package api is the public HTTP API of the Interaction service.
//
// api.gen.go is generated from contracts/openapi/interaction.v1.yaml (npm run gen)
// and must not be edited by hand.
package api

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"

	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/httpserver"
	"sozhiteli.internal/platform/openapi"
	"sozhiteli.internal/platform/problem"
)

// NewHandler wires the API: authentication, then validation of the request
// against the contract, then the operation.
func NewHandler(logger *slog.Logger, verifier *auth.Verifier, server StrictServerInterface) (http.Handler, error) {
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
	verify := verifier.Middleware()
	router.Use(privateNoStore, func(next http.Handler) http.Handler {
		authenticated := verify(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost && r.URL.Path == "/v1/web-analytics/events" {
				w.Header().Set("Cache-Control", "no-store")
				r.Body = http.MaxBytesReader(w, r.Body, 2048)
				next.ServeHTTP(w, r)
				return
			}
			authenticated.ServeHTTP(w, r)
		})
	}, forwardProfileAuthorization, openapi.RequestValidator(spec))

	strict := NewStrictHandlerWithOptions(server, nil, StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, _ error) {
			problem.Write(w, r, problem.InvalidRequest("request body cannot be decoded"))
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
