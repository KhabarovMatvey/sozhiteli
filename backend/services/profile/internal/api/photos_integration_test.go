//go:build integration

package api_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"sozhiteli.internal/platform/openapi/openapitest"
	"sozhiteli.internal/profile/internal/api"
)

func TestProfilePhotoLifecycle(t *testing.T) {
	f := newDBFixture(t)
	const photoPath = "/v1/me/profile/photo"
	viewerID := uuid.NewString()
	viewer := f.tokenFor(t, viewerID)
	profile := validProfile()

	call := func(method, path, token, body string, expected int) []byte {
		t.Helper()
		req, rec := f.do(method, path, token, body)
		if rec.Code != expected {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, expected, rec.Body.String())
		}
		openapitest.AssertResponse(t, f.spec, req, rec)
		if (path == photoPath || path == "/v1/profile-photos/lookup") && rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s must not be cached", method, path)
		}
		return rec.Body.Bytes()
	}
	decodePhoto := func(body []byte) string {
		t.Helper()
		var result api.ProfilePhoto
		if err := json.Unmarshal(body, &result); err != nil || result.JpegBase64 == "" {
			t.Fatalf("expected photo response: %v", err)
		}
		return result.JpegBase64
	}
	lookup := func(token string) []api.CandidatePhoto {
		t.Helper()
		body := call(http.MethodPost, "/v1/profile-photos/lookup", token,
			encode(t, map[string]any{"user_ids": []string{userID, uuid.NewString()}}), http.StatusOK)
		var result struct {
			Items []api.CandidatePhoto `json:"items"`
		}
		if err := json.Unmarshal(body, &result); err != nil {
			t.Fatal(err)
		}
		return result.Items
	}

	upload := func(jpegBytes []byte) string {
		return encode(t, map[string]any{"jpeg_base64": base64.StdEncoding.EncodeToString(jpegBytes)})
	}
	first := upload(testJPEG(t, color.RGBA{R: 200, A: 255}, 64))
	call(http.MethodPut, photoPath, f.token, first, http.StatusNotFound)
	call(http.MethodPut, "/v1/me/profile", f.token, encode(t, profile), http.StatusOK)
	old := decodePhoto(call(http.MethodPut, photoPath, f.token, first, http.StatusOK))
	call(http.MethodGet, photoPath, viewer, "", http.StatusNotFound)
	if len(lookup(viewer)) != 0 {
		t.Fatal("a viewer without a profile received another user's photo")
	}
	call(http.MethodPut, "/v1/me/profile", viewer, encode(t, validProfile()), http.StatusOK)
	if items := lookup(viewer); len(items) != 1 || items[0].UserId.String() != userID || items[0].JpegBase64 != old {
		t.Fatal("searching profile photo is missing from lookup")
	}

	call(http.MethodPut, photoPath, f.token, upload([]byte("plain text")), http.StatusUnprocessableEntity)
	call(http.MethodPut, photoPath, f.token, upload(testJPEG(t, color.Black, 385)), http.StatusUnprocessableEntity)
	call(http.MethodPut, photoPath, f.token,
		encode(t, map[string]any{"jpeg_base64": strings.Repeat("A", 61_441)}), http.StatusBadRequest)
	if got := decodePhoto(call(http.MethodGet, photoPath, f.token, "", http.StatusOK)); got != old {
		t.Fatal("invalid upload changed the stored photo")
	}

	const marker = "private metadata in original image"
	source := testJPEG(t, color.RGBA{B: 220, A: 255}, 64)
	comment := append([]byte{0xff, 0xd8, 0xff, 0xfe, 0, byte(len(marker) + 2)}, marker...)
	newPhoto := decodePhoto(call(http.MethodPut, photoPath, f.token, upload(append(comment, source[2:]...)), http.StatusOK))
	normalized, err := base64.StdEncoding.DecodeString(newPhoto)
	if err != nil || bytes.Contains(normalized, []byte(marker)) || newPhoto == old {
		t.Fatal("replacement failed or preserved original metadata")
	}

	profile["search_status"] = "paused"
	call(http.MethodPut, "/v1/me/profile", f.token, encode(t, profile), http.StatusOK)
	if len(lookup(viewer)) != 0 {
		t.Fatal("paused profile photo is still visible to other users")
	}
	if got := decodePhoto(call(http.MethodGet, photoPath, f.token, "", http.StatusOK)); got != newPhoto {
		t.Fatal("editing the questionnaire changed the stored photo")
	}
	call(http.MethodDelete, photoPath, viewer, "", http.StatusNoContent)
	call(http.MethodGet, photoPath, f.token, "", http.StatusOK)
	call(http.MethodDelete, photoPath, f.token, "", http.StatusNoContent)
	call(http.MethodDelete, photoPath, f.token, "", http.StatusNoContent)
	call(http.MethodGet, photoPath, f.token, "", http.StatusNotFound)
}

