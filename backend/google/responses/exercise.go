package responses

type ExerciseBody struct {
	Interval Interval `json:"interval"`
	Type     string   `json:"exerciseType"`
	Name     string   `json:"displayName"`
	Events   []struct {
		Time   string `json:"eventTime"`
		Offset string `json:"eventUtcOffset"`
		Type   string `json:"exerciseEventType"`
	} `json:"exerciseEvents"`
	Metrics struct {
		// walk, hike, treadmill, run
		Distance *int64  `json:"distanceMillimeters"`
		Steps    *string `json:"steps"`
		// hike, run
		Elevation *int64 `json:"elevationGainMillimeters"`
		// swim
		SwimLengths *int64 `json:"totalSwimLengths"`
	} `json:"metricsSummary"`
	Metadata ExerciseMetadata `json:"exerciseMetadata"`
	// run
	Splits []struct {
		Interval
		Type    string `json:"splitType"`
		Metrics struct {
			Distance *int64 `json:"distanceMillimeters"`
		} `json:"metricsSummary"`
	} `json:"splits"`
}

type ExerciseMetadata struct {
	Gps        *bool   `json:"hasGps"`
	PoolLength *string `json:"poolLengthMillimeters"`
}

type ExercisePoint struct {
	// users/me/dataTypes/exercise/dataPoints/<id>
	Name   string       `json:"name"`
	Body   ExerciseBody `json:"exercise"`
	Source struct {
		RecordingMethod string `json:"recordingMethod"`
		Device          struct {
			Factor      string `json:"formFactor"`
			DisplayName string `json:"displayName"`
		} `json:"device"`
	} `json:"dataSource"`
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
							Bpm int64 `xml:"Value"`
						} `xml:"HeartRateBpm"`
					} `xml:"Trackpoint"`
				} `xml:"Track"`
			} `xml:"Lap"`
		} `xml:"Activity"`
	} `xml:"Activities"`
}
