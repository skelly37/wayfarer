package proxy

// TODO safety, better error handling

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"time"
	"wayfarer/google"
	"wayfarer/google/responses"
	"wayfarer/proxy"
	outputs "wayfarer/proxy/outputs"
)

func fiveMinuteRollup(date time.Time) io.Reader {
	return google.RollUpBody(date.Format(time.RFC3339), date.AddDate(0, 0, 1).Format(time.RFC3339), 300)
}

func getLastSleep(date time.Time, s *proxy.Server) outputs.Sleep {
	filter := fmt.Sprintf("sleep.interval.end_time >= \"%s\" AND sleep.interval.end_time < \"%s\"", date.Format(time.RFC3339), date.AddDate(0, 0, 1).Format(time.RFC3339))

	points := s.Health.Get[responses.ListResponse[responses.SleepPoint]](google.List("sleep"), google.Filter(filter)).Points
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

func getHeartRate(date time.Time, s *proxy.Server) outputs.HeartRate {
	zonesFilter := fmt.Sprintf("daily_heart_rate_zones.date >= \"%s\"", date.Format(time.DateOnly))
	points := s.Health.Get[responses.ListResponse[responses.HeartRateZonesPoint]](google.List("daily-heart-rate-zones"), google.Filter(zonesFilter)).Points
	var hrZones responses.HeartRateZones
	if len(points) > 0 {
		hrZones = points[0].Body.HeartRateZones
	}

	heartRate := s.Health.Post[responses.RollupResponse[responses.HeartRatePoint]](google.RollUp("heart-rate"), fiveMinuteRollup(date), nil).Points

	result := outputs.HeartRate{
		HeartRateZones: hrZones,
		Readings:       make([]outputs.HeartRateReading, 0, len(heartRate)),
	}

	if len(heartRate) == 0 {
		return result
	}

	var min float64 = heartRate[0].HeartRate.MinBeatsPerMinute
	var max float64 = heartRate[0].HeartRate.MaxBeatsPerMinute

	for _, p := range slices.Backward(heartRate) {
		if p.HeartRate.MinBeatsPerMinute < min {
			min = p.HeartRate.MinBeatsPerMinute
		}

		if p.HeartRate.MaxBeatsPerMinute > max {
			max = p.HeartRate.MaxBeatsPerMinute
		}

		result.Readings = append(result.Readings, outputs.HeartRateReading{
			Start:   p.StartTime,
			End:     p.EndTime,
			Average: p.HeartRate.AverageBeatsPerMinute,
			Min:     p.HeartRate.MinBeatsPerMinute,
			Max:     p.HeartRate.MaxBeatsPerMinute,
		})
	}

	result.Min = min
	result.Max = max

	return result
}

func getDailyVitals(date time.Time, s *proxy.Server) outputs.DailyVitals {
	filter := func(name string) string {
		return fmt.Sprintf("%s.date >= \"%s\"", name, date.Format(time.DateOnly))
	}

	bpm := s.Health.Get[responses.ListResponse[responses.DailyBRPoint]](google.List("daily-respiratory-rate"), google.Filter(filter("daily_respiratory_rate")))
	hrv := s.Health.Get[responses.ListResponse[responses.DailyHRVPoint]](google.List("daily-heart-rate-variability"), google.Filter(filter("daily_heart_rate_variability")))
	saturation := s.Health.Get[responses.ListResponse[responses.DailySaturationPoint]](google.List("daily-oxygen-saturation"), google.Filter(filter("daily_oxygen_saturation")))
	rhr := s.Health.Get[responses.ListResponse[responses.DailyRHRPoint]](google.List("daily-resting-heart-rate"), google.Filter(filter("daily_resting_heart_rate")))

	var restingInt int64
	if len(rhr.Points) > 0 {
		restingInt, _ = strconv.ParseInt(rhr.Points[0].Body.BeatsPerMinute, 10, 64)
	}

	result := outputs.DailyVitals{
		RestingHeartRate: restingInt,
	}
	if len(bpm.Points) > 0 {
		result.BreathsPerMinute = int64(bpm.Points[0].Body.BreathsPerMinute)
	}
	if len(hrv.Points) > 0 {
		result.HeartRateVariability = hrv.Points[0].Body.HeartRateVariability
	}
	if len(saturation.Points) > 0 {
		result.AverageSaturation = saturation.Points[0].Body.AverageSaturation
		result.MinSaturation = saturation.Points[0].Body.LowestSaturation
		result.MaxSaturation = saturation.Points[0].Body.HighestSaturation
	}

	return result
}

func getDailyStats(date time.Time, s *proxy.Server) outputs.DailyStats {
	steps := s.Health.Post[responses.RollupResponse[responses.StepsRollupPoint]](google.RollUp("steps"), fiveMinuteRollup(date), nil).Points
	distance := s.Health.Post[responses.RollupResponse[responses.DistanceRollupPoint]](google.RollUp("distance"), fiveMinuteRollup(date), nil).Points

	output := outputs.DailyStats{
		TimePoints: make([]outputs.DailyStatsTimePoint, 0, len(steps)),
	}

	var stepsSum int64 = 0
	var distSum int64 = 0

	for i, stepsPoint := range slices.Backward(steps) {
		readingSteps, _ := strconv.ParseInt(stepsPoint.Steps.Count, 10, 64)
		readingDist, _ := strconv.ParseInt(distance[i].Distance.Millimeters, 10, 64)

		stepsSum += readingSteps
		distSum += readingDist

		output.TimePoints = append(output.TimePoints, outputs.DailyStatsTimePoint{
			StartTime:     stepsPoint.StartTime,
			EndTime:       stepsPoint.EndTime,
			StepsSoFar:    stepsSum,
			DistanceSoFar: distSum,
		})
	}

	return output
}

func getExercises(date time.Time, s *proxy.Server) []responses.ExerciseBody {
	filter := fmt.Sprintf("exercise.interval.civil_start_time >= \"%sT00:00:00\" AND exercise.interval.civil_start_time < \"%sT00:00:00\"",
		date.Format(time.DateOnly), date.AddDate(0, 0, 1).Format(time.DateOnly))

	resp := s.Health.Get[responses.ListResponse[responses.ExercisePoint]](google.List("exercise"), google.Filter(filter))
	result := make([]responses.ExerciseBody, 0, len(resp.Points))
	for _, p := range slices.Backward(resp.Points) {
		result = append(result, p.Body)
	}
	return result
}

func HandleDailySummary(s *proxy.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		date, err := time.Parse(time.DateOnly, r.PathValue("date"))

		if err != nil {
			panic("Failed to parse time " + err.Error())
		}

		result := outputs.DailySummary{
			Date: responses.Date{Year: int64(date.Year()),
				Month: int64(date.Month()),
				Day:   int64(date.Day())},
			Sleep:       getLastSleep(date, s),
			HeartRate:   getHeartRate(date, s),
			DailyVitals: getDailyVitals(date, s),
			DailyStats:  getDailyStats(date, s),
			Exercises:   getExercises(date, s),
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(result)
	}
}
