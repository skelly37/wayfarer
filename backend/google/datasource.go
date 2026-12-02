package google

// TODO: better handling of errors, some logging, more info before panic
// TODO: handle rate limiting (exp. backoff)

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
	responses "wayfarer/google/responses"

	"github.com/jackc/pgx/v5/pgxpool"
)

func (c *GoogleClient) do(method string, endpoint string, body io.Reader, params url.Values) (*http.Response, error) {
	fullURL, err := url.JoinPath(c.BaseURL, endpoint)
	if err != nil {
		return nil, err
	}

	if c.TokenSource == nil {
		return nil, fmt.Errorf("no token source configured")
	}
	token, err := c.TokenSource(context.Background())
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequest(method, fullURL, body)
	if err != nil {
		return nil, err
	}

	if len(params) > 0 {
		req.URL.RawQuery = params.Encode()
	}

	req.Header.Set("Authorization", "Bearer "+token)

	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	req.URL.RawQuery = params.Encode()

	return c.HTTPClient.Do(req)
}

type GoogleClient struct {
	BaseURL    string
	HTTPClient *http.Client
	DB         *pgxpool.Pool
	UserID     int64

	// Refreshes the token if needed
	TokenSource func(ctx context.Context) (string, error)
	// ?refresh=true. Does not read the cache, but still writes to it
	SkipCache bool
	// Refreshable? 90-day TTL : 5-minute TTL
	Refreshable bool
}

func NewGoogleClient(baseURL string, pool *pgxpool.Pool) *GoogleClient {
	return &GoogleClient{
		BaseURL:    baseURL,
		HTTPClient: &http.Client{},
		DB:         pool,
	}
}

func (c *GoogleClient) ForUser(userID int64, tokenSource func(ctx context.Context) (string, error)) *GoogleClient {
	client := *c
	client.UserID = userID
	client.TokenSource = tokenSource
	return &client
}

func (c *GoogleClient) WithoutCache() *GoogleClient {
	client := *c
	client.SkipCache = true
	return &client
}

func (c *GoogleClient) WithRefreshable(refreshable bool) *GoogleClient {
	client := *c
	client.Refreshable = refreshable
	return &client
}

func (c *GoogleClient) Get[T any](endpoint string, params url.Values) T {
	var result T
	cacheKey := c.BuildCacheKey(http.MethodGet, endpoint, params, nil)
	if cached, ok := c.ReadCache(cacheKey); ok {
		if err := json.Unmarshal([]byte(cached), &result); err == nil {
			return result
		}
	}

	resp, err := c.do(http.MethodGet, endpoint, nil, params)
	if err != nil {
		panic("GET failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		panic(fmt.Sprintf("GET %s failed with status %d: %s", endpoint, resp.StatusCode, string(responseBody)))
	}
	err = json.Unmarshal(responseBody, &result)
	if err != nil {
		panic("GET failed: " + err.Error())
	}
	c.WriteCache(cacheKey, string(responseBody), c.Refreshable)
	return result
}

func (c *GoogleClient) Post[T any](endpoint string, payload io.Reader, params url.Values) T {
	var bodyBytes []byte
	var r io.Reader = payload
	if payload != nil {
		bodyBytes, _ = io.ReadAll(payload)
		r = bytes.NewReader(bodyBytes)
	}

	var result T
	cacheKey := c.BuildCacheKey(http.MethodPost, endpoint, params, bodyBytes)
	if cached, ok := c.ReadCache(cacheKey); ok {
		if err := json.Unmarshal([]byte(cached), &result); err == nil {
			return result
		}
	}

	resp, err := c.do(http.MethodPost, endpoint, r, params)
	if err != nil {
		panic("POST failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		panic(fmt.Sprintf("POST %s failed with status %d: %s", endpoint, resp.StatusCode, string(responseBody)))
	}
	err = json.Unmarshal(responseBody, &result)
	if err != nil {
		panic("POST failed: " + err.Error())
	}
	c.WriteCache(cacheKey, string(responseBody), c.Refreshable)
	return result
}

func (c *GoogleClient) GetTcxRaw(exerciseId string) []byte {
	endpoint := Tcx(exerciseId)
	params := TcxParams()
	cacheKey := c.BuildCacheKey(http.MethodGet, endpoint, params, nil)
	if cached, ok := c.ReadCache(cacheKey); ok {
		return []byte(cached)
	}

	resp, err := c.do(http.MethodGet, endpoint, nil, params)
	if err != nil {
		panic("GET TCX failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		panic(fmt.Sprintf("GET TCX %s failed with status %d: %s", endpoint, resp.StatusCode, string(responseBody)))
	}

	c.WriteCache(cacheKey, string(responseBody), true)
	return responseBody
}

func (c *GoogleClient) GetTcx(exerciseId string) responses.ExerciseTcx {
	raw := c.GetTcxRaw(exerciseId)
	var result responses.ExerciseTcx
	if err := xml.Unmarshal(raw, &result); err != nil {
		panic("GET TCX failed: " + err.Error())
	}
	return result
}

func ListAll[T any](c *GoogleClient, endpoint string, baseParams url.Values) []T {
	var all []T
	token := ""
	for {
		params := make(url.Values, len(baseParams)+1)
		for k, v := range baseParams {
			params[k] = v
		}
		if token != "" {
			params.Set("pageToken", token)
		}
		resp := c.Get[responses.ListResponse[T]](endpoint, params)
		all = append(all, resp.Points...)
		if resp.NextPageToken == "" {
			break
		}
		token = resp.NextPageToken
	}
	return all
}

func DailyRollUpAll[T any](c *GoogleClient, endpoint string, start, end responses.Date) []T {
	var all []T
	token := ""
	for {
		resp := c.Post[responses.RollupResponse[T]](endpoint, DailyRollUpBodyPaged(start, end, token), nil)
		all = append(all, resp.Points...)
		if resp.NextPageToken == "" {
			break
		}
		token = resp.NextPageToken
	}
	return all
}

func RollUpAll[T any](c *GoogleClient, endpoint string, start, end time.Time, windowSeconds int) []T {
	var all []T
	token := ""
	startStr := start.UTC().Format(time.RFC3339)
	endStr := end.UTC().Format(time.RFC3339)
	for {
		resp := c.Post[responses.RollupResponse[T]](endpoint, RollUpBodyPaged(startStr, endStr, windowSeconds, token), nil)
		all = append(all, resp.Points...)
		if resp.NextPageToken == "" {
			break
		}
		token = resp.NextPageToken
	}
	return all
}
