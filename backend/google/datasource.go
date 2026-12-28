package google

// TODO: better handling of errors, some logging, more info before panic

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"iter"
	"maps"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	responses "wayfarer/google/responses"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	defaultHTTPTimeout    = 30 * time.Second
	maxConcurrentRequests = 6
	maxRetries            = 4
	baseBackoff           = 500 * time.Millisecond
	maxBackoff            = 8 * time.Second
	maxRetryAfter         = 15 * time.Second
)

type UpstreamError struct {
	Err error
}

func (e UpstreamError) Error() string { return e.Err.Error() }

func (client *GoogleClient) do(method string, endpoint string, body io.Reader, params url.Values) (*http.Response, error) {
	fullURL, err := url.JoinPath(client.BaseURL, endpoint)
	if err != nil {
		return nil, err
	}

	if client.TokenSource == nil {
		return nil, fmt.Errorf("no token source configured")
	}
	token, err := client.TokenSource(context.Background())
	if err != nil {
		return nil, err
	}

	request, err := http.NewRequest(method, fullURL, body)
	if err != nil {
		return nil, err
	}

	if len(params) > 0 {
		request.URL.RawQuery = params.Encode()
	}

	request.Header.Set("Authorization", "Bearer "+token)

	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}

	return client.HTTPClient.Do(request)
}

func isRetryableStatus(status int) bool {
	return status == http.StatusTooManyRequests ||
		status == http.StatusInternalServerError ||
		status == http.StatusBadGateway ||
		status == http.StatusServiceUnavailable ||
		status == http.StatusGatewayTimeout
}

func retryDelay(attempt int, retryAfterHeader string) time.Duration {
	if trimmed := strings.TrimSpace(retryAfterHeader); trimmed != "" {
		if seconds, err := strconv.Atoi(trimmed); err == nil && seconds > 0 {
			return min(time.Duration(seconds)*time.Second, maxRetryAfter)
		}
	}
	base := min(baseBackoff<<attempt, maxBackoff)
	half := base / 2
	return half + rand.N(half+1)
}

func (client *GoogleClient) doAttempt(method string, endpoint string, bodyBytes []byte, params url.Values) ([]byte, int, string, error) {
	if client.concurrencyLimiter != nil {
		client.concurrencyLimiter <- struct{}{}
		defer func() { <-client.concurrencyLimiter }()
	}

	var body io.Reader
	if bodyBytes != nil {
		body = bytes.NewReader(bodyBytes)
	}
	response, err := client.do(method, endpoint, body, params)
	if err != nil {
		return nil, 0, "", err
	}
	defer func() { _ = response.Body.Close() }()

	responseBody, readErr := io.ReadAll(response.Body)
	retryAfter := response.Header.Get("Retry-After")
	status := response.StatusCode
	if readErr != nil {
		return nil, status, retryAfter, readErr
	}
	return responseBody, status, retryAfter, nil
}

func (client *GoogleClient) doWithRetry(method string, endpoint string, bodyBytes []byte, params url.Values) ([]byte, int, error) {
	for attempt := range maxRetries + 1 {
		responseBody, status, retryAfter, err := client.doAttempt(method, endpoint, bodyBytes, params)
		if err != nil {
			if attempt < maxRetries {
				time.Sleep(retryDelay(attempt, retryAfter))
				continue
			}
			return nil, status, err
		}
		if isRetryableStatus(status) && attempt < maxRetries {
			time.Sleep(retryDelay(attempt, retryAfter))
			continue
		}
		return responseBody, status, nil
	}
	return nil, 0, fmt.Errorf("%s %s exceeded retry attempts", method, endpoint)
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

	concurrencyLimiter chan struct{}
}

func NewGoogleClient(baseURL string, pool *pgxpool.Pool) *GoogleClient {
	return &GoogleClient{
		BaseURL:            baseURL,
		HTTPClient:         &http.Client{Timeout: defaultHTTPTimeout},
		DB:                 pool,
		concurrencyLimiter: make(chan struct{}, maxConcurrentRequests),
	}
}

