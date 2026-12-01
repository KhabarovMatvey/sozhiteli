-- name: ListOwnRoomPhotos :many
SELECT * FROM room_photo WHERE owner_id = sqlc.arg(owner_id) ORDER BY slot;

-- name: ListVisibleRoomPhotos :many
SELECT f.*
FROM room_photo f JOIN profile p ON p.user_id = f.owner_id
WHERE f.owner_id = sqlc.arg(owner_id) AND NOT f.hidden
  AND p.scenario = 'room_offer' AND p.search_status = 'searching'
  AND EXISTS (SELECT 1 FROM profile viewer WHERE viewer.user_id = sqlc.arg(viewer_id))
ORDER BY f.slot;

-- name: AddRoomPhoto :one
INSERT INTO room_photo (owner_id, slot, jpeg, caption)
SELECT p.user_id, available.slot, sqlc.arg(jpeg), sqlc.arg(caption)
FROM profile p CROSS JOIN generate_series(1, 5) AS available(slot)
WHERE p.user_id = sqlc.arg(owner_id) AND p.scenario = 'room_offer'
  AND NOT EXISTS (SELECT 1 FROM room_photo f WHERE f.owner_id = p.user_id AND f.slot = available.slot)
ORDER BY available.slot
LIMIT 1
ON CONFLICT (owner_id, slot) DO NOTHING
RETURNING *;

-- name: DeleteOwnedRoomPhoto :exec
DELETE FROM room_photo WHERE id = sqlc.arg(id) AND owner_id = sqlc.arg(owner_id);

-- name: ReportVisibleRoomPhoto :execrows
INSERT INTO room_photo_report (photo_id, reporter_id, reason)
SELECT f.id, reporter.user_id, sqlc.arg(reason)
FROM room_photo f JOIN profile p ON p.user_id = f.owner_id
JOIN profile reporter ON reporter.user_id = sqlc.arg(reporter_id)
WHERE f.id = sqlc.arg(photo_id) AND f.owner_id <> reporter.user_id
  AND NOT f.hidden AND p.scenario = 'room_offer' AND p.search_status = 'searching'
ON CONFLICT (photo_id, reporter_id) DO UPDATE SET reason = EXCLUDED.reason;

-- name: ListRoomPhotoReports :many
SELECT sqlc.embed(f), reports.reasons
FROM room_photo f
JOIN (
    SELECT photo_id, array_agg(DISTINCT reason)::text[] AS reasons, min(created_at) AS first_report
    FROM room_photo_report WHERE reviewed_at IS NULL
    GROUP BY photo_id ORDER BY first_report, photo_id LIMIT 20
) reports ON reports.photo_id = f.id
ORDER BY reports.first_report, f.id;

-- name: ModerateRoomPhoto :exec
WITH moderated AS (
    UPDATE room_photo SET hidden = hidden OR sqlc.arg(hide)::boolean
    WHERE id = sqlc.arg(photo_id)
    RETURNING id
)
UPDATE room_photo_report SET reviewed_at = now()
WHERE photo_id IN (SELECT id FROM moderated) AND reviewed_at IS NULL;
