package responses

type HeartRateZone struct {
	Min  string `json:"minBeatsPerMinute"`
	Max  string `json:"maxBeatsPerMinute"`
	Type string `json:"heartRateZoneType"`
}

type HeartRateZones []HeartRateZone

type HeartRateZonesPoint struct {
	Body struct {
		Date           `json:"date"`
		HeartRateZones `json:"heartRateZones"`
	} `json:"dailyHeartRateZones"`
}

type HeartRatePoint struct {
	StartTime string `json:"startTime"`
	EndTime   string `json:"endTime"`
	HeartRate struct {
		AverageBeatsPerMinute float64 `json:"beatsPerMinuteAvg"`
		MinBeatsPerMinute     float64 `json:"beatsPerMinuteMin"`
		MaxBeatsPerMinute     float64 `json:"beatsPerMinuteMax"`
	} `json:"heartRate"`
}

type HeartRateDailyRollupPoint struct {
	Start struct {
		Date `json:"date"`
	} `json:"civilStartTime"`
	End struct {
		Date `json:"date"`
	} `json:"civilEndTime"`
	HeartRate struct {
		AverageBeatsPerMinute float64 `json:"beatsPerMinuteAvg"`
		MinBeatsPerMinute     float64 `json:"beatsPerMinuteMin"`
		MaxBeatsPerMinute     float64 `json:"beatsPerMinuteMax"`
	} `json:"heartRate"`
}

type TimeInHeartRateZoneEntry struct {
	Zone     string `json:"heartRateZone"`
	Duration string `json:"duration"`
}

type TimeInHeartRateZoneDailyRollupPoint struct {
	Start struct {
		Date `json:"date"`
	} `json:"civilStartTime"`
	End struct {
		Date `json:"date"`
	} `json:"civilEndTime"`
	TimeInHeartRateZone struct {
		Zones []TimeInHeartRateZoneEntry `json:"timeInHeartRateZones"`
	} `json:"timeInHeartRateZone"`
}
