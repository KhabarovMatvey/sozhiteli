package api

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/problem"
	"sozhiteli.internal/profile/internal/profilerules"
	"sozhiteli.internal/profile/internal/store"
)

func roomPhoto(row store.RoomPhoto) RoomPhoto {
	return RoomPhoto{
		Id: row.ID, JpegBase64: base64.StdEncoding.EncodeToString(row.Jpeg), Caption: row.Caption, Hidden: row.Hidden,
	}
}

func roomPhotoGallery(rows []store.RoomPhoto) RoomPhotoGallery {
	gallery := RoomPhotoGallery{Items: make([]RoomPhoto, 0, len(rows))}
	for _, row := range rows {
		gallery.Items = append(gallery.Items, roomPhoto(row))
	}
	return gallery
}

func (s *Server) ListMyRoomPhotos(ctx context.Context, _ ListMyRoomPhotosRequestObject) (ListMyRoomPhotosResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.queries.ListOwnRoomPhotos(ctx, userID)
	if err != nil {
		return nil, err
	}
	return ListMyRoomPhotos200JSONResponse(roomPhotoGallery(rows)), nil
}

func (s *Server) AddRoomPhoto(ctx context.Context, request AddRoomPhotoRequestObject) (AddRoomPhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	caption := ""
	if request.Body.Caption != nil {
		caption = strings.TrimSpace(*request.Body.Caption)
	}
	if utf8.RuneCountInString(caption) > 80 || strings.ContainsRune(caption, 0) || profilerules.ContainsContact(caption) {
		return nil, problem.Validation(problem.FieldError{
			Field: "caption", Code: "invalid_caption", Message: "caption must be at most 80 characters without contact details",
		})
	}
	photo, err := normalizePhoto(request.Body.JpegBase64, 640)
	if err != nil {
		return nil, err
	}
	row, err := s.queries.AddRoomPhoto(ctx, store.AddRoomPhotoParams{OwnerID: userID, Jpeg: photo, Caption: caption})
	if errors.Is(err, pgx.ErrNoRows) || isForeignKeyViolation(err) {
		return nil, problem.Conflict("room_photo_unavailable", "a room offer with a free photo slot is required")
	}
	if err != nil {
		return nil, err
	}
	return AddRoomPhoto201JSONResponse(roomPhoto(row)), nil
}

func (s *Server) DeleteMyRoomPhoto(ctx context.Context, request DeleteMyRoomPhotoRequestObject) (DeleteMyRoomPhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.queries.DeleteOwnedRoomPhoto(ctx, store.DeleteOwnedRoomPhotoParams{ID: request.PhotoId, OwnerID: userID}); err != nil {
		return nil, err
	}
	return DeleteMyRoomPhoto204Response{}, nil
}

func (s *Server) ListRoomPhotos(ctx context.Context, request ListRoomPhotosRequestObject) (ListRoomPhotosResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.queries.ListVisibleRoomPhotos(ctx, store.ListVisibleRoomPhotosParams{OwnerID: request.UserId, ViewerID: userID})
	if err != nil {
		return nil, err
	}
	return ListRoomPhotos200JSONResponse(roomPhotoGallery(rows)), nil
}

func (s *Server) ReportRoomPhoto(ctx context.Context, request ReportRoomPhotoRequestObject) (ReportRoomPhotoResponseObject, error) {
	userID, err := auth.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	count, err := s.queries.ReportVisibleRoomPhoto(ctx, store.ReportVisibleRoomPhotoParams{
		PhotoID: request.PhotoId, ReporterID: userID, Reason: string(request.Body.Reason),
	})
	if err != nil {
		return nil, err
	}
	if count == 0 {
		return nil, problem.NotFound("room_photo_not_found", "photo is unavailable")
	}
	return ReportRoomPhoto204Response{}, nil
}

func (s *Server) ListRoomPhotoReports(ctx context.Context, _ ListRoomPhotoReportsRequestObject) (ListRoomPhotoReportsResponseObject, error) {
	if err := requireAdmin(ctx); err != nil {
		return nil, err
	}
	rows, err := s.queries.ListRoomPhotoReports(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]RoomPhotoReport, 0, len(rows))
	for _, row := range rows {
		items = append(items, RoomPhotoReport{Photo: roomPhoto(row.RoomPhoto), OwnerId: row.RoomPhoto.OwnerID, Reasons: row.Reasons})
	}
	return ListRoomPhotoReports200JSONResponse{Items: items}, nil
}

func (s *Server) ModerateRoomPhoto(ctx context.Context, request ModerateRoomPhotoRequestObject) (ModerateRoomPhotoResponseObject, error) {
	if err := requireAdmin(ctx); err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, problem.InvalidRequest("request body is required")
	}
	if err := s.queries.ModerateRoomPhoto(ctx, store.ModerateRoomPhotoParams{PhotoID: request.PhotoId, Hide: request.Body.Hide}); err != nil {
		return nil, err
	}
	return ModerateRoomPhoto204Response{}, nil
}
