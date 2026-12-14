-- +goose Up
CREATE TABLE web_analytics_event (
    id uuid PRIMARY KEY,
    browser_id uuid NOT NULL,
    session_id uuid NOT NULL,
    name text NOT NULL CHECK (name IN ('page_view', 'sign_in_start', 'sign_in_success',
        'profile_created', 'search', 'candidate_view', 'request_sent')),
    page text NOT NULL CHECK (page IN ('home', 'search', 'candidate', 'profile', 'requests',
        'chats', 'chat', 'notifications', 'settings')),
    source text NOT NULL CHECK (source IN ('direct', 'search', 'telegram', 'vk', 'avito',
        'email', 'qr', 'referral', 'other_source')),
    campaign text NOT NULL DEFAULT '' CHECK (campaign = '' OR campaign ~ '^[a-z][a-z0-9_-]{0,39}$'),
    search_status text NOT NULL DEFAULT '',
    search_filtered boolean NOT NULL DEFAULT false,
    recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    CHECK ((name = 'search' AND search_status IN ('results', 'empty', 'profile_required', 'error'))
        OR (name <> 'search' AND search_status = '' AND NOT search_filtered))
);

CREATE INDEX web_analytics_recorded_at_idx ON web_analytics_event (recorded_at);
CREATE INDEX analytics_chat_message_created_at_idx ON chat_message (created_at);
CREATE INDEX analytics_request_created_at_idx ON contact_request (created_at);
CREATE INDEX analytics_request_accepted_at_idx ON contact_request (responded_at) WHERE status = 'accepted';

-- +goose Down
DROP INDEX analytics_request_accepted_at_idx;
DROP INDEX analytics_request_created_at_idx;
DROP INDEX analytics_chat_message_created_at_idx;
DROP TABLE web_analytics_event;
