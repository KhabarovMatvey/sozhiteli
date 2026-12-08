-- +goose Up
ALTER TABLE chat_outcome ADD COLUMN archived boolean NOT NULL DEFAULT false;
UPDATE chat_outcome SET archived = true WHERE outcome = 'ended';

-- +goose Down
ALTER TABLE chat_outcome DROP COLUMN archived;
