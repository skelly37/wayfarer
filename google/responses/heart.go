package responses

type HeartRateZone struct {
	Min  string `json:"minBeatsPerMinute"`
	Max  string `json:"maxBeatsPerMinute"`
	Type string `json:"heartRateZoneType"`
}

type HeartRateZones []HeartRateZone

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
			AverageBeatsPerMinute float64 `json:"beatsPerMinuteAvg"`
			MinBeatsPerMinute     float64 `json:"beatsPerMinuteMin"`
			MaxBeatsPerMinute     float64 `json:"beatsPerMinuteMax"`
		} `json:"heartRate"`
	} `json:"rollupDataPoints"`
}
