package proxy

import "wayfarer/google"

type Server struct {
	Health  *google.GoogleClient
	Profile *google.GoogleClient
}
