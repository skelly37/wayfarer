package tests

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
	"wayfarer/auth"
)

func TestEndpointAuth_EnforcesSessionOnAllProtectedAndAllowsPublicRoutes(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ":exportExerciseTcx") {
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write([]byte(`<TrainingCenterDatabase/>`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})

	invalidCookie := &http.Cookie{Name: "wf_session", Value: "nonexistent-session-token", Path: "/"}
	_, expiredCookie := createUserWithToken(t, "Expired User", time.Now().Add(time.Hour), "refresh", time.Now().Add(-time.Minute))
	_, validCookie := createUser(t, "Valid Auth User")

	publicEndpoints := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/v1/auth/login"},
		{http.MethodGet, "/api/v1/auth/callback"},
		{http.MethodPost, "/api/v1/auth/logout"},
	}

	for _, ep := range publicEndpoints {
		t.Run("public_without_session_"+ep.method+"_"+ep.path, func(t *testing.T) {
			rec := app.doRequest(t, ep.method, ep.path, nil, nil)
			if rec.Code == http.StatusUnauthorized || rec.Code == http.StatusMethodNotAllowed || rec.Code == http.StatusInternalServerError {
				t.Fatalf("expected public route to be accessible without session, got %d (body: %s)", rec.Code, rec.Body.String())
			}
		})
	}

	endpoints := []struct {
		method string
		path   string
	}{
		// auth
		{http.MethodGet, "/api/v1/auth/me"},
		// google
		{http.MethodGet, "/api/v1/dailySummary/2025-05-10"},
		{http.MethodGet, "/api/v1/summaries?from=2025-05-10&to=2025-05-10"},
		{http.MethodGet, "/api/v1/profile"},
		{http.MethodGet, "/api/v1/weight?from=2025-05-10&to=2025-05-10"},
		{http.MethodGet, "/api/v1/activities?from=2025-05-10&to=2025-05-10"},
		{http.MethodGet, "/api/v1/activities/1"},
		{http.MethodGet, "/api/v1/activities/1/tcx"},
		{http.MethodGet, "/api/v1/activities/1/track"},
		// placeholders
		{http.MethodGet, "/api/v1/rankings"},
		// settings
		{http.MethodGet, "/api/v1/settings"},
		{http.MethodPut, "/api/v1/settings/theme"},
		// trainings
		{http.MethodGet, "/api/v1/gymTrainings"},
		{http.MethodPost, "/api/v1/gymTrainings"},
		{http.MethodPut, "/api/v1/gymTrainings/1"},
		{http.MethodDelete, "/api/v1/gymTrainings/1"},
		{http.MethodGet, "/api/v1/gymTrainings/progression?exercise=1"},
		{http.MethodGet, "/api/v1/gymTrainings/suggestions"},
		// gym dictionaries
		{http.MethodGet, "/api/v1/gymDictionaries/types"},
		{http.MethodPost, "/api/v1/gymDictionaries/types"},
		{http.MethodPut, "/api/v1/gymDictionaries/types/1"},
		{http.MethodDelete, "/api/v1/gymDictionaries/types/1"},
		{http.MethodGet, "/api/v1/gymDictionaries/exercises"},
		{http.MethodPost, "/api/v1/gymDictionaries/exercises"},
		{http.MethodPut, "/api/v1/gymDictionaries/exercises/1"},
		{http.MethodDelete, "/api/v1/gymDictionaries/exercises/1"},
		{http.MethodGet, "/api/v1/gymDictionaries/presets"},
		{http.MethodPost, "/api/v1/gymDictionaries/presets"},
		{http.MethodPut, "/api/v1/gymDictionaries/presets/1"},
		{http.MethodDelete, "/api/v1/gymDictionaries/presets/1"},
	}

	deniedCases := []struct {
		name   string
		cookie *http.Cookie
	}{
		{"missing_cookie", nil},
		{"invalid_cookie", invalidCookie},
		{"expired_session", expiredCookie},
	}

	for _, ep := range endpoints {
		for _, dc := range deniedCases {
			t.Run(dc.name+"_"+ep.method+"_"+ep.path, func(t *testing.T) {
				rec := app.doRequest(t, ep.method, ep.path, nil, dc.cookie)
				if rec.Code != http.StatusUnauthorized {
					t.Fatalf("expected 401, got %d (body: %s)", rec.Code, rec.Body.String())
				}
				body := decodeJSON[map[string]any](t, rec)
				if body["authenticated"] != false {
					t.Fatalf("expected authenticated=false, got %v", body)
				}
			})
		}

		t.Run("valid_session_"+ep.method+"_"+ep.path, func(t *testing.T) {
			rec := app.doRequest(t, ep.method, ep.path, nil, validCookie)
			if rec.Code == http.StatusUnauthorized || rec.Code == http.StatusMethodNotAllowed || rec.Code == http.StatusInternalServerError || rec.Code == http.StatusBadGateway {
				t.Fatalf("expected valid session to pass auth, got %d (body: %s)", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestAuthMeAndLogout_ValidSessionReturnsUserThenLogoutInvalidatesIt(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	userID, cookie := createUser(t, "Alice Tester")

	meRec := app.doRequest(t, http.MethodGet, "/api/v1/auth/me", nil, cookie)
	if meRec.Code != http.StatusOK {
		t.Fatalf("GET /auth/me expected 200, got %d (%s)", meRec.Code, meRec.Body.String())
	}
	me := decodeJSON[auth.MeResponse](t, meRec)
	if !me.Authenticated || me.ID != userID || me.Name != "Alice Tester" || me.Email == "" {
		t.Fatalf("unexpected /auth/me payload: %+v", me)
	}

	logoutRec := app.doRequest(t, http.MethodPost, "/api/v1/auth/logout", nil, cookie)
	if logoutRec.Code != http.StatusNoContent {
		t.Fatalf("POST /auth/logout expected 204, got %d (%s)", logoutRec.Code, logoutRec.Body.String())
	}
	cleared := findCookie(logoutRec, "wf_session")
	if cleared == nil || cleared.MaxAge >= 0 || cleared.Value != "" {
		t.Fatalf("expected wf_session cookie to be cleared, got %+v", cleared)
	}

	afterRec := app.doRequest(t, http.MethodGet, "/api/v1/auth/me", nil, cookie)
	if afterRec.Code != http.StatusUnauthorized {
		t.Fatalf("GET /auth/me after logout expected 401, got %d", afterRec.Code)
	}
}

func TestAuthLogin_SetsOAuthCookiesAndSanitizesReturnTo(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)

	cases := []struct {
		name         string
		returnTo     string
		wantReturnTo string
	}{
		{"valid_relative_path", "/trainings", "/trainings"},
		{"protocol_relative_redirect_sanitized", "//evil.com/phish", "/"},
		{"backslash_redirect_sanitized", `/\evil.com`, "/"},
		{"absolute_url_sanitized", "https://evil.com", "/"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			target := "/api/v1/auth/login?returnTo=" + url.QueryEscape(tc.returnTo)
			rec := app.doRequest(t, http.MethodGet, target, nil, nil)
			if rec.Code != http.StatusFound {
				t.Fatalf("expected 302, got %d", rec.Code)
			}

			location := rec.Header().Get("Location")
			if !strings.HasPrefix(location, "https://accounts.google.com/o/oauth2/v2/auth?") {
				t.Fatalf("unexpected Location header: %q", location)
			}
			parsedLoc, err := url.Parse(location)
			if err != nil {
				t.Fatalf("parse Location: %v", err)
			}
			q := parsedLoc.Query()
			stateCookie := findCookie(rec, "wf_oauth_state")
			if stateCookie == nil || stateCookie.Value == "" || q.Get("state") != stateCookie.Value {
				t.Fatalf("state cookie mismatch: cookie=%+v query=%q", stateCookie, q.Get("state"))
			}
			if q.Get("access_type") != "offline" || q.Get("prompt") != "consent" {
				t.Fatalf("expected offline+consent OAuth params, got %v", q)
			}

			retCookie := findCookie(rec, "wf_oauth_return")
			if retCookie == nil {
				t.Fatalf("expected wf_oauth_return cookie")
			}
			gotReturn, err := url.QueryUnescape(retCookie.Value)
			if err != nil {
				t.Fatalf("unescape wf_oauth_return: %v", err)
			}
			if gotReturn != tc.wantReturnTo {
				t.Fatalf("expected returnTo %q, got %q", tc.wantReturnTo, gotReturn)
			}
		})
	}
}

func TestAuthCallback_RejectsInvalidStateAndRedirectsOnGoogleError(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)

	// Missing state cookie
	rec := app.doRequest(t, http.MethodGet, "/api/v1/auth/callback?state=abc&code=123", nil, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("missing state cookie expected 400, got %d", rec.Code)
	}

	// Mismatched state cookie
	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/callback?state=wrong&code=123", nil)
	req.AddCookie(&http.Cookie{Name: "wf_oauth_state", Value: "expected"})
	mismatchRec := httptest.NewRecorder()
	app.handler.ServeHTTP(mismatchRec, req)
	if mismatchRec.Code != http.StatusBadRequest {
		t.Fatalf("mismatched state expected 400, got %d", mismatchRec.Code)
	}

	// Valid state + Google error=access_denied
	errReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/callback?state=ok-state&error=access_denied", nil)
	errReq.AddCookie(&http.Cookie{Name: "wf_oauth_state", Value: "ok-state"})
	errReq.AddCookie(&http.Cookie{Name: "wf_oauth_return", Value: url.QueryEscape("/settings")})
	errRec := httptest.NewRecorder()
	app.handler.ServeHTTP(errRec, errReq)
	if errRec.Code != http.StatusFound {
		t.Fatalf("error callback expected 302, got %d", errRec.Code)
	}
	if loc := errRec.Header().Get("Location"); loc != "http://localhost/login?error=access_denied" {
		t.Fatalf("unexpected redirect Location: %q", loc)
	}
	if c := findCookie(errRec, "wf_oauth_state"); c == nil || c.MaxAge >= 0 || c.Value != "" {
		t.Fatalf("expected wf_oauth_state to be cleared, got %+v", c)
	}
	if c := findCookie(errRec, "wf_oauth_return"); c == nil || c.MaxAge >= 0 || c.Value != "" {
		t.Fatalf("expected wf_oauth_return to be cleared, got %+v", c)
	}
}

func TestScopedMiddleware_Returns401WhenGoogleTokenExpiredWithoutRefreshToken(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		t.Fatalf("upstream should not be called when token is expired without refresh token")
	})

	userID, cookie := createUserWithExpiredTokenNoRefresh(t, "No Refresh")

	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	errResp := decodeJSON[map[string]string](t, rec)
	if !strings.Contains(strings.ToLower(errResp["error"]), "google authorization") {
		t.Fatalf("expected reauth error message, got %v", errResp)
	}

	var sessionCount, tokenCount int
	if err := testDB.Pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM sessions WHERE user_id = $1`, userID).Scan(&sessionCount); err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	if err := testDB.Pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM google_tokens WHERE user_id = $1`, userID).Scan(&tokenCount); err != nil {
		t.Fatalf("count google_tokens: %v", err)
	}
	if sessionCount != 0 || tokenCount != 0 {
		t.Fatalf("expected sessions and google_tokens to be deleted, got sessions=%d tokens=%d", sessionCount, tokenCount)
	}
}

