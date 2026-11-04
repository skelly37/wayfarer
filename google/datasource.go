package google

// TODO: better handling of errors, some logging, more info before panic
// TODO: handle rate limiting (exp. backoff)
// TODO: cache requests responses in a db

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	responses "wayfarer/google/responses"
)

type GoogleClient struct {
	BaseURL    string
	Token      string
	HTTPClient *http.Client
}

func NewGoogleClient(baseURL string, token string) *GoogleClient {
	return &GoogleClient{
		BaseURL:    baseURL,
		Token:      token,
		HTTPClient: &http.Client{},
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
	resp, err := c.do(http.MethodGet, endpoint, nil, params)
	var result T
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
	return result
}

func (c *GoogleClient) Post[T any](endpoint string, payload io.Reader, params url.Values) T {
	var bodyBytes []byte
	var r io.Reader = payload
	if payload != nil {
		bodyBytes, _ = io.ReadAll(payload)
		r = bytes.NewReader(bodyBytes)
	}
	resp, err := c.do(http.MethodPost, endpoint, r, params)
	var result T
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
	return result
}

func (c *GoogleClient) GetTcx(exerciseId string) responses.ExerciseTcx {
	resp, err := c.do(http.MethodGet, Tcx(exerciseId), nil, TcxParams())
	var result responses.ExerciseTcx
	if err != nil {
		panic("GET TCX failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)

	err = xml.Unmarshal(responseBody, &result)
	if err != nil {
		panic("GET TCX failed: " + err.Error())
	}
	return result
}
