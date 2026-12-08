//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"sozhiteli.internal/interaction/internal/api"
	"sozhiteli.internal/interaction/internal/store"
	"sozhiteli.internal/platform/openapi/openapitest"
)

func TestNotificationsFollowContactAndAgreementChanges(t *testing.T) {
	f := newDBFixture(t, 20)
	sender := f.withContact(t, "alice_a")
	receiver := f.withContact(t, "boris_b")
	other := f.withContact(t, "carol_c")

	created := f.send(t, sender, receiver)
	expect(t, created, http.StatusCreated, "")
	request := decode[api.ContactRequest](t, created)
	inbox := notificationPage(t, f, receiver, "")
	if inbox.UnreadCount != 1 || len(inbox.Items) != 1 {
		t.Fatalf("receiver inbox = %+v", inbox)
	}
	event := inbox.Items[0]
	if event.Kind != api.NotifyRequestReceived || event.Direction != api.Incoming ||
		event.CounterpartId.String() != sender.id || event.RequestId != request.Id || event.Read {
		t.Fatalf("request notification = %+v", event)
	}
	mark := "/v1/notifications/" + event.Id.String() + "/read"
	_, rec := f.doAs(other.token, http.MethodPut, mark, "")
	expect(t, rec, http.StatusNoContent, "")
	if got := notificationPage(t, f, receiver, "").UnreadCount; got != 1 {
		t.Fatalf("another person marked the notification: unread = %d", got)
	}
	_, rec = f.doAs(receiver.token, http.MethodPut, mark, "")
	expect(t, rec, http.StatusNoContent, "")
	inbox = notificationPage(t, f, receiver, "")
	if inbox.UnreadCount != 0 || len(inbox.Items) != 0 {
		t.Fatalf("read notification = %+v", inbox)
	}

	expect(t, f.answer(t, receiver, request.Id.String(), "accept"), http.StatusOK, "")
	agreement := "/v1/contact-requests/" + request.Id.String() + "/agreement"
	for range 2 {
		_, rec = f.doAs(receiver.token, http.MethodPut, agreement, `{"items":{"cleaning":"По очереди"}}`)
		expect(t, rec, http.StatusOK, "")
	}
	declined := f.send(t, sender, other)
	expect(t, declined, http.StatusCreated, "")
	declinedRequest := decode[api.ContactRequest](t, declined)
	expect(t, f.answer(t, other, declinedRequest.Id.String(), "decline"), http.StatusOK, "")

	inbox = notificationPage(t, f, sender, "?limit=2")
	if inbox.UnreadCount != 3 || len(inbox.Items) != 2 || inbox.NextCursor == nil ||
		inbox.Items[0].Kind != api.NotifyRequestDeclined || inbox.Items[1].Kind != api.NotifyAgreementUpdated {
		t.Fatalf("sender inbox = %+v", inbox)
	}
	inbox = notificationPage(t, f, sender, "?before="+inbox.NextCursor.String())
	if len(inbox.Items) != 1 || inbox.Items[0].Kind != api.NotifyRequestAccepted || inbox.Items[0].Direction != api.Outgoing {
		t.Fatalf("older notifications = %+v", inbox)
	}
}