func TestTokenBox_RoundTripAndRejectsInvalidKeyOrTamperedData(t *testing.T) {
	t.Parallel()

	if _, err := auth.NewBox("not-valid-base64!!!"); err == nil {
		t.Fatalf("expected error for invalid base64 key")
	}
	if _, err := auth.NewBox(base64.StdEncoding.EncodeToString([]byte("short-key"))); err == nil {
		t.Fatalf("expected error for key shorter than 32 bytes")
	}

	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatalf("rand.Read: %v", err)
	}
	box, err := auth.NewBox(base64.StdEncoding.EncodeToString(key))
	if err != nil {
		t.Fatalf("NewBox: %v", err)
	}

	const secret = "ya29.super-secret-token"
	sealed, err := box.Seal(secret)
	if err != nil {
		t.Fatalf("Seal: %v", err)
	}
	opened, err := box.Open(sealed)
	if err != nil || opened != secret {
		t.Fatalf("Open round-trip failed: opened=%q err=%v", opened, err)
	}

	if _, err := box.Open([]byte("tiny")); err == nil {
		t.Fatalf("expected error for too-short ciphertext")
	}

	tampered := append([]byte(nil), sealed...)
	tampered[len(tampered)-1] ^= 0xFF
	if _, err := box.Open(tampered); err == nil {
		t.Fatalf("expected error for tampered ciphertext")
	}
}
