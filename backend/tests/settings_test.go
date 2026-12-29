package tests

import (
	"net/http"
	"testing"
	"time"
	"wayfarer/handlers"
	"wayfarer/responses"
)

func putSetting(t *testing.T, app *testApp, cookie *http.Cookie, key, value string, validFrom *string) {
	t.Helper()
	rec := app.doRequest(t, http.MethodPut, "/api/v1/settings/"+key, handlers.SettingInput{
		Value:     value,
		ValidFrom: validFrom,
	}, cookie, utcHeader)
	mustStatus(t, rec, http.StatusNoContent)
}

func getSettings(t *testing.T, app *testApp, cookie *http.Cookie) []responses.SettingRow {
	t.Helper()
	rec := app.doRequest(t, http.MethodGet, "/api/v1/settings", nil, cookie)
	mustStatus(t, rec, http.StatusOK)
	return decodeJSON[responses.SettingsResponse](t, rec).Items
}

func TestSettings_PlainKeyOverwritesInPlaceAndIsolatesUsers(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Settings Plain A")
	_, cookieB := createUser(t, "Settings Plain B")

	putSetting(t, app, cookieA, "theme", "light", nil)
	putSetting(t, app, cookieA, "theme", "dark", nil)

	items := getSettings(t, app, cookieA)
	if len(items) != 1 || items[0].Key != "theme" || items[0].Value != "dark" || items[0].ExpiresAt != nil {
		t.Fatalf("expected single overwritten theme row, got %+v", items)
	}

	if itemsB := getSettings(t, app, cookieB); len(itemsB) != 0 {
		t.Fatalf("user B should not see user A's settings, got %+v", itemsB)
	}
	putSetting(t, app, cookieB, "theme", "solarized", nil)
	if itemsAAfter := getSettings(t, app, cookieA); len(itemsAAfter) != 1 || itemsAAfter[0].Value != "dark" {
		t.Fatalf("expected user A's theme to remain 'dark', got %+v", itemsAAfter)
	}
}

func TestSettings_GoalKeyClosesPreviousAndMergesSameValue(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Goal")

	putSetting(t, app, cookie, "goal_steps", "8000", new("2025-01-01"))
	putSetting(t, app, cookie, "goal_steps", "10000", new("2025-02-01"))

	items := getSettings(t, app, cookie)
	if len(items) != 2 ||
		items[0].Value != "10000" || items[0].ValidFrom != "2025-02-01" || items[0].ExpiresAt != nil ||
		items[1].Value != "8000" || items[1].ValidFrom != "2025-01-01" || items[1].ExpiresAt == nil || *items[1].ExpiresAt != "2025-02-01" {
		t.Fatalf("unexpected goal history rows: %+v", items)
	}

	// Setting 2025-02-01 back to 8000 merges with the previous row and reopens it.
	putSetting(t, app, cookie, "goal_steps", "8000", new("2025-02-01"))
	merged := getSettings(t, app, cookie)
	if len(merged) != 1 || merged[0].Value != "8000" || merged[0].ValidFrom != "2025-01-01" || merged[0].ExpiresAt != nil {
		t.Fatalf("unexpected merged row: %+v", merged)
	}
}

func TestSettings_GoalKeyDefaultsValidFromToToday(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Goal Default Date")

	todayUTC := time.Now().UTC().Format(time.DateOnly)
	putSetting(t, app, cookie, "goal_distance", "5000", nil)

	items := getSettings(t, app, cookie)
	if len(items) != 1 || items[0].Key != "goal_distance" || items[0].Value != "5000" || items[0].ValidFrom != todayUTC || items[0].ExpiresAt != nil {
		t.Fatalf("unexpected default-date goal_distance row: %+v (want validFrom=%s)", items, todayUTC)
	}
}

func TestSettings_GoalKeyPreservesContiguousHistoryAcrossValueChanges(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings History Continuity")

	putSetting(t, app, cookie, "goal_steps", "8000", new("2025-01-01"))
	putSetting(t, app, cookie, "goal_steps", "10000", new("2025-06-02"))
	putSetting(t, app, cookie, "goal_steps", "8000", new("2026-01-01"))

	items := getSettings(t, app, cookie)
	if len(items) != 3 {
		t.Fatalf("expected 3 history rows (returning to 8000 must not merge across 10000), got %+v", items)
	}
	if items[0].Value != "8000" || items[0].ValidFrom != "2026-01-01" || items[0].ExpiresAt != nil ||
		items[1].Value != "10000" || items[1].ValidFrom != "2025-06-02" || items[1].ExpiresAt == nil || *items[1].ExpiresAt != "2026-01-01" ||
		items[2].Value != "8000" || items[2].ValidFrom != "2025-01-01" || items[2].ExpiresAt == nil || *items[2].ExpiresAt != "2025-06-02" {
		t.Fatalf("unexpected history rows: %+v", items)
	}

	// Verify strict contiguity and single-row lookup on every boundary date.
	for i := 0; i < len(items)-1; i++ {
		if items[i+1].ExpiresAt == nil || *items[i+1].ExpiresAt != items[i].ValidFrom {
			t.Fatalf("history discontinuity between %+v and %+v", items[i+1], items[i])
		}
	}
	for _, bc := range []struct{ day, want string }{
		{"2025-01-01", "8000"},
		{"2025-06-01", "8000"},
		{"2025-06-02", "10000"},
		{"2025-12-31", "10000"},
		{"2026-01-01", "8000"},
	} {
		var matches []string
		for _, row := range items {
			if row.ValidFrom <= bc.day && (row.ExpiresAt == nil || *row.ExpiresAt > bc.day) {
				matches = append(matches, row.Value)
			}
		}
		if len(matches) != 1 || matches[0] != bc.want {
			t.Fatalf("day %s expected single match %q, got %v", bc.day, bc.want, matches)
		}
	}
}

func TestSettings_GoalKeyMidHistoryOverwriteDropsLaterRows(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings History Mid Overwrite")

	putSetting(t, app, cookie, "goal_steps", "8000", new("2025-01-01"))
	putSetting(t, app, cookie, "goal_steps", "10000", new("2025-06-02"))
	putSetting(t, app, cookie, "goal_steps", "8000", new("2026-01-01"))
	putSetting(t, app, cookie, "goal_steps", "9000", new("2025-04-01"))

	items := getSettings(t, app, cookie)
	if len(items) != 2 ||
		items[0].Value != "9000" || items[0].ValidFrom != "2025-04-01" || items[0].ExpiresAt != nil ||
		items[1].Value != "8000" || items[1].ValidFrom != "2025-01-01" || items[1].ExpiresAt == nil || *items[1].ExpiresAt != "2025-04-01" {
		t.Fatalf("unexpected history after mid-history overwrite: %+v", items)
	}
}

func TestSettings_RejectsMalformedBodyInvalidDateAndFutureValidFrom(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Settings Bad")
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
			mustStatus(t, app.doRequest(t, http.MethodPut, "/api/v1/settings/goal_steps", tc.body, cookie, utcHeader), http.StatusBadRequest)
		})
	}
}
