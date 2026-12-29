package tests

import (
	"net/http"
	"testing"
	"time"
	"wayfarer/handlers"
	"wayfarer/responses"
)

func TestSettings_PlainKeyOverwritesInPlaceWithoutHistory(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Plain")

	rec1 := app.doRequest(t, http.MethodPut, "/api/v1/settings/theme", handlers.SettingInput{Value: "light"}, cookie)
	if rec1.Code != http.StatusNoContent {
		t.Fatalf("PUT theme light expected 204, got %d (%s)", rec1.Code, rec1.Body.String())
	}

	rec2 := app.doRequest(t, http.MethodPut, "/api/v1/settings/theme", handlers.SettingInput{Value: "dark"}, cookie)
	if rec2.Code != http.StatusNoContent {
		t.Fatalf("PUT theme dark expected 204, got %d (%s)", rec2.Code, rec2.Body.String())
	}

	getRec := app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET settings expected 200, got %d (%s)", getRec.Code, getRec.Body.String())
	}
	res := decodeJSON[responses.SettingsResponse](t, getRec)
	if len(res.Items) != 1 {
		t.Fatalf("expected exactly 1 overwritten theme row, got %+v", res.Items)
	}
	if res.Items[0].Key != "theme" || res.Items[0].Value != "dark" || res.Items[0].ExpiresAt != nil {
		t.Fatalf("unexpected setting row: %+v", res.Items[0])
	}

	// User isolation: User B does not see User A's settings and updating User B does not affect User A.
	_, cookieB := createUser(t, "Settings Plain B")
	resB := decodeJSON[responses.SettingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookieB))
	if len(resB.Items) != 0 {
		t.Fatalf("user B should not see user A's settings, got %+v", resB.Items)
	}
	if rec := app.doRequest(t, http.MethodPut, "/api/v1/settings/theme", handlers.SettingInput{Value: "solarized"}, cookieB); rec.Code != http.StatusNoContent {
		t.Fatalf("user B PUT theme expected 204, got %d (%s)", rec.Code, rec.Body.String())
	}
	resAAfter := decodeJSON[responses.SettingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie))
	if len(resAAfter.Items) != 1 || resAAfter.Items[0].Value != "dark" {
		t.Fatalf("expected user A's theme to remain 'dark', got %+v", resAAfter.Items)
	}
}

func TestSettings_GoalKeyTracksHistoryClosesPreviousAndMergesSameValue(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Goal")
	tz := [2]string{"X-Timezone", "UTC"}

	// Initial goal
	r1 := app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", handlers.SettingInput{
		Value:     "8000",
		ValidFrom: new("2025-01-01"),
	}, cookie, tz)
	if r1.Code != http.StatusNoContent {
		t.Fatalf("step 1 expected 204, got %d (%s)", r1.Code, r1.Body.String())
	}

	// Change goal from 2025-02-01 -> closes previous row at 2025-02-01
	r2 := app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", handlers.SettingInput{
		Value:     "10000",
		ValidFrom: new("2025-02-01"),
	}, cookie, tz)
	if r2.Code != http.StatusNoContent {
		t.Fatalf("step 2 expected 204, got %d (%s)", r2.Code, r2.Body.String())
	}

	getRec := app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET settings expected 200, got %d", getRec.Code)
	}
	res := decodeJSON[responses.SettingsResponse](t, getRec)
	if len(res.Items) != 2 {
		t.Fatalf("expected 2 history rows, got %+v", res.Items)
	}
	// Ordered by key, valid_from DESC
	if res.Items[0].Value != "10000" || res.Items[0].ValidFrom != "2025-02-01" || res.Items[0].ExpiresAt != nil {
		t.Fatalf("unexpected newest goal row: %+v", res.Items[0])
	}
	if res.Items[1].Value != "8000" || res.Items[1].ValidFrom != "2025-01-01" || res.Items[1].ExpiresAt == nil || *res.Items[1].ExpiresAt != "2025-02-01" {
		t.Fatalf("unexpected closed goal row: %+v", res.Items[1])
	}

	// Setting 2025-02-01 back to 8000 merges with the previous row and reopens it.
	r3 := app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", handlers.SettingInput{
		Value:     "8000",
		ValidFrom: new("2025-02-01"),
	}, cookie, tz)
	if r3.Code != http.StatusNoContent {
		t.Fatalf("step 3 merge expected 204, got %d (%s)", r3.Code, r3.Body.String())
	}

	getMerged := app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie)
	merged := decodeJSON[responses.SettingsResponse](t, getMerged)
	if len(merged.Items) != 1 {
		t.Fatalf("expected 1 merged goal row, got %+v", merged.Items)
	}
	if merged.Items[0].Value != "8000" || merged.Items[0].ValidFrom != "2025-01-01" || merged.Items[0].ExpiresAt != nil {
		t.Fatalf("unexpected merged row: %+v", merged.Items[0])
	}
}

