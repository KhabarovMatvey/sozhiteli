// Package adminusers manages accounts through the Keycloak Admin REST API.
package adminusers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

var (
	errUnavailable     = errors.New("identity directory unavailable")
	errNotFound        = errors.New("identity directory entry not found")
	ErrAccountExists   = errors.New("account already exists")
	ErrAccountRejected = errors.New("identity directory rejected the new account")
	ErrServiceAccount  = errors.New("operation is unavailable for service accounts")
	ErrAccountMissing  = errors.New("account does not exist")
)

const emailVerificationAttribute = "sozhiteliEmailVerification"

type EmailVerificationPolicy string

const (
	EmailVerificationRealm    EmailVerificationPolicy = "realm"
	EmailVerificationRequired EmailVerificationPolicy = "required"
	EmailVerificationOptional EmailVerificationPolicy = "optional"
)

func verificationPolicy(values []string) EmailVerificationPolicy {
	if len(values) == 1 {
		policy := EmailVerificationPolicy(values[0])
		if policy == EmailVerificationRequired || policy == EmailVerificationOptional {
			return policy
		}
	}
	return EmailVerificationRealm
}

// Config contains server-only credentials for a client with user-directory rights.
type Config struct {
	BaseURL      string
	Realm        string
	ClientID     string
	ClientSecret string
}

