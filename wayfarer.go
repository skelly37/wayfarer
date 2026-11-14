package main

import (
	"encoding/json"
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

func GetTcx(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("exerciseId")

	// TODO by default limit the samples to 5-10s, expose forced full
	tcx := proxyServer.Health.GetTcx(id)

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(tcx)
}

func main() {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/v1/dailySummary/{date}", handlers.HandleDailySummary(&proxyServer))
	mux.HandleFunc("GET /api/v1/tcx/{exerciseId}", GetTcx)

	log.Fatal(http.ListenAndServe(":11110", mux))
}
