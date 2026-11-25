package proxy

import (
	"wayfarer/db"
	"wayfarer/google"
)

type Server struct {
	Health  *google.GoogleClient
	Profile *google.GoogleClient
	DB      *db.Client
}

func NewServer(token string, dbClient *db.Client) Server {
	return Server{
		Health:  google.NewGoogleClient(google.API, token, dbClient),
		Profile: google.NewGoogleClient(google.ProfileURL, token, dbClient),
		DB:      dbClient,
	}
}
