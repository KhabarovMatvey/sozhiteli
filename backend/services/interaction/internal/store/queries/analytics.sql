-- name: RecordWebAnalyticsEvent :exec
INSERT INTO web_analytics_event (id, browser_id, session_id, name, page, source, campaign,
                                 search_status, search_filtered)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (id) DO NOTHING;

-- name: DeleteExpiredAnalyticsEvents :execrows
DELETE FROM web_analytics_event
WHERE id IN (
    SELECT id FROM web_analytics_event
    WHERE recorded_at < statement_timestamp() - interval '180 days'
    ORDER BY recorded_at
    LIMIT 10000
);

-- name: AdminWebAnalytics :many
WITH events AS (
    SELECT *, (recorded_at AT TIME ZONE 'UTC')::date AS day
    FROM web_analytics_event
    WHERE recorded_at >= sqlc.arg(start_at)::timestamptz AND recorded_at < sqlc.arg(end_at)::timestamptz
)
SELECT CASE WHEN GROUPING(day) = 0 THEN 'day' WHEN GROUPING(source) = 0 THEN 'source' ELSE 'total' END::text AS scope,
       COALESCE(day::text, '')::text AS day,
       COALESCE(source, '')::text AS source,
       COALESCE(campaign, '')::text AS campaign,
       count(DISTINCT browser_id) AS browsers,
       count(DISTINCT session_id) AS sessions,
       count(*) FILTER (WHERE name = 'page_view') AS page_views,
       count(DISTINCT session_id) FILTER (WHERE name = 'sign_in_start') AS sign_in_starts,
       count(DISTINCT session_id) FILTER (WHERE name = 'sign_in_success') AS sign_ins,
       count(DISTINCT session_id) FILTER (WHERE name = 'profile_created') AS profiles_created,
       count(*) FILTER (WHERE name = 'search') AS searches,
       count(DISTINCT session_id) FILTER (WHERE name = 'search') AS search_sessions,
       count(*) FILTER (WHERE search_status = 'results') AS search_results,
       count(*) FILTER (WHERE search_status = 'empty') AS search_empty,
       count(*) FILTER (WHERE search_status = 'profile_required') AS search_profile_required,
       count(*) FILTER (WHERE search_status = 'error') AS search_errors,
       count(*) FILTER (WHERE search_filtered) AS filtered_searches,
       count(*) FILTER (WHERE name = 'candidate_view') AS candidate_views,
       count(DISTINCT session_id) FILTER (WHERE name = 'candidate_view') AS candidate_sessions,
       count(DISTINCT session_id) FILTER (WHERE name = 'request_sent') AS request_sessions
FROM events
GROUP BY GROUPING SETS ((), (day), (source, campaign))
ORDER BY scope, sessions DESC, day, source, campaign;

-- name: AdminAnalyticsPages :many
SELECT page, count(*) AS page_views, count(DISTINCT browser_id) AS browsers
FROM web_analytics_event
WHERE recorded_at >= sqlc.arg(start_at)::timestamptz AND recorded_at < sqlc.arg(end_at)::timestamptz
  AND name = 'page_view'
GROUP BY page
ORDER BY page_views DESC, page;

-- name: AdminAnalyticsProduct :many
WITH messages_in_period AS MATERIALIZED (
    SELECT request_id, created_at FROM chat_message
    WHERE created_at >= sqlc.arg(start_at)::timestamptz AND created_at < sqlc.arg(end_at)::timestamptz
),
first_author_messages AS (
    SELECT chat_message.request_id, chat_message.author_id, min(chat_message.created_at) AS first_at
    FROM chat_message
    JOIN (SELECT DISTINCT request_id FROM messages_in_period) recent
      ON recent.request_id = chat_message.request_id
    GROUP BY chat_message.request_id, chat_message.author_id
),
two_way AS (
    SELECT max(first_at) AS started_at
    FROM first_author_messages
    GROUP BY request_id
    HAVING count(*) = 2
),
activity AS (
    SELECT 'request_sent' AS kind, created_at AS at FROM contact_request
    WHERE created_at >= sqlc.arg(start_at)::timestamptz AND created_at < sqlc.arg(end_at)::timestamptz
    UNION ALL
    SELECT 'request_accepted', responded_at FROM contact_request
    WHERE responded_at >= sqlc.arg(start_at)::timestamptz AND responded_at < sqlc.arg(end_at)::timestamptz
      AND status = 'accepted'
    UNION ALL
    SELECT 'message_sent', created_at FROM messages_in_period
    UNION ALL
    SELECT 'two_way_chat', started_at FROM two_way
    WHERE started_at >= sqlc.arg(start_at)::timestamptz AND started_at < sqlc.arg(end_at)::timestamptz
)
SELECT ((at AT TIME ZONE 'UTC')::date)::text AS day,
       count(*) FILTER (WHERE kind = 'request_sent') AS requests_sent,
       count(*) FILTER (WHERE kind = 'request_accepted') AS requests_accepted,
       count(*) FILTER (WHERE kind = 'message_sent') AS messages_sent,
       count(*) FILTER (WHERE kind = 'two_way_chat') AS two_way_chats
FROM activity
GROUP BY (at AT TIME ZONE 'UTC')::date
ORDER BY day;
