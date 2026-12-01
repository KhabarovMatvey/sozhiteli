-- +goose Up
CREATE TABLE chat_message (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    request_id uuid NOT NULL REFERENCES contact_request(id) ON DELETE CASCADE,
    author_id  uuid NOT NULL,
    client_id  uuid NOT NULL,
    body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    UNIQUE (request_id, author_id, client_id)
);

CREATE INDEX chat_message_history_idx ON chat_message (request_id, id);
CREATE INDEX chat_message_rate_idx ON chat_message (request_id, author_id, created_at);

CREATE TABLE notification (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    owner_id   uuid NOT NULL,
    request_id uuid NOT NULL REFERENCES contact_request(id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN (
        'request_received', 'request_accepted', 'request_declined', 'agreement_updated', 'chat_message'
    )),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    read_at    timestamptz
);

CREATE INDEX notification_history_idx ON notification (owner_id, id);
CREATE INDEX notification_unread_idx ON notification (owner_id) WHERE read_at IS NULL;
CREATE INDEX notification_request_idx ON notification (request_id);

-- Неотвеченные запросы, созданные до появления уведомлений, тоже требуют ответа.
INSERT INTO notification (owner_id, request_id, kind, created_at)
SELECT recipient_id, id, 'request_received', created_at
FROM contact_request
WHERE status = 'pending'
ORDER BY created_at, id;

-- Уведомления скрываются вместе с перепиской, если любой участник заблокирован.
CREATE VIEW visible_notification AS
SELECT n.*, r.sender_id, r.recipient_id
FROM notification n
JOIN contact_request r ON r.id = n.request_id
WHERE NOT EXISTS (
    SELECT 1 FROM user_block b
    WHERE (b.blocker_id = r.sender_id AND b.blocked_id = r.recipient_id)
       OR (b.blocker_id = r.recipient_id AND b.blocked_id = r.sender_id)
);

-- +goose Down
DROP VIEW visible_notification;
DROP TABLE notification;
DROP TABLE chat_message;
