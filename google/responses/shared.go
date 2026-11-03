package responses

type Interval struct {
	StartTime      string `json:"startTime"`
	StartUtcOffset string `json:"startUtcOffset"`
	EndTime        string `json:"endTime"`
	EndUtcOffset   string `json:"endUtcOffset"`
}

type Date struct {
	Year  int64 `json:"year"`
	Month int64 `json:"month"`
	Day   int64 `json:"day"`
}
