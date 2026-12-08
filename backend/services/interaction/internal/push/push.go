package push

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"

	"sozhiteli.internal/interaction/internal/store"
)

var expoToken = regexp.MustCompile(`^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{16,160}\]$`)

func ValidSubscription(provider, destination, public, auth string) bool {
	if provider == "expo" {
		return public == "" && auth == "" && expoToken.MatchString(destination)
	}
	if provider != "web" || !allowedEndpoint(destination) {
		return false
	}
	authKey, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(auth, "="))
	if err != nil || len(authKey) != 16 {
		return false
	}
	key, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(public, "="))
	if err != nil {
		return false
	}
	_, err = ecdh.P256().NewPublicKey(key)
	return err == nil
}

func allowedEndpoint(destination string) bool {
	uri, err := url.Parse(destination)
	if err != nil || uri.Scheme != "https" || uri.User != nil || uri.Port() != "" || uri.Fragment != "" || len(uri.Path) <= 1 {
		return false
	}
	switch uri.Hostname() {
	case "fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com":
		return true
	default:
		return strings.HasSuffix(uri.Hostname(), ".notify.windows.com")
	}
}

type Worker struct {
	queries    *store.Queries
	logger     *slog.Logger
	client     *http.Client
	keys       store.ReadPushKeysRow
	subscriber string
	expoAccess string
}

func New(ctx context.Context, queries *store.Queries, logger *slog.Logger, subscriber, expoAccess string) (*Worker, error) {
	keys, err := queries.ReadPushKeys(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		private, public, generateErr := webpush.GenerateVAPIDKeys()
		if generateErr != nil {
			return nil, generateErr
		}
		if err := queries.InsertPushKeys(ctx, store.InsertPushKeysParams{PublicKey: public, PrivateKey: private}); err != nil {
			return nil, err
		}
		keys, err = queries.ReadPushKeys(ctx)
	}
	if err != nil {
		return nil, err
	}
	client := &http.Client{
		Timeout:       8 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
	return &Worker{queries: queries, logger: logger, client: client, keys: keys, subscriber: subscriber, expoAccess: expoAccess}, nil
}

func (w *Worker) PublicKey() string {
	return w.keys.PublicKey
}

func (w *Worker) Run(ctx context.Context) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	cleanup := time.NewTicker(30 * time.Minute)
	defer cleanup.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-cleanup.C:
			if err := w.queries.CleanPushDeliveries(ctx); err != nil && ctx.Err() == nil {
				w.logger.Warn("push cleanup failed")
			}
		case <-ticker.C:
			w.deliver(ctx)
		}
	}
}

func (w *Worker) deliver(ctx context.Context) {
	jobs, err := w.queries.ClaimPushDeliveries(ctx)
	if err != nil {
		if ctx.Err() == nil {
			w.logger.Warn("push queue read failed")
		}
		return
	}
	for _, job := range jobs {
		if ctx.Err() != nil {
			return
		}
		retry, expired := w.send(ctx, job)
		if expired {
			err := w.queries.DeleteExpiredPushInstallation(ctx, store.DeleteExpiredPushInstallationParams{
				ID: job.InstallationID, OwnerID: job.OwnerID, Destination: job.Destination,
			})
			if err != nil {
				w.logger.Warn("expired push subscription cleanup failed")
			}
		}
		if !retry || job.Attempts >= 5 {
			err := w.queries.FinishPushDelivery(ctx, store.FinishPushDeliveryParams{
				NotificationID: job.NotificationID, InstallationID: job.InstallationID, Attempts: job.Attempts,
			})
			if err != nil {
				w.logger.Warn("push delivery acknowledgement failed")
			}
		}
	}
}

type notification struct {
	Title          string `json:"title"`
	Body           string `json:"body"`
	RequestID      string `json:"request_id"`
	Kind           string `json:"kind"`
	NotificationID string `json:"notification_id"`
}

func (w *Worker) send(ctx context.Context, job store.ClaimPushDeliveriesRow) (retry, expired bool) {
	body := "У вас новый запрос на знакомство."
	switch job.Kind {
	case "chat_message":
		body = "У вас новое сообщение."
	case "request_accepted":
		body = "Ваш запрос на знакомство приняли."
	}
	alert := notification{
		Title: "Уживемся", Body: body, RequestID: job.RequestID.String(),
		Kind: job.Kind, NotificationID: job.NotificationID.String(),
	}
	if job.Provider == "expo" {
		return w.sendExpo(ctx, job.Destination, alert)
	}
	if !allowedEndpoint(job.Destination) {
		return false, true
	}
	data, _ := json.Marshal(alert)
	response, err := webpush.SendNotificationWithContext(ctx, data, &webpush.Subscription{
		Endpoint: job.Destination, Keys: webpush.Keys{P256dh: job.P256dh, Auth: job.Auth},
	}, &webpush.Options{
		HTTPClient: w.client, Subscriber: w.subscriber,
		VAPIDPublicKey: w.keys.PublicKey, VAPIDPrivateKey: w.keys.PrivateKey, TTL: 3600,
	})
	if err != nil {
		return true, false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusTooManyRequests || response.StatusCode >= 500,
		response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusGone
}

func (w *Worker) sendExpo(ctx context.Context, token string, alert notification) (retry, expired bool) {
	data, _ := json.Marshal(map[string]any{
		"to": token, "title": alert.Title, "body": alert.Body, "sound": "default", "channelId": "sozhiteli",
		"ttl": 3600,
		"data": map[string]string{
			"request_id": alert.RequestID, "kind": alert.Kind, "notification_id": alert.NotificationID,
		},
	})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://exp.host/--/api/v2/push/send", bytes.NewReader(data))
	if err != nil {
		return false, false
	}
	request.Header.Set("Content-Type", "application/json")
	if w.expoAccess != "" {
		request.Header.Set("Authorization", "Bearer "+w.expoAccess)
	}
	response, err := w.client.Do(request)
	if err != nil {
		return true, false
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return response.StatusCode == http.StatusTooManyRequests || response.StatusCode >= 500, false
	}
	var ticket struct {
		Data struct {
			Details struct {
				Error string `json:"error"`
			} `json:"details"`
		} `json:"data"`
	}
	if json.NewDecoder(io.LimitReader(response.Body, 65536)).Decode(&ticket) != nil {
		return true, false
	}
	return ticket.Data.Details.Error == "MessageRateExceeded", ticket.Data.Details.Error == "DeviceNotRegistered"
}
