-- name: ReadPushKeys :one
SELECT public_key, private_key FROM push_keys WHERE singleton;

-- name: InsertPushKeys :exec
INSERT INTO push_keys (public_key, private_key) VALUES ($1, $2)
ON CONFLICT DO NOTHING;

-- name: PutPushInstallation :exec
INSERT INTO push_installation (id, owner_id, provider, destination, p256dh, auth)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, provider = EXCLUDED.provider,
    destination = EXCLUDED.destination, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, updated_at = now();

-- name: CountOtherPushInstallations :one
SELECT count(*) FROM push_installation
WHERE owner_id = sqlc.arg(owner_id) AND id <> sqlc.arg(id);

-- name: DeletePushInstallation :exec
DELETE FROM push_installation WHERE id = sqlc.arg(id) AND owner_id = sqlc.arg(owner_id);

-- name: DeleteExpiredPushInstallation :exec
DELETE FROM push_installation
WHERE id = sqlc.arg(id) AND owner_id = sqlc.arg(owner_id) AND destination = sqlc.arg(destination);

-- name: ClaimPushDeliveries :many
WITH next AS (
    SELECT d.notification_id, d.installation_id
    FROM push_delivery d
    JOIN visible_notification n ON n.id = d.notification_id AND n.read_at IS NULL
    JOIN push_installation i ON i.id = d.installation_id AND i.owner_id = n.owner_id
    WHERE d.available_at <= now() AND d.attempts < 5
      AND n.created_at > now() - interval '1 day'
    ORDER BY d.available_at
    LIMIT 8 FOR UPDATE OF d SKIP LOCKED
), claimed AS (
    UPDATE push_delivery d SET attempts = attempts + 1, available_at = now() + interval '2 minutes'
    FROM next WHERE (d.notification_id, d.installation_id) = (next.notification_id, next.installation_id)
    RETURNING d.notification_id, d.installation_id, d.attempts
)
SELECT c.*, n.owner_id, n.kind, n.request_id, i.provider, i.destination, i.p256dh, i.auth
FROM claimed c
JOIN notification n ON n.id = c.notification_id
JOIN push_installation i ON i.id = c.installation_id AND n.owner_id = i.owner_id;

-- name: FinishPushDelivery :exec
DELETE FROM push_delivery
WHERE notification_id = sqlc.arg(notification_id) AND installation_id = sqlc.arg(installation_id)
  AND attempts = sqlc.arg(attempts);

-- name: CleanPushDeliveries :exec
DELETE FROM push_delivery d
USING notification n
WHERE d.notification_id = n.id AND
    (n.created_at <= now() - interval '1 day' OR n.read_at IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM visible_notification v WHERE v.id = n.id));
