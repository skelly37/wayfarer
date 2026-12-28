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

func getHeartRate(date, nextDate string, start, end time.Time, sleep outputs.Sleep, health *google.GoogleClient) outputs.HeartRate {
	hrStart := start
	if sleep.Interval.StartTime != "" {
		if sleepStart, err := time.Parse(time.RFC3339, sleep.Interval.StartTime); err == nil && sleepStart.Before(hrStart) {
			hrStart = sleepStart.Truncate(5 * time.Minute)
		}
	}

	return fetchHeartRate(health, date, nextDate, hrStart, end, start, end, 300)
}

func getDailyVitals(date, nextDate string, health *google.GoogleClient) outputs.DailyVitals {
	filter := func(name string) string {
		return fmt.Sprintf(`%s.date >= "%s" AND %s.date < "%s"`, name, date, name, nextDate)
	}

	var result outputs.DailyVitals
	RunParallel(
		func() {
			if respiratoryRates := google.ListAll[responses.DailyBRPoint](health, google.List("daily-respiratory-rate"), google.Filter(filter("daily_respiratory_rate"))); len(respiratoryRates) > 0 {
				result.BreathsPerMinute = respiratoryRates[0].Body.BreathsPerMinute
			}
		},
		func() {
			if hrvPoints := google.ListAll[responses.DailyHRVPoint](health, google.List("daily-heart-rate-variability"), google.Filter(filter("daily_heart_rate_variability"))); len(hrvPoints) > 0 {
				result.HeartRateVariability = hrvPoints[0].Body.HeartRateVariability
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
			if rhrPoints := google.ListAll[responses.DailyRHRPoint](health, google.List("daily-resting-heart-rate"), google.Filter(filter("daily_resting_heart_rate"))); len(rhrPoints) > 0 {
				if restingBpm, ok := parseRoundedInt64(rhrPoints[0].Body.BeatsPerMinute); ok {
					result.RestingHeartRate = restingBpm
				}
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
		start    string
		end      string
		steps    int64
		distance int64
	}
	byStartTime := make(map[string]*bucket, max(len(steps), len(distance)))
	keys := make([]string, 0, max(len(steps), len(distance)))

	ensureBucket := func(startTime, endTime string) *bucket {
		if entry, ok := byStartTime[startTime]; ok {
			return entry
		}
		entry := &bucket{start: startTime, end: endTime}
		byStartTime[startTime] = entry
		keys = append(keys, startTime)
		return entry
	}

	for _, stepPoint := range steps {
		count, _ := strconv.ParseInt(stepPoint.Steps.Count, 10, 64)
		ensureBucket(stepPoint.StartTime, stepPoint.EndTime).steps += count
	}
	for _, distancePoint := range distance {
		millimeters, _ := strconv.ParseInt(distancePoint.Distance.Millimeters, 10, 64)
		ensureBucket(distancePoint.StartTime, distancePoint.EndTime).distance += millimeters
	}
	slices.Sort(keys)

	output := outputs.DailyStats{
		TimePoints: make([]outputs.DailyStatsTimePoint, 0, len(keys)),
	}
	var stepsSum, distanceSum int64
	for _, startTime := range keys {
		entry := byStartTime[startTime]
		stepsSum += entry.steps
		distanceSum += entry.distance
		output.TimePoints = append(output.TimePoints, outputs.DailyStatsTimePoint{
			StartTime:     entry.start,
			EndTime:       entry.end,
			StepsSoFar:    stepsSum,
			DistanceSoFar: distanceSum,
		})
	}

	return output
}

func getExercises(date, nextDate string, health *google.GoogleClient) []outputs.GoogleExercise {
	filter := fmt.Sprintf(`exercise.interval.civil_start_time >= "%sT00:00:00" AND exercise.interval.civil_start_time < "%sT00:00:00"`,
		date, nextDate)

	points := google.ListAll[responses.ExercisePoint](health, google.List("exercise"), google.Filter(filter))
	result := make([]outputs.GoogleExercise, 0, len(points))
	for _, point := range slices.Backward(points) {
		result = append(result, outputs.GoogleExercise{ID: path.Base(point.Name), Source: point.Source.Device.DisplayName, ExerciseBody: point.Body})
	}
	return result
}

// GET /api/v1/dailySummary/{date}
func DailySummary(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		timezone := userTz(r, server.DB, server.Health.UserID)
		date := r.PathValue("date")
		start, err := time.ParseInLocation(time.DateOnly, date, timezone)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid date (expected YYYY-MM-DD)")
			return
		}
		todayDate := time.Now().In(timezone).Format(time.DateOnly)
		if date > todayDate {
			WriteErr(w, http.StatusBadRequest, "date cannot be in the future")
			return
		}

		end := start.AddDate(0, 0, 1)
		nextDate := end.Format(time.DateOnly)
		health := server.Health.WithRefreshable(date < todayDate)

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
				result.HeartRate = getHeartRate(date, nextDate, start, end, result.Sleep, health)
			},
			func() {
				result.DailyVitals = getDailyVitals(date, nextDate, health)
			},
			func() {
				result.DailyStats = getDailyStats(start, end, health)
			},
			func() {
				result.Exercises = getExercises(date, nextDate, health)
			})

		writeJSON(w, http.StatusOK, result)
	}
}
