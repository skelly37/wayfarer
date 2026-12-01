package responses

type SettingRow struct {
	Key       string  `json:"key"`
	Value     string  `json:"value"`
	ValidFrom string  `json:"validFrom"`
	ExpiresAt *string `json:"expiresAt"`
}

type SettingsResponse struct {
	Items []SettingRow `json:"items"`
}