func testJPEG(t *testing.T, fill color.Color, size int) []byte {
	t.Helper()
	picture := image.NewRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			picture.Set(x, y, fill)
		}
	}
	var data bytes.Buffer
	if err := jpeg.Encode(&data, picture, nil); err != nil {
		t.Fatal(err)
	}
	return data.Bytes()
}

func TestRoomPhotoGalleryAndModeration(t *testing.T) {
	f := newDBFixture(t)
	visitorID := uuid.NewString()
	createOwnProfile(t, f, visitorID, "Жилец")
	visitor := f.tokenFor(t, visitorID)
	const mine = "/v1/me/room-photos"
	visible := "/v1/room-photos/" + userID
	image := encode(t, map[string]any{"caption": "Кухня", "jpeg_base64": base64.StdEncoding.EncodeToString(testJPEG(t, color.White, 64))})
	call := func(method, path, token, body string, status int) []byte {
		t.Helper()
		req, rec := f.do(method, path, token, body)
		if rec.Code != status {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, status, rec.Body.String())
		}
		openapitest.AssertResponse(t, f.spec, req, rec)
		return rec.Body.Bytes()
	}
	call(http.MethodPost, mine, f.token, image, http.StatusConflict)
	profile := validProfile()
	profile["scenario"], profile["budget_max_rub"] = "room_offer", profile["budget_min_rub"]
	profile["utilities_rub"], profile["deposit_rub"] = 900, 5000
	call(http.MethodPut, "/v1/me/profile", f.token, encode(t, profile), http.StatusOK)
	var photo api.RoomPhoto
	if err := json.Unmarshal(call(http.MethodPost, mine, f.token, image, http.StatusCreated), &photo); err != nil {
		t.Fatal(err)
	}
	for range 4 {
		call(http.MethodPost, mine, f.token, image, http.StatusCreated)
	}
	call(http.MethodPost, mine, f.token, image, http.StatusConflict)
	list := func(path, token string) []api.RoomPhoto {
		t.Helper()
		var result api.RoomPhotoGallery
		if err := json.Unmarshal(call(http.MethodGet, path, token, "", http.StatusOK), &result); err != nil {
			t.Fatal(err)
		}
		return result.Items
	}
	if len(list(visible, visitor)) != 5 {
		t.Fatal("gallery does not show all five photos")
	}
	report := "/v1/room-photos/" + photo.Id.String() + "/reports"
	call(http.MethodPost, report, visitor, `{"reason":"inappropriate"}`, http.StatusNoContent)
	admin := "/v1/admin/room-photo-reports"
	call(http.MethodGet, admin, visitor, "", http.StatusForbidden)
	call(http.MethodGet, admin, adminToken(f.fixture), "", http.StatusOK)
	call(http.MethodPut, admin+"/"+photo.Id.String(), adminToken(f.fixture), `{"hide":true}`, http.StatusNoContent)
	if len(list(visible, visitor)) != 4 || !list(mine, f.token)[0].Hidden {
		t.Fatal("moderated photo was not hidden from the gallery")
	}
	call(http.MethodDelete, mine+"/"+photo.Id.String(), visitor, "", http.StatusNoContent)
	if len(list(mine, f.token)) != 5 {
		t.Fatal("another user deleted an owner's photo")
	}
	call(http.MethodDelete, mine+"/"+photo.Id.String(), f.token, "", http.StatusNoContent)
	call(http.MethodPost, mine, f.token, image, http.StatusCreated)
}
