-- name: LockRecipient :exec
SELECT pg_advisory_xact_lock(hashtextextended('incoming:' || sqlc.arg(user_id)::uuid::text, 0));

-- name: DeclinePendingIncoming :many
WITH declined AS (
    UPDATE contact_request SET status = 'declined', responded_at = now()
    WHERE recipient_id = sqlc.arg(user_id) AND status = 'pending'
    RETURNING id, sender_id
), dismissed AS (
    UPDATE notification n SET read_at = now()
    FROM declined d
    WHERE n.request_id = d.id AND n.owner_id = sqlc.arg(user_id)
      AND n.kind = 'request_received' AND n.read_at IS NULL
)
SELECT id, sender_id FROM declined;

-- name: GetChatOutcome :one
SELECT COALESCE((
    SELECT outcome FROM chat_outcome
    WHERE request_id = sqlc.arg(request_id) AND user_id = sqlc.arg(user_id)
), 'open')::text AS outcome;

-- name: SetChatOutcome :exec
INSERT INTO chat_outcome (request_id, user_id, outcome)
VALUES (sqlc.arg(request_id), sqlc.arg(user_id), sqlc.arg(outcome))
ON CONFLICT (request_id, user_id) DO UPDATE SET outcome = EXCLUDED.outcome;
