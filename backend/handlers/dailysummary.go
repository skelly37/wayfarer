package handlers

import (
	"fmt"
	"net/http"
	"path"
	"slices"
	"strconv"
	"time"
	"wayfarer/connection"
	"wayfarer/google"
	"wayfarer/google/responses"
	outputs "wayfarer/responses"
)

func getLastSleep(start, end time.Time, health *google.GoogleClient) outputs.Sleep {
	filter := fmt.Sprintf(`sleep.interval.end_time >= "%s" AND sleep.interval.end_time < "%s"`,
		start.UTC().Format(time.RFC3339), end.UTC().Format(time.RFC3339))

	points := google.ListAll[responses.SleepPoint](health, google.List("sleep"), google.Filter(filter))
	if len(points) == 0 {
		return outputs.Sleep{}
	}
	lastSleep := points[0].Body

	return outputs.Sleep{
		Interval:    lastSleep.Interval,
		IsMainSleep: lastSleep.Metadata.MainSleep,
		Stages:      lastSleep.Stages,
	}
}

func getHeartRate(dateStr, nextDateStr string, start, end time.Time, sleep outputs.Sleep, health *google.GoogleClient) outputs.HeartRate {
	zonesFilter := fmt.Sprintf(`daily_heart_rate_zones.date >= "%s" AND daily_heart_rate_zones.date < "%s"`, dateStr, nextDateStr)
	var hrZones responses.HeartRateZones
	if zPoints := google.ListAll[responses.HeartRateZonesPoint](health, google.List("daily-heart-rate-zones"), google.Filter(zonesFilter)); len(zPoints) > 0 {
		hrZones = zPoints[0].Body.HeartRateZones
	}

	hrStart := start
	if sleep.Interval.StartTime != "" {
		if st, err := time.Parse(time.RFC3339, sleep.Interval.StartTime); err == nil && st.Before(hrStart) {
			hrStart = st.Truncate(5 * time.Minute)
		}
	}

	heartRate := google.RollUpAll[responses.HeartRatePoint](health, google.RollUp("heart-rate"), hrStart, end, 300)

	result := outputs.HeartRate{
		HeartRateZones: hrZones,
		Readings:       make([]outputs.HeartRateReading, 0, len(heartRate)),
	}

	if len(heartRate) == 0 {
		return result
	}

	var minVal, maxVal float64
	hasDayPoint := false

	for _, p := range slices.Backward(heartRate) {
		inDay := true
		if t, err := time.Parse(time.RFC3339, p.EndTime); err == nil {
			inDay = !t.Before(start) && t.Before(end.Add(5*time.Minute))
		}
		if inDay {
			if !hasDayPoint {
				minVal = p.HeartRate.MinBeatsPerMinute
				maxVal = p.HeartRate.MaxBeatsPerMinute
				hasDayPoint = true
			} else {
				if p.HeartRate.MinBeatsPerMinute < minVal {
					minVal = p.HeartRate.MinBeatsPerMinute
				}
				if p.HeartRate.MaxBeatsPerMinute > maxVal {
					maxVal = p.HeartRate.MaxBeatsPerMinute
				}
			}
		}

		result.Readings = append(result.Readings, outputs.HeartRateReading{
			Start:   p.StartTime,
			End:     p.EndTime,
			Average: p.HeartRate.AverageBeatsPerMinute,
			Min:     p.HeartRate.MinBeatsPerMinute,
			Max:     p.HeartRate.MaxBeatsPerMinute,
		})
	}

	result.Min = minVal
	result.Max = maxVal

	return result
}

func getDailyVitals(dateStr, nextDateStr string, health *google.GoogleClient) outputs.DailyVitals {
	filter := func(name string) string {
		return fmt.Sprintf(`%s.date >= "%s" AND %s.date < "%s"`, name, dateStr, name, nextDateStr)
	}

	var result outputs.DailyVitals
	RunParallel(
		func() {
			if bpm := google.ListAll[responses.DailyBRPoint](health, google.List("daily-respiratory-rate"), google.Filter(filter("daily_respiratory_rate"))); len(bpm) > 0 {
				result.BreathsPerMinute = bpm[0].Body.BreathsPerMinute
			}
		},
		func() {
			if hrv := google.ListAll[responses.DailyHRVPoint](health, google.List("daily-heart-rate-variability"), google.Filter(filter("daily_heart_rate_variability"))); len(hrv) > 0 {
				result.HeartRateVariability = hrv[0].Body.HeartRateVariability
			}
		},
		func() {
			if saturation := google.ListAll[responses.DailySaturationPoint](health, google.List("daily-oxygen-saturation"), google.Filter(filter("daily_oxygen_saturation"))); len(saturation) > 0 {
				result.AverageSaturation = saturation[0].Body.AverageSaturation
				result.MinSaturation = saturation[0].Body.LowestSaturation
				result.MaxSaturation = saturation[0].Body.HighestSaturation
			}
		},
		func() {
			if rhr := google.ListAll[responses.DailyRHRPoint](health, google.List("daily-resting-heart-rate"), google.Filter(filter("daily_resting_heart_rate"))); len(rhr) > 0 {
				result.RestingHeartRate, _ = strconv.ParseInt(rhr[0].Body.BeatsPerMinute, 10, 64)
			}
		})

	return result
}