func TestChatAccessHistoryAndRetriedMessage(t *testing.T) {
	f := newDBFixture(t, 20)
	sender := f.withContact(t, "alice_a")
	receiver := f.withContact(t, "boris_b")
	stranger := f.person(t)
	created := f.send(t, sender, receiver)
	expect(t, created, http.StatusCreated, "")
	requestID := decode[api.ContactRequest](t, created).Id.String()
	path := "/v1/contact-requests/" + requestID + "/messages"
	call := func(who person, method, query, body string, status int, code string) *httptest.ResponseRecorder {
		t.Helper()
		req, rec := f.doAs(who.token, method, path+query, body)
		expect(t, rec, status, code)
		openapitest.AssertResponse(t, f.spec, req, rec)
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("chat response must not be cached")
		}
		return rec
	}
	message := func(id, text string) string {
		return fmt.Sprintf(`{"client_id":%q,"text":%q}`, id, text)
	}

	clientID := uuid.NewString()
	body := message(clientID, "Привет!")
	call(sender, http.MethodGet, "", "", http.StatusConflict, "not_accepted")
	call(sender, http.MethodPost, "", body, http.StatusConflict, "not_accepted")
	expect(t, f.answer(t, receiver, requestID, "accept"), http.StatusOK, "")
	call(stranger, http.MethodGet, "", "", http.StatusNotFound, "contact_request_not_found")
	call(stranger, http.MethodPost, "", body, http.StatusNotFound, "contact_request_not_found")
	call(sender, http.MethodPost, "", message(clientID, "   "), http.StatusUnprocessableEntity, "validation_failed")

	first := decode[api.ChatMessage](t, call(sender, http.MethodPost, "", body, http.StatusOK, ""))
	retry := decode[api.ChatMessage](t, call(sender, http.MethodPost, "", body, http.StatusOK, ""))
	if !first.SentByMe || first.Id != retry.Id {
		t.Fatalf("message was not idempotent: %+v, %+v", first, retry)
	}
	call(sender, http.MethodPost, "", message(clientID, "Изменённый текст"), http.StatusConflict, "message_exists")
	second := decode[api.ChatMessage](t, call(receiver, http.MethodPost, "", message(uuid.NewString(), "Привет и тебе!"), http.StatusOK, ""))

	newest := decode[api.ChatPage](t, call(receiver, http.MethodGet, "?limit=1", "", http.StatusOK, ""))
	if newest.CounterpartId.String() != sender.id || len(newest.Items) != 1 || newest.Items[0].Id != second.Id ||
		!newest.Items[0].SentByMe || newest.NextCursor == nil {
		t.Fatalf("latest page = %+v", newest)
	}
	history := decode[api.ChatPage](t, call(receiver, http.MethodGet, "?before="+newest.NextCursor.String(), "", http.StatusOK, ""))
	if len(history.Items) != 1 || history.Items[0].Id != first.Id || history.Items[0].SentByMe {
		t.Fatalf("older page = %+v", history)
	}
	updates := decode[api.ChatPage](t, call(sender, http.MethodGet, "?after="+first.Id.String(), "", http.StatusOK, ""))
	if len(updates.Items) != 1 || updates.Items[0].Id != second.Id || updates.Items[0].SentByMe {
		t.Fatalf("incremental page = %+v", updates)
	}
	inbox := notificationPage(t, f, receiver, "")
	if len(inbox.Items) != 2 || inbox.Items[0].Kind != api.NotifyChatMessage {
		t.Fatalf("message retry created extra notifications: %+v", inbox)
	}

	_, rec := f.doAs(receiver.token, http.MethodPut, "/v1/blocks/"+sender.id, "")
	expect(t, rec, http.StatusNoContent, "")
	for _, who := range []person{sender, receiver} {
		call(who, http.MethodGet, "", "", http.StatusConflict, "blocked")
		call(who, http.MethodPost, "", body, http.StatusConflict, "blocked")
		inbox := notificationPage(t, f, who, "")
		if inbox.UnreadCount != 0 || len(inbox.Items) != 0 {
			t.Fatalf("blocked pair still has visible notifications: %+v", inbox)
		}
	}
}

func notificationPage(t *testing.T, f dbFixture, who person, query string) api.NotificationPage {
	t.Helper()
	req, rec := f.doAs(who.token, http.MethodGet, "/v1/notifications"+query, "")
	expect(t, rec, http.StatusOK, "")
	openapitest.AssertResponse(t, f.spec, req, rec)
	return decode[api.NotificationPage](t, rec)
}

