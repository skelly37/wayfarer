package tests

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/google"
	"wayfarer/handlers"
	"wayfarer/responses"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	testDB      *connection.DBClient
	testAuth    *auth.Service
	testBox     *auth.Box
	userCounter atomic.Int64
)

func TestMain(m *testing.M) {
	ctx := context.Background()

	var (
		dsn     string
		cleanup func()
	)

	if envDSN := os.Getenv("TEST_DATABASE_URL"); envDSN != "" {
		dsn = envDSN
		cleanup = func() {}
	} else {
		var err error
		dsn, cleanup, err = startEphemeralPostgres(ctx)
		if err != nil {
			log.Fatalf("start ephemeral postgres: %v", err)
		}
	}

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		cleanup()
		log.Fatalf("create pgxpool: %v", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("ping postgres: %v", err)
	}

	schemaPath := filepath.Join("..", "..", "db", "schema.sql")
	schemaSQL, err := os.ReadFile(schemaPath)
	if err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("read schema.sql: %v", err)
	}

	// Only apply schema when using ephemeral postgres, or on fresh TEST_DATABASE_URL
	// (check if users table already exists so repeated runs against an existing DB stay idempotent).
	var usersExists bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('public.users') IS NOT NULL`).Scan(&usersExists); err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("check schema state: %v", err)
	}
	if !usersExists {
		if _, err := pool.Exec(ctx, string(schemaSQL), pgx.QueryExecModeSimpleProtocol); err != nil {
			pool.Close()
			cleanup()
			log.Fatalf("apply schema.sql: %v", err)
		}
	}

	encKey := make([]byte, 32)
	if _, err := rand.Read(encKey); err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("generate TOKEN_ENC_KEY: %v", err)
	}
	encKeyB64 := base64.StdEncoding.EncodeToString(encKey)

	_ = os.Setenv("GOOGLE_CLIENT_ID", "test-client-id")
	_ = os.Setenv("GOOGLE_CLIENT_SECRET", "test-client-secret")
	_ = os.Setenv("GOOGLE_REDIRECT_URI", "http://localhost/api/v1/auth/callback")
	_ = os.Setenv("FRONTEND_URL", "http://localhost")
	_ = os.Setenv("COOKIE_SECURE", "false")
	_ = os.Setenv("TOKEN_ENC_KEY", encKeyB64)

	testDB = &connection.DBClient{Pool: pool}
	testBox, err = auth.NewBox(encKeyB64)
	if err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("create testBox: %v", err)
	}
	testAuth, err = auth.NewServiceFromEnv(testDB)
	if err != nil {
		pool.Close()
		cleanup()
		log.Fatalf("create testAuth: %v", err)
	}

	code := m.Run()

	pool.Close()
	cleanup()
	os.Exit(code)
}

func startEphemeralPostgres(ctx context.Context) (string, func(), error) {
	initdbBin, err := exec.LookPath("initdb")
	if err != nil {
		return "", nil, fmt.Errorf("initdb not found in PATH: %w", err)
	}
	pgCtlBin, err := exec.LookPath("pg_ctl")
	if err != nil {
		return "", nil, fmt.Errorf("pg_ctl not found in PATH: %w", err)
	}

	// Short path under /tmp to stay well within macOS Unix socket path limit.
	tmpDir, err := os.MkdirTemp("/tmp", "wfpg-*")
	if err != nil {
		return "", nil, err
	}
	dataDir := filepath.Join(tmpDir, "data")
	logFile := filepath.Join(tmpDir, "pg.log")

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		_ = os.RemoveAll(tmpDir)
		return "", nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	initCmd := exec.Command(initdbBin, "-D", dataDir, "-U", "wayfarer", "--auth=trust", "--no-sync", "--encoding=UTF8")
	if out, err := initCmd.CombinedOutput(); err != nil {
		_ = os.RemoveAll(tmpDir)
		return "", nil, fmt.Errorf("initdb failed: %w\n%s", err, string(out))
	}

	opts := fmt.Sprintf("-h 127.0.0.1 -p %d -k %s -c fsync=off -c synchronous_commit=off -c full_page_writes=off", port, tmpDir)
	startCmd := exec.Command(pgCtlBin, "-D", dataDir, "-l", logFile, "-o", opts, "start")
	if out, err := startCmd.CombinedOutput(); err != nil {
		pgLog, _ := os.ReadFile(logFile)
		_ = os.RemoveAll(tmpDir)
		return "", nil, fmt.Errorf("pg_ctl start failed: %w\n%s\n%s", err, string(out), string(pgLog))
	}

	cleanup := func() {
		stopCmd := exec.Command(pgCtlBin, "-D", dataDir, "-m", "immediate", "stop")
		_ = stopCmd.Run()
		_ = os.RemoveAll(tmpDir)
	}

	adminDSN := fmt.Sprintf("postgres://wayfarer@127.0.0.1:%d/postgres?sslmode=disable", port)
	adminConn, err := pgx.Connect(ctx, adminDSN)
	if err != nil {
		cleanup()
		return "", nil, fmt.Errorf("connect admin postgres: %w", err)
	}
	if _, err := adminConn.Exec(ctx, `CREATE DATABASE wayfarer_test`); err != nil {
		_ = adminConn.Close(ctx)
		cleanup()
		return "", nil, fmt.Errorf("create database wayfarer_test: %w", err)
	}
	_ = adminConn.Close(ctx)

	testDSN := (&url.URL{
		Scheme:   "postgres",
		User:     url.User("wayfarer"),
		Host:     fmt.Sprintf("127.0.0.1:%d", port),
		Path:     "wayfarer_test",
		RawQuery: "sslmode=disable",
	}).String()

	return testDSN, cleanup, nil
}

type testApp struct {
	handler      http.Handler
	googleServer *httptest.Server
	baseServer   connection.Server
}

func newTestApp(t *testing.T, googleHandler http.HandlerFunc) *testApp {
	t.Helper()

	var googleSrv *httptest.Server
	baseURL := "http://127.0.0.1:0"
	if googleHandler != nil {
		googleSrv = httptest.NewServer(googleHandler)
		t.Cleanup(googleSrv.Close)
		baseURL = googleSrv.URL
	}

	baseServer := connection.Server{
		Health:  google.NewGoogleClient(baseURL, testDB.Pool),
		Profile: google.NewGoogleClient(baseURL, testDB.Pool),
		DB:      testDB,
	}

	return &testApp{
		handler:      handlers.NewRouter(baseServer, testAuth),
		googleServer: googleSrv,
		baseServer:   baseServer,
	}
}

func randomSessionToken(t *testing.T) (raw string, hash []byte) {
	t.Helper()
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		t.Fatalf("rand.Read: %v", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	sum := sha256.Sum256([]byte(raw))
	return raw, sum[:]
}

func createUser(t *testing.T, name string) (int64, *http.Cookie) {
	t.Helper()
	return createUserWithToken(t, name, time.Now().Add(time.Hour), "test-refresh-token", time.Now().Add(24*time.Hour))
}

func createUserWithExpiredTokenNoRefresh(t *testing.T, name string) (int64, *http.Cookie) {
	t.Helper()
	return createUserWithToken(t, name, time.Now().Add(-time.Hour), "", time.Now().Add(24*time.Hour))
}

func createUserWithToken(t *testing.T, name string, accessExpiresAt time.Time, refreshToken string, sessionExpiresAt time.Time) (int64, *http.Cookie) {
	t.Helper()
	ctx := context.Background()
	seq := userCounter.Add(1)
	sub := fmt.Sprintf("sub-%d-%d", time.Now().UnixNano(), seq)
	email := fmt.Sprintf("user%d@example.test", seq)

	var userID int64
	if err := testDB.Pool.QueryRow(ctx,
		`INSERT INTO users (name, google_sub, email) VALUES ($1, $2, $3) RETURNING id`,
		name, sub, email).Scan(&userID); err != nil {
		t.Fatalf("insert user: %v", err)
	}

	encAccess, err := testBox.Seal("test-access-token")
	if err != nil {
		t.Fatalf("seal access token: %v", err)
	}
	var encRefresh []byte
	if refreshToken != "" {
		encRefresh, err = testBox.Seal(refreshToken)
		if err != nil {
			t.Fatalf("seal refresh token: %v", err)
		}
	}

	if _, err := testDB.Write(ctx,
		`INSERT INTO google_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, scopes)
		 VALUES ($1, $2, $3, $4, $5)`,
		userID, encAccess, encRefresh, accessExpiresAt, "openid email"); err != nil {
		t.Fatalf("insert google_tokens: %v", err)
	}

	rawToken, tokenHash := randomSessionToken(t)
	if _, err := testDB.Write(ctx,
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
		tokenHash, userID, sessionExpiresAt); err != nil {
		t.Fatalf("insert session: %v", err)
	}

	return userID, &http.Cookie{Name: "wf_session", Value: rawToken, Path: "/"}
}

func (a *testApp) doRequest(t *testing.T, method, target string, body any, cookie *http.Cookie, headers ...[2]string) *httptest.ResponseRecorder {
	t.Helper()

	var reader io.Reader
	if body != nil {
		switch v := body.(type) {
		case string:
			reader = bytes.NewBufferString(v)
		case []byte:
			reader = bytes.NewReader(v)
		default:
			data, err := json.Marshal(v)
			if err != nil {
				t.Fatalf("marshal request body: %v", err)
			}
			reader = bytes.NewReader(data)
		}
	}

	req := httptest.NewRequest(method, target, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	for _, h := range headers {
		req.Header.Set(h[0], h[1])
	}

	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	return rec
}

func decodeJSON[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var out T
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode JSON (status %d, body %q): %v", rec.Code, rec.Body.String(), err)
	}
	return out
}

func findCookie(rec *httptest.ResponseRecorder, name string) *http.Cookie {
	for _, c := range rec.Result().Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func writeFakeJSON(w http.ResponseWriter, payload any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(payload)
}

var utcHeader = [2]string{"X-Timezone", "UTC"}

func mustStatus(t *testing.T, rec *httptest.ResponseRecorder, want int) {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("expected status %d, got %d (body: %s)", want, rec.Code, rec.Body.String())
	}
}

func mustCreateGymType(t *testing.T, app *testApp, cookie *http.Cookie, name string) responses.TrainingType {
	t.Helper()
	rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: name}, cookie)
	mustStatus(t, rec, http.StatusCreated)
	return decodeJSON[responses.TrainingType](t, rec)
}

func mustCreateGymExercise(t *testing.T, app *testApp, cookie *http.Cookie, name string, typeIDs ...int64) responses.ExerciseName {
	t.Helper()
	rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            name,
		TrainingTypeIDs: typeIDs,
	}, cookie)
	mustStatus(t, rec, http.StatusCreated)
	return decodeJSON[responses.ExerciseName](t, rec)
}

func mustCreateGymPreset(t *testing.T, app *testApp, cookie *http.Cookie, input handlers.GymPresetInput) responses.TrainingPreset {
	t.Helper()
	rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", input, cookie)
	mustStatus(t, rec, http.StatusCreated)
	return decodeJSON[responses.TrainingPreset](t, rec)
}

func mustCreateTraining(t *testing.T, app *testApp, cookie *http.Cookie, input handlers.TrainingInput) responses.Training {
	t.Helper()
	rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", input, cookie)
	mustStatus(t, rec, http.StatusCreated)
	return decodeJSON[responses.Training](t, rec)
}

func seedGymTypeAndExercises(t *testing.T, app *testApp, cookie *http.Cookie) (responses.TrainingType, responses.ExerciseName, responses.ExerciseName) {
	t.Helper()
	tt := mustCreateGymType(t, app, cookie, "Strength")
	ex1 := mustCreateGymExercise(t, app, cookie, "Deadlift", tt.ID)
	ex2 := mustCreateGymExercise(t, app, cookie, "Plank", tt.ID)
	return tt, ex1, ex2
}