func TestSettings_GoalKeyPreservesContiguousHistoryAcrossValueChanges(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings History Continuity")
	tz := [2]string{"X-Timezone", "UTC"}

	changes := []struct {
		value     string
		validFrom string
	}{
		{"8000", "2025-01-01"},
		{"10000", "2025-06-02"},
		{"8000", "2026-01-01"},
	}

	for _, ch := range changes {
		rec := app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", handlers.SettingInput{
			Value:     ch.value,
			ValidFrom: new(ch.validFrom),
		}, cookie, tz)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("PUT goal_steps=%s from %s expected 204, got %d (%s)", ch.value, ch.validFrom, rec.Code, rec.Body.String())
		}
	}

	getRec := app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET settings expected 200, got %d (%s)", getRec.Code, getRec.Body.String())
	}
	res := decodeJSON[responses.SettingsResponse](t, getRec)
	if len(res.Items) != 3 {
		t.Fatalf("expected 3 history rows (returning to 8000 must not merge across 10000), got %+v", res.Items)
	}

	// Ordered by key, valid_from DESC; intervals are half-open [validFrom, expiresAt).
	if res.Items[0].Value != "8000" || res.Items[0].ValidFrom != "2026-01-01" || res.Items[0].ExpiresAt != nil {
		t.Fatalf("unexpected newest row: %+v", res.Items[0])
	}
	if res.Items[1].Value != "10000" || res.Items[1].ValidFrom != "2025-06-02" || res.Items[1].ExpiresAt == nil || *res.Items[1].ExpiresAt != "2026-01-01" {
		t.Fatalf("unexpected middle row: %+v", res.Items[1])
	}
	if res.Items[2].Value != "8000" || res.Items[2].ValidFrom != "2025-01-01" || res.Items[2].ExpiresAt == nil || *res.Items[2].ExpiresAt != "2025-06-02" {
		t.Fatalf("unexpected oldest row: %+v", res.Items[2])
	}

	// Verify strict contiguity with no gaps or overlaps.
	for i := 0; i < len(res.Items)-1; i++ {
		if res.Items[i+1].ExpiresAt == nil || *res.Items[i+1].ExpiresAt != res.Items[i].ValidFrom {
			t.Fatalf("history discontinuity between %+v and %+v", res.Items[i+1], res.Items[i])
		}
	}

	// Verify half-open [validFrom, expiresAt) lookup matches exactly one row on every boundary date.
	boundaryChecks := []struct {
		day  string
		want string
	}{
		{"2025-01-01", "8000"},
		{"2025-06-01", "8000"},
		{"2025-06-02", "10000"},
		{"2025-12-31", "10000"},
		{"2026-01-01", "8000"},
	}
	for _, bc := range boundaryChecks {
		var matches []string
		for _, row := range res.Items {
			if row.ValidFrom <= bc.day && (row.ExpiresAt == nil || *row.ExpiresAt > bc.day) {
				matches = append(matches, row.Value)
			}
		}
		if len(matches) != 1 || matches[0] != bc.want {
			t.Fatalf("day %s expected single match %q, got %v", bc.day, bc.want, matches)
		}
	}
}

func TestSettings_RejectsMalformedBodyInvalidDateAndFutureValidFrom(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Bad")
	tz := [2]string{"X-Timezone", "UTC"}
	futureDate := time.Now().UTC().AddDate(0, 0, 2).Format(time.DateOnly)

	cases := []struct {
		name string
		body any
	}{
		{"malformed_json", "{not-json"},
		{"invalid_validFrom", handlers.SettingInput{Value: "9000", ValidFrom: new("bad-date")}},
		{"future_validFrom", handlers.SettingInput{Value: "9000", ValidFrom: new(futureDate)}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", tc.body, cookie, tz)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
			}
		})
	}
}
