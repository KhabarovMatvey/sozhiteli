package api

import (
	"encoding/base64"
	"errors"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

// feedPosition identifies a candidate in either sort order.
type feedPosition struct {
	UpdatedAt   time.Time
	UserID      uuid.UUID
	Score       int32
	Recommended bool
}

// feedStart is before the first page: every real position is "less" than it.
// A fixed far-future value keeps the feed query identical for every page, so
// it always uses the same index.
var feedStart = feedPosition{
	UpdatedAt: time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC),
	UserID:    uuid.Max,
	Score:     math.MaxInt32,
}

var errInvalidCursor = errors.New("invalid cursor")

func encodeFeedCursor(p feedPosition) string {
	raw := p.UpdatedAt.UTC().Format(time.RFC3339Nano) + "|" + p.UserID.String()
	if p.Recommended {
		raw += "|" + strconv.FormatInt(int64(p.Score), 10)
	}
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeFeedCursor(cursor string) (feedPosition, error) {
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil {
		return feedPosition{}, errInvalidCursor
	}
	timePart, userPart, found := strings.Cut(string(raw), "|")
	if !found {
		return feedPosition{}, errInvalidCursor
	}
	updatedAt, err := time.Parse(time.RFC3339Nano, timePart)
	if err != nil {
		return feedPosition{}, errInvalidCursor
	}
	userPart, scorePart, recommended := strings.Cut(userPart, "|")
	userID, err := uuid.Parse(userPart)
	if err != nil {
		return feedPosition{}, errInvalidCursor
	}
	position := feedPosition{UpdatedAt: updatedAt, UserID: userID, Recommended: recommended}
	if recommended {
		score, err := strconv.ParseInt(scorePart, 10, 32)
		if err != nil {
			return feedPosition{}, errInvalidCursor
		}
		position.Score = int32(score)
	}
	return position, nil
}
