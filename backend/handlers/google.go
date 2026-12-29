package handlers

import (
	"cmp"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"
	"wayfarer/connection"
	"wayfarer/google"
	"wayfarer/google/responses"
	outputs "wayfarer/responses"
)

func hasGPS(body responses.ExerciseBody) bool { return body.Metadata.Gps != nil && *body.Metadata.Gps }

func exerciseName(body responses.ExerciseBody) string {
	if body.Name != "" {
		return body.Name
	}
	return body.Type
}

func fetchActivityTrack(health *google.GoogleClient, id string) []outputs.TrackPoint {
	points := make([]outputs.TrackPoint, 0)
	tcx := health.GetTcx(id)
	for _, activity := range tcx.Activities.Activity {
		for _, lap := range activity.Laps {
			for _, track := range lap.Tracks {
				for _, trackpoint := range track.Trackpoints {
					points = append(points, outputs.TrackPoint{
						Time:      trackpoint.Time,
						Latitude:  trackpoint.Position.Latitude,
						Longitude: trackpoint.Position.Longitude,
						Altitude:  trackpoint.Altitude,
						HeartRate: trackpoint.HeartRate.Bpm,
					})
				}
			}
		}
	}
	return points
}

func fetchHeartRateZones(health *google.GoogleClient, fromDate, toDate string) responses.HeartRateZones {
	zonesFilter := fmt.Sprintf(`daily_heart_rate_zones.date >= "%s" AND daily_heart_rate_zones.date < "%s"`, fromDate, toDate)
	if zonePoints := google.ListAll[responses.HeartRateZonesPoint](health, google.List("daily-heart-rate-zones"), google.Filter(zonesFilter)); len(zonePoints) > 0 {
		return zonePoints[0].Body.HeartRateZones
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
		reading   outputs.HeartRateReading
		timestamp time.Time
		hasTime   bool
	}
	timed := make([]timedReading, 0, len(points))
	var minHr, maxHr float64
	filterStats := !statStart.IsZero() && !statEnd.IsZero()

	for _, point := range points {
		startTime, err := time.Parse(time.RFC3339, point.StartTime)
		hasTime := err == nil
		inStats := true
		if filterStats && hasTime {
			inStats = !startTime.Before(statStart) && startTime.Before(statEnd)
		}
		if inStats {
			minValue := point.HeartRate.MinBeatsPerMinute
			if minValue <= 0 {
				minValue = point.HeartRate.AverageBeatsPerMinute
			}
			maxValue := point.HeartRate.MaxBeatsPerMinute
			if maxValue <= 0 {
				maxValue = point.HeartRate.AverageBeatsPerMinute
			}
			if minValue > 0 && (minHr == 0 || minValue < minHr) {
				minHr = minValue
			}
			if maxValue > maxHr {
				maxHr = maxValue
			}
		}
		timed = append(timed, timedReading{
			reading: outputs.HeartRateReading{
				Start:   point.StartTime,
				End:     point.EndTime,
				Average: point.HeartRate.AverageBeatsPerMinute,
				Min:     point.HeartRate.MinBeatsPerMinute,
				Max:     point.HeartRate.MaxBeatsPerMinute,
			},
			timestamp: startTime,
			hasTime:   hasTime,
		})
	}
	slices.SortStableFunc(timed, func(a, b timedReading) int {
		if a.hasTime && b.hasTime {
			return a.timestamp.Compare(b.timestamp)
		}
		return cmp.Compare(a.reading.Start, b.reading.Start)
	})

	readings := make([]outputs.HeartRateReading, len(timed))
	for idx, entry := range timed {
		readings[idx] = entry.reading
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
	start, startErr := time.Parse(time.RFC3339, interval.StartTime)
	end, endErr := time.Parse(time.RFC3339, interval.EndTime)
	if startErr != nil || endErr != nil || !end.After(start) {
		return time.Time{}, time.Time{}, false
	}
	windowStart := start.Truncate(time.Minute)
	windowEnd := end.Truncate(time.Minute)
	if end.After(windowEnd) {
		windowEnd = windowEnd.Add(time.Minute)
	}
	if !windowEnd.After(windowStart) {
		windowEnd = windowStart.Add(time.Minute)
	}
	return windowStart, windowEnd, true
}

func activityDayZones(health *google.GoogleClient, interval responses.Interval, timezone *time.Location) responses.HeartRateZones {
	startTime, err := time.Parse(time.RFC3339, interval.StartTime)
	if err != nil {
		return responses.HeartRateZones{}
	}
	localStart := startTime.In(timezone)
	todayDate := time.Now().In(timezone).Format(time.DateOnly)
	activityDate := localStart.Format(time.DateOnly)
	nextDate := localStart.AddDate(0, 0, 1).Format(time.DateOnly)
	return fetchHeartRateZones(health.WithRefreshable(activityDate < todayDate), activityDate, nextDate)
}

func safeExportFilename(id, extension string) string {
	var builder strings.Builder
	for _, char := range id {
		if (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9') || char == '-' || char == '_' {
			builder.WriteRune(char)
		}
	}
	sanitized := builder.String()
	if sanitized == "" {
		sanitized = "export"
	}
	return fmt.Sprintf("activity-%s.%s", sanitized, extension)
}

// GET /api/v1/profile
func Profile(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		response := outputs.ProfileResponse{}
		if server.DB != nil && server.DB.Pool != nil {
			_ = server.DB.Pool.QueryRow(r.Context(), `SELECT name FROM users WHERE id = $1`, server.Profile.UserID).Scan(&response.Name)
		}

		profile := server.Profile.Get[responses.ProfileResponse]("me", url.Values{"personFields": {"names,photos"}})
		if len(profile.Names) > 0 && profile.Names[0].DisplayName != "" {
			response.Name = profile.Names[0].DisplayName
		}
		for _, photo := range profile.Photos {
			if photo.URL != "" && (photo.Metadata.Primary || response.PhotoURL == nil) {
				response.PhotoURL = new(photo.URL)
				if photo.Metadata.Primary {
					break
				}
			}
		}
		writeJSON(w, http.StatusOK, response)
	}
}

