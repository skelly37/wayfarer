package tests

import (
	"encoding/json"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"wayfarer/responses"
)

func TestGooglePagination_WeightFollowsNextPageTokenAcrossMultiplePages(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var seenTokens []string

	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		token := r.URL.Query().Get("pageToken")
		mu.Lock()
		seenTokens = append(seenTokens, token)
		mu.Unlock()

		switch token {
		case "":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{"weight": map[string]any{"weightGrams": 73000, "sampleTime": map[string]any{"physicalTime": "2025-05-12T08:00:00Z"}}},
				},
				"nextPageToken": "page-2",
			})
		case "page-2":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{"weight": map[string]any{"weightGrams": 72000, "sampleTime": map[string]any{"physicalTime": "2025-05-11T08:00:00Z"}}},
				},
				"nextPageToken": "page-3",
			})
		case "page-3":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{"weight": map[string]any{"weightGrams": 71000, "sampleTime": map[string]any{"physicalTime": "2025-05-10T08:00:00Z"}}},
				},
			})
		default:
			t.Errorf("unexpected pageToken: %q", token)
			http.Error(w, "bad token", http.StatusBadRequest)
		}
	})

	_, cookie := createUser(t, "Pagination Weight")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/weight?from=2025-05-10&to=2025-05-12", nil, cookie, [2]string{"X-Timezone", "UTC"})
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /weight expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.WeightResponse](t, rec)
	if len(res.Points) != 3 || res.Points[0].Kilograms != 71 || res.Points[1].Kilograms != 72 || res.Points[2].Kilograms != 73 {
		t.Fatalf("expected 3 merged chronological weight points [71, 72, 73], got %+v", res.Points)
	}
	if len(seenTokens) != 3 || seenTokens[0] != "" || seenTokens[1] != "page-2" || seenTokens[2] != "page-3" {
		t.Fatalf("unexpected pageToken sequence: %v", seenTokens)
	}
}

func TestGooglePagination_DailySummaryFollowsNextPageTokenOnRollupAndList(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/dataTypes/steps/dataPoints:rollUp":
			var body struct {
				PageToken string `json:"pageToken"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.PageToken == "" {
				writeFakeJSON(w, map[string]any{
					"rollupDataPoints": []map[string]any{
						{"startTime": "2025-05-10T08:00:00Z", "endTime": "2025-05-10T08:05:00Z", "steps": map[string]any{"countSum": "100"}},
					},
					"nextPageToken": "steps-p2",
				})
				return
			}
			if body.PageToken == "steps-p2" {
				writeFakeJSON(w, map[string]any{
					"rollupDataPoints": []map[string]any{
						{"startTime": "2025-05-10T08:05:00Z", "endTime": "2025-05-10T08:10:00Z", "steps": map[string]any{"countSum": "250"}},
					},
				})
				return
			}
			http.Error(w, "unexpected steps token", http.StatusBadRequest)
		case "/dataTypes/heart-rate/dataPoints:rollUp":
			var body struct {
				PageToken string `json:"pageToken"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.PageToken == "" {
				writeFakeJSON(w, map[string]any{
					"rollupDataPoints": []map[string]any{
						{"startTime": "2025-05-10T08:00:00Z", "endTime": "2025-05-10T08:05:00Z", "heartRate": map[string]any{"beatsPerMinuteAvg": 60, "beatsPerMinuteMin": 50, "beatsPerMinuteMax": 70}},
					},
					"nextPageToken": "hr-p2",
				})
				return
			}
			if body.PageToken == "hr-p2" {
				writeFakeJSON(w, map[string]any{
					"rollupDataPoints": []map[string]any{
						{"startTime": "2025-05-10T08:05:00Z", "endTime": "2025-05-10T08:10:00Z", "heartRate": map[string]any{"beatsPerMinuteAvg": 90, "beatsPerMinuteMin": 80, "beatsPerMinuteMax": 110}},
					},
				})
				return
			}
			http.Error(w, "unexpected hr token", http.StatusBadRequest)
		case "/dataTypes/exercise/dataPoints":
			token := r.URL.Query().Get("pageToken")
			if token == "" {
				writeFakeJSON(w, map[string]any{
					"dataPoints":    []map[string]any{{"name": "users/me/dataTypes/exercise/dataPoints/ex-2"}},
					"nextPageToken": "ex-p2",
				})
				return
			}
			if token == "ex-p2" {
				writeFakeJSON(w, map[string]any{
					"dataPoints": []map[string]any{{"name": "users/me/dataTypes/exercise/dataPoints/ex-1"}},
				})
				return
			}
			http.Error(w, "unexpected exercise token", http.StatusBadRequest)
		default:
			if r.Method == http.MethodPost {
				writeFakeJSON(w, map[string]any{"rollupDataPoints": []any{}})
			} else {
				writeFakeJSON(w, map[string]any{"dataPoints": []any{}})
			}
		}
	})

	_, cookie := createUser(t, "Pagination DailySummary")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/dailySummary/2025-05-10", nil, cookie, [2]string{"X-Timezone", "UTC"})
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /dailySummary expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.DailySummary](t, rec)
	if len(res.DailyStats.TimePoints) != 2 || res.DailyStats.TimePoints[1].StepsSoFar != 350 {
		t.Fatalf("expected merged steps=350 across 2 points, got %+v", res.DailyStats.TimePoints)
	}
	if len(res.HeartRate.Readings) != 2 || res.HeartRate.Min != 50 || res.HeartRate.Max != 110 {
		t.Fatalf("expected merged HR readings [50..110], got %+v", res.HeartRate)
	}
	if len(res.Exercises) != 2 || res.Exercises[0].ID != "ex-1" || res.Exercises[1].ID != "ex-2" {
		t.Fatalf("expected merged exercises [ex-1, ex-2], got %+v", res.Exercises)
	}
}

