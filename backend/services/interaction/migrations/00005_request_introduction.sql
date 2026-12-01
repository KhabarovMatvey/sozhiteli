-- +goose Up
ALTER TABLE contact_request
    ADD COLUMN introduction text NOT NULL DEFAULT '' CHECK (char_length(introduction) <= 500);

-- +goose Down
ALTER TABLE contact_request DROP COLUMN introduction;
