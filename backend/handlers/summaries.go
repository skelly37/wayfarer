package handlers

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"wayfarer/connection"
	"wayfarer/google"
	"wayfarer/google/responses"
	outputs "wayfarer/responses"
)

const (
	maxSummaryDays = 366
	hrChunkDays    = 14
)

type rawSummaries struct {
	steps      []responses.StepsDailyRollupPoint
	distance   []responses.DistanceDailyRollupPoint
	exercises  []responses.ExercisePoint
	sleeps     []responses.SleepPoint
	hrRollups  []responses.HeartRateDailyRollupPoint
	hrZones    []responses.TimeInHeartRateZoneDailyRollupPoint
	rhrPoints  []responses.DailyRHRPoint
	hrvPoints  []responses.DailyHRVPoint
	spo2Points []responses.DailySaturationPoint
	brPoints   []responses.DailyBRPoint
}

func listByDateChunked[T any](
	health *google.GoogleClient,
	dataType, filterField string,
	start, end time.Time,
	todayDate string,
) []T {
	return google.ListChunked[T](health, dataType, start, end, defaultChunkDays, todayDate, func(chunkStart, chunkEnd time.Time) string {
		return fmt.Sprintf(`%s.date >= "%s" AND %s.date < "%s"`,
			filterField, chunkStart.Format(time.DateOnly), filterField, chunkEnd.Format(time.DateOnly))
	})
}

func fetchSummaries(health *google.GoogleClient, start, end time.Time, todayDate string) rawSummaries {
	var raw rawSummaries

	RunParallel(
		func() {
			raw.steps = google.DailyRollUpChunked[responses.StepsDailyRollupPoint](health, "steps", start, end, defaultChunkDays, todayDate)
		},
		func() {
			raw.distance = google.DailyRollUpChunked[responses.DistanceDailyRollupPoint](health, "distance", start, end, defaultChunkDays, todayDate)
		},
		func() {
			raw.exercises = google.ListChunked[responses.ExercisePoint](health, "exercise", start, end, defaultChunkDays, todayDate, exerciseDateFilter)
		},
		func() {
			raw.sleeps = google.ListChunked[responses.SleepPoint](health, "sleep", start, end, defaultChunkDays, todayDate, func(chunkStart, chunkEnd time.Time) string {
				return fmt.Sprintf(`sleep.interval.end_time >= "%s" AND sleep.interval.end_time < "%s"`,
					chunkStart.UTC().Format(time.RFC3339), chunkEnd.UTC().Format(time.RFC3339))
			})
		},
		func() {
			raw.hrRollups = google.DailyRollUpChunked[responses.HeartRateDailyRollupPoint](health, "heart-rate", start, end, hrChunkDays, todayDate)
		},
		func() {
			raw.hrZones = google.DailyRollUpChunked[responses.TimeInHeartRateZoneDailyRollupPoint](health, "time-in-heart-rate-zone", start, end, hrChunkDays, todayDate)
		},
		func() {
			raw.rhrPoints = listByDateChunked[responses.DailyRHRPoint](health, "daily-resting-heart-rate", "daily_resting_heart_rate", start, end, todayDate)
		},
		func() {
			raw.hrvPoints = listByDateChunked[responses.DailyHRVPoint](health, "daily-heart-rate-variability", "daily_heart_rate_variability", start, end, todayDate)
		},
		func() {
			raw.spo2Points = listByDateChunked[responses.DailySaturationPoint](health, "daily-oxygen-saturation", "daily_oxygen_saturation", start, end, todayDate)
		},
		func() {
			raw.brPoints = listByDateChunked[responses.DailyBRPoint](health, "daily-respiratory-rate", "daily_respiratory_rate", start, end, todayDate)
		},
	)

	return raw
}

func parseGoogleDurationSec(raw string) float64 {
	duration, err := time.ParseDuration(strings.TrimSpace(raw))
	if err != nil || duration <= 0 {
		return 0
	}
	return duration.Seconds()
}

func normalizeHrZone(zone string) string {
	normalized := strings.TrimPrefix(strings.ToUpper(strings.TrimSpace(zone)), "ZONE_")
	switch normalized {
	case "BELOW", "OUT_OF_RANGE":
		return "LIGHT"
	default:
		return normalized
	}
}

func addInt64(dst **int64, delta int64) {
	if *dst == nil {
		*dst = new(delta)
		return
	}
	**dst += delta
}

func setIfPositive(dst **float64, value float64) {
	if value > 0 {
		*dst = new(value)
	}
}

type summaryAggregator struct {
	from     string
	to       string
	timezone *time.Location
	byDate   map[string]*outputs.DayAggregate
}

func (agg *summaryAggregator) ensureDay(date string) *outputs.DayAggregate {
	if date == "" || date < agg.from || date > agg.to {
		return nil
	}
	day, ok := agg.byDate[date]
	if !ok {
		day = &outputs.DayAggregate{Date: date}
		agg.byDate[date] = day
	}
	return day
}