// GET /api/v1/weight?from&to
func Weight(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		timezone := userTz(r, server.DB, server.Health.UserID)
		start, end, _, _, err := dayRange(r, timezone)
		if err != nil || start == nil || end == nil {
			WriteErr(w, http.StatusBadRequest, "from and to are required (YYYY-MM-DD)")
			return
		}
		if !start.Before(*end) {
			WriteErr(w, http.StatusBadRequest, "from must be before or equal to to")
			return
		}
		if start.AddDate(0, 0, maxRangeDays).Before(*end) {
			WriteErr(w, http.StatusBadRequest, fmt.Sprintf("date range cannot exceed %d days", maxRangeDays))
			return
		}
		todayDate := time.Now().In(timezone).Format(time.DateOnly)
		points := make([]outputs.WeightPoint, 0)
		for chunkStart, chunkEnd := range google.DateChunks(*start, *end, defaultChunkDays) {
			refreshable := chunkEnd.Format(time.DateOnly) <= todayDate
			filter := fmt.Sprintf(`weight.sample_time.physical_time >= "%s" AND weight.sample_time.physical_time < "%s"`,
				chunkStart.UTC().Format(time.RFC3339), chunkEnd.UTC().Format(time.RFC3339))
			rawPoints := google.ListAll[responses.WeightPoint](server.Health.WithRefreshable(refreshable), google.List("weight"), google.Filter(filter))
			// Chunks iterate ascending; each chunk arrives newest-first from Google.
			for _, point := range slices.Backward(rawPoints) {
				weight := point.Weight
				points = append(points, outputs.WeightPoint{Time: weight.Time.Physical, Kilograms: float64(weight.Grams) / 1000})
			}
		}
		writeJSON(w, http.StatusOK, outputs.WeightResponse{Points: points})
	}
}

