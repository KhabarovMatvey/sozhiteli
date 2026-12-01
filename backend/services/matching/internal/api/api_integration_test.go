//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"sozhiteli.internal/matching/internal/api"
	"sozhiteli.internal/matching/internal/store"
	"sozhiteli.internal/matching/migrations"
	"sozhiteli.internal/platform/migrate"
	"sozhiteli.internal/platform/openapi/openapitest"
	"sozhiteli.internal/platform/postgres/pgtest"
)

type dbFixture struct {
	fixture
	pool *pgxpool.Pool
	// next is the profile_updated_at of the next inserted candidate: each one
	// is newer than the previous, so feed order is predictable.
	next time.Time
}

func newDBFixture(t *testing.T) *dbFixture {
	t.Helper()
	ctx := context.Background()

	databaseURL := pgtest.NewDatabase(t)
	if _, err := migrate.Up(ctx, databaseURL, migrations.FS); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)

	return &dbFixture{
		fixture: newFixture(t, store.New(pool)),
		pool:    pool,
		next:    time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC),
	}
}

// candidate is a projection row; zero fields get the defaults of newCandidate.
type candidate struct {
	id             uuid.UUID
	name           string
	gender         string
	roommateGender string
	cityID         int16
	budgetMin      int32
	budgetMax      int32
	moveInFrom     time.Time
	moveInTo       time.Time
	status         string
	habits         map[string]string
	scenario       string
	acceptsRoom    bool
	required       []string
	districts      string
}

func newCandidate(name string) candidate {
	today := time.Now().UTC().Truncate(24 * time.Hour)
	return candidate{
		id:             uuid.New(),
		name:           name,
		gender:         "male",
		roommateGender: "any",
		cityID:         1,
		budgetMin:      10000,
		budgetMax:      15000,
		moveInFrom:     today.AddDate(0, 0, 10),
		moveInTo:       today.AddDate(0, 0, 40),
		status:         "searching",
		habits:         map[string]string{"smoking": "no", "guests": "with_notice", "sleep": "before_23"},
		scenario:       "pair",
		required:       []string{},
		districts:      "центр",
	}
}

func (f *dbFixture) insert(t *testing.T, c candidate) uuid.UUID {
	t.Helper()
	habits, err := json.Marshal(c.habits)
	if err != nil {
		t.Fatal(err)
	}
	f.next = f.next.Add(time.Minute)
	_, err = f.pool.Exec(context.Background(), `
INSERT INTO candidate (user_id, source_version, display_name, birth_year, gender, occupation, city_id,
                       districts, budget_min_rub, budget_max_rub, move_in_from, move_in_to,
                       roommate_gender, questionnaire_version, habits, search_status, profile_updated_at,
                       scenario, accepts_room, required_habits, utilities_rub, deposit_rub)
VALUES ($1, 1, $2, 2006, $3, 'студент', $4, $13, $5, $6, $7, $8, $9, 1, $10, $11, $12, $14, $15, $16,
        CASE WHEN $14 = 'room_offer' THEN 3000 END, CASE WHEN $14 = 'room_offer' THEN 12000 END)`,
		c.id, c.name, c.gender, c.cityID, c.budgetMin, c.budgetMax, c.moveInFrom, c.moveInTo,
		c.roommateGender, habits, c.status, f.next, c.districts, c.scenario, c.acceptsRoom, c.required)
	if err != nil {
		t.Fatalf("insert candidate %s: %v", c.name, err)
	}
	return c.id
}

// insertViewer adds the profile of the token owner.
func (f *dbFixture) insertViewer(t *testing.T, change func(*candidate)) {
	t.Helper()
	v := newCandidate("Зритель")
	v.id = uuid.MustParse(userID)
	if change != nil {
		change(&v)
	}
	f.insert(t, v)
}

