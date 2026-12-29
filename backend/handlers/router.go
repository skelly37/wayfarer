package handlers

import (
	"context"
	"errors"
	"log"
	"net/http"
	"runtime/debug"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/google"
)

func scoped(server connection.Server, authSvc *auth.Service, handler func(*connection.Server) http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, _ := auth.UserFrom(r.Context())
		tokenSource := func(ctx context.Context) (string, error) { return authSvc.TokenFor(ctx, user.ID) }

		if _, err := authSvc.TokenFor(r.Context(), user.ID); err != nil {
			if errors.Is(err, auth.ErrReauth) {
				WriteErr(w, http.StatusUnauthorized, "Google authorization lost, sign in again")
			} else {
				WriteErr(w, http.StatusBadGateway, "Token refresh failed")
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
					WriteErr(w, http.StatusBadGateway, "upstream request failed")
					return
				}
				log.Printf("panic handling %s %s: %v\n%s", r.Method, r.URL.Path, recovered, debug.Stack())
				WriteErr(w, http.StatusInternalServerError, "internal server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// NewRouter wires all HTTP routes with auth, scoped Google clients, and JSON panic recovery.
func NewRouter(server connection.Server, authSvc *auth.Service) http.Handler {
	mux := http.NewServeMux()
	dbClient := server.DB

	// --- public --------------------------------------------------------------------
	mux.HandleFunc("GET /api/v1/auth/login", authSvc.Login)
	mux.HandleFunc("GET /api/v1/auth/callback", authSvc.Callback)
	mux.HandleFunc("POST /api/v1/auth/logout", authSvc.Logout)

	// --- protected (session cookie required)----------------------------------------
	requireAuth := func(pattern string, handler http.Handler) { mux.Handle(pattern, authSvc.RequireUser(handler)) }
	requireAuthFunc := func(pattern string, handler http.HandlerFunc) { requireAuth(pattern, handler) }

	requireAuthFunc("GET /api/v1/auth/me", authSvc.Me)

	// google
	requireAuth("GET /api/v1/dailySummary/{date}", scoped(server, authSvc, DailySummary))
	requireAuth("GET /api/v1/summaries", scoped(server, authSvc, Summaries))
	requireAuth("GET /api/v1/profile", scoped(server, authSvc, Profile))
	requireAuth("GET /api/v1/weight", scoped(server, authSvc, Weight))
	requireAuth("GET /api/v1/activities", scoped(server, authSvc, Activities))
	requireAuth("GET /api/v1/activities/{id}", scoped(server, authSvc, ActivityDetail))
	requireAuth("GET /api/v1/activities/{id}/tcx", scoped(server, authSvc, GetTcx))
	requireAuth("GET /api/v1/activities/{id}/track", scoped(server, authSvc, GetActivityTrack))

	// placeholders
	requireAuthFunc("GET /api/v1/rankings", Rankings)

	// settings
	requireAuthFunc("GET /api/v1/settings", Settings(dbClient))
	requireAuthFunc("PUT /api/v1/settings/{key}", SaveSetting(dbClient))

	// trainings
	requireAuthFunc("GET /api/v1/gymTrainings", Trainings(dbClient))
	requireAuthFunc("POST /api/v1/gymTrainings", CreateTraining(dbClient))
	requireAuthFunc("PUT /api/v1/gymTrainings/{id}", UpdateTraining(dbClient))
	requireAuthFunc("DELETE /api/v1/gymTrainings/{id}", DeleteTraining(dbClient))

	requireAuthFunc("GET /api/v1/gymTrainings/progression", TrainingProgression(dbClient))
	requireAuthFunc("GET /api/v1/gymTrainings/suggestions", TrainingSuggestions(dbClient))

	// gym dictionaries
	requireAuthFunc("GET /api/v1/gymDictionaries/types", GymTypes(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/types", CreateGymType(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/types/{id}", UpdateGymType(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/types/{id}", DeleteGymType(dbClient))

	requireAuthFunc("GET /api/v1/gymDictionaries/exercises", GymExercises(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/exercises", CreateGymExercise(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/exercises/{id}", UpdateGymExercise(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/exercises/{id}", DeleteGymExercise(dbClient))

	requireAuthFunc("GET /api/v1/gymDictionaries/presets", GymPresets(dbClient))
	requireAuthFunc("POST /api/v1/gymDictionaries/presets", CreateGymPreset(dbClient))
	requireAuthFunc("PUT /api/v1/gymDictionaries/presets/{id}", UpdateGymPreset(dbClient))
	requireAuthFunc("DELETE /api/v1/gymDictionaries/presets/{id}", DeleteGymPreset(dbClient))

	return recoverJSON(mux)
}
