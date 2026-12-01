package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"
	"wayfarer/auth"
	"wayfarer/connection"

	"github.com/jackc/pgx/v5/pgconn"
)

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func decode(r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(nil, r.Body, 1<<20)
	return json.NewDecoder(r.Body).Decode(v)
}

func userID(r *http.Request) int64 {
	u, _ := auth.UserFrom(r.Context())
	return u.ID
}

func pathID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id, err == nil && id > 0
}

func pgCode(err error) string {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		return pe.Code
	}
	return ""
}

const (
	gymTrainingPrefix = "t-"
	pgUnique          = "23505"
	pgForeign         = "23503"
	pgExclusion       = "23P01"
)

func userTz(r *http.Request, d *connection.DBClient, uid int64) *time.Location {
	var tz string
	err := d.Pool.QueryRow(r.Context(),
		`SELECT value FROM settings WHERE user_id = $1 AND key = 'user_timezone' AND expires_at IS NULL ORDER BY valid_from DESC LIMIT 1`,
		uid).Scan(&tz)
	if err == nil {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	if header := r.Header.Get("X-Timezone"); header != "" {
		if loc, err := time.LoadLocation(header); err == nil {
			return loc
		}
	}
	return time.UTC
}

func dayRange(r *http.Request, loc *time.Location) (start, end *time.Time, from, toExcl string, err error) {
	if param := r.URL.Query().Get("from"); param != "" {
		t, e := time.ParseInLocation(time.DateOnly, param, loc)
		if e != nil {
			return nil, nil, "", "", fmt.Errorf("invalid from")
		}
		start, from = &t, param
	}

	if param := r.URL.Query().Get("to"); param != "" {
		t, e := time.ParseInLocation(time.DateOnly, param, loc)
		if e != nil {
			return nil, nil, "", "", fmt.Errorf("invalid to")
		}
		t = t.AddDate(0, 0, 1)
		end, toExcl = &t, t.Format(time.DateOnly)
	}

	return
}

func optInt(r *http.Request, name string) *int64 {
	if val, err := strconv.ParseInt(r.URL.Query().Get(name), 10, 64); err == nil {
		return &val
	}
	return nil
}

func WriteErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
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
				if r := recover(); r != nil {
					panics <- r
				}
			}()
			task()
		})
	}

	wg.Wait()
	close(panics)
	if p, ok := <-panics; ok {
		panic(p)
	}
}