func (f *dbFixture) views(t *testing.T) int {
	t.Helper()
	var n int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM candidate_view`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func decode[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
		t.Fatalf("decode: %v; body: %s", err, rec.Body.String())
	}
	return v
}

func names(cards []api.CandidateCard) []string {
	out := make([]string, 0, len(cards))
	for _, c := range cards {
		out = append(out, c.DisplayName)
	}
	return out
}

func TestImplementationStatusMatchesBehaviour(t *testing.T) {
	f := newDBFixture(t)
	openapitest.CheckImplementationStatus(t, f.spec, f.handler, f.token, nil)
}

func TestOperationsNeedTheViewersProfile(t *testing.T) {
	f := newDBFixture(t)

	for name, tc := range map[string][3]string{
		"feed":   {http.MethodGet, "/v1/candidates", ""},
		"card":   {http.MethodGet, "/v1/candidates/" + uuid.NewString(), ""},
		"lookup": {http.MethodPost, "/v1/candidates/lookup", `{"user_ids":["` + uuid.NewString() + `"]}`},
	} {
		t.Run(name, func(t *testing.T) {
			req, rec := f.do(tc[0], tc[1], tc[2])

			if rec.Code != http.StatusConflict || problemCode(t, rec) != "profile_not_ready" {
				t.Fatalf("status = %d body = %s, want 409 profile_not_ready", rec.Code, rec.Body.String())
			}
			if rec.Header().Get("Retry-After") == "" {
				t.Error("Retry-After is not set")
			}
			openapitest.AssertResponse(t, f.spec, req, rec)
		})
	}
}

func TestRecommendationOrderPreservesFiltersAndPaginates(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, func(viewer *candidate) {
		viewer.required = []string{"smoking"}
	})
	f.insert(t, newCandidate("Лучшее совпадение"))
	f.insert(t, newCandidate("Столько же совпадений, свежее"))
	partial := newCandidate("Часть ответов отсутствует")
	partial.habits = map[string]string{"smoking": "no"}
	f.insert(t, partial)
	different := newCandidate("Есть различия")
	different.habits = map[string]string{"smoking": "no", "guests": "often", "sleep": "after_23"}
	f.insert(t, different)
	excluded := newCandidate("Нарушает обязательное условие")
	excluded.habits["smoking"] = "yes"
	f.insert(t, excluded)
	outside := newCandidate("Другой район")
	outside.districts = "север"
	f.insert(t, outside)

	base := "/v1/candidates?district=" + url.QueryEscape("центр")
	firstPath := base + "&sort=recommended&limit=2"
	req, rec := f.do(http.MethodGet, firstPath, "")
	openapitest.AssertResponse(t, f.spec, req, rec)
	page := decode[api.CandidatePage](t, rec)
	if got := names(page.Items); !slices.Equal(got, []string{"Столько же совпадений, свежее", "Лучшее совпадение"}) || page.NextCursor == nil {
		t.Fatalf("first page = %v; cursor = %v", got, page.NextCursor)
	}
	cursor := "&cursor=" + url.QueryEscape(*page.NextCursor)
	_, rec = f.do(http.MethodGet, firstPath+cursor, "")
	page = decode[api.CandidatePage](t, rec)
	if got := names(page.Items); !slices.Equal(got, []string{"Часть ответов отсутствует", "Есть различия"}) || page.NextCursor != nil {
		t.Fatalf("second page = %v; cursor = %v", got, page.NextCursor)
	}
	_, rec = f.do(http.MethodGet, base+cursor, "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("recommendation cursor in recent feed: status = %d", rec.Code)
	}
	_, rec = f.do(http.MethodGet, base, "")
	page = decode[api.CandidatePage](t, rec)
	if got := names(page.Items); len(got) != 4 || got[0] != "Есть различия" {
		t.Fatalf("recent order = %v", got)
	}
}

func TestFeedAppliesEveryHardCondition(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	today := time.Now().UTC().Truncate(24 * time.Hour)

	f.insert(t, newCandidate("Подходит"))
	f.insert(t, func() candidate { c := newCandidate("Другой город"); c.cityID = 2; return c }())
	f.insert(t, func() candidate {
		c := newCandidate("Бюджет выше")
		c.budgetMin, c.budgetMax = 16000, 20000
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Бюджет ниже")
		c.budgetMin, c.budgetMax = 5000, 9000
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Позже")
		c.moveInFrom, c.moveInTo = today.AddDate(0, 2, 0), today.AddDate(0, 3, 0)
		return c
	}())
	f.insert(t, func() candidate { c := newCandidate("На паузе"); c.status = "paused"; return c }())
	f.insert(t, func() candidate { c := newCandidate("Сосед найден"); c.status = "found"; return c }())
	f.insert(t, func() candidate {
		c := newCandidate("Хочет соседку")
		c.gender, c.roommateGender = "female", "same"
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Девушка, всё равно")
		c.gender = "female"
		return c
	}())

	req, rec := f.do(http.MethodGet, "/v1/candidates", "")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
	page := decode[api.CandidatePage](t, rec)
	got := names(page.Items)
	if len(got) != 2 || got[0] != "Девушка, всё равно" || got[1] != "Подходит" {
		t.Errorf("feed = %v, want [Девушка, всё равно, Подходит] (newest first, viewer excluded)", got)
	}
	if page.NextCursor != nil {
		t.Errorf("next_cursor = %q, want null on the last page", *page.NextCursor)
	}
}

func TestFeedRespectsViewersSameGenderPreference(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, func(v *candidate) { v.roommateGender = "same" })
	f.insert(t, newCandidate("Парень"))
	f.insert(t, func() candidate { c := newCandidate("Девушка"); c.gender = "female"; return c }())

	_, rec := f.do(http.MethodGet, "/v1/candidates", "")

	if got := names(decode[api.CandidatePage](t, rec).Items); len(got) != 1 || got[0] != "Парень" {
		t.Errorf("feed = %v, want [Парень]", got)
	}
}

func TestFeedPagesWithoutGapsOrDuplicates(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	for _, name := range []string{"1", "2", "3", "4", "5"} {
		f.insert(t, newCandidate(name))
	}

	var seen []string
	cursor := ""
	for range 10 {
		url := "/v1/candidates?limit=2"
		if cursor != "" {
			url += "&cursor=" + cursor
		}
		req, rec := f.do(http.MethodGet, url, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
		}
		openapitest.AssertResponse(t, f.spec, req, rec)
		page := decode[api.CandidatePage](t, rec)
		seen = append(seen, names(page.Items)...)
		if page.NextCursor == nil {
			break
		}
		cursor = *page.NextCursor
	}

	if got := len(seen); got != 5 || seen[0] != "5" || seen[4] != "1" {
		t.Errorf("pages = %v, want 5 4 3 2 1", seen)
	}
}

func TestFeedRejectsForeignCursor(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)

	req, rec := f.do(http.MethodGet, "/v1/candidates?cursor=not-a-cursor", "")

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
}

func TestCardsCountMatchingAnswers(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil) // smoking=no, guests=with_notice, sleep=before_23
	c := newCandidate("Сосед")
	c.habits = map[string]string{"smoking": "no", "guests": "freely", "pets": "none"}
	f.insert(t, c)

	_, rec := f.do(http.MethodGet, "/v1/candidates", "")

	items := decode[api.CandidatePage](t, rec).Items
	if len(items) != 1 {
		t.Fatalf("feed = %v", names(items))
	}
	if got := items[0].Compatibility; got.MatchedCount != 1 || got.ComparedCount != 2 {
		t.Errorf("compatibility = %+v, want matched 1 of 2", got)
	}
	if want := int32(time.Now().Year() - 2006); items[0].Age != want {
		t.Errorf("age = %d, want %d", items[0].Age, want)
	}
}

func TestGetCandidateComparesAndRecordsTheView(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	c := newCandidate("Сосед")
	c.cityID = 2
	c.habits = map[string]string{"smoking": "no", "guests": "freely", "pets": "none"}
	id := f.insert(t, c)

	req, rec := f.do(http.MethodGet, "/v1/candidates/"+id.String(), "")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
	detail := decode[api.CandidateDetail](t, rec)
	if detail.Conditions.SameCity || !detail.Conditions.BudgetOverlap || !detail.Conditions.MoveInOverlap || !detail.Conditions.RoommateGenderOk {
		t.Errorf("conditions = %+v", detail.Conditions)
	}
	results := map[string]api.HabitComparisonResult{}
	for _, h := range detail.Habits {
		results[h.QuestionCode] = h.Result
	}
	want := map[string]api.HabitComparisonResult{
		"guests": api.Difference, "pets": api.NotComparable, "sleep": api.NotComparable, "smoking": api.Match,
	}
	for code, r := range want {
		if results[code] != r {
			t.Errorf("%s = %q, want %q", code, results[code], r)
		}
	}
	if len(detail.Habits) != len(want) || detail.Habits[0].QuestionCode != "guests" {
		t.Errorf("habits must list every answered question in code order: %+v", detail.Habits)
	}

	var matched, compared int
	err := f.pool.QueryRow(context.Background(),
		`SELECT matched_count, compared_count FROM candidate_view WHERE viewer_id = $1 AND candidate_id = $2`,
		uuid.MustParse(userID), id).Scan(&matched, &compared)
	if err != nil {
		t.Fatalf("view was not recorded: %v", err)
	}
	if matched != 1 || compared != 2 {
		t.Errorf("recorded view = %d of %d, want 1 of 2", matched, compared)
	}
}

func TestGetCandidateNotFound(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)

	for name, id := range map[string]string{"unknown": uuid.NewString(), "self": userID} {
		t.Run(name, func(t *testing.T) {
			req, rec := f.do(http.MethodGet, "/v1/candidates/"+id, "")

			if rec.Code != http.StatusNotFound || problemCode(t, rec) != "candidate_not_found" {
				t.Fatalf("status = %d body = %s, want 404 candidate_not_found", rec.Code, rec.Body.String())
			}
			openapitest.AssertResponse(t, f.spec, req, rec)
		})
	}
	if n := f.views(t); n != 0 {
		t.Errorf("failed lookups recorded %d views", n)
	}
}

func TestGetCandidateShowsPausedProfiles(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	c := newCandidate("На паузе")
	c.status = "paused"
	id := f.insert(t, c)

	_, rec := f.do(http.MethodGet, "/v1/candidates/"+id.String(), "")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if got := decode[api.CandidateDetail](t, rec).Card.SearchStatus; got != api.Paused {
		t.Errorf("search_status = %q", got)
	}
}

func TestLookupReturnsKnownCardsInRequestOrder(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	first := f.insert(t, newCandidate("Первый"))
	other := newCandidate("Другой город")
	other.cityID = 9 // lookup does not apply the hard conditions
	second := f.insert(t, other)

	body := `{"user_ids":["` + second.String() + `","` + uuid.NewString() + `","` + userID + `","` + first.String() + `"]}`
	req, rec := f.do(http.MethodPost, "/v1/candidates/lookup", body)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
	got := names(decode[api.CandidateList](t, rec).Items)
	if len(got) != 2 || got[0] != "Другой город" || got[1] != "Первый" {
		t.Errorf("lookup = %v, want [Другой город Первый]", got)
	}
	if n := f.views(t); n != 0 {
		t.Errorf("lookup recorded %d views; only opening a card counts", n)
	}
}

func TestFeedIsBuiltFromTheCallersOwnProfile(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	f.insert(t, newCandidate("Сосед"))

	other := f.issuer.UserToken(uuid.NewString(), audience)
	_, rec := f.doAs(other, http.MethodGet, "/v1/candidates", "")

	if rec.Code != http.StatusConflict {
		t.Errorf("a user without a profile got %d, want 409: the feed is built from the caller's own profile", rec.Code)
	}
}

func problemCode(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var doc struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatalf("response is not a problem document: %v; body: %s", err, rec.Body.String())
	}
	return doc.Code
}

func (f *dbFixture) feed(t *testing.T, query string) []string {
	t.Helper()
	req, rec := f.do(http.MethodGet, "/v1/candidates"+query, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
	got := names(decode[api.CandidatePage](t, rec).Items)
	slices.Sort(got)
	return got
}

func place(name string, rent int32) candidate {
	c := newCandidate(name)
	c.scenario = "room_offer"
	c.budgetMin, c.budgetMax = rent, rent
	return c
}

// A free place in a rented flat meets only people ready to move into one;
// two free places never meet (scenarios of segments 1 and 2).
func TestFeedMatchesScenarios(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, nil)
	f.insert(t, newCandidate("Ищет вместе"))
	f.insert(t, place("Место", 12000))
	if got := f.feed(t, ""); !slices.Equal(got, []string{"Ищет вместе"}) {
		t.Fatalf("pair not ready for a room sees %v", got)
	}

	f2 := newDBFixture(t)
	f2.insertViewer(t, func(v *candidate) { v.acceptsRoom = true })
	f2.insert(t, newCandidate("Ищет вместе"))
	placeID := f2.insert(t, place("Место", 12000))
	f2.insert(t, place("Дорогое место", 20000))
	if got := f2.feed(t, ""); !slices.Equal(got, []string{"Ищет вместе", "Место"}) {
		t.Fatalf("pair ready for a room sees %v", got)
	}
	req, rec := f2.do(http.MethodGet, "/v1/candidates/"+placeID.String(), "")
	openapitest.AssertResponse(t, f2.spec, req, rec)
	detail := decode[api.CandidateDetail](t, rec)
	if detail.Card.Scenario != api.RoomOffer || detail.Card.UtilitiesRub == nil ||
		detail.Card.DepositRub == nil || *detail.Card.DepositRub != 12000 || !detail.Conditions.ScenarioOk {
		t.Fatalf("free place card = %+v", detail)
	}

	f3 := newDBFixture(t)
	f3.insertViewer(t, func(v *candidate) { *v = place("Зритель", 12000); v.id = uuid.MustParse(userID) })
	f3.insert(t, newCandidate("Не готов к комнате"))
	f3.insert(t, func() candidate { c := newCandidate("Готов к комнате"); c.acceptsRoom = true; return c }())
	f3.insert(t, place("Другое место", 12000))
	if got := f3.feed(t, ""); !slices.Equal(got, []string{"Готов к комнате"}) {
		t.Fatalf("free place sees %v", got)
	}
}

// Required questions exclude a known different answer in both directions;
// an unanswered question does not exclude anyone.
func TestFeedAppliesRequiredHabitsAndDistrict(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, func(v *candidate) { v.required = []string{"smoking"} })
	f.insert(t, newCandidate("Не курит"))
	f.insert(t, func() candidate {
		c := newCandidate("Курит")
		c.habits = map[string]string{"smoking": "at_home"}
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Не ответил")
		c.habits = map[string]string{"guests": "freely"}
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Требует гостей без предупреждения")
		c.required = []string{"guests"}
		c.habits = map[string]string{"smoking": "no", "guests": "freely"}
		return c
	}())
	f.insert(t, func() candidate {
		c := newCandidate("Другой район")
		c.districts = "Ленинский район"
		return c
	}())
	if got := f.feed(t, ""); !slices.Equal(got, []string{"Другой район", "Не курит", "Не ответил"}) {
		t.Fatalf("feed = %v", got)
	}
	if got := f.feed(t, "?district=%D0%BB%D0%B5%D0%BD%D0%B8%D0%BD"); !slices.Equal(got, []string{"Другой район"}) {
		t.Fatalf("district filter = %v", got)
	}
}

func TestFeedQuickFiltersNarrowCompatibleCandidates(t *testing.T) {
	f := newDBFixture(t)
	f.insertViewer(t, func(v *candidate) { v.acceptsRoom = true })
	f.insert(t, newCandidate("Совместный поиск"))
	available := newCandidate("Свободная комната")
	available.scenario = "room_offer"
	available.budgetMin, available.budgetMax = 12000, 12000
	f.insert(t, available)
	date := available.moveInFrom.Format(time.DateOnly)
	if got := f.feed(t, "?scenario=room_offer&budget_max=12500&move_in="+date); !slices.Equal(got, []string{"Свободная комната"}) {
		t.Fatalf("combined filters = %v", got)
	}
	if got := f.feed(t, "?scenario=room_offer&budget_max=11000"); len(got) != 0 {
		t.Fatalf("budget filter = %v", got)
	}
	if got := f.feed(t, "?move_in="+available.moveInTo.AddDate(0, 0, 1).Format(time.DateOnly)); len(got) != 0 {
		t.Fatalf("move-in filter = %v", got)
	}
	req, rec := f.do(http.MethodGet, "/v1/candidates?budget_min=20000&budget_max=15000", "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("inverted budget returns %d", rec.Code)
	}
	openapitest.AssertResponse(t, f.spec, req, rec)
}
