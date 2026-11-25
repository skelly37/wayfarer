package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
	"wayfarer/db"
	"wayfarer/google"
	"wayfarer/proxy"
	handlers "wayfarer/proxy/handlers"
	outputs "wayfarer/proxy/outputs"

	_ "github.com/joho/godotenv/autoload"
)

var token = os.Getenv("TOKEN")

var proxyServer = proxy.Server{
	Health:  google.NewGoogleClient(google.API, token),
	Profile: google.NewGoogleClient(google.ProfileURL, token),
}

func writeJsonResponse(w http.ResponseWriter, payload any, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(payload)
}

func replyError(w http.ResponseWriter, message string, code int) {
	writeJsonResponse(w, "{\"error\": "+message+"}", code)
}

func GetTcx(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("exerciseId")

	tcx := proxyServer.Health.GetTcx(id)

	// TODO by default limit the samples to 5-10s, expose forced full

	writeJsonResponse(w, tcx, http.StatusOK)
}

func GetUserSettings(w http.ResponseWriter, r *http.Request) {
	utc := time.Now().UTC()
	user := r.PathValue("userId")

	settings, err := proxyServer.DB.Read[outputs.UserSetting](r.Context(), "SELECT * FROM settings WHERE user_id = $1", user)

	if err != nil {
		replyError(w, "Query failed: "+err.Error(), http.StatusInternalServerError)
	} else if len(settings) == 0 {
		replyError(w, "No settings for user: "+user, http.StatusNotFound)
	} else {
		output := outputs.UserSettings{
			UserId:  user,
			Active:  make([]outputs.UserSetting, len(settings)),
			Expired: make([]outputs.UserSetting, len(settings)),
		}

		for _, setting := range settings {
			if setting.ExpiresAt != nil && utc.After(*setting.ExpiresAt) {
				output.Expired = append(output.Expired, setting)
			} else {
				output.Active = append(output.Active, setting)
			}
		}

		writeJsonResponse(w, output, http.StatusOK)
	}
}

func main() {
	dbClient, err := db.NewClient(context.Background())
	if err != nil {
		log.Fatalf("failed to connect to postgres: %v", err)
	}
	defer dbClient.Close()
	proxyServer.DB = dbClient

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/v1/dailySummary/{date}", handlers.HandleDailySummary(&proxyServer))
	mux.HandleFunc("GET /api/v1/tcx/{exerciseId}", GetTcx)
	mux.HandleFunc("GET /api/v1/settings/{userId}", GetUserSettings)

	log.Fatal(http.ListenAndServe(":11110", mux))
}
