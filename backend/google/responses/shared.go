package responses

import "fmt"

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

func (date Date) ISO() string {
	if date.Year == 0 || date.Month == 0 || date.Day == 0 {
		return ""
	}
	return fmt.Sprintf("%04d-%02d-%02d", date.Year, date.Month, date.Day)
}
