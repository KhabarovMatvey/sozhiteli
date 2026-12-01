package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image/jpeg"

	"github.com/jackc/pgx/v5"

	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
	"sozhiteli.internal/profile/internal/store"
)

const (
	maxPhotoDimension = 384
	maxPhotoBytes     = 45 * 1024
)

func (s *Server) GetMyProfilePhoto(ctx context.Context, _ GetMyProfilePhotoRequestObject) (GetMyProfilePhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	photo, err := s.queries.GetProfilePhoto(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, problem.NotFound("photo_not_found", "profile photo has not been uploaded")
	}
	if err != nil {
		return nil, fmt.Errorf("load profile photo: %w", err)
	}
	return GetMyProfilePhoto200JSONResponse{JpegBase64: base64.StdEncoding.EncodeToString(photo)}, nil
}

func (s *Server) PutMyProfilePhoto(ctx context.Context, request PutMyProfilePhotoRequestObject) (PutMyProfilePhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	photo, err := normalizePhoto(request.Body.JpegBase64, maxPhotoDimension)
	if err != nil {
		return nil, err
	}
	err = s.queries.PutProfilePhoto(ctx, store.PutProfilePhotoParams{UserID: userID, Jpeg: photo})
	if isForeignKeyViolation(err) {
		return nil, problem.NotFound("profile_not_found", "profile has not been created yet")
	}
	if err != nil {
		return nil, fmt.Errorf("save profile photo: %w", err)
	}
	return PutMyProfilePhoto200JSONResponse{JpegBase64: base64.StdEncoding.EncodeToString(photo)}, nil
}

func (s *Server) DeleteMyProfilePhoto(ctx context.Context, _ DeleteMyProfilePhotoRequestObject) (DeleteMyProfilePhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.queries.DeleteProfilePhoto(ctx, userID); err != nil {
		return nil, fmt.Errorf("delete profile photo: %w", err)
	}
	return DeleteMyProfilePhoto204Response{}, nil
}

func (s *Server) LookupProfilePhotos(ctx context.Context, request LookupProfilePhotosRequestObject) (LookupProfilePhotosResponseObject, error) {
	viewerID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	rows, err := s.queries.LookupProfilePhotos(ctx, store.LookupProfilePhotosParams{
		ViewerID: viewerID, UserIds: request.Body.UserIds,
	})
	if err != nil {
		return nil, fmt.Errorf("look up profile photos: %w", err)
	}
	items := make([]CandidatePhoto, 0, len(rows))
	for _, row := range rows {
		items = append(items, CandidatePhoto{
			UserId: row.UserID, JpegBase64: base64.StdEncoding.EncodeToString(row.Jpeg),
		})
	}
	return LookupProfilePhotos200JSONResponse{Items: items}, nil
}

func normalizePhoto(encoded string, dimension int) ([]byte, error) {
	invalid := problem.Validation(problem.FieldError{
		Field: "jpeg_base64", Code: "invalid_photo", Message: "expected a valid, correctly sized JPEG up to 45 KiB",
	})
	if len(encoded) > base64.StdEncoding.EncodedLen(maxPhotoBytes) {
		return nil, invalid
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(raw) > maxPhotoBytes {
		return nil, invalid
	}
	info, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || info.Width > dimension || info.Height > dimension {
		return nil, invalid
	}
	picture, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, invalid
	}
	var normalized bytes.Buffer
	for _, quality := range []int{85, 65, 45, 25} {
		normalized.Reset()
		if err := jpeg.Encode(&normalized, picture, &jpeg.Options{Quality: quality}); err != nil {
			return nil, fmt.Errorf("encode profile photo: %w", err)
		}
		if normalized.Len() <= maxPhotoBytes {
			return normalized.Bytes(), nil
		}
	}
	return nil, invalid
}
