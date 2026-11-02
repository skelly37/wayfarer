package responses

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

type ExerciseMetadata struct {
	Gps        *bool   `json:"hasGps"`
	PoolLength *string `json:"poolLengthMillimeters"`
}

type ExerciseResponse struct {
	Points []struct {
		Body     ExerciseBody     `json:"exercise"`
		Metadata ExerciseMetadata `json:"exerciseMetadata"`
		Source   struct {
			RecordingMethod string `json:"recordingMethod"`
			Device          struct {
				Factor      string `json:"formFactor"`
				DisplayName string `json:"displayName"`
			} `json:"device"`
		} `json:"dataSource"`
	} `json:"dataPoints"`
}

type ExerciseTcx struct {
	Activities struct {
		Activity []struct {
			Laps []struct {
				Tracks []struct {
					Trackpoints []struct {
						Time     string `xml:"Time"`
						Position struct {
							Latitude  float64 `xml:"LatitudeDegrees"`
							Longitude float64 `xml:"LongitudeDegrees"`
						} `xml:"Position"`
						Altitude  float64 `xml:"AltitudeMeters"`
						HeartRate struct {
							Bpm int `xml:"Value"`
						} `xml:"HeartRateBpm"`
					} `xml:"Trackpoint"`
				} `xml:"Track"`
			} `xml:"Lap"`
		} `xml:"Activity"`
	} `xml:"Activities"`
}
