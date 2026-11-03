package responses

type DailyBRResponse struct {
	Points []struct {
		Body struct {
			Date             `json:"date"`
			BreathsPerMinute float64 `json:"breathsPerMinute"`
		} `json:"dailyRespiratoryRate"`
	} `json:"dataPoints"`
}

type DailyHRVResponse struct {
	Points []struct {
		Body struct {
			Date                 `json:"date"`
			HeartRateVariability float64 `json:"averageHeartRateVariabilityMilliseconds"`
		} `json:"dailyHeartRateVariability"`
	} `json:"dataPoints"`
}

type DailySaturationResponse struct {
	Points []struct {
		Body struct {
			Date              `json:"date"`
			AverageSaturation float64 `json:"averagePercentage"`
			LowestSaturation  float64 `json:"lowerBoundPercentage"`
			HighestSaturation float64 `json:"upperBoundPercentage"`
		} `json:"dailyOxygenSaturation"`
	} `json:"dataPoints"`
}

type DailyRHRResponse struct {
	Points []struct {
		Body struct {
			Date           `json:"date"`
			BeatsPerMinute string `json:"beatsPerMinute"`
		} `json:"dailyRestingHeartRate"`
	} `json:"dataPoints"`
}
