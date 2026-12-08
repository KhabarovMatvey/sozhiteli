package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
)

func counterpart(pair store.ContactRequest, userID uuid.UUID) uuid.UUID {
	if pair.SenderID == userID {
		return pair.RecipientID
	}
	return pair.SenderID
}

func lockParticipants(ctx context.Context, q *store.Queries, pair store.ContactRequest) error {
	if err := q.LockPair(ctx, store.LockPairParams{
		UserA: pair.SenderID.String(), UserB: pair.RecipientID.String(),
	}); err != nil {
		return fmt.Errorf("lock participants: %w", err)
	}
	return nil
}

func notify(ctx context.Context, q *store.Queries, owner, requestID uuid.UUID, kind NotificationKind) error {
	if err := q.InsertNotification(ctx, store.InsertNotificationParams{
		OwnerID: owner, RequestID: requestID, Kind: string(kind),
	}); err != nil {
		return fmt.Errorf("record notification: %w", err)
	}
	return nil
}

func activityPageSize(limit *int32) int32 {
	if limit != nil {
		return *limit
	}
	return defaultPageSize
}

func beforeID(before *uuid.UUID) uuid.UUID {
	if before != nil {
		return *before
	}
	return uuid.Max
}

func (s *Server) ListNotifications(ctx context.Context, request ListNotificationsRequestObject) (ListNotificationsResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	limit := activityPageSize(request.Params.Limit)
	rows, err := s.queries.ListNotifications(ctx, store.ListNotificationsParams{
		OwnerID: userID, BeforeID: beforeID(request.Params.Before), PageSize: limit + 1,
	})
	if err != nil {
		return nil, fmt.Errorf("list notifications: %w", err)
	}
	unread, err := s.queries.CountUnreadNotifications(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("count unread notifications: %w", err)
	}
	result := ListNotifications200JSONResponse{UnreadCount: unread}
	if len(rows) > int(limit) {
		rows = rows[:limit]
		result.NextCursor = &rows[len(rows)-1].ID
	}
	result.Items = make([]Notification, 0, len(rows))
	for _, row := range rows {
		direction, other := Outgoing, row.RecipientID
		if row.RecipientID == userID {
			direction, other = Incoming, row.SenderID
		}
		result.Items = append(result.Items, Notification{
			Id: row.ID, RequestId: row.RequestID, CounterpartId: other, Direction: direction,
			Kind: NotificationKind(row.Kind), CreatedAt: row.CreatedAt, Read: row.ReadAt.Valid,
		})
	}
	return result, nil
}

func (s *Server) ReadNotification(ctx context.Context, request ReadNotificationRequestObject) (ReadNotificationResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.queries.ReadNotification(ctx, store.ReadNotificationParams{
		ID: request.NotificationId, OwnerID: userID,
	}); err != nil {
		return nil, fmt.Errorf("read notification: %w", err)
	}
	return ReadNotification204Response{}, nil
}

