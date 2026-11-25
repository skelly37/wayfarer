package proxy

import "time"

type UserSetting struct {
	Key       string     `json:"key"`
	Value     string     `json:"value"`
	ValidFrom time.Time  `json:"valid_from"`
	ExpiresAt *time.Time `json:"expires_at"`
}

type UserSettings struct {
	UserId  string        `json:"user_id"`
	Active  []UserSetting `json:"active"`
	Expired []UserSetting `json:"expired"`
}
