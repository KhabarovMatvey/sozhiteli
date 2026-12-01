-- +goose Up
ALTER TABLE contact_request DROP CONSTRAINT contact_request_status_check;
ALTER TABLE contact_request ADD CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled'));
ALTER TABLE contact_request DROP CONSTRAINT contact_request_pair_unique;
CREATE UNIQUE INDEX contact_request_pair_unique ON contact_request (sender_id, recipient_id)
WHERE status <> 'cancelled';

ALTER TABLE notification ADD COLUMN message_id uuid REFERENCES chat_message(id) ON DELETE CASCADE;
CREATE INDEX notification_chat_unread_idx ON notification (owner_id, request_id, id)
WHERE kind = 'chat_message' AND read_at IS NULL;

DROP VIEW visible_notification;
CREATE VIEW visible_notification AS
SELECT n.*, r.sender_id, r.recipient_id
FROM notification n JOIN contact_request r ON r.id = n.request_id
WHERE r.status <> 'cancelled' AND NOT EXISTS (
    SELECT 1 FROM user_block b
    WHERE (b.blocker_id = r.sender_id AND b.blocked_id = r.recipient_id)
       OR (b.blocker_id = r.recipient_id AND b.blocked_id = r.sender_id)
);

-- +goose Down
DROP VIEW visible_notification;
DROP INDEX notification_chat_unread_idx;
ALTER TABLE notification DROP COLUMN message_id;
DROP INDEX contact_request_pair_unique;
DELETE FROM contact_request WHERE status = 'cancelled';
ALTER TABLE contact_request ADD CONSTRAINT contact_request_pair_unique UNIQUE (sender_id, recipient_id);
ALTER TABLE contact_request DROP CONSTRAINT contact_request_status_check;
ALTER TABLE contact_request ADD CHECK (status IN ('pending', 'accepted', 'declined'));
CREATE VIEW visible_notification AS
SELECT n.*, r.sender_id, r.recipient_id
FROM notification n JOIN contact_request r ON r.id = n.request_id
WHERE NOT EXISTS (
    SELECT 1 FROM user_block b
    WHERE (b.blocker_id = r.sender_id AND b.blocked_id = r.recipient_id)
       OR (b.blocker_id = r.recipient_id AND b.blocked_id = r.sender_id)
);
