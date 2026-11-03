package main

import (
	"log"
	"net/http"
	"os"
	"wayfarer/google"
	"wayfarer/proxy"
	handlers "wayfarer/proxy/handlers"

	_ "github.com/joho/godotenv/autoload"
)

var token = os.Getenv("TOKEN")

var proxyServer = proxy.Server{
	Health:  google.NewGoogleClient(google.API, token),
	Profile: google.NewGoogleClient(google.ProfileURL, token),
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/dailySummary/{date}", handlers.HandleDailySummary(&proxyServer))

	log.Fatal(http.ListenAndServe(":8080", mux))
}
