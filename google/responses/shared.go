package responses

type Interval struct {
	StartTime      string `json:"startTime"`
	StartUtcOffset string `json:"startUtcOffset"`
	EndTime        string `json:"endTime"`
	EndUtcOffset   string `json:"endUtcOffset"`
}

type Date struct {
	Year  int `json:"year"`
	Month int `json:"month"`
	Day   int `json:"day"`
}