func (agg *summaryAggregator) ensureHR(day *outputs.DayAggregate) *outputs.DayHeartRateAggregate {
	if day.HeartRate == nil {
		day.HeartRate = &outputs.DayHeartRateAggregate{ZoneSeconds: make(map[string]float64)}
	}
	return day.HeartRate
}

func (agg *summaryAggregator) ensureVitals(day *outputs.DayAggregate) *outputs.DayVitalsAggregate {
	if day.Vitals == nil {
		day.Vitals = &outputs.DayVitalsAggregate{}
	}
	return day.Vitals
}

func (agg *summaryAggregator) addSteps(points []responses.StepsDailyRollupPoint) {
	for _, point := range points {
		raw := strings.TrimSpace(point.Steps.Count)
		if raw == "" {
			continue
		}
		count, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			continue
		}
		if day := agg.ensureDay(point.Start.Date.ISO()); day != nil {
			addInt64(&day.Steps, count)
		}
	}
}

func (agg *summaryAggregator) addDistance(points []responses.DistanceDailyRollupPoint) {
	for _, point := range points {
		raw := strings.TrimSpace(point.Distance.Millimeters)
		if raw == "" {
			continue
		}
		millimeters, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			continue
		}
		if day := agg.ensureDay(point.Start.Date.ISO()); day != nil {
			addInt64(&day.DistanceMillimeters, millimeters)
		}
	}
}

func (agg *summaryAggregator) addActivityDistance(exercises []responses.ExercisePoint) {
	for _, exercise := range exercises {
		if exercise.Body.Metrics.Distance == nil || *exercise.Body.Metrics.Distance <= 0 {
			continue
		}
		date, ok := dateInTz(exercise.Body.Interval.StartTime, agg.timezone)
		if !ok {
			continue
		}
		if day := agg.ensureDay(date); day != nil {
			addInt64(&day.ActivityDistanceMillimeters, *exercise.Body.Metrics.Distance)
		}
	}
}

func (agg *summaryAggregator) addSleeps(sleeps []responses.SleepPoint) {
	type sleepChoice struct {
		body        responses.SleepBody
		durationSec float64
	}
	chosenSleep := make(map[string]sleepChoice)
	for _, point := range sleeps {
		date, ok := dateInTz(point.Body.Interval.EndTime, agg.timezone)
		if !ok || date < agg.from || date > agg.to {
			continue
		}
		durationSec := intervalDurationSec(point.Body.Interval)
		prev, exists := chosenSleep[date]
		if !exists ||
			(point.Body.Metadata.MainSleep && !prev.body.Metadata.MainSleep) ||
			(point.Body.Metadata.MainSleep == prev.body.Metadata.MainSleep && durationSec > prev.durationSec) {
			chosenSleep[date] = sleepChoice{body: point.Body, durationSec: durationSec}
		}
	}
	for date, choice := range chosenSleep {
		day := agg.ensureDay(date)
		if day == nil {
			continue
		}
		var deep, rem, light, awake float64
		for _, stage := range choice.body.Stages {
			seconds := intervalDurationSec(stage.Interval)
			if seconds <= 0 {
				continue
			}
			switch strings.ToUpper(stage.Type) {
			case "DEEP":
				deep += seconds
			case "REM":
				rem += seconds
			case "LIGHT":
				light += seconds
			case "AWAKE":
				awake += seconds
			}
		}
		inBed := choice.durationSec
		if inBed <= 0 {
			inBed = deep + rem + light + awake
		}
		day.Sleep = &outputs.DaySleepAggregate{
			StartTime:    choice.body.Interval.StartTime,
			EndTime:      choice.body.Interval.EndTime,
			InBedSeconds: inBed,
			DeepSeconds:  deep,
			RemSeconds:   rem,
			LightSeconds: light,
			AwakeSeconds: awake,
		}
	}
}

func (agg *summaryAggregator) addHeartRateRollups(points []responses.HeartRateDailyRollupPoint) {
	for _, point := range points {
		if point.HeartRate.AverageBeatsPerMinute <= 0 {
			continue
		}
		day := agg.ensureDay(point.Start.Date.ISO())
		if day == nil {
			continue
		}
		hr := agg.ensureHR(day)
		hr.Average = new(point.HeartRate.AverageBeatsPerMinute)
		setIfPositive(&hr.Min, point.HeartRate.MinBeatsPerMinute)
		setIfPositive(&hr.Max, point.HeartRate.MaxBeatsPerMinute)
	}
}

func (agg *summaryAggregator) addRestingHeartRate(points []responses.DailyRHRPoint) {
	// Iterate backward so the newest point (first in Google's newest-first order) wins on duplicates.
	for _, point := range slices.Backward(points) {
		restingBpm, ok := parseRoundedInt64(point.Body.BeatsPerMinute)
		if !ok {
			continue
		}
		if day := agg.ensureDay(point.Body.Date.ISO()); day != nil {
			agg.ensureHR(day).Resting = new(restingBpm)
		}
	}
}

