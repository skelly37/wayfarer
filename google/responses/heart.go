package responses

type HeartRateZones struct {
	Min  string `json:"minBeatsPerMinute"`
	Max  string `json:"maxBeatsPerMinute"`
	Type string `json:"heartRateZoneType"`
}

type HeartRateZonesResponse struct {
	Points []struct {
		Body struct {
			Date           `json:"date"`
			HeartRateZones `json:"heartRateZones"`
		} `json:"dailyHeartRateZones"`
	} `json:"dataPoints"`
}

type HeartRateResponse struct {
	Points []struct {
		StartTime string `json:"startTime"`
		EndTime   string `json:"endTime"`
		HeartRate struct {
			AverageBeatsPerMinute string `json:"beatsPerMinuteAvg"`
			MinBeatsPerMinute     string `json:"beatsPerMinuteMax"`
			MaxBeatsPerMinute     string `json:"beatsPerMinuteMin"`
		} `json:"heartRate"`
	} `json:"rollupDataPoints"`
}
