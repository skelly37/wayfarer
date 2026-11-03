package responses

type WeightBody struct {
	Grams int64 `json:"weightGrams"`
	Time  struct {
		Physical string `json:"physicalTime"`
		Offset   string `json:"utcOffset"`
	} `json:"sampleTime"`
}

type WeightResponse struct {
	Points []struct {
		Weight WeightBody `json:"weight"`
	} `json:"dataPoints"`
}
