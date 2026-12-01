-- +goose Up
CREATE TABLE profile_photo (
    user_id uuid PRIMARY KEY REFERENCES profile (user_id) ON DELETE CASCADE,
    jpeg bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 1 AND 46080)
);

-- +goose Down
DROP TABLE profile_photo;
