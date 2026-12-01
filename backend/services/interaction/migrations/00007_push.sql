-- +goose Up
CREATE TABLE push_keys (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    public_key text NOT NULL,
    private_key text NOT NULL
);

CREATE TABLE push_installation (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL,
    provider text NOT NULL CHECK (provider IN ('web', 'expo')),
    destination text NOT NULL UNIQUE,
    p256dh text NOT NULL DEFAULT '',
    auth text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_installation_owner ON push_installation (owner_id);

CREATE TABLE push_delivery (
    notification_id uuid NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
    installation_id uuid NOT NULL REFERENCES push_installation(id) ON DELETE CASCADE,
    available_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    PRIMARY KEY (notification_id, installation_id)
);
CREATE INDEX push_delivery_available ON push_delivery (available_at);

-- +goose StatementBegin
CREATE FUNCTION enqueue_push_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.kind IN ('chat_message', 'request_received', 'request_accepted') THEN
        INSERT INTO push_delivery (notification_id, installation_id)
        SELECT NEW.id, i.id FROM push_installation i WHERE i.owner_id = NEW.owner_id;
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER enqueue_push AFTER INSERT ON notification
FOR EACH ROW EXECUTE FUNCTION enqueue_push_delivery();

-- +goose Down
DROP TRIGGER enqueue_push ON notification;
DROP FUNCTION enqueue_push_delivery();
DROP TABLE push_delivery;
DROP TABLE push_installation;
DROP TABLE push_keys;