func (s *Server) ListChatMessages(ctx context.Context, request ListChatMessagesRequestObject) (ListChatMessagesResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	params := request.Params
	if params.Before != nil && params.After != nil {
		return nil, problem.InvalidRequest("before and after cannot be used together")
	}
	limit := activityPageSize(params.Limit)
	var result ListChatMessages200JSONResponse
	err = s.inTx(ctx, func(q *store.Queries) error {
		pair, err := acceptedRequest(ctx, q, userID, request.RequestId, true)
		if err != nil {
			return err
		}
		var rows []store.ChatMessage
		if params.After != nil {
			rows, err = q.ListNewChatMessages(ctx, store.ListNewChatMessagesParams{
				RequestID: pair.ID, AfterID: *params.After, PageSize: limit + 1,
			})
		} else {
			rows, err = q.ListChatHistory(ctx, store.ListChatHistoryParams{
				RequestID: pair.ID, BeforeID: beforeID(params.Before), PageSize: limit + 1,
			})
		}
		if err != nil {
			return fmt.Errorf("list chat messages: %w", err)
		}
		if len(rows) > int(limit) {
			rows = rows[:limit]
			result.NextCursor = &rows[len(rows)-1].ID
		}
		result.CounterpartId = counterpart(pair, userID)
		result.Items = make([]ChatMessage, 0, len(rows))
		for _, row := range rows {
			result.Items = append(result.Items, chatMessage(row, userID))
		}
		if params.Before == nil && len(rows) > 0 {
			last := rows[0]
			if params.After != nil {
				last = rows[len(rows)-1]
			}
			through, err := q.ChatReadThrough(ctx, store.ChatReadThroughParams{
				RequestID: pair.ID, OwnerID: userID, LastMessageID: last.ID,
				LastMessageAt: last.CreatedAt, LatestComplete: result.NextCursor == nil || params.After == nil,
			})
			if err == nil {
				result.ReadThrough = &through
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("read chat watermark: %w", err)
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (s *Server) SendChatMessage(ctx context.Context, request SendChatMessageRequestObject) (SendChatMessageResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	body := strings.TrimSpace(request.Body.Text)
	if body == "" || strings.ContainsRune(body, 0) {
		return nil, problem.Validation(problem.FieldError{
			Field: "text", Code: "invalid_message", Message: "enter a non-empty text message",
		})
	}
	var row store.ChatMessage
	err = s.inTx(ctx, func(q *store.Queries) error {
		pair, err := acceptedRequest(ctx, q, userID, request.RequestId, true)
		if err != nil {
			return err
		}
		row, err = q.GetChatMessageByClientID(ctx, store.GetChatMessageByClientIDParams{
			RequestID: pair.ID, AuthorID: userID, ClientID: request.Body.ClientId,
		})
		if err == nil {
			if row.Body != body {
				return problem.Conflict("message_exists", "client_id was used for a different message")
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("load sent message: %w", err)
		}
		recent, err := q.CountRecentChatMessages(ctx, store.CountRecentChatMessagesParams{
			RequestID: pair.ID, AuthorID: userID,
		})
		if err != nil {
			return fmt.Errorf("count recent chat messages: %w", err)
		}
		if recent >= 30 {
			return problem.TooManyRequests(time.Minute)
		}
		row, err = q.InsertChatMessage(ctx, store.InsertChatMessageParams{
			RequestID: pair.ID, AuthorID: userID, ClientID: request.Body.ClientId, Body: body,
		})
		if err != nil {
			return fmt.Errorf("save chat message: %w", err)
		}
		return q.InsertChatNotification(ctx, store.InsertChatNotificationParams{
			OwnerID: counterpart(pair, userID), RequestID: pair.ID, MessageID: row.ID,
		})
	})
	if err != nil {
		return nil, err
	}
	return SendChatMessage200JSONResponse(chatMessage(row, userID)), nil
}

func (s *Server) ListChats(ctx context.Context, request ListChatsRequestObject) (ListChatsResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	before := listStart
	if request.Params.Cursor != nil {
		before, err = decodeListCursor(*request.Params.Cursor)
		if err != nil {
			return nil, problem.InvalidRequest("cursor is not valid")
		}
	}
	rows, err := s.queries.ListChats(ctx, store.ListChatsParams{
		ViewerID: userID, BeforeTime: before.CreatedAt, BeforeID: before.ID, PageSize: defaultPageSize + 1,
		Archived: request.Params.Archived != nil && *request.Params.Archived,
	})
	if err != nil {
		return nil, fmt.Errorf("load chat list: %w", err)
	}
	result := ChatInbox{Items: make([]ChatSummary, 0, len(rows))}
	if len(rows) > defaultPageSize {
		rows = rows[:defaultPageSize]
		last := rows[len(rows)-1]
		cursor := encodeListCursor(listPosition{CreatedAt: last.ActivityAt, ID: last.RequestID})
		result.NextCursor = &cursor
	}
	for _, row := range rows {
		item := ChatSummary{
			RequestId: row.RequestID, CounterpartId: row.CounterpartID, ActivityAt: row.ActivityAt, UnreadCount: row.UnreadCount,
		}
		if len(row.LastMessage) > 0 {
			if err := json.Unmarshal(row.LastMessage, &item.LastMessage); err != nil {
				return nil, fmt.Errorf("decode last chat message: %w", err)
			}
		}
		result.Items = append(result.Items, item)
	}
	return ListChats200JSONResponse(result), nil
}

func (s *Server) ReadChat(ctx context.Context, request ReadChatRequestObject) (ReadChatResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	err = s.inTx(ctx, func(q *store.Queries) error {
		if _, err := acceptedRequest(ctx, q, userID, request.RequestId, true); err != nil {
			return err
		}
		return q.ReadChatNotifications(ctx, store.ReadChatNotificationsParams{
			OwnerID: userID, RequestID: request.RequestId, ThroughID: request.Body.Through,
		})
	})
	if err != nil {
		return nil, err
	}
	return ReadChat204Response{}, nil
}

func chatMessage(row store.ChatMessage, userID uuid.UUID) ChatMessage {
	return ChatMessage{
		Id: row.ID, Text: row.Body, SentByMe: row.AuthorID == userID, CreatedAt: row.CreatedAt,
	}
}
