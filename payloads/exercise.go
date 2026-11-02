package payloads

type ExerciseBody struct {
	Interval Interval `json:"interval"`
	Type     string   `json:"exerciseType"`
	Name     string   `json:"displayName"`
	Events   []struct {
		Time   string `json:"eventTime"`
		Offset string `json:"utcOffset"`
		Type   string `json:"exerciseEventType"`
	} `json:"exerciseEvents"`
	Metrics struct {
		// walk, hike, treadmill, run
		Distance *int    `json:"distanceMillimeters"`
		Steps    *string `json:"steps"`
		// hike, run
		Elevation *int `json:"elevationGainMillimeters"`
		// swim
		SwimLengths *int `json:"totalSwimLengths"`
	} `json:"metricsSummary"`
	// run
	Splits *[]struct {
		*Interval
		Type    *string `json:"splitType"`
		Metrics *struct {
			Distance *int `json:"distanceMillimeters"`
		}
	} `json:"splits"`
}

type ExerciseResponse struct {
	Points []struct {
		Body     ExerciseBody `json:"exercise"`
		Metadata struct {
			Gps        *bool   `json:"hasGps"`
			PoolLength *string `json:"poolLengthMillimeters"`
		} `json:"exerciseMetadata"`
		Source struct {
			RecordingMethod string `json:"recordingMethod"`
			Device          struct {
				Factor      string `json:"formFactor"`
				DisplayName string `json:"displayName"`
			} `json:"device"`
		} `json:"dataSource"`
	} `json:"dataPoints"`
}
