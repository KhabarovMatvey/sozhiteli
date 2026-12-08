//go:build integration

package api_test

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"

	"sozhiteli.internal/interaction/internal/api"
	"sozhiteli.internal/platform/auth"
	"sozhiteli.internal/platform/openapi/openapitest"
)

func TestCloseSearchRejectsNewRequestsAndNotifiesWaitingSenders(t *testing.T) {
	f := newDBFixture(t, 20)
	owner, partner, waiting, newcomer := f.person(t), f.person(t), f.person(t), f.person(t)
	var closed atomic.Bool
	profiles := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPatch && r.URL.Path == "/v1/me/profile/search-status":
			body, _ := io.ReadAll(r.Body)
			if r.Header.Get("Authorization") != "Bearer "+owner.token || string(body) != `{"search_status":"found"}` {
				t.Error("profile update did not use the owner's identity and found status")
			}
			closed.Store(true)
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodGet && r.URL.Path == "/internal/user/v1/contact-availability/"+owner.id:
			if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
				t.Error("missing caller authorization for profile check")
			}
			if closed.Load() {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Errorf("unexpected profile call: %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	defer profiles.Close()
	var err error
	f.handler, err = api.NewHandler(slog.New(slog.NewTextHandler(io.Discard, nil)),
		auth.NewVerifier(f.issuer.Config(audience)), api.NewServer(f.pool, 20).WithProfileAPI(profiles.URL))
	if err != nil {
		t.Fatal(err)
	}

	created := f.send(t, partner, owner)
	expect(t, created, http.StatusCreated, "")
	request := decode[api.ContactRequest](t, created)
	expect(t, f.answer(t, owner, request.Id.String(), "accept"), http.StatusOK, "")
	pending := f.send(t, waiting, owner)
	expect(t, pending, http.StatusCreated, "")
	waitingRequestID := decode[api.ContactRequest](t, pending).Id

	path := "/v1/chats/" + request.Id.String() + "/outcome"
	_, rec := f.doAs(owner.token, http.MethodPut, path, `{"decision":"agreed"}`)
	expect(t, rec, http.StatusOK, "")
	if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusPending || result.Outcome != api.ChatOutcomeOpen {
		t.Fatalf("one participant confirmed: %+v", result)
	}
	for _, body := range []string{`{"close_search":true}`, `{"outcome":"agreed","close_search":true}`} {
		_, rec = f.doAs(owner.token, http.MethodPut, path, body)
		expect(t, rec, http.StatusConflict, "agreement_not_confirmed")
	}
	if closed.Load() {
		t.Fatal("search was closed without mutual confirmation")
	}
	_, rec = f.doAs(partner.token, http.MethodPut, path, `{"decision":"agreed"}`)
	expect(t, rec, http.StatusOK, "")
	if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusAgreed {
		t.Fatalf("both participants confirmed: %+v", result)
	}
	for range 2 {
		req, rec := f.doAs(owner.token, http.MethodPut, path, `{"close_search":true}`)
		expect(t, rec, http.StatusOK, "")
		openapitest.AssertResponse(t, f.spec, req, rec)
	}
	expect(t, f.send(t, newcomer, owner), http.StatusConflict, "candidate_not_searching")
	if items := f.list(t, waiting, "direction=outgoing").Items; len(items) != 1 || items[0].Status != api.Declined {
		t.Fatalf("waiting requests: %+v", items)
	}
	if items := notificationPage(t, f, waiting, "").Items; len(items) != 1 || items[0].Kind != api.NotifyRequestDeclined {
		t.Fatalf("waiter's notification: %+v", items)
	}
	for _, item := range notificationPage(t, f, owner, "").Items {
		if item.RequestId == waitingRequestID {
			t.Fatal("notification for the finished incoming request is still unread")
		}
	}
	_, rec = f.doAs(partner.token, http.MethodGet, "/v1/contact-requests/"+request.Id.String()+"/messages", "")
	expect(t, rec, http.StatusOK, "")
}

func TestArchiveIsPersonalAndKeepsChatHistory(t *testing.T) {
	f := newDBFixture(t, 20)
	sender, recipient, outsider := f.person(t), f.person(t), f.person(t)
	created := f.send(t, sender, recipient)
	expect(t, created, http.StatusCreated, "")
	request := decode[api.ContactRequest](t, created)
	id := request.Id.String()
	path := "/v1/chats/" + id + "/outcome"
	_, rec := f.doAs(sender.token, http.MethodPut, path, `{"outcome":"ended"}`)
	expect(t, rec, http.StatusConflict, "not_accepted")
	expect(t, f.answer(t, recipient, id, "accept"), http.StatusOK, "")
	msgPath := "/v1/contact-requests/" + id + "/messages"
	_, rec = f.doAs(sender.token, http.MethodPost, msgPath, fmt.Sprintf(`{"client_id":%q,"text":"Договоримся о встрече"}`, uuid.NewString()))
	expect(t, rec, http.StatusOK, "")
	_, rec = f.doAs(outsider.token, http.MethodPut, path, `{"outcome":"ended"}`)
	expect(t, rec, http.StatusNotFound, "contact_request_not_found")
	_, rec = f.doAs(sender.token, http.MethodPut, path, `{"decision":"agreed"}`)
	expect(t, rec, http.StatusOK, "")
	_, rec = f.doAs(recipient.token, http.MethodPut, path, `{"decision":"ended"}`)
	expect(t, rec, http.StatusOK, "")
	for _, who := range []person{sender, recipient} {
		_, rec = f.doAs(who.token, http.MethodGet, path, "")
		expect(t, rec, http.StatusOK, "")
		if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusEnded || result.Archived {
			t.Fatalf("one rejection must end the outcome and leave both archives unchanged: %+v", result)
		}
	}
	_, rec = f.doAs(sender.token, http.MethodPut, path, `{"close_search":true}`)
	expect(t, rec, http.StatusConflict, "agreement_not_confirmed")
	_, rec = f.doAs(sender.token, http.MethodPut, path, `{"decision":"agreed"}`)
	expect(t, rec, http.StatusConflict, "counterpart_declined")
	_, rec = f.doAs(sender.token, http.MethodPut, path, `{"archived":true}`)
	expect(t, rec, http.StatusOK, "")

	for _, tc := range []struct {
		who   person
		query string
		count int
	}{
		{sender, "", 0},
		{sender, "?archived=true", 1},
		{recipient, "", 1},
		{recipient, "?archived=true", 0},
	} {
		_, rec := f.doAs(tc.who.token, http.MethodGet, "/v1/chats"+tc.query, "")
		expect(t, rec, http.StatusOK, "")
		if inbox := decode[api.ChatInbox](t, rec); len(inbox.Items) != tc.count {
			t.Fatalf("chat list %q has %d chats, want %d", tc.query, len(inbox.Items), tc.count)
		}
	}
	_, rec = f.doAs(sender.token, http.MethodGet, msgPath, "")
	expect(t, rec, http.StatusOK, "")
	if !strings.Contains(rec.Body.String(), "Договоримся о встрече") {
		t.Fatal("archived chat lost its message")
	}
	_, rec = f.doAs(sender.token, http.MethodPut, path, `{"archived":false}`)
	expect(t, rec, http.StatusOK, "")
	if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusEnded || result.Archived {
		t.Fatalf("restoring from archive changed the shared outcome: %+v", result)
	}
	_, rec = f.doAs(sender.token, http.MethodGet, "/v1/chats", "")
	if inbox := decode[api.ChatInbox](t, rec); len(inbox.Items) != 1 {
		t.Fatal("restored chat is missing from active inbox")
	}
}

func TestConcurrentConfirmationsAndLegacyArchive(t *testing.T) {
	f := newDBFixture(t, 20)
	sender, recipient := f.person(t), f.person(t)
	created := f.send(t, sender, recipient)
	expect(t, created, http.StatusCreated, "")
	request := decode[api.ContactRequest](t, created)
	expect(t, f.answer(t, recipient, request.Id.String(), "accept"), http.StatusOK, "")
	path := "/v1/chats/" + request.Id.String() + "/outcome"

	replies := make(chan *httptest.ResponseRecorder, 2)
	for _, who := range []person{sender, recipient} {
		go func() {
			_, rec := f.doAs(who.token, http.MethodPut, path, `{"outcome":"agreed"}`)
			replies <- rec
		}()
	}
	counts := make(map[api.ChatOutcomeStatus]int)
	for range 2 {
		rec := <-replies
		expect(t, rec, http.StatusOK, "")
		counts[decode[api.ChatOutcomeResult](t, rec).Status]++
	}
	if counts[api.ChatStatusPending] != 1 || counts[api.ChatStatusAgreed] != 1 {
		t.Fatalf("confirmations were not serialized: %+v", counts)
	}
	for _, who := range []person{sender, recipient} {
		_, rec := f.doAs(who.token, http.MethodGet, path, "")
		expect(t, rec, http.StatusOK, "")
		if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusAgreed {
			t.Fatalf("expected a shared agreement: %+v", result)
		}
	}

	_, rec := f.doAs(recipient.token, http.MethodPut, path, `{"outcome":"ended"}`)
	expect(t, rec, http.StatusOK, "")
	if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusEnded || !result.Archived {
		t.Fatalf("legacy decline must also archive for that participant: %+v", result)
	}
	_, rec = f.doAs(recipient.token, http.MethodPut, path, `{"outcome":"open"}`)
	expect(t, rec, http.StatusOK, "")
	if result := decode[api.ChatOutcomeResult](t, rec); result.Status != api.ChatStatusEnded || result.Archived {
		t.Fatalf("legacy restore must preserve the refusal: %+v", result)
	}
}