func TestGooglePagination_SummariesChunksLongDateRangeAndFollowsPageTokens(t *testing.T) {
	t.Parallel()
	var stepsChunks, hrChunks atomic.Int32

	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/dataTypes/steps/dataPoints:dailyRollUp":
			var body struct {
				Range struct {
					Start struct {
						Date struct {
							Year  int `json:"year"`
							Month int `json:"month"`
							Day   int `json:"day"`
						} `json:"date"`
					} `json:"start"`
				} `json:"range"`
				PageToken string `json:"pageToken"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.PageToken == "" {
				stepsChunks.Add(1)
				if body.Range.Start.Date.Month == 1 {
					writeFakeJSON(w, map[string]any{
						"rollupDataPoints": []map[string]any{
							{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 1, "day": 1}}, "steps": map[string]any{"countSum": "5000"}},
						},
						"nextPageToken": "steps-page-2",
					})
					return
				}
				writeFakeJSON(w, map[string]any{
					"rollupDataPoints": []map[string]any{
						{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 4, "day": 10}}, "steps": map[string]any{"countSum": "7000"}},
					},
				})
				return
			}
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 2, "day": 1}}, "steps": map[string]any{"countSum": "6000"}},
				},
			})
		case "/dataTypes/heart-rate/dataPoints:dailyRollUp":
			hrChunks.Add(1)
			writeFakeJSON(w, map[string]any{"rollupDataPoints": []any{}})
		default:
			if r.Method == http.MethodPost {
				writeFakeJSON(w, map[string]any{"rollupDataPoints": []any{}})
			} else {
				writeFakeJSON(w, map[string]any{"dataPoints": []any{}})
			}
		}
	})

	_, cookie := createUser(t, "Pagination Summaries")
	// 2025-01-01 to 2025-04-10 inclusive = 100 days.
	// steps uses defaultChunkDays=90 -> 2 chunks.
	// heart-rate uses hrChunkDays=14 -> 8 chunks.
	rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries?from=2025-01-01&to=2025-04-10", nil, cookie, [2]string{"X-Timezone", "UTC"})
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /summaries expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.SummariesResponse](t, rec)
	if stepsChunks.Load() != 2 {
		t.Fatalf("expected 2 steps chunks for 100-day range, got %d", stepsChunks.Load())
	}
	if hrChunks.Load() != 8 {
		t.Fatalf("expected 8 heart-rate chunks for 100-day range, got %d", hrChunks.Load())
	}
	if len(res.Days) != 3 ||
		*res.Days[0].Steps != 5000 ||
		*res.Days[1].Steps != 6000 ||
		*res.Days[2].Steps != 7000 {
		t.Fatalf("expected 3 merged days [5000, 6000, 7000], got %+v", res.Days)
	}
}

func TestGoogleRateLimit_RetriesAfter429AndSucceeds(t *testing.T) {
	t.Parallel()
	var attempts atomic.Int32
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) == 1 {
			http.Error(w, "rate limited", http.StatusTooManyRequests)
			return
		}
		writeFakeJSON(w, map[string]any{"resourceName": "people/1", "names": []map[string]any{{"displayName": "Recovered"}}})
	})

	_, cookie := createUser(t, "RateLimit 429")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after 429 retry, got %d (%s)", rec.Code, rec.Body.String())
	}
	if attempts.Load() != 2 {
		t.Fatalf("expected exactly 2 upstream attempts, got %d", attempts.Load())
	}
	if p := decodeJSON[responses.ProfileResponse](t, rec); p.Name != "Recovered" {
		t.Fatalf("unexpected profile: %+v", p)
	}
}

func TestGoogleRateLimit_HonorsRetryAfterHeaderOn429(t *testing.T) {
	t.Parallel()
	var attempts atomic.Int32
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) == 1 {
			w.Header().Set("Retry-After", "1")
			http.Error(w, "slow down", http.StatusTooManyRequests)
			return
		}
		writeFakeJSON(w, map[string]any{"resourceName": "people/1", "names": []map[string]any{{"displayName": "AfterRetryAfter"}}})
	})

	_, cookie := createUser(t, "RateLimit RetryAfter")
	start := time.Now()
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	elapsed := time.Since(start)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after Retry-After, got %d (%s)", rec.Code, rec.Body.String())
	}
	if attempts.Load() != 2 {
		t.Fatalf("expected 2 attempts, got %d", attempts.Load())
	}
	if elapsed < 900*time.Millisecond {
		t.Fatalf("expected retry to wait for Retry-After (~1s), elapsed=%v", elapsed)
	}
}

func TestGoogleRateLimit_ExhaustsRetriesOnPersistent429AndReturns502(t *testing.T) {
	t.Parallel()
	var attempts atomic.Int32
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		attempts.Add(1)
		http.Error(w, "still rate limited", http.StatusTooManyRequests)
	})

	_, cookie := createUser(t, "RateLimit Exhaust")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 after exhausting retries, got %d (%s)", rec.Code, rec.Body.String())
	}
	if attempts.Load() != 5 {
		t.Fatalf("expected 5 attempts (1 + maxRetries=4), got %d", attempts.Load())
	}
	errResp := decodeJSON[map[string]string](t, rec)
	if errResp["error"] != "upstream request failed" {
		t.Fatalf("unexpected error payload: %+v", errResp)
	}
}

func TestGoogleUpstreamErrors_DoesNotRetry4xxAndReturns502(t *testing.T) {
	t.Parallel()
	var attempts atomic.Int32
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		attempts.Add(1)
		http.Error(w, "forbidden", http.StatusForbidden)
	})

	_, cookie := createUser(t, "Upstream 403")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 on 403 upstream, got %d (%s)", rec.Code, rec.Body.String())
	}
	if attempts.Load() != 1 {
		t.Fatalf("expected no retries on 403 (1 attempt), got %d", attempts.Load())
	}
}

func TestGoogleUpstreamErrors_RetriesTransient503AndSucceeds(t *testing.T) {
	t.Parallel()
	var attempts atomic.Int32
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) == 1 {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		writeFakeJSON(w, map[string]any{"resourceName": "people/1", "names": []map[string]any{{"displayName": "BackOnline"}}})
	})

	_, cookie := createUser(t, "Upstream 503")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 after 503 retry, got %d (%s)", rec.Code, rec.Body.String())
	}
	if attempts.Load() != 2 {
		t.Fatalf("expected 2 attempts, got %d", attempts.Load())
	}
}

func TestGoogleConcurrencyLimiter_CapsSimultaneousUpstreamRequestsAtSix(t *testing.T) {
	t.Parallel()
	var inFlight, maxInFlight atomic.Int32

	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		cur := inFlight.Add(1)
		for {
			prev := maxInFlight.Load()
			if cur <= prev || maxInFlight.CompareAndSwap(prev, cur) {
				break
			}
		}
		time.Sleep(30 * time.Millisecond)
		inFlight.Add(-1)

		if r.Method == http.MethodPost {
			writeFakeJSON(w, map[string]any{"rollupDataPoints": []any{}})
		} else {
			writeFakeJSON(w, map[string]any{"dataPoints": []any{}})
		}
	})

	_, cookie := createUser(t, "Concurrency Limiter")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries?from=2025-05-10&to=2025-05-10", nil, cookie, [2]string{"X-Timezone", "UTC"})
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /summaries expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	peak := maxInFlight.Load()
	if peak > 6 || peak < 2 {
		t.Fatalf("expected peak concurrent upstream requests in [2, 6], got %d", peak)
	}
}
