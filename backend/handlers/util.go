package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/google/responses"

	"github.com/jackc/pgx/v5/pgconn"
)

func writeJSON(w http.ResponseWriter, statusCode int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(statusCode)
	if payload != nil {
		_ = json.NewEncoder(w).Encode(payload)
	}
}

func decode(r *http.Request, target any) error {
	r.Body = http.MaxBytesReader(nil, r.Body, 1<<20)
	return json.NewDecoder(r.Body).Decode(target)
}

func userID(r *http.Request) int64 {
	user, _ := auth.UserFrom(r.Context())
	return user.ID
}

func pathID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id, err == nil && id > 0
}

func pgCode(err error) string {
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok {
		return pgErr.Code
	}
	return ""
}

const (
	gymTrainingPrefix = "t-"
	defaultChunkDays  = 90
	maxRangeDays      = 366
	pgUnique          = "23505"
	pgForeign         = "23503"
	pgExclusion       = "23P01"
)

func exerciseDateFilter(chunkStart, chunkEnd time.Time) string {
	return fmt.Sprintf(`exercise.interval.civil_start_time >= "%sT00:00:00" AND exercise.interval.civil_start_time < "%sT00:00:00"`,
		chunkStart.Format(time.DateOnly), chunkEnd.Format(time.DateOnly))
}

func parseRoundedInt64(raw string) (int64, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0, false
	}
	parsed, err := strconv.ParseFloat(trimmed, 64)
	if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) || parsed <= 0 {
		return 0, false
	}
	return int64(math.Round(parsed)), true
}

func intervalDurationSec(interval responses.Interval) float64 {
	start, startErr := time.Parse(time.RFC3339, interval.StartTime)
	end, endErr := time.Parse(time.RFC3339, interval.EndTime)
	if startErr != nil || endErr != nil || end.Before(start) {
		return 0
	}
	return end.Sub(start).Seconds()
}

func dateInTz(rfc3339 string, timezone *time.Location) (string, bool) {
	parsed, err := time.Parse(time.RFC3339, rfc3339)
	if err != nil {
		return "", false
	}
	return parsed.In(timezone).Format(time.DateOnly), true
}

func userTz(r *http.Request, db *connection.DBClient, currentUserID int64) *time.Location {
	if db != nil && db.Pool != nil {
		var timezoneName string
		err := db.Pool.QueryRow(r.Context(),
			`SELECT value FROM settings WHERE user_id = $1 AND key = 'user_timezone' AND expires_at IS NULL ORDER BY valid_from DESC LIMIT 1`,
			currentUserID).Scan(&timezoneName)
		if err == nil {
			if location, err := time.LoadLocation(timezoneName); err == nil {
				return location
			}
		}
	}
	if header := r.Header.Get("X-Timezone"); header != "" {
		if location, err := time.LoadLocation(header); err == nil {
			return location
		}
	}
	return time.UTC
}

func dayRange(r *http.Request, location *time.Location) (start, end *time.Time, from, toExclusive string, err error) {
	if param := r.URL.Query().Get("from"); param != "" {
		parsed, parseErr := time.ParseInLocation(time.DateOnly, param, location)
		if parseErr != nil {
			return nil, nil, "", "", fmt.Errorf("invalid from")
		}
		start, from = &parsed, param
	}

	if param := r.URL.Query().Get("to"); param != "" {
		parsed, parseErr := time.ParseInLocation(time.DateOnly, param, location)
		if parseErr != nil {
			return nil, nil, "", "", fmt.Errorf("invalid to")
		}
		parsed = parsed.AddDate(0, 0, 1)
		end, toExclusive = &parsed, parsed.Format(time.DateOnly)
	}

	return
}

func optInt(r *http.Request, name string) (*int64, error) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return nil, nil
	}
	parsed, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return nil, fmt.Errorf("invalid %s", name)
	}
	return &parsed, nil
}

func WriteErr(w http.ResponseWriter, statusCode int, message string) {
	writeJSON(w, statusCode, map[string]string{"error": message})
}

func RunParallel(tasks ...func()) {
	var wg sync.WaitGroup
	panics := make(chan any, len(tasks))

	for _, task := range tasks {
		if task == nil {
			continue
		}
		wg.Go(func() {
			defer func() {
				if recovered := recover(); recovered != nil {
					panics <- recovered
				}
			}()
			task()
		})
	}

	wg.Wait()
	close(panics)
	if panicValue, ok := <-panics; ok {
		panic(panicValue)
	}
}
