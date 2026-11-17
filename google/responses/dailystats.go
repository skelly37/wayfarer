package responses

type StepsRollupPoint struct {
	StartTime string `json:"startTime"`
	EndTime   string `json:"endTime"`
	Steps     struct {
		Count string `json:"countSum"`
	} `json:"steps"`
}

type StepsDailyRollupPoint struct {
	Start struct {
		Date `json:"date"`
	} `json:"civilStartTime"`
	End struct {
		Date `json:"date"`
	} `json:"civilEndTime"`
	Steps struct {
		Count string `json:"countSum"`
	} `json:"steps"`
}

type DistanceRollupPoint struct {
	StartTime string `json:"startTime"`
	EndTime   string `json:"endTime"`
	Distance  struct {
		Millimeters string `json:"millimetersSum"`
	} `json:"distance"`
}

type DistanceDailyRollupPoint struct {
	Start struct {
		Date `json:"date"`
	} `json:"civilStartTime"`
	End struct {
		Date `json:"date"`
	} `json:"civilEndTime"`
	Distance struct {
		Millimeters string `json:"millimetersSum"`
	} `json:"distance"`
}