func (client *GoogleClient) ForUser(userID int64, tokenSource func(ctx context.Context) (string, error)) *GoogleClient {
	cloned := *client
	cloned.UserID = userID
	cloned.TokenSource = tokenSource
	return &cloned
}

func (client *GoogleClient) WithoutCache() *GoogleClient {
	cloned := *client
	cloned.SkipCache = true
	return &cloned
}

func (client *GoogleClient) WithRefreshable(refreshable bool) *GoogleClient {
	cloned := *client
	cloned.Refreshable = refreshable
	return &cloned
}

func (client *GoogleClient) Get[T any](endpoint string, params url.Values) T {
	var result T
	cacheKey := client.BuildCacheKey(http.MethodGet, endpoint, params, nil)
	if cached, ok := client.ReadCache(cacheKey); ok {
		if err := json.Unmarshal([]byte(cached), &result); err == nil {
			return result
		}
	}

	responseBody, status, err := client.doWithRetry(http.MethodGet, endpoint, nil, params)
	if err != nil {
		panic(UpstreamError{Err: fmt.Errorf("GET %s failed: %w", endpoint, err)})
	}
	if status < 200 || status >= 300 {
		panic(UpstreamError{Err: fmt.Errorf("GET %s failed with status %d: %s", endpoint, status, string(responseBody))})
	}
	if err := json.Unmarshal(responseBody, &result); err != nil {
		panic(UpstreamError{Err: fmt.Errorf("GET %s decode failed: %w", endpoint, err)})
	}
	client.WriteCache(cacheKey, string(responseBody), client.Refreshable)
	return result
}

func (client *GoogleClient) Post[T any](endpoint string, payload io.Reader, params url.Values) T {
	var bodyBytes []byte
	if payload != nil {
		var err error
		bodyBytes, err = io.ReadAll(payload)
		if err != nil {
			panic(UpstreamError{Err: fmt.Errorf("POST %s read payload failed: %w", endpoint, err)})
		}
	}

	var result T
	cacheKey := client.BuildCacheKey(http.MethodPost, endpoint, params, bodyBytes)
	if cached, ok := client.ReadCache(cacheKey); ok {
		if err := json.Unmarshal([]byte(cached), &result); err == nil {
			return result
		}
	}

	responseBody, status, err := client.doWithRetry(http.MethodPost, endpoint, bodyBytes, params)
	if err != nil {
		panic(UpstreamError{Err: fmt.Errorf("POST %s failed: %w", endpoint, err)})
	}
	if status < 200 || status >= 300 {
		panic(UpstreamError{Err: fmt.Errorf("POST %s failed with status %d: %s", endpoint, status, string(responseBody))})
	}
	if err := json.Unmarshal(responseBody, &result); err != nil {
		panic(UpstreamError{Err: fmt.Errorf("POST %s decode failed: %w", endpoint, err)})
	}
	client.WriteCache(cacheKey, string(responseBody), client.Refreshable)
	return result
}

func (client *GoogleClient) GetTcxRaw(exerciseId string) []byte {
	endpoint := Tcx(exerciseId)
	params := TcxParams()
	cacheKey := client.BuildCacheKey(http.MethodGet, endpoint, params, nil)
	if cached, ok := client.ReadCache(cacheKey); ok {
		return []byte(cached)
	}

	responseBody, status, err := client.doWithRetry(http.MethodGet, endpoint, nil, params)
	if err != nil {
		panic(UpstreamError{Err: fmt.Errorf("GET TCX %s failed: %w", endpoint, err)})
	}
	if status < 200 || status >= 300 {
		panic(UpstreamError{Err: fmt.Errorf("GET TCX %s failed with status %d: %s", endpoint, status, string(responseBody))})
	}

	client.WriteCache(cacheKey, string(responseBody), true)
	return responseBody
}

