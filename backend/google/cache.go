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

func (c *GoogleClient) cacheUserID() int64 {
	if c.UserID != 0 {
		return c.UserID
	}
	return 1
}

func cacheTTL(isRefreshable bool) time.Duration {
	if isRefreshable {
		return 90 * 24 * time.Hour
	}
	return 5 * time.Minute
}

func (c *GoogleClient) BuildCacheKey(method string, endpoint string, params url.Values, bodyBytes []byte) string {
	fullURL, err := url.JoinPath(c.BaseURL, endpoint)
	if err != nil {
		fullURL = c.BaseURL + "/" + endpoint
	}
	if len(params) > 0 {
		fullURL += "?" + params.Encode()
	}
	if len(bodyBytes) > 0 {
		sum := sha256.Sum256(bodyBytes)
		return method + " " + fullURL + "#" + hex.EncodeToString(sum[:])
	}
	return method + " " + fullURL
}

func (c *GoogleClient) ReadCache(key string) (string, bool) {
	if c.DB == nil || c.SkipCache {
		return "", false
	}

	ctx := context.Background()
	userID := c.cacheUserID()
	rawRows, err := c.DB.Query(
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
		_, _ = c.DB.Exec(
			ctx,
			`UPDATE google_cache SET expires_at = $1 WHERE user_id = $2 AND url = $3`,
			time.Now().UTC().Add(cacheTTL(true)),
			userID,
			key,
		)
	}

	return row.RawContent, true
}

func (c *GoogleClient) WriteCache(key string, rawContent string, isRefreshable bool) {
	if c.DB == nil {
		return
	}

	ctx := context.Background()
	userID := c.cacheUserID()
	expiresAt := time.Now().UTC().Add(cacheTTL(isRefreshable))
	_, _ = c.DB.Exec(
		ctx,
		`INSERT INTO google_cache (user_id, url, raw_content, expires_at, is_refreshable)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (user_id, url) DO UPDATE
		 SET raw_content = EXCLUDED.raw_content, expires_at = EXCLUDED.expires_at`,
		userID,
		key,
		rawContent,
		expiresAt,
		isRefreshable,
	)
}
