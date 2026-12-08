-- +goose Up
CREATE TABLE chat_outcome (
    request_id uuid NOT NULL REFERENCES contact_request(id) ON DELETE CASCADE,
    user_id uuid NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('open', 'agreed', 'ended')),
    PRIMARY KEY (request_id, user_id)
);

-- +goose Down
DROP TABLE chat_outcome;
