package google

// TODO: better handling of errors, some logging, more info before panic

import (
	"encoding/json"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	responses "wayfarer/google/responses"
)

type GoogleHealthClient struct {
	BaseURL    string
	Token      string
	HTTPClient *http.Client
}

func NewGoogleHealthClient(baseURL string, token string) *GoogleHealthClient {
	return &GoogleHealthClient{
		BaseURL:    baseURL,
		Token:      token,
		HTTPClient: &http.Client{},
	}
}

func (c *GoogleHealthClient) do(method string, endpoint string, body io.Reader, params url.Values) (*http.Response, error) {
	fullURL, err := url.JoinPath(c.BaseURL, endpoint)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequest(method, fullURL, body)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Authorization", "Bearer "+c.Token)

	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	req.URL.RawQuery = params.Encode()

	return c.HTTPClient.Do(req)
}

func (c *GoogleHealthClient) Get[T any](endpoint string, params url.Values) T {
	resp, err := c.do(http.MethodGet, endpoint, nil, params)
	var result T
	if err != nil {
		panic("GET failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	err = json.Unmarshal(responseBody, &result)
	if err != nil {
		panic("GET failed: " + err.Error())
	}
	return result
}

func (c *GoogleHealthClient) Post[T any](endpoint string, payload io.Reader, params url.Values) T {
	resp, err := c.do(http.MethodPost, endpoint, payload, params)
	var result T
	if err != nil {
		panic("POST failed: " + err.Error())
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	err = json.Unmarshal(responseBody, &result)
	if err != nil {
		panic("POST failed: " + err.Error())
	}
	return result
}

func (c *GoogleHealthClient) GetTcx(exerciseId string) responses.ExerciseTcx {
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
