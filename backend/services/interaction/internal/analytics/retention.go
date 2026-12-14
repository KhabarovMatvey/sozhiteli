package analytics

import (
	"context"
	"log/slog"
	"time"

	"sozhiteli.internal/interaction/internal/store"
)

// Retain removes expired browser events in bounded batches.
func Retain(ctx context.Context, queries *store.Queries, logger *slog.Logger) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for ctx.Err() == nil {
		for range 5 {
			count, err := queries.DeleteExpiredAnalyticsEvents(ctx)
			if err != nil {
				if ctx.Err() == nil {
					logger.Warn("delete expired analytics events", "error", err)
				}
				break
			}
			if count < 10000 {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
