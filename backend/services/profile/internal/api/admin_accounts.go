package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
	"sozhiteli.internal/profile/internal/adminusers"
)

func (s *Server) CreateAdminUser(ctx context.Context, request CreateAdminUserRequestObject) (CreateAdminUserResponseObject, error) {
	if err := requireAdmin(ctx); err != nil {
		return nil, err
	}
	admin, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil || request.Body.Password == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	email := strings.ToLower(strings.TrimSpace(string(request.Body.Email)))
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || !strings.Contains(email, "@") {
		return nil, problem.InvalidRequest("a valid email address is required")
	}
	if s.adminUsers == nil {
		return nil, problem.Unavailable(time.Second)
	}
	id, err := s.adminUsers.Create(ctx, email, *request.Body.Password)
	switch {
	case errors.Is(err, adminusers.ErrAccountExists):
		return nil, problem.Conflict("account_exists", "an account with this email already exists")
	case errors.Is(err, adminusers.ErrAccountRejected):
		return nil, problem.New(http.StatusUnprocessableEntity, "account_creation_rejected", "identity provider rejected the email or password")
	case err != nil:
		return nil, problem.Unavailable(time.Second)
	}
	s.recordAdminChange(ctx, "account", "create", admin, id)
	return CreateAdminUser201JSONResponse{Id: id}, nil
}

func (s *Server) DeleteAdminUser(ctx context.Context, request DeleteAdminUserRequestObject) (DeleteAdminUserResponseObject, error) {
	if err := requireAdmin(ctx); err != nil {
		return nil, err
	}
	admin, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if admin == request.UserId {
		return nil, problem.Forbidden()
	}
	if s.adminUsers == nil {
		return nil, problem.Unavailable(time.Second)
	}
	removed, err := s.adminUsers.Delete(ctx, request.UserId)
	switch {
	case errors.Is(err, adminusers.ErrServiceAccount):
		return nil, problem.Forbidden()
	case err != nil:
		return nil, problem.Unavailable(time.Second)
	}
	if removed {
		s.recordAdminChange(ctx, "account", "delete", admin, request.UserId)
	}

	// Once Keycloak confirms the account is gone, finish local cleanup even
	// if the caller disconnects. A repeat DELETE also retries this step.
	cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 4*time.Second)
	defer cancel()
	deleted, err := s.queries.DeleteAccountProfile(cleanupCtx, request.UserId)
	if err != nil {
		return nil, fmt.Errorf("delete removed user's profile: %w", err)
	}
	if deleted > 0 {
		s.recordAdminChange(cleanupCtx, "profile", "delete", admin, request.UserId)
	}
	return DeleteAdminUser204Response{}, nil
}
