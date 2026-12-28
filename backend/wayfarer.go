package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/handlers"

	_ "github.com/joho/godotenv/autoload"
)

var server connection.Server

func scoped(authSvc *auth.Service, handler func(*connection.Server) http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, _ := auth.UserFrom(r.Context())
		tokenSource := func(ctx context.Context) (string, error) { return authSvc.TokenFor(ctx, user.ID) }

		if _, err := authSvc.TokenFor(r.Context(), user.ID); err != nil {
			if errors.Is(err, auth.ErrReauth) {
				handlers.WriteErr(w, http.StatusUnauthorized, "Google authorization lost, sign in again")
			} else {
				handlers.WriteErr(w, http.StatusBadGateway, "Token refresh failed")
			}
			return
		}

		server := server.ForUser(user.ID, tokenSource)
		if r.URL.Query().Get("refresh") == "true" {
			server = &connection.Server{
				Health:  server.Health.WithoutCache(),
				Profile: server.Profile.WithoutCache(),
				DB:      server.DB,
			}
		}
		handler(server)(w, r)
	}
}

func main() {
	dbClient, err := connection.NewDBClient(context.Background())
	if err != nil {
		log.Fatalf("failed to connect to postgres: %v", err)
	}
	defer dbClient.Close()

	authSvc, err := auth.NewServiceFromEnv(dbClient)
	if err != nil {
		log.Fatalf("auth config: %v", err)
	}
	server = connection.NewServer(dbClient)

	mux := http.NewServeMux()

	// --- public --------------------------------------------------------------------
	mux.HandleFunc("GET /api/v1/auth/login", authSvc.Login)
	mux.HandleFunc("GET /api/v1/auth/callback", authSvc.Callback)
	mux.HandleFunc("POST /api/v1/auth/logout", authSvc.Logout)

	// --- protected (session cookie required)----------------------------------------
	guard := func(pattern string, h http.Handler) { mux.Handle(pattern, authSvc.RequireUser(h)) }
	fn := func(pattern string, h http.HandlerFunc) { guard(pattern, h) }

	fn("GET /api/v1/auth/me", authSvc.Me)

	// google
	guard("GET /api/v1/dailySummary/{date}", scoped(authSvc, handlers.DailySummary))
	guard("GET /api/v1/profile", scoped(authSvc, handlers.Profile))
	guard("GET /api/v1/weight", scoped(authSvc, handlers.Weight))
	guard("GET /api/v1/activities", scoped(authSvc, handlers.Activities))
	guard("GET /api/v1/activities/{id}", scoped(authSvc, handlers.ActivityDetail))
	guard("GET /api/v1/activities/{id}/tcx", scoped(authSvc, handlers.GetTcx))
	guard("GET /api/v1/activities/{id}/track", scoped(authSvc, handlers.GetActivityTrack))

	// placeholders
	fn("GET /api/v1/summaries", handlers.Summaries)
	fn("GET /api/v1/rankings", handlers.Rankings)

	// settings
	fn("GET /api/v1/settings", handlers.Settings(dbClient))
	fn("PUT /api/v1/settings/{key}", handlers.SaveSetting(dbClient))

	// trainings
	fn("GET /api/v1/gymTrainings", handlers.Trainings(dbClient))
	fn("POST /api/v1/gymTrainings", handlers.CreateTraining(dbClient))
	fn("PUT /api/v1/gymTrainings/{id}", handlers.UpdateTraining(dbClient))
	fn("DELETE /api/v1/gymTrainings/{id}", handlers.DeleteTraining(dbClient))

	fn("GET /api/v1/gymTrainings/progression", handlers.TrainingProgression(dbClient))
	fn("GET /api/v1/gymTrainings/suggestions", handlers.TrainingSuggestions(dbClient))

	// gym dictionaries
	fn("GET /api/v1/gymDictionaries/types", handlers.GymTypes(dbClient))
	fn("POST /api/v1/gymDictionaries/types", handlers.CreateGymType(dbClient))
	fn("PUT /api/v1/gymDictionaries/types/{id}", handlers.UpdateGymType(dbClient))
	fn("DELETE /api/v1/gymDictionaries/types/{id}", handlers.DeleteGymType(dbClient))

	fn("GET /api/v1/gymDictionaries/exercises", handlers.GymExercises(dbClient))
	fn("POST /api/v1/gymDictionaries/exercises", handlers.CreateGymExercise(dbClient))
	fn("PUT /api/v1/gymDictionaries/exercises/{id}", handlers.UpdateGymExercise(dbClient))
	fn("DELETE /api/v1/gymDictionaries/exercises/{id}", handlers.DeleteGymExercise(dbClient))

	fn("GET /api/v1/gymDictionaries/presets", handlers.GymPresets(dbClient))
	fn("POST /api/v1/gymDictionaries/presets", handlers.CreateGymPreset(dbClient))
	fn("PUT /api/v1/gymDictionaries/presets/{id}", handlers.UpdateGymPreset(dbClient))
	fn("DELETE /api/v1/gymDictionaries/presets/{id}", handlers.DeleteGymPreset(dbClient))

	log.Fatal(http.ListenAndServe(":11110", mux))
}