// Validate rejects ambiguous URLs and path components before credentials are sent.
func (c Config) Validate() error {
	u, err := url.Parse(c.BaseURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") ||
		u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Opaque != "" ||
		u.RawPath != "" || strings.ContainsAny(c.BaseURL, "\r\n\t ") {
		return errors.New("KEYCLOAK_ADMIN_BASE_URL must be an absolute HTTP(S) URL without credentials, query or fragment")
	}
	if u.Path != "" && u.Path != "/" && u.Path != "/id" && u.Path != "/id/" {
		return errors.New("KEYCLOAK_ADMIN_BASE_URL path must be empty or /id")
	}
	if c.Realm == "" || strings.ContainsAny(c.Realm, "/\\?#% \r\n\t") || c.Realm == "." || c.Realm == ".." {
		return errors.New("KEYCLOAK_ADMIN_REALM must be a realm name")
	}
	if strings.TrimSpace(c.ClientID) == "" || strings.ContainsAny(c.ClientID, "\r\n\t") {
		return errors.New("KEYCLOAK_ADMIN_CLIENT_ID must be a client identifier")
	}
	return nil
}

// User is an explicit allowlist of directory fields. Upstream representations
// are decoded separately so added Keycloak fields cannot escape through this DTO.
type User struct {
	ID                uuid.UUID
	Username          string
	Email             string
	Enabled           bool
	EmailVerified     bool
	EmailVerification EmailVerificationPolicy
	CreatedAt         *time.Time
	ServiceAccount    bool
}

// Page is one provider page and its count under the identical search filter.
type Page struct {
	Users []User
	Total int64
}

// Client uses a fixed set of account endpoints in the configured realm.
type Client struct {
	config Config
	http   *http.Client
}

// New returns nil when directory access is deliberately unconfigured. Other
// admin features and ordinary product operations remain available in that case.
func New(config Config) (*Client, error) {
	if err := config.Validate(); err != nil {
		return nil, err
	}
	if config.ClientSecret == "" {
		return nil, nil
	}
	return &Client{config: config, http: &http.Client{
		Timeout: 4 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}}, nil
}

// List reads at most max accounts. The overall deadline covers all three
// requests, including token acquisition. Provider errors deliberately contain
// no response bodies, URLs, account information or credentials.
func (c *Client) List(ctx context.Context, first, max int, search string) (Page, error) {
	if c == nil || first < 0 || max < 1 || max > 50 {
		return Page{}, errUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	token, err := c.token(ctx)
	if err != nil {
		return Page{}, errUnavailable
	}
	filter := url.Values{}
	if search != "" {
		filter.Set("search", search)
	}
	endpoint := c.adminBase() + "/users"
	var total int64
	if err := c.get(ctx, endpoint+"/count?"+filter.Encode(), token, &total, 4096); err != nil || total < 0 {
		return Page{}, errUnavailable
	}
	filter.Set("first", strconv.Itoa(first))
	filter.Set("max", strconv.Itoa(max))
	filter.Set("briefRepresentation", "false")
	var rows []struct {
		ID                   string `json:"id"`
		Username             string `json:"username"`
		Email                string `json:"email"`
		Enabled              bool   `json:"enabled"`
		EmailVerified        bool   `json:"emailVerified"`
		CreatedTimestamp     *int64 `json:"createdTimestamp"`
		ServiceAccountClient string `json:"serviceAccountClientId"`
		Attributes           struct {
			EmailVerification []string `json:"sozhiteliEmailVerification"`
		} `json:"attributes"`
	}
	if err := c.get(ctx, endpoint+"?"+filter.Encode(), token, &rows, 1024*1024); err != nil || len(rows) > max {
		return Page{}, errUnavailable
	}
	users := make([]User, 0, len(rows))
	for _, row := range rows {
		id, err := uuid.Parse(row.ID)
		if err != nil {
			return Page{}, errUnavailable
		}
		var createdAt *time.Time
		if row.CreatedTimestamp != nil {
			stamp := time.UnixMilli(*row.CreatedTimestamp).UTC()
			if stamp.Year() < 1 || stamp.Year() > 9999 {
				return Page{}, errUnavailable
			}
			createdAt = &stamp
		}
		users = append(users, User{
			ID: id, Username: row.Username, Email: row.Email, Enabled: row.Enabled,
			EmailVerified: row.EmailVerified, CreatedAt: createdAt,
			EmailVerification: verificationPolicy(row.Attributes.EmailVerification),
			ServiceAccount:    isServiceAccount(row.ServiceAccountClient, row.Username, row.Email),
		})
	}
	return Page{Users: users, Total: total}, nil
}

// Exists reports whether an account with this identifier exists. It reads one
// account with the same view-users right and returns no attributes from it.
func (c *Client) Exists(ctx context.Context, id uuid.UUID) (bool, error) {
	if c == nil {
		return false, errUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	token, err := c.token(ctx)
	if err != nil {
		return false, errUnavailable
	}
	var user struct {
		ID string `json:"id"`
	}
	err = c.get(ctx, c.adminBase()+"/users/"+id.String(), token, &user, 64*1024)
	switch {
	case errors.Is(err, errNotFound):
		return false, nil
	case err != nil:
		return false, errUnavailable
	}
	return user.ID == id.String(), nil
}

// Create provisions an enabled user with the realm's default roles and a
// temporary password. The response is limited to the created user's ID.
func (c *Client) Create(ctx context.Context, email, password string, policy EmailVerificationPolicy) (uuid.UUID, error) {
	if c == nil {
		return uuid.Nil, errUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	token, err := c.token(ctx)
	if err != nil {
		return uuid.Nil, errUnavailable
	}

	type credential struct {
		Type      string `json:"type"`
		Value     string `json:"value"`
		Temporary bool   `json:"temporary"`
	}
	var attributes map[string][]string
	if policy != EmailVerificationRealm {
		attributes = map[string][]string{emailVerificationAttribute: {string(policy)}}
	}
	body, err := json.Marshal(struct {
		Username      string              `json:"username"`
		Email         string              `json:"email"`
		Enabled       bool                `json:"enabled"`
		EmailVerified bool                `json:"emailVerified"`
		Credentials   []credential        `json:"credentials"`
		Attributes    map[string][]string `json:"attributes,omitempty"`
	}{
		Username: email, Email: email, Enabled: true,
		Credentials: []credential{{Type: "password", Value: password, Temporary: true}},
		Attributes:  attributes,
	})
	if err != nil {
		return uuid.Nil, errUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.adminBase()+"/users", bytes.NewReader(body))
	if err != nil {
		return uuid.Nil, errUnavailable
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(req)
	if err != nil {
		return uuid.Nil, errUnavailable
	}
	defer func() { _ = response.Body.Close() }()

	switch response.StatusCode {
	case http.StatusCreated:
		location, err := response.Location()
		if err != nil {
			return uuid.Nil, errUnavailable
		}
		id, err := uuid.Parse(path.Base(location.Path))
		if err != nil || id == uuid.Nil {
			return uuid.Nil, errUnavailable
		}
		return id, nil
	case http.StatusConflict:
		return uuid.Nil, ErrAccountExists
	case http.StatusBadRequest:
		return uuid.Nil, ErrAccountRejected
	default:
		return uuid.Nil, errUnavailable
	}
}

// SetEmailVerification changes only the admin-managed verification policy.
func (c *Client) SetEmailVerification(ctx context.Context, id uuid.UUID, policy EmailVerificationPolicy) (bool, error) {
	if c == nil {
		return false, errUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	token, err := c.token(ctx)
	if err != nil {
		return false, errUnavailable
	}

	endpoint := c.adminBase() + "/users/" + id.String()
	type editableProfile struct {
		Username   string              `json:"username"`
		Email      string              `json:"email"`
		FirstName  *string             `json:"firstName,omitempty"`
		LastName   *string             `json:"lastName,omitempty"`
		Attributes map[string][]string `json:"attributes"`
	}
	var user struct {
		editableProfile
		ID                   string `json:"id"`
		ServiceAccountClient string `json:"serviceAccountClientId"`
	}
	err = c.get(ctx, endpoint, token, &user, 64*1024)
	switch {
	case errors.Is(err, errNotFound):
		return false, ErrAccountMissing
	case err != nil || user.ID != id.String() || user.Username == "":
		return false, errUnavailable
	case isServiceAccount(user.ServiceAccountClient, user.Username, user.Email):
		return false, ErrServiceAccount
	}
	if verificationPolicy(user.Attributes[emailVerificationAttribute]) == policy {
		return false, nil
	}
	if user.Attributes == nil {
		user.Attributes = make(map[string][]string)
	}
	if policy == EmailVerificationRealm {
		delete(user.Attributes, emailVerificationAttribute)
	} else {
		user.Attributes[emailVerificationAttribute] = []string{string(policy)}
	}
	// Keycloak validates the full user profile when attributes are supplied.
	// Keep the identity fields and other attributes from the current profile.
	body, err := json.Marshal(user.editableProfile)
	if err != nil {
		return false, errUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, endpoint, bytes.NewReader(body))
	if err != nil {
		return false, errUnavailable
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(req)
	if err != nil {
		return false, errUnavailable
	}
	defer func() { _ = response.Body.Close() }()
	switch response.StatusCode {
	case http.StatusNoContent:
		return true, nil
	case http.StatusNotFound:
		return false, ErrAccountMissing
	default:
		return false, errUnavailable
	}
}

// Delete checks the target before removing it and succeeds if it is already absent.
// The boolean reports whether this call removed the Keycloak account.
func (c *Client) Delete(ctx context.Context, id uuid.UUID) (bool, error) {
	if c == nil {
		return false, errUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	token, err := c.token(ctx)
	if err != nil {
		return false, errUnavailable
	}

	endpoint := c.adminBase() + "/users/" + id.String()
	var user struct {
		ID                   string `json:"id"`
		Username             string `json:"username"`
		Email                string `json:"email"`
		ServiceAccountClient string `json:"serviceAccountClientId"`
	}
	err = c.get(ctx, endpoint, token, &user, 64*1024)
	switch {
	case errors.Is(err, errNotFound):
		return false, nil
	case err != nil || user.ID != id.String():
		return false, errUnavailable
	case isServiceAccount(user.ServiceAccountClient, user.Username, user.Email):
		return false, ErrServiceAccount
	case user.Username == "":
		return false, errUnavailable
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return false, errUnavailable
	}
	req.Header.Set("Authorization", "Bearer "+token)
	response, err := c.http.Do(req)
	if err != nil {
		return false, errUnavailable
	}
	defer func() { _ = response.Body.Close() }()
	switch response.StatusCode {
	case http.StatusNoContent:
		return true, nil
	case http.StatusNotFound:
		return false, nil
	default:
		return false, errUnavailable
	}
}

func isServiceAccount(clientID, username, email string) bool {
	// Keycloak can omit the service client field from user representations.
	// In this realm the username of a regular account is its email address.
	return clientID != "" || (strings.HasPrefix(username, "service-account-") && !strings.EqualFold(username, email))
}

// token exchanges the server-only secret for a short-lived access token. The
// returned value is used once and never logged or returned to callers.
func (c *Client) token(ctx context.Context) (string, error) {
	form := url.Values{
		"grant_type": {"client_credentials"}, "client_id": {c.config.ClientID},
		"client_secret": {c.config.ClientSecret},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		strings.TrimRight(c.config.BaseURL, "/")+"/realms/"+url.PathEscape(c.config.Realm)+"/protocol/openid-connect/token",
		strings.NewReader(form.Encode()))
	if err != nil {
		return "", errUnavailable
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var token struct {
		AccessToken string `json:"access_token"`
	}
	if err := c.decode(req, &token, 128*1024); err != nil || token.AccessToken == "" {
		return "", errUnavailable
	}
	return token.AccessToken, nil
}

// adminBase is the Keycloak Admin REST root of the configured realm.
func (c *Client) adminBase() string {
	return strings.TrimRight(c.config.BaseURL, "/") + "/admin/realms/" + url.PathEscape(c.config.Realm)
}

func (c *Client) get(ctx context.Context, endpoint, token string, out any, limit int64) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return errUnavailable
	}
	req.Header.Set("Authorization", "Bearer "+token)
	return c.decode(req, out, limit)
}

func (c *Client) decode(req *http.Request, out any, limit int64) error {
	response, err := c.http.Do(req)
	if err != nil {
		return errUnavailable
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode == http.StatusNotFound {
		return errNotFound
	}
	if response.StatusCode != http.StatusOK {
		return errUnavailable
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(raw)) > limit || json.Unmarshal(raw, out) != nil {
		return errUnavailable
	}
	return nil
}