func (client *GoogleClient) GetTcx(exerciseId string) responses.ExerciseTcx {
	raw := client.GetTcxRaw(exerciseId)
	var result responses.ExerciseTcx
	if err := xml.Unmarshal(raw, &result); err != nil {
		panic(UpstreamError{Err: fmt.Errorf("GET TCX %s decode failed: %w", exerciseId, err)})
	}
	return result
}

func DateChunks(start, end time.Time, maxDays int) iter.Seq2[time.Time, time.Time] {
	return func(yield func(time.Time, time.Time) bool) {
		if maxDays <= 0 {
			return
		}
		for chunkStart := start; chunkStart.Before(end); {
			chunkEnd := chunkStart.AddDate(0, 0, maxDays)
			if chunkEnd.After(end) {
				chunkEnd = end
			}
			if !yield(chunkStart, chunkEnd) {
				return
			}
			chunkStart = chunkEnd
		}
	}
}

func ListAll[T any](client *GoogleClient, endpoint string, baseParams url.Values) []T {
	var all []T
	token := ""
	for {
		params := maps.Clone(baseParams)
		if token != "" {
			if params == nil {
				params = url.Values{}
			}
			params.Set("pageToken", token)
		}
		response := client.Get[responses.ListResponse[T]](endpoint, params)
		all = append(all, response.Points...)
		if response.NextPageToken == "" {
			break
		}
		token = response.NextPageToken
	}
	return all
}

func ListChunked[T any](
	client *GoogleClient,
	dataType string,
	start, end time.Time,
	maxDays int,
	todayDate string,
	buildFilter func(chunkStart, chunkEnd time.Time) string,
) []T {
	var all []T
	endpoint := List(dataType)
	for chunkStart, chunkEnd := range DateChunks(start, end, maxDays) {
		refreshable := chunkEnd.Format(time.DateOnly) <= todayDate
		filter := buildFilter(chunkStart, chunkEnd)
		points := ListAll[T](client.WithRefreshable(refreshable), endpoint, Filter(filter))
		all = append(all, points...)
	}
	return all
}

func DailyRollUpAll[T any](client *GoogleClient, endpoint string, start, end responses.Date) []T {
	var all []T
	token := ""
	for {
		response := client.Post[responses.RollupResponse[T]](endpoint, DailyRollUpBodyPaged(start, end, token), nil)
		all = append(all, response.Points...)
		if response.NextPageToken == "" {
			break
		}
		token = response.NextPageToken
	}
	return all
}

func toResponseDate(date time.Time) responses.Date {
	return responses.Date{
		Year:  int64(date.Year()),
		Month: int64(date.Month()),
		Day:   int64(date.Day()),
	}
}

func DailyRollUpChunked[T any](client *GoogleClient, dataType string, start, end time.Time, maxDays int, todayDate string) []T {
	var all []T
	endpoint := DailyRollUp(dataType)
	for chunkStart, chunkEnd := range DateChunks(start, end, maxDays) {
		refreshable := chunkEnd.Format(time.DateOnly) <= todayDate
		points := DailyRollUpAll[T](client.WithRefreshable(refreshable), endpoint, toResponseDate(chunkStart), toResponseDate(chunkEnd))
		all = append(all, points...)
	}
	return all
}

func RollUpAll[T any](client *GoogleClient, endpoint string, start, end time.Time, windowSeconds int) []T {
	var all []T
	token := ""
	startTime := start.UTC().Format(time.RFC3339)
	endTime := end.UTC().Format(time.RFC3339)
	for {
		response := client.Post[responses.RollupResponse[T]](endpoint, RollUpBodyPaged(startTime, endTime, windowSeconds, token), nil)
		all = append(all, response.Points...)
		if response.NextPageToken == "" {
			break
		}
		token = response.NextPageToken
	}
	return all
}
