package responses

type DailyBRPoint struct {
	Body struct {
		Date             `json:"date"`
		BreathsPerMinute float64 `json:"breathsPerMinute"`
	} `json:"dailyRespiratoryRate"`
}

type DailyHRVPoint struct {
	Body struct {
		Date                 `json:"date"`
		HeartRateVariability float64 `json:"averageHeartRateVariabilityMilliseconds"`
	} `json:"dailyHeartRateVariability"`
}

type DailySaturationPoint struct {
	Body struct {
		Date              `json:"date"`
		AverageSaturation float64 `json:"averagePercentage"`
		LowestSaturation  float64 `json:"lowerBoundPercentage"`
		HighestSaturation float64 `json:"upperBoundPercentage"`
	} `json:"dailyOxygenSaturation"`
}

type DailyRHRPoint struct {
	Body struct {
		Date           `json:"date"`
		BeatsPerMinute string `json:"beatsPerMinute"`
	} `json:"dailyRestingHeartRate"`
}
