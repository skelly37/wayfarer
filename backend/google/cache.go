package google

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"
)

type googleCacheRow struct {
	RawContent    string    `db:"raw_content"`
	ExpiresAt     time.Time `db:"expires_at"`
	IsRefreshable bool      `db:"is_refreshable"`
}

func (client *GoogleClient) cacheUserID() int64 {
	if client.UserID != 0 {
		return client.UserID
	}
	return 1
}

func cacheTTL(isRefreshable bool) time.Duration {
	if isRefreshable {
		return 90 * 24 * time.Hour
	}
	return 5 * time.Minute
}

func (client *GoogleClient) BuildCacheKey(method string, endpoint string, params url.Values, bodyBytes []byte) string {
	fullURL, err := url.JoinPath(client.BaseURL, endpoint)
	if err != nil {
		fullURL = client.BaseURL + "/" + endpoint
	}
	if len(params) > 0 {
		fullURL += "?" + params.Encode()
	}
	if len(bodyBytes) > 0 {
		hash := sha256.Sum256(bodyBytes)
		return method + " " + fullURL + "#" + hex.EncodeToString(hash[:])
	}
	return method + " " + fullURL
}

func (client *GoogleClient) ReadCache(key string) (string, bool) {
	if client.DB == nil || client.SkipCache {
		return "", false
	}

	ctx := context.Background()
	userID := client.cacheUserID()
	rawRows, err := client.DB.Query(
		ctx,
		`SELECT raw_content, expires_at, is_refreshable FROM google_cache WHERE user_id = $1 AND url = $2 AND expires_at > now()`,
		userID,
		key,
	)
	if err != nil {
		return "", false
	}
	rows, err := pgx.CollectRows(rawRows, pgx.RowToStructByName[googleCacheRow])
	if err != nil || len(rows) == 0 {
		return "", false
	}

	row := rows[0]
	if row.IsRefreshable {
		_, _ = client.DB.Exec(
			ctx,
			`UPDATE google_cache SET expires_at = $1 WHERE user_id = $2 AND url = $3`,
			time.Now().UTC().Add(cacheTTL(true)),
			userID,
			key,
		)
	}

	return row.RawContent, true
}

func (client *GoogleClient) WriteCache(key string, rawContent string, isRefreshable bool) {
	if client.DB == nil {
		return
	}

	ctx := context.Background()
	userID := client.cacheUserID()
	expiresAt := time.Now().UTC().Add(cacheTTL(isRefreshable))
	_, _ = client.DB.Exec(
		ctx,
		`INSERT INTO google_cache (user_id, url, raw_content, expires_at, is_refreshable)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (user_id, url) DO UPDATE
		 SET raw_content = EXCLUDED.raw_content,
		     expires_at = EXCLUDED.expires_at`,
		userID,
		key,
		rawContent,
		expiresAt,
		isRefreshable,
	)
}
