package handlers

import (
	"cmp"
	"fmt"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
	"sync"
	"time"
	"wayfarer/connection"
	"wayfarer/google"
	"wayfarer/google/responses"
	outputs "wayfarer/responses"
)

func hasGps(b responses.ExerciseBody) bool { return b.Metadata.Gps != nil && *b.Metadata.Gps }

func listExercises(s *connection.Server, from string, toExcl string) []responses.ExercisePoint {
	filter := fmt.Sprintf(`exercise.interval.civil_start_time >= "%sT00:00:00" AND exercise.interval.civil_start_time < "%sT00:00:00"`, from, toExcl)
	return google.ListAll[responses.ExercisePoint](s.Health, google.List("exercise"), google.Filter(filter))
}

func durationSec(i responses.Interval) float64 {
	start, e1 := time.Parse(time.RFC3339, i.StartTime)
	end, e2 := time.Parse(time.RFC3339, i.EndTime)
	if e1 != nil || e2 != nil || end.Before(start) {
		return 0
	}
	return end.Sub(start).Seconds()
}

func exerciseName(b responses.ExerciseBody) string {
	if b.Name != "" {
		return b.Name
	}
	return b.Type
}

// GET /api/v1/profile
func Profile(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		out := outputs.ProfileResponse{}
		_ = s.DB.Pool.QueryRow(r.Context(), `SELECT name FROM users WHERE id = $1`, s.Profile.UserID).Scan(&out.Name)

		profile := s.Profile.Get[responses.ProfileResponse]("me", url.Values{"personFields": {"names,photos"}})
		if len(profile.Names) > 0 && profile.Names[0].DisplayName != "" {
			out.Name = profile.Names[0].DisplayName
		}
		for _, ph := range profile.Photos {
			if ph.URL != "" && (ph.Metadata.Primary || out.PhotoURL == nil) {
				out.PhotoURL = &ph.URL
				if ph.Metadata.Primary {
					break
				}
			}
		}
		writeJSON(w, http.StatusOK, out)
	}
}

// GET /api/v1/weight?from&to
func Weight(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		timezone := userTz(r, s.DB, s.Profile.UserID)
		start, end, _, _, err := dayRange(r, timezone)
		if err != nil || start == nil || end == nil {
			WriteErr(w, http.StatusBadRequest, "from and to are required (YYYY-MM-DD)")
			return
		}
		filter := fmt.Sprintf(`weight.sample_time.physical_time >= "%s" AND weight.sample_time.physical_time < "%s"`,
			start.UTC().Format(time.RFC3339), end.UTC().Format(time.RFC3339))
		rawPoints := google.ListAll[responses.WeightPoint](s.Health, google.List("weight"), google.Filter(filter))
		points := make([]outputs.WeightPoint, 0, len(rawPoints))
		for _, p := range slices.Backward(rawPoints) {
			b := p.Weight
			points = append(points, outputs.WeightPoint{Time: b.Time.Physical, Kg: float64(b.Grams) / 1000})
		}
		writeJSON(w, http.StatusOK, outputs.WeightResponse{Points: points})
	}
}