// GET /api/v1/activities?from&to
func Activities(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := server.Health.UserID
		timezone := userTz(r, server.DB, currentUserID)
		start, end, _, _, err := dayRange(r, timezone)
		if err != nil || start == nil || end == nil {
			WriteErr(w, http.StatusBadRequest, "from and to are required (YYYY-MM-DD)")
			return
		}
		if !start.Before(*end) {
			WriteErr(w, http.StatusBadRequest, "from must be before or equal to to")
			return
		}
		if start.AddDate(0, 0, maxRangeDays).Before(*end) {
			WriteErr(w, http.StatusBadRequest, fmt.Sprintf("date range cannot exceed %d days", maxRangeDays))
			return
		}
		todayDate := time.Now().In(timezone).Format(time.DateOnly)

		type linkedTraining struct {
			id   int64
			name string
		}
		var points []responses.ExercisePoint
		var dbItems []outputs.ActivityItem
		var linked map[string]linkedTraining
		var dbErr error

		RunParallel(
			func() {
				points = google.ListChunked[responses.ExercisePoint](server.Health, "exercise", *start, *end, defaultChunkDays, todayDate, exerciseDateFilter)
			},
			func() {
				trainings, err := server.DB.Pool.Query(r.Context(),
					`SELECT t.id, tt.name, t.started_at, t.google_activity_id
					 FROM trainings t JOIN training_types tt ON tt.id = t.training_type_id
					 WHERE t.user_id = $1 AND t.started_at >= $2 AND t.started_at < $3 ORDER BY t.started_at DESC`,
					currentUserID, *start, *end)
				if err != nil {
					dbErr = err
					return
				}
				defer trainings.Close()

				localLinked := map[string]linkedTraining{}
				localItems := make([]outputs.ActivityItem, 0)
				for trainings.Next() {
					var id int64
					var name string
					var startedAt time.Time
					var googleActivityID *string
					if err := trainings.Scan(&id, &name, &startedAt, &googleActivityID); err != nil {
						dbErr = err
						return
					}
					if googleActivityID != nil {
						localLinked[*googleActivityID] = linkedTraining{id: id, name: name}
						continue
					}
					localItems = append(localItems, outputs.ActivityItem{ID: fmt.Sprintf("%s%d", gymTrainingPrefix, id), Kind: "training", Name: name,
						StartTime: startedAt.UTC().Format(time.RFC3339), TrainingID: new(id)})
				}
				if err := trainings.Err(); err != nil {
					dbErr = err
					return
				}
				linked = localLinked
				dbItems = localItems
			},
		)
		if dbErr != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}

		items := dbItems
		for _, point := range points {
			id := path.Base(point.Name)
			item := outputs.ActivityItem{ID: id, Kind: "activity", Name: exerciseName(point.Body), StartTime: point.Body.Interval.StartTime,
				GoogleID: new(id)}
			if duration := intervalDurationSec(point.Body.Interval); duration > 0 {
				item.DurationSeconds = new(duration)
			}
			if hasGPS(point.Body) {
				item.Kind = "gps"
			}
			if linkedTraining, ok := linked[id]; ok {
				item.Kind = "training"
				item.TrainingID = new(linkedTraining.id)
				if point.Body.Name == "" {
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
func ActivityDetail(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if isInvalidActivityID(id) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		currentUserID := server.Health.UserID

		if strings.HasPrefix(id, gymTrainingPrefix) {
			trainingID, err := strconv.ParseInt(strings.TrimPrefix(id, gymTrainingPrefix), 10, 64)
			if err != nil || trainingID <= 0 {
				WriteErr(w, http.StatusNotFound, "not found")
				return
			}
			training, err := loadTraining(r.Context(), server.DB, currentUserID, trainingID)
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

		exerciseResponse := server.Health.WithRefreshable(true).Get[responses.ExercisePoint](google.List("exercise")+"/"+url.PathEscape(id), nil)
		exercise := outputs.GoogleExercise{ID: id, Source: exerciseResponse.Source.Device.DisplayName, ExerciseBody: exerciseResponse.Body}
		detail := outputs.ActivityDetail{
			ID:        id,
			Name:      exerciseName(exerciseResponse.Body),
			StartTime: exerciseResponse.Body.Interval.StartTime,
			EndTime:   new(exerciseResponse.Body.Interval.EndTime),
			Source:    exercise.Source,
			Google:    &exercise,
			Track:     []outputs.TrackPoint{},
			HeartRate: outputs.HeartRate{
				Readings:       []outputs.HeartRateReading{},
				HeartRateZones: responses.HeartRateZones{},
			},
		}

		timezone := userTz(r, server.DB, currentUserID)
		RunParallel(
			func() {
				var trainingID int64
				if err := server.DB.Pool.QueryRow(r.Context(), `SELECT id FROM trainings WHERE user_id = $1 AND google_activity_id = $2`, currentUserID, id).Scan(&trainingID); err == nil {
					if training, err := loadTraining(r.Context(), server.DB, currentUserID, trainingID); err == nil {
						detail.Training = training
						detail.Name = training.TypeName + " · " + detail.Name
					}
				}
			},
			func() {
				var zones responses.HeartRateZones
				var track []outputs.TrackPoint
				readings := []outputs.HeartRateReading{}
				var minHr, maxHr float64
				hasTrack := hasGPS(exerciseResponse.Body)
				fetchActivityHeartRate := func() {
					if windowStart, windowEnd, ok := activityHrWindow(exerciseResponse.Body.Interval); ok {
						readings, minHr, maxHr = fetchHeartRateRollups(server.Health.WithRefreshable(true), windowStart, windowEnd, time.Time{}, time.Time{}, 60)
					}
				}
				RunParallel(
					func() {
						zones = activityDayZones(server.Health, exerciseResponse.Body.Interval, timezone)
					},
					func() {
						if hasTrack {
							track = fetchActivityTrack(server.Health, id)
						} else {
							fetchActivityHeartRate()
						}
					},
				)
				if hasTrack {
					for _, point := range track {
						if point.HeartRate <= 0 {
							continue
						}
						heartRate := float64(point.HeartRate)
						if minHr == 0 || heartRate < minHr {
							minHr = heartRate
						}
						if heartRate > maxHr {
							maxHr = heartRate
						}
					}
					detail.Track = track
					if maxHr == 0 {
						fetchActivityHeartRate()
					}
				}
				detail.HeartRate = outputs.HeartRate{
					Readings:       readings,
					HeartRateZones: zones,
					Min:            minHr,
					Max:            maxHr,
				}
			},
		)

		writeJSON(w, http.StatusOK, detail)
	}
}

// GET /api/v1/activities/{id}/tcx
func GetTcx(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if isInvalidActivityID(id) || strings.HasPrefix(id, gymTrainingPrefix) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		raw := server.Health.GetTcxRaw(id)
		w.Header().Set("Content-Type", "application/xml; charset=utf-8")
		if r.URL.Query().Get("download") == "true" {
			w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeExportFilename(id, "tcx")))
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(raw)
	}
}

// GET /api/v1/activities/{id}/track
func GetActivityTrack(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if isInvalidActivityID(id) || strings.HasPrefix(id, gymTrainingPrefix) {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		response := outputs.ActivityTrackResponse{Points: fetchActivityTrack(server.Health, id)}
		if r.URL.Query().Get("download") == "true" {
			data, err := json.MarshalIndent(response, "", "  ")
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
		writeJSON(w, http.StatusOK, response)
	}
}
