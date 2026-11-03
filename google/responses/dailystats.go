package responses

type StepsRollupResponse struct {
	Points []struct {
		StartTime string `json:"startTime"`
		EndTime   string `json:"endTime"`
		Steps     struct {
			Count string `json:"countSum"`
		} `json:"steps"`
	} `json:"rollupDataPoints"`
}

type StepsDailyRollupResponse struct {
	Points []struct {
		Start struct {
			Date `json:"date"`
		} `json:"civilStartTime"`
		End struct {
			Date `json:"date"`
		} `json:"civilEndTime"`
		Steps struct {
			Count string `json:"countSum"`
		} `json:"steps"`
	} `json:"rollupDataPoints"`
}

type DistanceRollupResponse struct {
	Points []struct {
		StartTime string `json:"startTime"`
		EndTime   string `json:"endTime"`
		Distance  struct {
			Millimeters string `json:"millimetersSum"`
		} `json:"distance"`
	} `json:"rollupDataPoints"`
}

type DistanceDailyRollupResponse struct {
	Points []struct {
		Start struct {
			Date `json:"date"`
		} `json:"civilStartTime"`
		End struct {
			Date `json:"date"`
		} `json:"civilEndTime"`
		Distance struct {
			Millimeters string `json:"millimetersSum"`
		} `json:"distance"`
	} `json:"rollupDataPoints"`
}
