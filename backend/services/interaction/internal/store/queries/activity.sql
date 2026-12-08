-- name: InsertNotification :exec
INSERT INTO notification (owner_id, request_id, kind)
VALUES (sqlc.arg(owner_id), sqlc.arg(request_id), sqlc.arg(kind));

-- name: InsertChatNotification :exec
INSERT INTO notification (owner_id, request_id, kind, message_id)
VALUES (sqlc.arg(owner_id), sqlc.arg(request_id), 'chat_message', sqlc.arg(message_id)::uuid);

-- name: ListChats :many
SELECT r.id AS request_id,
       (CASE WHEN r.sender_id = sqlc.arg(viewer_id) THEN r.recipient_id ELSE r.sender_id END)::uuid AS counterpart_id,
       COALESCE(last_message.created_at, r.responded_at)::timestamptz AS activity_at,
       (SELECT count(*) FROM notification n
        WHERE n.owner_id = sqlc.arg(viewer_id) AND n.request_id = r.id
          AND n.kind = 'chat_message' AND n.read_at IS NULL) AS unread_count,
       (CASE WHEN last_message.id IS NOT NULL THEN jsonb_build_object(
           'id', last_message.id, 'text', last_message.body, 'created_at', last_message.created_at,
           'sent_by_me', last_message.author_id = sqlc.arg(viewer_id)) END)::jsonb AS last_message
FROM contact_request r
LEFT JOIN chat_outcome o ON o.request_id = r.id AND o.user_id = sqlc.arg(viewer_id)
LEFT JOIN LATERAL (
    SELECT id, author_id, body, created_at FROM chat_message WHERE request_id = r.id ORDER BY id DESC LIMIT 1
) last_message ON TRUE
WHERE r.status = 'accepted'
  AND COALESCE(o.outcome = 'ended', false) = sqlc.arg(archived)::boolean
  AND (r.sender_id = sqlc.arg(viewer_id) OR r.recipient_id = sqlc.arg(viewer_id))
  AND NOT EXISTS (
      SELECT 1 FROM user_block b
      WHERE (b.blocker_id = r.sender_id AND b.blocked_id = r.recipient_id)
         OR (b.blocker_id = r.recipient_id AND b.blocked_id = r.sender_id)
  )
  AND (COALESCE(last_message.created_at, r.responded_at), r.id) <
      (sqlc.arg(before_time)::timestamptz, sqlc.arg(before_id)::uuid)
ORDER BY activity_at DESC, r.id DESC
LIMIT sqlc.arg(page_size);

-- name: ChatReadThrough :one
SELECT id FROM notification
WHERE request_id = sqlc.arg(request_id) AND owner_id = sqlc.arg(owner_id)
  AND kind = 'chat_message' AND read_at IS NULL
  AND (message_id <= sqlc.arg(last_message_id)::uuid OR
      (message_id IS NULL AND (sqlc.arg(latest_complete)::boolean OR created_at <= sqlc.arg(last_message_at)::timestamptz)))
ORDER BY id DESC
LIMIT 1;

-- name: ReadChatNotifications :exec
UPDATE notification n SET read_at = now()
WHERE n.request_id = sqlc.arg(request_id) AND n.owner_id = sqlc.arg(owner_id)
  AND n.kind = 'chat_message' AND n.read_at IS NULL AND n.id <= sqlc.arg(through_id)::uuid
  AND EXISTS (SELECT 1 FROM notification marker WHERE marker.id = sqlc.arg(through_id)::uuid
    AND marker.request_id = n.request_id AND marker.owner_id = n.owner_id AND marker.kind = 'chat_message');

-- name: ListNotifications :many
SELECT id, request_id, kind, created_at, read_at, sender_id, recipient_id
FROM visible_notification
WHERE owner_id = sqlc.arg(owner_id) AND read_at IS NULL AND id < sqlc.arg(before_id)
ORDER BY id DESC
LIMIT sqlc.arg(page_size);

-- name: CountUnreadNotifications :one
SELECT count(*)
FROM visible_notification
WHERE owner_id = sqlc.arg(owner_id) AND read_at IS NULL;

-- name: ReadNotification :exec
UPDATE notification SET read_at = now()
WHERE id = sqlc.arg(id) AND owner_id = sqlc.arg(owner_id) AND read_at IS NULL;

-- name: ListChatHistory :many
SELECT *
FROM chat_message
WHERE request_id = sqlc.arg(request_id) AND id < sqlc.arg(before_id)
ORDER BY id DESC
LIMIT sqlc.arg(page_size);

-- name: ListNewChatMessages :many
SELECT *
FROM chat_message
WHERE request_id = sqlc.arg(request_id) AND id > sqlc.arg(after_id)
ORDER BY id
LIMIT sqlc.arg(page_size);

-- name: GetChatMessageByClientID :one
SELECT *
FROM chat_message
WHERE request_id = sqlc.arg(request_id)
  AND author_id = sqlc.arg(author_id) AND client_id = sqlc.arg(client_id);

-- name: CountRecentChatMessages :one
SELECT count(*)
FROM chat_message
WHERE request_id = sqlc.arg(request_id) AND author_id = sqlc.arg(author_id)
  AND created_at > statement_timestamp() - interval '1 minute';

-- name: InsertChatMessage :one
INSERT INTO chat_message (request_id, author_id, client_id, body)
VALUES (sqlc.arg(request_id), sqlc.arg(author_id), sqlc.arg(client_id), sqlc.arg(body))
RETURNING *;
