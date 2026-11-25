package google

// TODO: better handling of errors, some logging, more info before panic
// TODO: handle rate limiting (exp. backoff)

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"wayfarer/db"
	responses "wayfarer/google/responses"
)

type GoogleClient struct {
	BaseURL    string
	Token      string
	HTTPClient *http.Client
	DB         *db.Client
	UserID     int64
}

func NewGoogleClient(baseURL string, token string, dbClient *db.Client) *GoogleClient {
	return &GoogleClient{
		BaseURL:    baseURL,
		Token:      token,
		HTTPClient: &http.Client{},
		DB:         dbClient,
	}
}

func (c *GoogleClient) do(method string, endpoint string, body io.Reader, params url.Values) (*http.Response, error) {
	fullURL, err := url.JoinPath(c.BaseURL, endpoint)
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

	req.Header.Set("Authorization", "Bearer "+c.Token)

	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	req.URL.RawQuery = params.Encode()

	return c.HTTPClient.Do(req)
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
	c.WriteCache(cacheKey, string(responseBody), false)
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
	c.WriteCache(cacheKey, string(responseBody), false)
	return result
}

func (c *GoogleClient) GetTcx(exerciseId string) responses.ExerciseTcx {
	endpoint := Tcx(exerciseId)
	params := TcxParams()
	var result responses.ExerciseTcx
	cacheKey := c.BuildCacheKey(http.MethodGet, endpoint, params, nil)
	if cached, ok := c.ReadCache(cacheKey); ok {
		if err := xml.Unmarshal([]byte(cached), &result); err == nil {
			return result
		}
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

	err = xml.Unmarshal(responseBody, &result)
	if err != nil {
		panic("GET TCX failed: " + err.Error())
	}
	c.WriteCache(cacheKey, string(responseBody), true)
	return result
}
