package responses

type SleepStage struct {
	Interval
	Type string `json:"type"`
}

type SleepBody struct {
	Interval Interval `json:"interval"`
	Metadata struct {
		MainSleep bool `json:"mainSleep"`
	} `json:"metadata"`
	Stages []SleepStage `json:"stages"`
}

type SleepResponse struct {
	Points []struct {
		Body SleepBody `json:"sleep"`
	} `json:"dataPoints"`
}