// GET /api/v1/activities?from&to
func Activities(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userId := s.Health.UserID
		timezone := userTz(r, s.DB, userId)
		start, end, from, toExcl, err := dayRange(r, timezone)
		if err != nil || start == nil || end == nil {
			WriteErr(w, http.StatusBadRequest, "from and to are required (YYYY-MM-DD)")
			return
		}

		var points []responses.ExercisePoint
		var wg sync.WaitGroup
		wg.Go(func() {
			points = listExercises(s, from, toExcl)
		})

		trainings, err := s.DB.Pool.Query(r.Context(),
			`SELECT t.id, tt.name, t.started_at, t.google_activity_id
			 FROM trainings t JOIN training_types tt ON tt.id = t.training_type_id
			 WHERE t.user_id = $1 AND t.started_at >= $2 AND t.started_at < $3 ORDER BY t.started_at DESC`,
			userId, *start, *end)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer trainings.Close()
		type linkedTraining struct {
			id   int64
			name string
		}
		linked := map[string]linkedTraining{}
		items := make([]outputs.ActivityItem, 0)
		for trainings.Next() {
			var id int64
			var name string
			var startedAt time.Time
			var googleActivityID *string
			if err := trainings.Scan(&id, &name, &startedAt, &googleActivityID); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			if googleActivityID != nil {
				linked[*googleActivityID] = linkedTraining{id: id, name: name}
				continue
			}
			trainingID := id
			items = append(items, outputs.ActivityItem{ID: fmt.Sprintf("%s%d", gymTrainingPrefix, id), Kind: "training", Name: name,
				StartTime: startedAt.UTC().Format(time.RFC3339), TrainingID: &trainingID})
		}
		trainings.Close()

		wg.Wait()
		for _, p := range points {
			id := path.Base(p.Name)
			var durationPtr *float64
			if duration := durationSec(p.Body.Interval); duration > 0 {
				durationPtr = &duration
			}
			item := outputs.ActivityItem{ID: id, Kind: "activity", Name: exerciseName(p.Body), StartTime: p.Body.Interval.StartTime,
				DurationSec: durationPtr, GoogleID: &id}
			if hasGps(p.Body) {
				item.Kind = "gps"
			}
			if linkedTraining, ok := linked[id]; ok {
				item.Kind = "training"
				item.TrainingID = &linkedTraining.id
				if p.Body.Name == "" {
					item.Name = linkedTraining.name
				}
			}
			items = append(items, item)
		}
		slices.SortStableFunc(items, func(a, b outputs.ActivityItem) int {
			return cmp.Compare(b.StartTime, a.StartTime)
		})
		writeJSON(w, http.StatusOK, outputs.ActivitiesResponse{Items: items})
	}
}

// GET /api/v1/activities/{id}
func ActivityDetail(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userId := s.Health.UserID
		id := r.PathValue("id")

		if strings.HasPrefix(id, gymTrainingPrefix) {
			var trainingId int64
			if _, err := fmt.Sscanf(id, gymTrainingPrefix+"%d", &trainingId); err != nil {
				WriteErr(w, http.StatusNotFound, "not found")
				return
			}
			training, err := loadTraining(r.Context(), s.DB, userId, trainingId)
			if err != nil {
				WriteErr(w, http.StatusNotFound, "not found")
				return
			}
			writeJSON(w, http.StatusOK, outputs.ActivityDetail{ID: id, Name: training.TypeName, StartTime: training.StartedAt, Source: "Manual entry", Training: training})
			return
		}

		exerciseResponse := s.Health.Get[responses.ExercisePoint](google.List("exercise")+"/"+url.PathEscape(id), nil)
		exercise := outputs.GoogleExercise{ID: id, Source: exerciseResponse.Source.Device.DisplayName, ExerciseBody: exerciseResponse.Body}
		end := exerciseResponse.Body.Interval.EndTime
		out := outputs.ActivityDetail{ID: id, Name: exerciseName(exerciseResponse.Body), StartTime: exerciseResponse.Body.Interval.StartTime, EndTime: &end, Source: exercise.Source, Google: &exercise}
		var trainingId int64
		if err := s.DB.Pool.QueryRow(r.Context(), `SELECT id FROM trainings WHERE user_id = $1 AND google_activity_id = $2`, userId, id).Scan(&trainingId); err == nil {
			if training, err := loadTraining(r.Context(), s.DB, userId, trainingId); err == nil {
				out.Training = training
				out.Name = training.TypeName + " · " + out.Name
			}
		}
		writeJSON(w, http.StatusOK, out)
	}
}

// GET /api/v1/activities/{id}/track
func ActivityTrack(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		points := make([]outputs.TrackPoint, 0)
		// TODO by default limit the samples to 5-10s, expose full upon force query param
		// Gym exercises don't have GPS, so we can optimize the API usage a bit
		if !strings.HasPrefix(id, gymTrainingPrefix) {
			tcx := s.Health.GetTcx(id)
			for _, a := range tcx.Activities.Activity {
				for _, l := range a.Laps {
					for _, t := range l.Tracks {
						for _, p := range t.Trackpoints {
							points = append(points, outputs.TrackPoint{Time: p.Time, Latitude: p.Position.Latitude, Longitude: p.Position.Longitude, Altitude: p.Altitude, HR: p.HeartRate.Bpm})
						}
					}
				}
			}
		}
		writeJSON(w, http.StatusOK, outputs.ActivityTrackResponse{Points: points})
	}
}
