package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"sozhiteli.internal/platform/problem"
)

type profileAuthorizationKey struct{}

func forwardProfileAuthorization(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && r.URL.Path == "/v1/contact-requests" ||
			r.Method == http.MethodPut && strings.HasPrefix(r.URL.Path, "/v1/chats/") && strings.HasSuffix(r.URL.Path, "/outcome") {
			r = r.WithContext(context.WithValue(r.Context(), profileAuthorizationKey{}, r.Header.Get("Authorization")))
		}
		next.ServeHTTP(w, r)
	})
}

type profileAPI struct {
	baseURL string
	client  *http.Client
}

func (s *Server) WithProfileAPI(baseURL string) *Server {
	s.profileAPI = &profileAPI{
		baseURL: strings.TrimRight(baseURL, "/"),
		client: &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}},
	}
	return s
}

func (p *profileAPI) checkAvailability(ctx context.Context, recipient uuid.UUID) error {
	return p.request(ctx, http.MethodGet, "/internal/user/v1/contact-availability/"+recipient.String(), "",
		problem.Conflict("candidate_not_searching", "the recipient is not accepting new requests"))
}

func (p *profileAPI) closeSearch(ctx context.Context) error {
	return p.request(ctx, http.MethodPatch, "/v1/me/profile/search-status", `{"search_status":"found"}`,
		problem.NotFound("profile_not_found", "profile has not been created yet"))
}

func (p *profileAPI) request(ctx context.Context, method, path, body string, missing error) error {
	req, err := http.NewRequestWithContext(ctx, method, p.baseURL+path, strings.NewReader(body))
	if err != nil {
		return fmt.Errorf("build Profile request: %w", err)
	}
	authorization, _ := ctx.Value(profileAuthorizationKey{}).(string)
	req.Header.Set("Authorization", authorization)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return problem.Unavailable(3 * time.Second)
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusNoContent:
		return nil
	case http.StatusNotFound:
		return missing
	default:
		return problem.Unavailable(3 * time.Second)
	}
}
