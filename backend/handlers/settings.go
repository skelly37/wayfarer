package handlers

import (
	"fmt"
	"net/http"
	"strings"
	"time"
	"wayfarer/connection"
	"wayfarer/responses"
)

// GET /api/v1/settings
func Settings(d *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		uid := userID(r)
		rows, err := d.Pool.Query(r.Context(),
			`SELECT key, value, valid_from, expires_at FROM settings WHERE user_id=$1 ORDER BY key, valid_from DESC`, uid)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		items := []responses.SettingRow{}
		for rows.Next() {
			var it responses.SettingRow
			var validFrom time.Time
			var expiresAt *time.Time
			if err := rows.Scan(&it.Key, &it.Value, &validFrom, &expiresAt); err != nil {
				continue
			}
			it.ValidFrom = validFrom.UTC().Format(time.DateOnly)
			if expiresAt != nil {
				s := expiresAt.UTC().Format(time.DateOnly)
				it.ExpiresAt = &s
			}
			items = append(items, it)
		}
		writeJSON(w, http.StatusOK, responses.SettingsResponse{Items: items})
	}
}

// PUT /api/v1/settings/{key}
// - non-goal keys without validFrom (e.g. dashboard_layout_*, general prefs): overwrite in place (no history)
// - temporal keys (goal_* or explicit validFrom): replace rows >= validFrom, close active row < validFrom, insert new row
func SaveSetting(d *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		uid := userID(r)
		key := r.PathValue("key")
		if key == "" {
			WriteErr(w, http.StatusBadRequest, "key required")
			return
		}
		var inp struct {
			Value     string  `json:"value"`
			ValidFrom *string `json:"validFrom"`
		}
		if err := decode(r, &inp); err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid body")
			return
		}

		hasValidFrom := inp.ValidFrom != nil && *inp.ValidFrom != ""
		if !strings.HasPrefix(key, "goal_") && !hasValidFrom {
			tx, err := d.Pool.Begin(r.Context())
			if err != nil {
				WriteErr(w, http.StatusInternalServerError, "tx failed")
				return
			}
			defer tx.Rollback(r.Context())

			if _, err := tx.Exec(r.Context(), `DELETE FROM settings WHERE user_id=$1 AND key=$2`, uid, key); err != nil {
				WriteErr(w, http.StatusInternalServerError, "delete failed")
				return
			}
			if _, err := tx.Exec(r.Context(), `INSERT INTO settings (user_id, key, value) VALUES ($1,$2,$3)`, uid, key, inp.Value); err != nil {
				WriteErr(w, http.StatusInternalServerError, "insert failed")
				return
			}
			if err := tx.Commit(r.Context()); err != nil {
				WriteErr(w, http.StatusInternalServerError, "commit failed")
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}

		timezone := userTz(r, d, uid)
		nowLocal := time.Now().In(timezone)
		todayUTC := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, time.UTC)
		validFrom := todayUTC
		if hasValidFrom {
			t, err := time.Parse(time.DateOnly, *inp.ValidFrom)
			if err != nil {
				WriteErr(w, http.StatusBadRequest, "invalid validFrom (expected YYYY-MM-DD)")
				return
			}
			validFrom = t.UTC()
			if validFrom.After(todayUTC) {
				WriteErr(w, http.StatusBadRequest, "validFrom cannot be in the future")
				return
			}
		}

		tx, err := d.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		if _, err := tx.Exec(r.Context(),
			`DELETE FROM settings WHERE user_id=$1 AND key=$2 AND valid_from >= $3`,
			uid, key, validFrom); err != nil {
			WriteErr(w, http.StatusInternalServerError, "cleanup failed")
			return
		}

		if _, err := tx.Exec(r.Context(),
			`UPDATE settings SET expires_at=$3 WHERE user_id=$1 AND key=$2 AND valid_from < $3 AND (expires_at IS NULL OR expires_at > $3)`,
			uid, key, validFrom); err != nil {
			WriteErr(w, http.StatusConflict, fmt.Sprintf("cannot close previous setting: %v", err))
			return
		}

		res, err := tx.Exec(r.Context(),
			`UPDATE settings SET expires_at=NULL WHERE user_id=$1 AND key=$2 AND expires_at=$3 AND value=$4`,
			uid, key, validFrom, inp.Value)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "merge check failed")
			return
		}

		if res.RowsAffected() == 0 {
			if _, err := tx.Exec(r.Context(),
				`INSERT INTO settings (user_id, key, value, valid_from) VALUES ($1,$2,$3,$4)`,
				uid, key, inp.Value, validFrom); err != nil {
				WriteErr(w, http.StatusConflict, fmt.Sprintf("cannot save setting: %v", err))
				return
			}
		}

		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
