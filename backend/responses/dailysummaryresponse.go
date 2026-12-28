package responses

import google "wayfarer/google/responses"

type Sleep struct {
	google.Interval `json:"interval"`
	IsMainSleep     bool                `json:"mainSleep"`
	Stages          []google.SleepStage `json:"stages"`
}

type HeartRateReading struct {
	Start   string  `json:"start"`
	End     string  `json:"end"`
	Average float64 `json:"average"`
	Min     float64 `json:"min"`
	Max     float64 `json:"max"`
}
type HeartRate struct {
	Readings              []HeartRateReading `json:"readings"`
	google.HeartRateZones `json:"zones"`
	Min                   float64 `json:"min"`
	Max                   float64 `json:"max"`
}

type DailyVitals struct {
	BreathsPerMinute     float64 `json:"breathsPerMinute"`
	HeartRateVariability float64 `json:"heartRateVariability"`
	AverageSaturation    float64 `json:"averageSaturation"`
	MinSaturation        float64 `json:"minSaturation"`
	MaxSaturation        float64 `json:"maxSaturation"`
	RestingHeartRate     int64   `json:"restingHeartRate"`
}

type DailyStatsTimePoint struct {
	StartTime     string `json:"startTime"`
	EndTime       string `json:"endTime"`
	StepsSoFar    int64  `json:"stepsSoFar"`
	DistanceSoFar int64  `json:"distanceSoFar"`
}

type DailyStats struct {
	TimePoints []DailyStatsTimePoint `json:"timePoints"`
}

type DailySummary struct {
	google.Date `json:"date"`
	Sleep       `json:"sleep"`
	HeartRate   `json:"heartRate"`
	DailyVitals `json:"dailyVitals"`
	DailyStats  `json:"dailyStats"`
	Exercises   []GoogleExercise `json:"exercises"`
}
