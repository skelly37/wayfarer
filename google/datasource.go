package google

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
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

func (c *GoogleHealthClient) do(method string, endpoint string, body io.Reader) (*http.Response, error) {
	fullURL, err := url.JoinPath(c.BaseURL, endpoint)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequest(method, fullURL, body)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")

	return c.HTTPClient.Do(req)
}

func (c *GoogleHealthClient) Get[T any](endpoint string) (T, error) {
	resp, err := c.do(http.MethodGet, endpoint, nil)
	var result T
	if err != nil {
		return result, err
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	err = json.Unmarshal(responseBody, &result)
	return result, err
}

func (c *GoogleHealthClient) Post[T any](client *GoogleHealthClient, endpoint string, payload interface{}) (T, error) {
	resp, err := client.do(http.MethodPost, endpoint, nil)
	var result T
	if err != nil {
		return result, err
	}
	defer resp.Body.Close()

	responseBody, _ := io.ReadAll(resp.Body)
	err = json.Unmarshal(responseBody, &result)
	return result, err
}