func TestCancelRequestHidesItAndItsQueuedPush(t *testing.T) {
	f := newDBFixture(t, 20)
	sender := f.withContact(t, "cancel_sender")
	recipient := f.withContact(t, "cancel_recipient")
	installation := "/v1/push/subscriptions/" + uuid.NewString()
	_, subscribed := f.doAs(recipient.token, http.MethodPut, installation,
		`{"provider":"expo","destination":"ExpoPushToken[fake_integration_destination]"}`)
	expect(t, subscribed, http.StatusNoContent, "")
	created := f.send(t, sender, recipient)
	expect(t, created, http.StatusCreated, "")
	id := decode[api.ContactRequest](t, created).Id.String()
	path := "/v1/contact-requests/" + id + "/cancel"
	_, wrongActor := f.doAs(recipient.token, http.MethodPost, path, "")
	expect(t, wrongActor, http.StatusNotFound, "contact_request_not_found")
	for range 2 {
		req, cancelled := f.doAs(sender.token, http.MethodPost, path, "")
		expect(t, cancelled, http.StatusOK, "")
		openapitest.AssertResponse(t, f.spec, req, cancelled)
		if decode[api.ContactRequest](t, cancelled).Status != api.Cancelled {
			t.Fatal("cancel did not persist")
		}
	}
	_, incoming := f.doAs(recipient.token, http.MethodGet, "/v1/contact-requests?direction=incoming", "")
	expect(t, incoming, http.StatusOK, "")
	if len(decode[api.ContactRequestPage](t, incoming).Items) != 0 || len(notificationPage(t, f, recipient, "").Items) != 0 {
		t.Fatal("cancelled request still appears to its recipient")
	}
	jobs, err := store.New(f.pool).ClaimPushDeliveries(t.Context())
	if err != nil || len(jobs) != 0 {
		t.Fatalf("cancelled request still had a push to dispatch: %d jobs, %v", len(jobs), err)
	}
	expect(t, f.answer(t, recipient, id, "accept"), http.StatusConflict, "already_responded")
	expect(t, f.send(t, sender, recipient), http.StatusCreated, "")
	jobs, err = store.New(f.pool).ClaimPushDeliveries(t.Context())
	if err != nil || len(jobs) != 1 || jobs[0].Kind != "request_received" {
		t.Fatalf("new request had no delivery: %d jobs, %v", len(jobs), err)
	}
}

func TestChatInboxReadDoesNotMarkFutureMessages(t *testing.T) {
	f := newDBFixture(t, 20)
	sender := f.withContact(t, "inbox_sender")
	recipient := f.withContact(t, "inbox_recipient")
	created := f.send(t, sender, recipient)
	expect(t, created, http.StatusCreated, "")
	id := decode[api.ContactRequest](t, created).Id.String()
	expect(t, f.answer(t, recipient, id, "accept"), http.StatusOK, "")
	messagePath := "/v1/contact-requests/" + id + "/messages"
	send := func(text string) {
		_, response := f.doAs(sender.token, http.MethodPost, messagePath, fmt.Sprintf(`{"client_id":%q,"text":%q}`, uuid.NewString(), text))
		expect(t, response, http.StatusOK, "")
	}
	send("Первое")
	_, initial := f.doAs(recipient.token, http.MethodGet, messagePath, "")
	expect(t, initial, http.StatusOK, "")
	marker := decode[api.ChatPage](t, initial).ReadThrough
	if marker == nil {
		t.Fatal("latest message did not return a read marker")
	}
	send("Новое")
	req, read := f.doAs(recipient.token, http.MethodPut, "/v1/chats/"+id+"/read", fmt.Sprintf(`{"through":%q}`, marker.String()))
	expect(t, read, http.StatusNoContent, "")
	openapitest.AssertResponse(t, f.spec, req, read)
	req, listed := f.doAs(recipient.token, http.MethodGet, "/v1/chats", "")
	expect(t, listed, http.StatusOK, "")
	openapitest.AssertResponse(t, f.spec, req, listed)
	items := decode[api.ChatInbox](t, listed).Items
	if len(items) != 1 || items[0].UnreadCount != 1 || items[0].LastMessage == nil || items[0].LastMessage.Text != "Новое" {
		t.Fatalf("chat list after marking an earlier message: %+v", items)
	}
	inbox := notificationPage(t, f, recipient, "")
	if inbox.UnreadCount != 2 || len(inbox.Items) != 2 || inbox.Items[0].Id == *marker ||
		inbox.Items[0].Kind != api.NotifyChatMessage || inbox.Items[1].Kind != api.NotifyRequestReceived {
		t.Fatalf("inbox after reading an earlier message: %+v", inbox)
	}
}
