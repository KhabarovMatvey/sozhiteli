package api

import (
	"context"

	"sozhiteli.internal/interaction/internal/push"
	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
)

func (s *Server) WithPushKey(key string) *Server {
	s.pushKey = key
	return s
}

func (s *Server) GetPushSettings(_ context.Context, _ GetPushSettingsRequestObject) (GetPushSettingsResponseObject, error) {
	result := GetPushSettings200JSONResponse{}
	if s.pushKey != "" {
		result.WebPublicKey = &s.pushKey
	}
	return result, nil
}

func (s *Server) PutPushSubscription(ctx context.Context, request PutPushSubscriptionRequestObject) (PutPushSubscriptionResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	body := request.Body
	var public, secret string
	if body.P256dh != nil {
		public = *body.P256dh
	}
	if body.Auth != nil {
		secret = *body.Auth
	}
	if !push.ValidSubscription(string(body.Provider), body.Destination, public, secret) {
		return nil, problem.Validation(problem.FieldError{Field: "destination", Code: "invalid_subscription", Message: "invalid push subscription"})
	}
	err = s.inTx(ctx, func(q *store.Queries) error {
		if err := q.LockPair(ctx, store.LockPairParams{UserA: userID.String(), UserB: userID.String()}); err != nil {
			return err
		}
		count, err := q.CountOtherPushInstallations(ctx, store.CountOtherPushInstallationsParams{OwnerID: userID, ID: request.InstallationId})
		if err != nil {
			return err
		}
		if count >= 10 {
			return problem.Conflict("push_subscription_limit", "too many active installations")
		}
		return q.PutPushInstallation(ctx, store.PutPushInstallationParams{
			ID: request.InstallationId, OwnerID: userID, Provider: string(body.Provider), Destination: body.Destination, P256dh: public, Auth: secret,
		})
	})
	if isUniqueViolation(err) {
		return nil, problem.Conflict("push_subscription_exists", "this destination is already registered")
	}
	if err != nil {
		return nil, err
	}
	return PutPushSubscription204Response{}, nil
}

func (s *Server) DeletePushSubscription(ctx context.Context, request DeletePushSubscriptionRequestObject) (DeletePushSubscriptionResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.queries.DeletePushInstallation(ctx, store.DeletePushInstallationParams{ID: request.InstallationId, OwnerID: userID}); err != nil {
		return nil, err
	}
	return DeletePushSubscription204Response{}, nil
}
