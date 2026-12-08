// Package config loads the Interaction service configuration.
package config

import (
	platform "sozhiteli.internal/platform/config"
)

// Config is everything the Interaction service reads from the environment.
type Config struct {
	platform.Base
	InternalHTTPAddr string
	InternalAudience string
	ProfileAPIURL    string

	// ContactRequestDailyLimit is how many new contact requests one user may
	// create per 24 hours (CONTACT_REQUEST_DAILY_LIMIT). It limits abuse of
	// the most sensitive operation of the system (README.md, section 7).
	ContactRequestDailyLimit int
	PushSubscriber           string
	ExpoPushAccessToken      string
}

// Load reads and validates the configuration.
func Load() (Config, error) {
	l := platform.NewLoader()
	cfg := Config{
		Base:                     platform.LoadBase(l),
		InternalHTTPAddr:         l.String("INTERNAL_HTTP_ADDR", ":9080"),
		ProfileAPIURL:            l.String("PROFILE_API_URL", "http://profile:8080"),
		InternalAudience:         l.String("INTERNAL_OIDC_AUDIENCE", "sozhiteli-internal"),
		ContactRequestDailyLimit: l.Int("CONTACT_REQUEST_DAILY_LIMIT", 20),
		PushSubscriber:           l.String("PUSH_SUBSCRIBER", "sozhiteli@example.test"),
		ExpoPushAccessToken:      l.String("EXPO_PUSH_ACCESS_TOKEN", ""),
	}
	return cfg, l.Err()
}
