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
