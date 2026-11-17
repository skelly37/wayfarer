package responses

type ListResponse[T any] struct {
	Points        []T    `json:"dataPoints"`
	NextPageToken string `json:"nextPageToken"`
}

type RollupResponse[T any] struct {
	Points        []T    `json:"rollupDataPoints"`
	NextPageToken string `json:"nextPageToken"`
}
