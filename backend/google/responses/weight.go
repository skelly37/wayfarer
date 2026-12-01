package responses

type WeightBody struct {
	Grams int64 `json:"weightGrams"`
	Time  struct {
		Physical string `json:"physicalTime"`
		Offset   string `json:"utcOffset"`
	} `json:"sampleTime"`
}

type WeightPoint struct {
	Weight WeightBody `json:"weight"`
}
