package handlers

import (
	"cmp"
	"encoding/json"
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

func fetchActivityTrack(health *google.GoogleClient, id string) []outputs.TrackPoint {
	points := make([]outputs.TrackPoint, 0)
	tcx := health.GetTcx(id)
	for _, a := range tcx.Activities.Activity {
		for _, l := range a.Laps {
			for _, t := range l.Tracks {
				for _, p := range t.Trackpoints {
					points = append(points, outputs.TrackPoint{
						Time:      p.Time,
						Latitude:  p.Position.Latitude,
						Longitude: p.Position.Longitude,
						Altitude:  p.Altitude,
						HR:        p.HeartRate.Bpm,
					})
				}
			}
		}
	}
	return points
}

func fetchHeartRateZones(health *google.GoogleClient, fromDate, toDate string) responses.HeartRateZones {
	zonesFilter := fmt.Sprintf(`daily_heart_rate_zones.date >= "%s" AND daily_heart_rate_zones.date < "%s"`, fromDate, toDate)
	if zPoints := google.ListAll[responses.HeartRateZonesPoint](health, google.List("daily-heart-rate-zones"), google.Filter(zonesFilter)); len(zPoints) > 0 {
		return zPoints[0].Body.HeartRateZones
	}
	return responses.HeartRateZones{}
}

func isInvalidActivityID(id string) bool {
	return id == "" || id == "." || id == ".."
}

func fetchHeartRateRollups(
	health *google.GoogleClient,
	rollupStart, rollupEnd time.Time,
	statStart, statEnd time.Time,
	windowSeconds int,
) ([]outputs.HeartRateReading, float64, float64) {
	points := google.RollUpAll[responses.HeartRatePoint](health, google.RollUp("heart-rate"), rollupStart, rollupEnd, windowSeconds)

	type timedReading struct {
		reading outputs.HeartRateReading
		ts      time.Time
		hasTime bool
	}
	timed := make([]timedReading, 0, len(points))
	var minHr, maxHr float64
	filterStats := !statStart.IsZero() && !statEnd.IsZero()

	for _, p := range points {
		startT, err := time.Parse(time.RFC3339, p.StartTime)
		hasTime := err == nil
		inStats := true
		if filterStats && hasTime {
			inStats = !startT.Before(statStart) && startT.Before(statEnd)
		}
		if inStats {
			lo := p.HeartRate.MinBeatsPerMinute
			if lo <= 0 {
				lo = p.HeartRate.AverageBeatsPerMinute
			}
			hi := p.HeartRate.MaxBeatsPerMinute
			if hi <= 0 {
				hi = p.HeartRate.AverageBeatsPerMinute
			}
			if lo > 0 && (minHr == 0 || lo < minHr) {
				minHr = lo
			}
			if hi > maxHr {
				maxHr = hi
			}
		}
		timed = append(timed, timedReading{
			reading: outputs.HeartRateReading{
				Start:   p.StartTime,
				End:     p.EndTime,
				Average: p.HeartRate.AverageBeatsPerMinute,
				Min:     p.HeartRate.MinBeatsPerMinute,
				Max:     p.HeartRate.MaxBeatsPerMinute,
			},
			ts:      startT,
			hasTime: hasTime,
		})
	}
	slices.SortStableFunc(timed, func(a, b timedReading) int {
		if a.hasTime && b.hasTime {
			return a.ts.Compare(b.ts)
		}
		return cmp.Compare(a.reading.Start, b.reading.Start)
	})

	readings := make([]outputs.HeartRateReading, len(timed))
	for i, tr := range timed {
		readings[i] = tr.reading
	}
	return readings, minHr, maxHr
}

// windowSeconds=300 (5 min) for daily summary, 60 (1 min) for activity detail
func fetchHeartRate(
	health *google.GoogleClient,
	zoneFromDate, zoneToDate string,
	rollupStart, rollupEnd time.Time,
	statStart, statEnd time.Time,
	windowSeconds int,
) outputs.HeartRate {
	var zones responses.HeartRateZones
	var readings []outputs.HeartRateReading
	var minHr, maxHr float64
	RunParallel(
		func() {
			zones = fetchHeartRateZones(health, zoneFromDate, zoneToDate)
		},
		func() {
			readings, minHr, maxHr = fetchHeartRateRollups(health, rollupStart, rollupEnd, statStart, statEnd, windowSeconds)
		},
	)

	return outputs.HeartRate{
		HeartRateZones: zones,
		Readings:       readings,
		Min:            minHr,
		Max:            maxHr,
	}
}

func activityHrWindow(interval responses.Interval) (time.Time, time.Time, bool) {
	start, err1 := time.Parse(time.RFC3339, interval.StartTime)
	end, err2 := time.Parse(time.RFC3339, interval.EndTime)
	if err1 != nil || err2 != nil || !end.After(start) {
		return time.Time{}, time.Time{}, false
	}
	hrStart := start.Truncate(time.Minute)
	hrEnd := end.Truncate(time.Minute)
	if end.After(hrEnd) {
		hrEnd = hrEnd.Add(time.Minute)
	}
	if !hrEnd.After(hrStart) {
		hrEnd = hrStart.Add(time.Minute)
	}
	return hrStart, hrEnd, true
}

func activityDayZones(health *google.GoogleClient, interval responses.Interval, timezone *time.Location) responses.HeartRateZones {
	st, err := time.Parse(time.RFC3339, interval.StartTime)
	if err != nil {
		return responses.HeartRateZones{}
	}
	localStart := st.In(timezone)
	todayStr := time.Now().In(timezone).Format(time.DateOnly)
	actDayStr := localStart.Format(time.DateOnly)
	nextDayStr := localStart.AddDate(0, 0, 1).Format(time.DateOnly)
	return fetchHeartRateZones(health.WithRefreshable(actDayStr < todayStr), actDayStr, nextDayStr)
}

func safeExportFilename(id, ext string) string {
	var b strings.Builder
	for _, r := range id {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if s == "" {
		s = "export"
	}
	return fmt.Sprintf("activity-%s.%s", s, ext)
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
		id := r.PathValue("id")
		if isInvalidActivityID(id) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		userId := s.Health.UserID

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
			writeJSON(w, http.StatusOK, outputs.ActivityDetail{
				ID:        id,
				Name:      training.TypeName,
				StartTime: training.StartedAt,
				Source:    "Manual entry",
				Training:  training,
				Track:     []outputs.TrackPoint{},
				HeartRate: outputs.HeartRate{
					Readings:       []outputs.HeartRateReading{},
					HeartRateZones: responses.HeartRateZones{},
				},
			})
			return
		}

		exerciseResponse := s.Health.WithRefreshable(true).Get[responses.ExercisePoint](google.List("exercise")+"/"+url.PathEscape(id), nil)
		exercise := outputs.GoogleExercise{ID: id, Source: exerciseResponse.Source.Device.DisplayName, ExerciseBody: exerciseResponse.Body}
		end := exerciseResponse.Body.Interval.EndTime
		out := outputs.ActivityDetail{
			ID:        id,
			Name:      exerciseName(exerciseResponse.Body),
			StartTime: exerciseResponse.Body.Interval.StartTime,
			EndTime:   &end,
			Source:    exercise.Source,
			Google:    &exercise,
			Track:     []outputs.TrackPoint{},
			HeartRate: outputs.HeartRate{
				Readings:       []outputs.HeartRateReading{},
				HeartRateZones: responses.HeartRateZones{},
			},
		}

		timezone := userTz(r, s.DB, userId)
		RunParallel(
			func() {
				var trainingId int64
				if err := s.DB.Pool.QueryRow(r.Context(), `SELECT id FROM trainings WHERE user_id = $1 AND google_activity_id = $2`, userId, id).Scan(&trainingId); err == nil {
					if training, err := loadTraining(r.Context(), s.DB, userId, trainingId); err == nil {
						out.Training = training
						out.Name = training.TypeName + " · " + out.Name
					}
				}
			},
			func() {
				var zones responses.HeartRateZones
				var track []outputs.TrackPoint
				readings := []outputs.HeartRateReading{}
				var minHr, maxHr float64
				gps := hasGps(exerciseResponse.Body)
				fetchActHr := func() {
					if hrStart, hrEnd, ok := activityHrWindow(exerciseResponse.Body.Interval); ok {
						readings, minHr, maxHr = fetchHeartRateRollups(s.Health.WithRefreshable(true), hrStart, hrEnd, time.Time{}, time.Time{}, 60)
					}
				}
				RunParallel(
					func() {
						zones = activityDayZones(s.Health, exerciseResponse.Body.Interval, timezone)
					},
					func() {
						if gps {
							track = fetchActivityTrack(s.Health, id)
						} else {
							fetchActHr()
						}
					},
				)
				if gps {
					for _, p := range track {
						if p.HR <= 0 {
							continue
						}
						v := float64(p.HR)
						if minHr == 0 || v < minHr {
							minHr = v
						}
						if v > maxHr {
							maxHr = v
						}
					}
					out.Track = track
					if maxHr == 0 {
						fetchActHr()
					}
				}
				out.HeartRate = outputs.HeartRate{
					Readings:       readings,
					HeartRateZones: zones,
					Min:            minHr,
					Max:            maxHr,
				}
			},
		)

		writeJSON(w, http.StatusOK, out)
	}
}

// GET /api/v1/activities/{id}/tcx
func GetTcx(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if isInvalidActivityID(id) || strings.HasPrefix(id, gymTrainingPrefix) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		raw := s.Health.GetTcxRaw(id)
		w.Header().Set("Content-Type", "application/xml; charset=utf-8")
		if r.URL.Query().Get("download") == "true" {
			w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeExportFilename(id, "tcx")))
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(raw)
	}
}

// GET /api/v1/activities/{id}/track
func GetActivityTrack(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if isInvalidActivityID(id) || strings.HasPrefix(id, gymTrainingPrefix) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		resp := outputs.ActivityTrackResponse{Points: fetchActivityTrack(s.Health, id)}
		if r.URL.Query().Get("download") == "true" {
			data, err := json.MarshalIndent(resp, "", "  ")
			if err != nil {
				WriteErr(w, http.StatusInternalServerError, "encode failed")
				return
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeExportFilename(id, "json")))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(data)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	}
}