func (agg *summaryAggregator) addHeartRateZones(points []responses.TimeInHeartRateZoneDailyRollupPoint) {
	for _, point := range points {
		date := point.Start.Date.ISO()
		if date == "" || date < agg.from || date > agg.to {
			continue
		}
		var hr *outputs.DayHeartRateAggregate
		for _, entry := range point.TimeInHeartRateZone.Zones {
			seconds := parseGoogleDurationSec(entry.Duration)
			if seconds <= 0 {
				continue
			}
			zone := normalizeHrZone(entry.Zone)
			if zone == "" {
				continue
			}
			if hr == nil {
				day := agg.ensureDay(date)
				if day == nil {
					break
				}
				hr = agg.ensureHR(day)
			}
			hr.ZoneSeconds[zone] += seconds
		}
	}
}

func (agg *summaryAggregator) addVitals(
	hrvPoints []responses.DailyHRVPoint,
	spo2Points []responses.DailySaturationPoint,
	brPoints []responses.DailyBRPoint,
) {
	// Iterate backward so the newest point (first in Google's newest-first order) wins on duplicates.
	for _, point := range slices.Backward(hrvPoints) {
		if point.Body.HeartRateVariability <= 0 {
			continue
		}
		if day := agg.ensureDay(point.Body.Date.ISO()); day != nil {
			agg.ensureVitals(day).HeartRateVariability = new(point.Body.HeartRateVariability)
		}
	}

	for _, point := range slices.Backward(spo2Points) {
		if point.Body.AverageSaturation <= 0 && point.Body.LowestSaturation <= 0 && point.Body.HighestSaturation <= 0 {
			continue
		}
		if day := agg.ensureDay(point.Body.Date.ISO()); day != nil {
			vitals := agg.ensureVitals(day)
			setIfPositive(&vitals.AverageSaturation, point.Body.AverageSaturation)
			setIfPositive(&vitals.MinSaturation, point.Body.LowestSaturation)
			setIfPositive(&vitals.MaxSaturation, point.Body.HighestSaturation)
		}
	}

	for _, point := range slices.Backward(brPoints) {
		if point.Body.BreathsPerMinute <= 0 {
			continue
		}
		if day := agg.ensureDay(point.Body.Date.ISO()); day != nil {
			agg.ensureVitals(day).BreathsPerMinute = new(point.Body.BreathsPerMinute)
		}
	}
}

func (agg *summaryAggregator) build() []outputs.DayAggregate {
	// Pre-allocate non-nil slice so empty results serialize as [] instead of null.
	days := make([]outputs.DayAggregate, 0, len(agg.byDate))
	for _, day := range agg.byDate {
		days = append(days, *day)
	}
	slices.SortFunc(days, func(a, b outputs.DayAggregate) int {
		return strings.Compare(a.Date, b.Date)
	})
	return days
}

func aggregateSummaries(from, to string, timezone *time.Location, raw rawSummaries) []outputs.DayAggregate {
	agg := summaryAggregator{
		from:     from,
		to:       to,
		timezone: timezone,
		byDate:   make(map[string]*outputs.DayAggregate),
	}
	agg.addSteps(raw.steps)
	agg.addDistance(raw.distance)
	agg.addActivityDistance(raw.exercises)
	agg.addSleeps(raw.sleeps)
	agg.addHeartRateRollups(raw.hrRollups)
	agg.addRestingHeartRate(raw.rhrPoints)
	agg.addHeartRateZones(raw.hrZones)
	agg.addVitals(raw.hrvPoints, raw.spo2Points, raw.brPoints)
	return agg.build()
}

// GET /api/v1/summaries?from&to
func Summaries(server *connection.Server) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		timezone := userTz(r, server.DB, server.Health.UserID)
		start, end, from, _, err := dayRange(r, timezone)
		if err != nil || start == nil || end == nil {
			WriteErr(w, http.StatusBadRequest, "from and to are required (YYYY-MM-DD)")
			return
		}
		if !start.Before(*end) {
			WriteErr(w, http.StatusBadRequest, "from must be before or equal to to")
			return
		}
		if start.AddDate(0, 0, maxSummaryDays).Before(*end) {
			WriteErr(w, http.StatusBadRequest, fmt.Sprintf("date range cannot exceed %d days", maxSummaryDays))
			return
		}

		toDate := r.URL.Query().Get("to")
		todayDate := time.Now().In(timezone).Format(time.DateOnly)

		raw := fetchSummaries(server.Health, *start, *end, todayDate)
		days := aggregateSummaries(from, toDate, timezone, raw)
		writeJSON(w, http.StatusOK, outputs.SummariesResponse{Days: days})
	}
}
