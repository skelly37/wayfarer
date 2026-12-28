package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"runtime/debug"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/google"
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

		scopedServer := server.ForUser(user.ID, tokenSource)
		if r.URL.Query().Get("refresh") == "true" {
			scopedServer = &connection.Server{
				Health:  scopedServer.Health.WithoutCache(),
				Profile: scopedServer.Profile.WithoutCache(),
				DB:      scopedServer.DB,
			}
		}
		handler(scopedServer)(w, r)
	}
}

func recoverJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if recovered := recover(); recovered != nil {
				if err, ok := recovered.(google.UpstreamError); ok {
					log.Printf("upstream error %s %s: %v", r.Method, r.URL.Path, err)
					handlers.WriteErr(w, http.StatusBadGateway, "upstream request failed")
					return
				}
				log.Printf("panic handling %s %s: %v\n%s", r.Method, r.URL.Path, recovered, debug.Stack())
				handlers.WriteErr(w, http.StatusInternalServerError, "internal server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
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
	requireAuth := func(pattern string, handler http.Handler) { mux.Handle(pattern, authSvc.RequireUser(handler)) }
	requireAuthFunc := func(pattern string, handler http.HandlerFunc) { requireAuth(pattern, handler) }

	requireAuthFunc("GET /api/v1/auth/me", authSvc.Me)

	// google
	requireAuth("GET /api/v1/dailySummary/{date}", scoped(authSvc, handlers.DailySummary))
	requireAuth("GET /api/v1/summaries", scoped(authSvc, handlers.Summaries))
	requireAuth("GET /api/v1/profile", scoped(authSvc, handlers.Profile))
	requireAuth("GET /api/v1/weight", scoped(authSvc, handlers.Weight))
	requireAuth("GET /api/v1/activities", scoped(authSvc, handlers.Activities))
	requireAuth("GET /api/v1/activities/{id}", scoped(authSvc, handlers.ActivityDetail))
	requireAuth("GET /api/v1/activities/{id}/tcx", scoped(authSvc, handlers.GetTcx))
	requireAuth("GET /api/v1/activities/{id}/track", scoped(authSvc, handlers.GetActivityTrack))

	// placeholders
	requireAuthFunc("GET /api/v1/rankings", handlers.Rankings)

	// settings
	requireAuthFunc("GET /api/v1/settings", handlers.Settings(dbClient))
	requireAuthFunc("PUT /api/v1/settings/{key}", handlers.SaveSetting(dbClient))

	// trainings
	requireAuthFunc("GET /api/v1/gymTrainings", handlers.Trainings(dbClient))
	requireAuthFunc("POST /api/v1/gymTrainings", handlers.CreateTraining(dbClient))
	requireAuthFunc("PUT /api/v1/gymTrainings/{id}", handlers.UpdateTraining(dbClient))
	requireAuthFunc("DELETE /api/v1/gymTrainings/{id}", handlers.DeleteTraining(dbClient))

	requireAuthFunc("GET /api/v1/gymTrainings/progression", handlers.TrainingProgression(dbClient))
	requireAuthFunc("GET /api/v1/gymTrainings/suggestions", handlers.TrainingSuggestions(dbClient))

	// gym dictionaries
	requireAuthFunc("GET /api/v1/gymDictionaries/types", handlers.GymTypes(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/types", handlers.CreateGymType(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/types/{id}", handlers.UpdateGymType(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/types/{id}", handlers.DeleteGymType(dbClient))

	requireAuthFunc("GET /api/v1/gymDictionaries/exercises", handlers.GymExercises(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/exercises", handlers.CreateGymExercise(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/exercises/{id}", handlers.UpdateGymExercise(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/exercises/{id}", handlers.DeleteGymExercise(dbClient))

	requireAuthFunc("GET /api/v1/gymDictionaries/presets", handlers.GymPresets(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/presets", handlers.CreateGymPreset(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/presets/{id}", handlers.UpdateGymPreset(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/presets/{id}", handlers.DeleteGymPreset(dbClient))

	log.Fatal(http.ListenAndServe(":11110", recoverJSON(mux)))
}
