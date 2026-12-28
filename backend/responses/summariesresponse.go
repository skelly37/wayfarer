package responses

type DaySleepAggregate struct {
	StartTime    string  `json:"startTime"`
	EndTime      string  `json:"endTime"`
	InBedSeconds float64 `json:"inBedSeconds"`
	DeepSeconds  float64 `json:"deepSeconds"`
	RemSeconds   float64 `json:"remSeconds"`
	LightSeconds float64 `json:"lightSeconds"`
	AwakeSeconds float64 `json:"awakeSeconds"`
}

type DayHeartRateAggregate struct {
	Average     *float64           `json:"average"`
	Min         *float64           `json:"min"`
	Max         *float64           `json:"max"`
	Resting     *int64             `json:"resting"`
	ZoneSeconds map[string]float64 `json:"zoneSeconds"`
}

type DayVitalsAggregate struct {
	HeartRateVariability *float64 `json:"heartRateVariability"`
	AverageSaturation    *float64 `json:"averageSaturation"`
	MinSaturation        *float64 `json:"minSaturation"`
	MaxSaturation        *float64 `json:"maxSaturation"`
	BreathsPerMinute     *float64 `json:"breathsPerMinute"`
}

type DayAggregate struct {
	Date                        string                 `json:"date"`
	Steps                       *int64                 `json:"steps"`
	DistanceMillimeters         *int64                 `json:"distanceMillimeters"`
	ActivityDistanceMillimeters *int64                 `json:"activityDistanceMillimeters"`
	Sleep                       *DaySleepAggregate     `json:"sleep"`
	HeartRate                   *DayHeartRateAggregate `json:"heartRate"`
	Vitals                      *DayVitalsAggregate    `json:"vitals"`
}

type SummariesResponse struct {
	Days []DayAggregate `json:"days"`
}
