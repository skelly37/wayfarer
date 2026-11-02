package outputs

import google "wayfarer/google/responses"

type Sleep struct {
	google.Interval `json:"interval"`
	IsMainSleep     bool                `json:"mainSleep"`
	Stages          []google.SleepStage `json:"stages"`
}

type HeartRate struct {
	Readings []struct {
		Start   string  `json:"start"`
		End     string  `json:"end"`
		Average float64 `json:"average"`
		Min     float64 `json:"min"`
		Max     float64 `json:"max"`
	} `json:"readings"`
	google.HeartRateZones `json:"zones"`
}

type DailyVitals struct {
	google.Date          `json:"date"`
	BreathsPerMinute     int     `json:"breathsPerMinute"`
	HeartRateVariability float64 `json:"heartRateVariability"`
	AverageSaturation    float64 `json:"avgSaturation"`
	MinSaturation        float64 `json:"minSaturation"`
	MaxSaturation        float64 `json:"maxSaturation"`
	RestingHeartRate     int     `json:"restingHeartRate"`
}

type DailyStats struct {
	TimePoints []struct {
		StartTime     string `json:"startTime"`
		EndTime       string `json:"endTime"`
		StepsSoFar    int    `json:"stepsSoFar"`
		DistanceSoFar int    `json:"distanceSoFar"`
	} `json:"timePoints"`
}

type DailySummary struct {
	Sleep       `json:"sleep"`
	HeartRate   `json:"heartRate"`
	DailyVitals `json:"dailyVitals"`
	DailyStats  `json:"dailyStats"`
	Exercises   []struct {
		google.ExerciseMetadata `json:"metadata"`
		google.ExerciseBody     `json:"exercise"`
	} `json:"exercises"`
}
