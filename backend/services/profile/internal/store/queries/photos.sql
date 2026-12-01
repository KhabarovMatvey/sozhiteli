-- name: GetProfilePhoto :one
SELECT jpeg FROM profile_photo WHERE user_id = sqlc.arg(user_id);

-- name: PutProfilePhoto :exec
INSERT INTO profile_photo (user_id, jpeg)
VALUES (sqlc.arg(user_id), sqlc.arg(jpeg))
ON CONFLICT (user_id) DO UPDATE SET jpeg = EXCLUDED.jpeg;

-- name: DeleteProfilePhoto :exec
DELETE FROM profile_photo WHERE user_id = sqlc.arg(user_id);

-- name: LookupProfilePhotos :many
SELECT photo.user_id, photo.jpeg
FROM profile_photo photo
JOIN profile candidate ON candidate.user_id = photo.user_id
WHERE photo.user_id = ANY(sqlc.arg(user_ids)::uuid[])
  AND candidate.search_status = 'searching'
  AND EXISTS (SELECT 1 FROM profile viewer WHERE viewer.user_id = sqlc.arg(viewer_id));
