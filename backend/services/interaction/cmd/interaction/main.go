// Command interaction runs the Interaction service: the owner of private
// contacts and contact requests. See README.md, section 3.
package main

import (
	"context"
	"os"

	"sozhiteli.internal/interaction/internal/analytics"
	"sozhiteli.internal/interaction/internal/api"
	"sozhiteli.internal/interaction/internal/config"
	"sozhiteli.internal/interaction/internal/internalapi"
	"sozhiteli.internal/interaction/internal/push"
	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/interaction/migrations"
	"sozhiteli.internal/platform/app"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/health"
	"sozhiteli.internal/platform/httpserver"
	"sozhiteli.internal/platform/logging"
	"sozhiteli.internal/platform/postgres"
)

const serviceName = "interaction"

func main() {
	app.App{Name: serviceName, Serve: serve, Migrations: migrations.FS}.Main()
}

func serve(ctx context.Context) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logger := logging.New(os.Stdout, cfg.LogLevel, serviceName)

	pool, err := postgres.NewPool(ctx, postgres.Config{
		URL:              cfg.DatabaseURL,
		Application:      serviceName,
		MaxConns:         cfg.DBMaxConns,
		StatementTimeout: cfg.DBStatementTimeout,
	})
	if err != nil {
		return err
	}
	defer pool.Close()

	verifier := auth.NewVerifier(auth.Config{
		Issuer:   cfg.OIDCIssuer,
		JWKSURL:  cfg.OIDCJWKSURL,
		Audience: cfg.OIDCAudience,
	})
	serviceVerifier := auth.NewVerifier(auth.Config{Issuer: cfg.OIDCIssuer, JWKSURL: cfg.OIDCJWKSURL, Audience: cfg.InternalAudience})
	queries := store.New(pool)
	worker, err := push.New(ctx, queries, logger, cfg.PushSubscriber, cfg.ExpoPushAccessToken)
	if err != nil {
		return err
	}
	go worker.Run(ctx)
	go analytics.Retain(ctx, queries, logger)
	publicAPI, err := api.NewHandler(logger, verifier, api.NewServer(pool, cfg.ContactRequestDailyLimit).WithPushKey(worker.PublicKey()).WithProfileAPI(cfg.ProfileAPIURL))
	if err != nil {
		return err
	}
	internalAPI, err := internalapi.NewHandler(logger, serviceVerifier, queries)
	if err != nil {
		return err
	}

	limits := httpserver.Limits{RequestTimeout: cfg.RequestTimeout, MaxInFlight: cfg.MaxInFlight}
	checks := map[string]health.Check{"postgres": postgres.Check(pool)}

	return httpserver.Run(ctx, logger, cfg.ShutdownTimeout,
		httpserver.New(cfg.HTTPAddr, httpserver.NewMux(logger, publicAPI, limits, checks)),
		httpserver.New(cfg.InternalHTTPAddr, httpserver.NewMux(logger, internalAPI, limits, checks)),
	)
}
