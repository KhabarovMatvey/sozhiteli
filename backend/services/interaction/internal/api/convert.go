package api

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"sozhiteli.internal/interaction/internal/store"
)

// Database rows and API types are different types on purpose: a schema change
// must never silently change the API (README.md, section 6).

// listedRequest is a row of either list query; both have the same shape.
type listedRequest struct {
	ID            uuid.UUID
	CounterpartID uuid.UUID
	Status        string
	CreatedAt     time.Time
	RespondedAt   pgtype.Timestamptz
	Introduction  string
	ChatAvailable bool
}

func (r listedRequest) toAPI(direction Direction) ContactRequest {
	return ContactRequest{
		Id:            r.ID,
		Direction:     direction,
		CounterpartId: r.CounterpartID,
		Status:        ContactRequestStatus(r.Status),
		CreatedAt:     r.CreatedAt,
		RespondedAt:   respondedAt(r.RespondedAt),
		Introduction:  optionalIntroduction(r.Introduction),
		ChatAvailable: r.ChatAvailable,
	}
}

func outgoingRequest(r store.ContactRequest) ContactRequest {
	return ContactRequest{
		Id:            r.ID,
		Direction:     Outgoing,
		CounterpartId: r.RecipientID,
		Status:        ContactRequestStatus(r.Status),
		CreatedAt:     r.CreatedAt,
		RespondedAt:   respondedAt(r.RespondedAt),
		Introduction:  optionalIntroduction(r.Introduction),
	}
}

func incomingRequest(r store.ContactRequest) ContactRequest {
	return ContactRequest{
		Id:            r.ID,
		Direction:     Incoming,
		ChatAvailable: r.Status == string(Accepted),
		CounterpartId: r.SenderID,
		Status:        ContactRequestStatus(r.Status),
		CreatedAt:     r.CreatedAt,
		RespondedAt:   respondedAt(r.RespondedAt),
		Introduction:  optionalIntroduction(r.Introduction),
	}
}

func optionalIntroduction(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

func respondedAt(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}
