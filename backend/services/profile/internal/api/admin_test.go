package api_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/auth/authtest"
	"sozhiteli.internal/platform/openapi/openapitest"
	"sozhiteli.internal/profile/internal/adminusers"
	"sozhiteli.internal/profile/internal/api"
)

func adminToken(f fixture) string {
	return f.issuer.Mint(authtest.Token{Subject: userID, Audience: audience, Roles: []string{api.AdminRole}, ClientID: "sozhiteli-web"})
}

func TestAdminOperationsRejectOrdinaryUsersBeforeDataAccess(t *testing.T) {
	f := newFixture(t, nil)
	for _, target := range []string{"/v1/admin/database", "/v1/admin/users", "/v1/admin/tables/profile", "/v1/admin/tables/city", "/v1/admin/tables/profile_deletion"} {
		t.Run(target, func(t *testing.T) {
			req, rec := f.do(http.MethodGet, target, f.token, "")
			if rec.Code != http.StatusForbidden || problemCode(t, rec) != "forbidden" {
				t.Fatalf("ordinary user status=%d body=%s", rec.Code, rec.Body.String())
			}
			openapitest.AssertResponse(t, f.spec, req, rec)
			_, anonymous := f.do(http.MethodGet, target, "", "")
			if anonymous.Code != http.StatusUnauthorized {
				t.Errorf("anonymous status=%d", anonymous.Code)
			}
		})
	}
}

func TestAdminAccountWritesCheckAccessBeforeContactingDirectory(t *testing.T) {
	f := newFixture(t, nil)
	body := `{"email":"new@example.test","password":"temporary-password"}`
	for _, operation := range []struct {
		method, target, body string
	}{
		{http.MethodPost, "/v1/admin/users", body},
		{http.MethodDelete, "/v1/admin/users/" + userID, ""},
		{http.MethodPut, "/v1/admin/users/" + userID + "/email-verification", `{"email_verification":"optional"}`},
	} {
		for _, caller := range []struct {
			token string
			want  int
		}{
			{"", http.StatusUnauthorized},
			{f.token, http.StatusForbidden},
		} {
			req, rec := f.do(operation.method, operation.target, caller.token, operation.body)
			if rec.Code != caller.want {
				t.Fatalf("%s: status=%d want=%d", operation.method, rec.Code, caller.want)
			}
			openapitest.AssertResponse(t, f.spec, req, rec)
		}
	}

	// A self-delete is rejected even with administrator privileges and no directory.
	_, rec := f.do(http.MethodDelete, "/v1/admin/users/"+userID, adminToken(f), "")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("self-delete status=%d", rec.Code)
	}
}

func TestAdminCreateAccountReturnsSafeContractResponses(t *testing.T) {
	const password = "temporary-password"
	id := uuid.MustParse(userID)
	for _, tc := range []struct {
		err    error
		status int
	}{
		{nil, http.StatusCreated},
		{adminusers.ErrAccountExists, http.StatusConflict},
		{adminusers.ErrAccountRejected, http.StatusUnprocessableEntity},
		{errors.New("upstream error with " + password), http.StatusServiceUnavailable},
	} {
		directory := &directoryStub{create: func(email, temporaryPassword string) (uuid.UUID, error) {
			if email != "new@example.test" || temporaryPassword != password {
				t.Error("unexpected account inputs")
			}
			return id, tc.err
		}}
		f := withDirectory(t, newFixture(t, nil), directory)
		req, rec := f.do(http.MethodPost, "/v1/admin/users", adminToken(f),
			`{"email":"NEW@example.test","password":"`+password+`"}`)
		if rec.Code != tc.status || rec.Header().Get("Cache-Control") != "no-store" ||
			strings.Contains(rec.Body.String(), password) {
			t.Fatalf("expected status %d and a safe response, got %d", tc.status, rec.Code)
		}
		openapitest.AssertResponse(t, f.spec, req, rec)
	}
}

