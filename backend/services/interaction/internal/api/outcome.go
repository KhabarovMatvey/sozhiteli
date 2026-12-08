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
	pair, err := acceptedRequest(ctx, s.queries, userID, request.RequestId, false)
	if err != nil {
		return nil, err
	}
	row, err := loadChatOutcome(ctx, s.queries, pair, userID)
	if err != nil {
		return nil, err
	}
	return GetChatOutcome200JSONResponse(outcomeResult(row)), nil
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
	if body.Outcome != nil && (body.Decision != nil || body.Archived != nil) {
		return nil, problem.InvalidRequest("use either outcome or decision and archived")
	}
	if closeSearch && (body.Decision != nil || body.Archived != nil || body.Outcome != nil && *body.Outcome != ChatOutcomeAgreed) {
		return nil, problem.InvalidRequest("closing search cannot change the decision or archive")
	}
	if !closeSearch && body.Outcome == nil && body.Decision == nil && body.Archived == nil {
		return nil, problem.InvalidRequest("a decision or archive change is required")
	}

	var result ChatOutcomeResult
	err = s.inTx(ctx, func(q *store.Queries) error {
		pair, err := acceptedRequest(ctx, q, userID, request.RequestId, true)
		if err != nil {
			return err
		}
		row, err := loadChatOutcome(ctx, q, pair, userID)
		if err != nil {
			return err
		}
		if closeSearch {
			result = outcomeResult(row)
			if result.Status != ChatStatusAgreed {
				return problem.Conflict("agreement_not_confirmed", "both participants must confirm before closing search")
			}
			return s.finishSearch(ctx, q, userID)
		}

		decision, archived := body.Decision, body.Archived
		if body.Outcome != nil {
			decision = body.Outcome
			switch {
			case *decision == ChatOutcomeEnded:
				row.Archived = true
			case *decision == ChatOutcomeOpen && row.Archived:
				// The old Android button for outcome=open restores the chat.
				row.Archived = false
				decision = nil
			}
		}
		if decision != nil {
			if *decision == ChatOutcomeAgreed && row.CounterpartDecision == string(ChatOutcomeEnded) {
				return problem.Conflict("counterpart_declined", "the other participant has declined")
			}
			row.MyDecision = string(*decision)
		}
		if archived != nil {
			row.Archived = *archived
		}
		if err := q.SetChatOutcome(ctx, store.SetChatOutcomeParams{
			RequestID: request.RequestId, UserID: userID, Outcome: row.MyDecision, Archived: row.Archived,
		}); err != nil {
			return fmt.Errorf("save chat outcome: %w", err)
		}
		result = outcomeResult(row)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return SetChatOutcome200JSONResponse(result), nil
}

func loadChatOutcome(ctx context.Context, q *store.Queries, pair store.ContactRequest, userID uuid.UUID) (store.GetChatOutcomeRow, error) {
	row, err := q.GetChatOutcome(ctx, store.GetChatOutcomeParams{
		RequestID: pair.ID, UserID: userID, CounterpartID: counterpart(pair, userID),
	})
	if err != nil {
		return row, fmt.Errorf("load chat outcome: %w", err)
	}
	return row, nil
}

func outcomeResult(row store.GetChatOutcomeRow) ChatOutcomeResult {
	mine, theirs := ChatOutcome(row.MyDecision), ChatOutcome(row.CounterpartDecision)
	result := ChatOutcomeResult{
		Outcome: ChatOutcomeOpen, Status: ChatStatusOpen, MyDecision: mine, Archived: row.Archived,
	}
	switch {
	case mine == ChatOutcomeEnded || theirs == ChatOutcomeEnded:
		result.Status = ChatStatusEnded
	case mine == ChatOutcomeAgreed && theirs == ChatOutcomeAgreed:
		result.Status = ChatStatusAgreed
		result.Outcome = ChatOutcomeAgreed
	case mine == ChatOutcomeAgreed || theirs == ChatOutcomeAgreed:
		result.Status = ChatStatusPending
	}
	// The old client only understands open, agreed, and its own archive marker.
	if row.Archived {
		result.Outcome = ChatOutcomeEnded
	}
	return result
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