func getDailyStats(start, end time.Time, health *google.GoogleClient) outputs.DailyStats {
	var steps []responses.StepsRollupPoint
	var distance []responses.DistanceRollupPoint
	RunParallel(
		func() {
			steps = google.RollUpAll[responses.StepsRollupPoint](health, google.RollUp("steps"), start, end, 300)
		},
		func() {
			distance = google.RollUpAll[responses.DistanceRollupPoint](health, google.RollUp("distance"), start, end, 300)
		})

	type bucket struct {
		start string
		end   string
		steps int64
		dist  int64
	}
	byStart := make(map[string]*bucket, max(len(steps), len(distance)))
	keys := make([]string, 0, max(len(steps), len(distance)))

	ensure := func(s, e string) *bucket {
		if b, ok := byStart[s]; ok {
			return b
		}
		b := &bucket{start: s, end: e}
		byStart[s] = b
		keys = append(keys, s)
		return b
	}

	for _, sp := range steps {
		v, _ := strconv.ParseInt(sp.Steps.Count, 10, 64)
		ensure(sp.StartTime, sp.EndTime).steps += v
	}
	for _, dp := range distance {
		v, _ := strconv.ParseInt(dp.Distance.Millimeters, 10, 64)
		ensure(dp.StartTime, dp.EndTime).dist += v
	}
	slices.Sort(keys)

	output := outputs.DailyStats{
		TimePoints: make([]outputs.DailyStatsTimePoint, 0, len(keys)),
	}
	var stepsSum, distSum int64
	for _, k := range keys {
		b := byStart[k]
		stepsSum += b.steps
		distSum += b.dist
		output.TimePoints = append(output.TimePoints, outputs.DailyStatsTimePoint{
			StartTime:     b.start,
			EndTime:       b.end,
			StepsSoFar:    stepsSum,
			DistanceSoFar: distSum,
		})
	}

	return output
}

func getExercises(dateStr, nextDateStr string, health *google.GoogleClient) []outputs.GoogleExercise {
	filter := fmt.Sprintf(`exercise.interval.civil_start_time >= "%sT00:00:00" AND exercise.interval.civil_start_time < "%sT00:00:00"`,
		dateStr, nextDateStr)

	points := google.ListAll[responses.ExercisePoint](health, google.List("exercise"), google.Filter(filter))
	result := make([]outputs.GoogleExercise, 0, len(points))
	for _, p := range slices.Backward(points) {
		result = append(result, outputs.GoogleExercise{ID: path.Base(p.Name), Source: p.Source.Device.DisplayName, ExerciseBody: p.Body})
	}
	return result
}

// GET /api/v1/dailySummary/{date}
func DailySummary(s *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		timezone := userTz(r, s.DB, s.Health.UserID)
		dateStr := r.PathValue("date")
		start, err := time.ParseInLocation(time.DateOnly, dateStr, timezone)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid date (expected YYYY-MM-DD)")
			return
		}
		todayStr := time.Now().In(timezone).Format(time.DateOnly)
		if dateStr > todayStr {
			WriteErr(w, http.StatusBadRequest, "date cannot be in the future")
			return
		}

		end := start.AddDate(0, 0, 1)
		nextDateStr := end.Format(time.DateOnly)
		health := s.Health.WithRefreshable(dateStr < todayStr)

		result := outputs.DailySummary{
			Date: responses.Date{
				Year:  int64(start.Year()),
				Month: int64(start.Month()),
				Day:   int64(start.Day()),
			},
		}

		RunParallel(
			func() {
				result.Sleep = getLastSleep(start, end, health)
				result.HeartRate = getHeartRate(dateStr, nextDateStr, start, end, result.Sleep, health)
			},
			func() {
				result.DailyVitals = getDailyVitals(dateStr, nextDateStr, health)
			},
			func() {
				result.DailyStats = getDailyStats(start, end, health)
			},
			func() {
				result.Exercises = getExercises(dateStr, nextDateStr, health)
			})

		writeJSON(w, http.StatusOK, result)
	}
}
