package api

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
)

func (s *Server) GetChatOutcome(ctx context.Context, request GetChatOutcomeRequestObject) (GetChatOutcomeResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := acceptedRequest(ctx, s.queries, userID, request.RequestId, false); err != nil {
		return nil, err
	}
	outcome, err := s.queries.GetChatOutcome(ctx, store.GetChatOutcomeParams{RequestID: request.RequestId, UserID: userID})
	if err != nil {
		return nil, fmt.Errorf("load chat outcome: %w", err)
	}
	return GetChatOutcome200JSONResponse{Outcome: ChatOutcome(outcome)}, nil
}

func (s *Server) SetChatOutcome(ctx context.Context, request SetChatOutcomeRequestObject) (SetChatOutcomeResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	body := request.Body
	closeSearch := body.CloseSearch != nil && *body.CloseSearch
	if closeSearch && body.Outcome != ChatOutcomeAgreed {
		return nil, problem.InvalidRequest("close_search requires an agreed outcome")
	}

	err = s.inTx(ctx, func(q *store.Queries) error {
		if _, err := acceptedRequest(ctx, q, userID, request.RequestId, true); err != nil {
			return err
		}
		if closeSearch {
			if err := s.finishSearch(ctx, q, userID); err != nil {
				return err
			}
		}
		if err := q.SetChatOutcome(ctx, store.SetChatOutcomeParams{
			RequestID: request.RequestId, UserID: userID, Outcome: string(body.Outcome),
		}); err != nil {
			return fmt.Errorf("save chat outcome: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return SetChatOutcome200JSONResponse{Outcome: body.Outcome}, nil
}

func (s *Server) finishSearch(ctx context.Context, q *store.Queries, userID uuid.UUID) error {
	if s.profileAPI == nil {
		return problem.Unavailable(3 * time.Second)
	}
	if err := q.LockRecipient(ctx, userID); err != nil {
		return fmt.Errorf("lock incoming requests: %w", err)
	}
	if err := s.profileAPI.closeSearch(ctx); err != nil {
		return err
	}
	pending, err := q.DeclinePendingIncoming(ctx, userID)
	if err != nil {
		return fmt.Errorf("decline incoming requests after search closed: %w", err)
	}
	for _, request := range pending {
		if err := notify(ctx, q, request.SenderID, request.ID, NotifyRequestDeclined); err != nil {
			return err
		}
	}
	return nil
}
