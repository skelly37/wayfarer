package responses

type ProfileResponse struct {
	Id    string `json:"resourceName"`
	Names []struct {
		DisplayName string `json:"displayName"`
	} `json:"names"`
	Photos []struct {
		Metadata struct {
			Primary bool `json:"primary"`
		} `json:"metadata"`
		URL string `json:"url"`
	} `json:"photos"`
	Birthdays []struct {
		Date Date `json:"date"`
	} `json:"birthdays"`
}
