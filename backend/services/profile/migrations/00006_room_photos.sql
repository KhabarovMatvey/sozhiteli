-- +goose Up
CREATE TABLE room_photo (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    owner_id uuid NOT NULL REFERENCES profile(user_id) ON DELETE CASCADE,
    slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 5),
    jpeg bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 1 AND 46080),
    caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 80),
    hidden boolean NOT NULL DEFAULT false,
    UNIQUE (owner_id, slot)
);

CREATE TABLE room_photo_report (
    photo_id uuid NOT NULL REFERENCES room_photo(id) ON DELETE CASCADE,
    reporter_id uuid NOT NULL REFERENCES profile(user_id) ON DELETE CASCADE,
    reason text NOT NULL CHECK (reason IN ('irrelevant', 'inappropriate', 'personal_data', 'other')),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    reviewed_at timestamptz,
    PRIMARY KEY (photo_id, reporter_id)
);
CREATE INDEX room_photo_report_open ON room_photo_report (created_at, photo_id) WHERE reviewed_at IS NULL;

-- +goose Down
DROP TABLE room_photo_report;
DROP TABLE room_photo;
