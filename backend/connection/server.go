package connection

import (
	"context"
	"wayfarer/google"
)

type Server struct {
	Health  *google.GoogleClient
	Profile *google.GoogleClient
	DB      *DBClient
}

func NewServer(dbClient *DBClient) Server {
	var pool = dbClient.Pool
	return Server{
		Health:  google.NewGoogleClient(google.API, pool),
		Profile: google.NewGoogleClient(google.ProfileURL, pool),
		DB:      dbClient,
	}
}

func (s Server) ForUser(userID int64, tokenSource func(ctx context.Context) (string, error)) *Server {
	return &Server{
		Health:  s.Health.ForUser(userID, tokenSource),
		Profile: s.Profile.ForUser(userID, tokenSource),
		DB:      s.DB,
	}
}
