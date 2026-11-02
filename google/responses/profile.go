package responses

type ProfileResponse struct {
	Id    string `json:"resourceName"`
	Names []struct {
		DisplayName string `json:"displayName"`
	} `json:"names"`
	Photos []struct {
		URL     string `json:"url"`
		Default bool   `json:"default"`
	} `json:"photos"`
	Birthdays []struct {
		Date Date `json:"date"`
	} `json:"birthdays"`
}