func TestAdminEmailVerificationIsRestrictedToValidPolicies(t *testing.T) {
	id := uuid.MustParse(userID)
	directory := &directoryStub{verify: func(target uuid.UUID, policy adminusers.EmailVerificationPolicy) (bool, error) {
		if target != id || policy != adminusers.EmailVerificationOptional {
			t.Fatalf("unexpected target or policy: %s %s", target, policy)
		}
		return true, nil
	}}
	f := withDirectory(t, newFixture(t, nil), directory)
	path := "/v1/admin/users/" + userID + "/email-verification"
	for _, tc := range []struct {
		body   string
		status int
	}{
		{`{"email_verification":"optional"}`, http.StatusNoContent},
		{`{"email_verification":"invalid"}`, http.StatusBadRequest},
		{`{}`, http.StatusBadRequest},
	} {
		req, rec := f.do(http.MethodPut, path, adminToken(f), tc.body)
		if rec.Code != tc.status {
			t.Fatalf("status=%d want=%d body=%s", rec.Code, tc.status, rec.Body.String())
		}
		openapitest.AssertResponse(t, f.spec, req, rec)
	}
}

func TestAdminValidationRejectsBadPaginationBeforeDatabase(t *testing.T) {
	f := newFixture(t, nil)
	token := adminToken(f)
	for _, target := range []string{
		"/v1/admin/tables/profile?limit=0", "/v1/admin/tables/profile?limit=51",
		"/v1/admin/tables/profile?cursor=invalid", "/v1/admin/tables/keycloak",
		"/v1/admin/users?limit=51", "/v1/admin/users?cursor=invalid", "/v1/admin/users?search=" + strings.Repeat("a", 129),
	} {
		t.Run(target, func(t *testing.T) {
			req, rec := f.do(http.MethodGet, target, token, "")
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("invalid pagination status=%d body=%s", rec.Code, rec.Body.String())
			}
			openapitest.AssertResponse(t, f.spec, req, rec)
		})
	}
}

func TestUnconfiguredAdminDirectoryDoesNotAffectOrdinaryOperations(t *testing.T) {
	f := newFixture(t, nil)
	req, rec := f.do(http.MethodGet, "/v1/admin/users", adminToken(f), "")
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unconfigured users status=%d body=%s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
	_, rec = f.do(http.MethodGet, "/v1/questionnaire", f.token, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("ordinary questionnaire status=%d", rec.Code)
	}
}

type directoryStub struct {
	calls  int
	list   func(int, int, string) (adminusers.Page, error)
	exists func(uuid.UUID) (bool, error)
	create func(string, string) (uuid.UUID, error)
	delete func(uuid.UUID) (bool, error)
	verify func(uuid.UUID, adminusers.EmailVerificationPolicy) (bool, error)
}

func (d *directoryStub) List(_ context.Context, first, limit int, search string) (adminusers.Page, error) {
	d.calls++
	return d.list(first, limit, search)
}

func (d *directoryStub) Exists(_ context.Context, id uuid.UUID) (bool, error) {
	if d.exists == nil {
		return false, errors.New("unexpected directory lookup")
	}
	return d.exists(id)
}

func (d *directoryStub) Create(_ context.Context, email, password string, _ adminusers.EmailVerificationPolicy) (uuid.UUID, error) {
	return d.create(email, password)
}

func (d *directoryStub) SetEmailVerification(_ context.Context, id uuid.UUID, policy adminusers.EmailVerificationPolicy) (bool, error) {
	return d.verify(id, policy)
}

func (d *directoryStub) Delete(_ context.Context, id uuid.UUID) (bool, error) {
	return d.delete(id)
}

func withDirectory(t *testing.T, f fixture, directory api.AdminUserDirectory) fixture {
	t.Helper()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	handler, err := api.NewHandler(logger, auth.NewVerifier(f.issuer.Config(audience)), api.NewServer(nil).WithAdminUsers(directory))
	if err != nil {
		t.Fatal(err)
	}
	f.handler = handler
	return f
}

func TestAdminDirectoryFailuresDoNotExposeUpstreamDetails(t *testing.T) {
	directory := &directoryStub{list: func(_, _ int, _ string) (adminusers.Page, error) {
		return adminusers.Page{}, errors.New("private-client-secret private-email upstream-host")
	}}
	f := withDirectory(t, newFixture(t, nil), directory)
	req, rec := f.do(http.MethodGet, "/v1/admin/users", adminToken(f), "")
	if rec.Code != http.StatusServiceUnavailable || strings.Contains(rec.Body.String(), "private") || strings.Contains(rec.Body.String(), "upstream-host") {
		t.Fatalf("upstream error escaped: status=%d body=%s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
}
