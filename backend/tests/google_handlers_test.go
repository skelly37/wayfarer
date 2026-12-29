package tests

import (
	"context"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	"wayfarer/google"
	"wayfarer/handlers"
	"wayfarer/responses"
)

const sampleTcxXML = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase>
  <Activities>
    <Activity Sport="Running">
      <Lap>
        <Track>
          <Trackpoint>
            <Time>2025-05-10T07:00:00Z</Time>
            <Position><LatitudeDegrees>52.2297</LatitudeDegrees><LongitudeDegrees>21.0122</LongitudeDegrees></Position>
            <AltitudeMeters>110.5</AltitudeMeters>
            <HeartRateBpm><Value>130</Value></HeartRateBpm>
          </Trackpoint>
          <Trackpoint>
            <Time>2025-05-10T07:05:00Z</Time>
            <Position><LatitudeDegrees>52.2350</LatitudeDegrees><LongitudeDegrees>21.0200</LongitudeDegrees></Position>
            <AltitudeMeters>115.0</AltitudeMeters>
            <HeartRateBpm><Value>165</Value></HeartRateBpm>
          </Trackpoint>
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`

func TestProfile_ReturnsGoogleDisplayNameAndPrimaryPhoto(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/me" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer test-access-token" {
			http.Error(w, "missing bearer token", http.StatusUnauthorized)
			return
		}
		writeFakeJSON(w, map[string]any{
			"resourceName": "people/123",
			"names":        []map[string]any{{"displayName": "Jan Kowalski"}},
			"photos": []map[string]any{
				{"url": "https://img.example/secondary.jpg", "metadata": map[string]any{"primary": false}},
				{"url": "https://img.example/primary.jpg", "metadata": map[string]any{"primary": true}},
			},
		})
	})

	_, cookie := createUser(t, "DB Fallback Name")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /profile expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	profile := decodeJSON[responses.ProfileResponse](t, rec)
	if profile.Name != "Jan Kowalski" || profile.PhotoURL == nil || *profile.PhotoURL != "https://img.example/primary.jpg" {
		t.Fatalf("unexpected profile: %+v", profile)
	}
}

func TestProfile_FallsBackToDatabaseNameWhenGoogleNamesEmpty(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		writeFakeJSON(w, map[string]any{"resourceName": "people/123", "names": []any{}, "photos": []any{}})
	})

	_, cookie := createUser(t, "DB Fallback Name")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/profile", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /profile expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	profile := decodeJSON[responses.ProfileResponse](t, rec)
	if profile.Name != "DB Fallback Name" || profile.PhotoURL != nil {
		t.Fatalf("unexpected fallback profile: %+v", profile)
	}
}

func TestDailySummary_AggregatesSleepHeartRateVitalsStatsAndExercises(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/dataTypes/sleep/dataPoints":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{{
					"sleep": map[string]any{
						"interval": map[string]any{
							"startTime": "2025-05-09T23:00:00Z",
							"endTime":   "2025-05-10T06:30:00Z",
						},
						"metadata": map[string]any{"mainSleep": true},
						"stages": []map[string]any{{
							"startTime": "2025-05-09T23:00:00Z",
							"endTime":   "2025-05-10T00:00:00Z",
							"type":      "DEEP",
						}},
					},
				}},
			})
		case "/dataTypes/daily-heart-rate-zones/dataPoints":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{{
					"dailyHeartRateZones": map[string]any{
						"date": map[string]any{"year": 2025, "month": 5, "day": 10},
						"heartRateZones": []map[string]any{
							{"minBeatsPerMinute": "100", "maxBeatsPerMinute": "130", "heartRateZoneType": "FAT_BURN"},
						},
					},
				}},
			})
		case "/dataTypes/heart-rate/dataPoints:rollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{
						"startTime": "2025-05-10T08:05:00Z",
						"endTime":   "2025-05-10T08:10:00Z",
						"heartRate": map[string]any{"beatsPerMinuteAvg": 95, "beatsPerMinuteMin": 80, "beatsPerMinuteMax": 120},
					},
					{
						"startTime": "2025-05-10T08:00:00Z",
						"endTime":   "2025-05-10T08:05:00Z",
						"heartRate": map[string]any{"beatsPerMinuteAvg": 65, "beatsPerMinuteMin": 55, "beatsPerMinuteMax": 72},
					},
					{
						// Previous evening inside sleep window: included in readings, excluded from day min/max.
						"startTime": "2025-05-09T23:30:00Z",
						"endTime":   "2025-05-09T23:35:00Z",
						"heartRate": map[string]any{"beatsPerMinuteAvg": 45, "beatsPerMinuteMin": 42, "beatsPerMinuteMax": 48},
					},
				},
			})
		case "/dataTypes/daily-respiratory-rate/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{{"dailyRespiratoryRate": map[string]any{"breathsPerMinute": 14.5}}}})
		case "/dataTypes/daily-heart-rate-variability/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{{"dailyHeartRateVariability": map[string]any{"averageHeartRateVariabilityMilliseconds": 58.2}}}})
		case "/dataTypes/daily-oxygen-saturation/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{{"dailyOxygenSaturation": map[string]any{"averagePercentage": 97.5, "lowerBoundPercentage": 95.0, "upperBoundPercentage": 99.0}}}})
		case "/dataTypes/daily-resting-heart-rate/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{{"dailyRestingHeartRate": map[string]any{"beatsPerMinute": "52.6"}}}})
		case "/dataTypes/steps/dataPoints:rollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{"startTime": "2025-05-10T08:05:00Z", "endTime": "2025-05-10T08:10:00Z", "steps": map[string]any{"countSum": "200"}},
					{"startTime": "2025-05-10T08:00:00Z", "endTime": "2025-05-10T08:05:00Z", "steps": map[string]any{"countSum": "100"}},
				},
			})
		case "/dataTypes/distance/dataPoints:rollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{"startTime": "2025-05-10T08:05:00Z", "endTime": "2025-05-10T08:10:00Z", "distance": map[string]any{"millimetersSum": "150000"}},
					{"startTime": "2025-05-10T08:00:00Z", "endTime": "2025-05-10T08:05:00Z", "distance": map[string]any{"millimetersSum": "75000"}},
				},
			})
		case "/dataTypes/exercise/dataPoints":
			// Google returns newest-first; DailySummary reverses to ascending order.
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{"name": "users/me/dataTypes/exercise/dataPoints/ex-2", "exercise": map[string]any{"displayName": "Evening Walk"}},
					{"name": "users/me/dataTypes/exercise/dataPoints/ex-1", "exercise": map[string]any{"displayName": "Morning Run"}},
				},
			})
		default:
			t.Errorf("unexpected fake Google path: %s", r.URL.Path)
			http.NotFound(w, r)
		}
	})

	_, cookie := createUser(t, "Daily Summary User")
	rec := app.doRequest(t, http.MethodGet, "/api/v1/dailySummary/2025-05-10", nil, cookie, [2]string{"X-Timezone", "UTC"})
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /dailySummary expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}

	summary := decodeJSON[responses.DailySummary](t, rec)
	if summary.Date.Year != 2025 || summary.Date.Month != 5 || summary.Date.Day != 10 {
		t.Fatalf("unexpected date: %+v", summary.Date)
	}
	if !summary.Sleep.IsMainSleep || len(summary.Sleep.Stages) != 1 {
		t.Fatalf("unexpected sleep: %+v", summary.Sleep)
	}
	if summary.HeartRate.Min != 55 || summary.HeartRate.Max != 120 || len(summary.HeartRate.Readings) != 3 || summary.HeartRate.Readings[0].Start != "2025-05-09T23:30:00Z" {
		t.Fatalf("unexpected heartRate: %+v", summary.HeartRate)
	}
	if summary.DailyVitals.RestingHeartRate != 53 || summary.DailyVitals.BreathsPerMinute != 14.5 || summary.DailyVitals.HeartRateVariability != 58.2 || summary.DailyVitals.AverageSaturation != 97.5 {
		t.Fatalf("unexpected dailyVitals: %+v", summary.DailyVitals)
	}
	if len(summary.DailyStats.TimePoints) != 2 ||
		summary.DailyStats.TimePoints[0].StepsSoFar != 100 || summary.DailyStats.TimePoints[0].DistanceSoFar != 75000 ||
		summary.DailyStats.TimePoints[1].StepsSoFar != 300 || summary.DailyStats.TimePoints[1].DistanceSoFar != 225000 {
		t.Fatalf("unexpected dailyStats: %+v", summary.DailyStats)
	}
	if len(summary.Exercises) != 2 || summary.Exercises[0].ID != "ex-1" || summary.Exercises[1].ID != "ex-2" {
		t.Fatalf("expected exercises in ascending order [ex-1, ex-2], got %+v", summary.Exercises)
	}
}

func TestDailySummary_RejectsInvalidAndFutureDates(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		t.Fatalf("upstream should not be called for invalid date")
	})
	_, cookie := createUser(t, "Daily Summary Bad")
	tz := [2]string{"X-Timezone", "UTC"}
	future := time.Now().UTC().AddDate(0, 0, 2).Format(time.DateOnly)

	if rec := app.doRequest(t, http.MethodGet, "/api/v1/dailySummary/not-a-date", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid date expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/dailySummary/"+future, nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("future date expected 400, got %d", rec.Code)
	}
}

func TestSummaries_AggregatesMultiDayMetricsAndValidatesDateRange(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/dataTypes/steps/dataPoints:dailyRollUp":
			// Return 2025-05-11 before 2025-05-10 to also verify ascending sort by date.
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 11}}, "steps": map[string]any{"countSum": "12000"}},
					{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}}, "steps": map[string]any{"countSum": "8500"}},
				},
			})
		case "/dataTypes/distance/dataPoints:dailyRollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{
					{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}}, "distance": map[string]any{"millimetersSum": "6200000"}},
					{"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 11}}, "distance": map[string]any{"millimetersSum": "9100000"}},
				},
			})
		case "/dataTypes/exercise/dataPoints":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{{
					"name": "users/me/dataTypes/exercise/dataPoints/run-1",
					"exercise": map[string]any{
						"interval":       map[string]any{"startTime": "2025-05-10T07:00:00Z", "endTime": "2025-05-10T07:30:00Z"},
						"metricsSummary": map[string]any{"distanceMillimeters": 5000000},
					},
				}},
			})
		case "/dataTypes/sleep/dataPoints":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{
						"sleep": map[string]any{
							"interval": map[string]any{"startTime": "2025-05-10T14:00:00Z", "endTime": "2025-05-10T15:00:00Z"},
							"metadata": map[string]any{"mainSleep": false},
						},
					},
					{
						"sleep": map[string]any{
							"interval": map[string]any{"startTime": "2025-05-09T23:00:00Z", "endTime": "2025-05-10T06:00:00Z"},
							"metadata": map[string]any{"mainSleep": true},
							"stages": []map[string]any{
								{"startTime": "2025-05-09T23:00:00Z", "endTime": "2025-05-10T00:00:00Z", "type": "DEEP"},
								{"startTime": "2025-05-10T00:00:00Z", "endTime": "2025-05-10T01:30:00Z", "type": "REM"},
							},
						},
					},
				},
			})
		case "/dataTypes/heart-rate/dataPoints:dailyRollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{{
					"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}},
					"heartRate":      map[string]any{"beatsPerMinuteAvg": 72, "beatsPerMinuteMin": 48, "beatsPerMinuteMax": 155},
				}},
			})
		case "/dataTypes/time-in-heart-rate-zone/dataPoints:dailyRollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{{
					"civilStartTime": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}},
					"timeInHeartRateZone": map[string]any{
						"timeInHeartRateZones": []map[string]any{
							{"heartRateZone": "ZONE_BELOW", "duration": "120s"},
							{"heartRateZone": "OUT_OF_RANGE", "duration": "60s"},
							{"heartRateZone": "ZONE_PEAK", "duration": "30s"},
						},
					},
				}},
			})
		case "/dataTypes/daily-resting-heart-rate/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{
				{"dailyRestingHeartRate": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}, "beatsPerMinute": "51.2"}},
				{"dailyRestingHeartRate": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 11}, "beatsPerMinute": "49.8"}},
			}})
		case "/dataTypes/daily-heart-rate-variability/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{
				{"dailyHeartRateVariability": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}, "averageHeartRateVariabilityMilliseconds": 64}},
				{"dailyHeartRateVariability": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 11}, "averageHeartRateVariabilityMilliseconds": 71}},
			}})
		case "/dataTypes/daily-oxygen-saturation/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{
				{"dailyOxygenSaturation": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}, "averagePercentage": 98, "lowerBoundPercentage": 96, "upperBoundPercentage": 99}},
			}})
		case "/dataTypes/daily-respiratory-rate/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []map[string]any{
				{"dailyRespiratoryRate": map[string]any{"date": map[string]any{"year": 2025, "month": 5, "day": 10}, "breathsPerMinute": 13.8}},
			}})
		default:
			http.NotFound(w, r)
		}
	})

	_, cookie := createUser(t, "Summaries User")
	tz := [2]string{"X-Timezone", "UTC"}

	// Validation errors
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing range expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries?from=2025-05-11&to=2025-05-10", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("from > to expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries?from=2024-01-01&to=2025-05-10", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("range > 366 days expected 400, got %d", rec.Code)
	}

	// Happy path (2 days, no pagination)
	rec := app.doRequest(t, http.MethodGet, "/api/v1/summaries?from=2025-05-10&to=2025-05-11", nil, cookie, tz)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /summaries expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.SummariesResponse](t, rec)
	if len(res.Days) != 2 {
		t.Fatalf("expected 2 days, got %+v", res.Days)
	}
	day := res.Days[0]
	if day.Date != "2025-05-10" {
		t.Fatalf("expected first day 2025-05-10, got %+v", day)
	}
	if day.Steps == nil || *day.Steps != 8500 ||
		day.DistanceMillimeters == nil || *day.DistanceMillimeters != 6200000 ||
		day.ActivityDistanceMillimeters == nil || *day.ActivityDistanceMillimeters != 5000000 {
		t.Fatalf("unexpected activity metrics: %+v", day)
	}
	if day.Sleep == nil || day.Sleep.DeepSeconds != 3600 || day.Sleep.RemSeconds != 5400 || day.Sleep.InBedSeconds != 25200 {
		t.Fatalf("expected mainSleep with deep=3600, rem=5400, inBed=25200, got %+v", day.Sleep)
	}
	if day.HeartRate == nil || day.HeartRate.Resting == nil || *day.HeartRate.Resting != 51 ||
		day.HeartRate.ZoneSeconds["LIGHT"] != 180 || day.HeartRate.ZoneSeconds["PEAK"] != 30 {
		t.Fatalf("unexpected heart rate aggregate: %+v", day.HeartRate)
	}
	if day.Vitals == nil || day.Vitals.HeartRateVariability == nil || *day.Vitals.HeartRateVariability != 64 ||
		day.Vitals.AverageSaturation == nil || *day.Vitals.AverageSaturation != 98 ||
		day.Vitals.BreathsPerMinute == nil || *day.Vitals.BreathsPerMinute != 13.8 {
		t.Fatalf("unexpected vitals aggregate: %+v", day.Vitals)
	}

	day2 := res.Days[1]
	if day2.Date != "2025-05-11" {
		t.Fatalf("expected second day 2025-05-11, got %+v", day2)
	}
	if day2.Steps == nil || *day2.Steps != 12000 ||
		day2.DistanceMillimeters == nil || *day2.DistanceMillimeters != 9100000 ||
		day2.ActivityDistanceMillimeters != nil {
		t.Fatalf("unexpected day2 activity metrics: %+v", day2)
	}
	if day2.Sleep != nil {
		t.Fatalf("expected nil sleep for day2, got %+v", day2.Sleep)
	}
	if day2.HeartRate == nil || day2.HeartRate.Resting == nil || *day2.HeartRate.Resting != 50 {
		t.Fatalf("unexpected day2 heart rate aggregate: %+v", day2.HeartRate)
	}
	if day2.Vitals == nil || day2.Vitals.HeartRateVariability == nil || *day2.Vitals.HeartRateVariability != 71 {
		t.Fatalf("unexpected day2 vitals aggregate: %+v", day2.Vitals)
	}
}

func TestWeight_ReturnsChronologicalKilogramsAndValidatesParams(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/dataTypes/weight/dataPoints" {
			http.NotFound(w, r)
			return
		}
		// Newest-first from Google
		writeFakeJSON(w, map[string]any{
			"dataPoints": []map[string]any{
				{"weight": map[string]any{"weightGrams": 75500, "sampleTime": map[string]any{"physicalTime": "2025-05-11T08:00:00Z"}}},
				{"weight": map[string]any{"weightGrams": 76200, "sampleTime": map[string]any{"physicalTime": "2025-05-10T08:00:00Z"}}},
			},
		})
	})

	_, cookie := createUser(t, "Weight User")
	tz := [2]string{"X-Timezone", "UTC"}

	if rec := app.doRequest(t, http.MethodGet, "/api/v1/weight", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing params expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/weight?from=bad&to=2025-05-11", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad from expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/weight?from=2025-05-12&to=2025-05-11", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("from > to expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/weight?from=2024-01-01&to=2025-05-11", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("range > 366 days expected 400, got %d", rec.Code)
	}

	rec := app.doRequest(t, http.MethodGet, "/api/v1/weight?from=2025-05-10&to=2025-05-11", nil, cookie, tz)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /weight expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.WeightResponse](t, rec)
	if len(res.Points) != 2 || res.Points[0].Kilograms != 76.2 || res.Points[1].Kilograms != 75.5 {
		t.Fatalf("expected chronological weight points [76.2, 75.5], got %+v", res.Points)
	}
}

func TestActivitiesAndActivityDetail_MergesGoogleExercisesWithManualAndPairedTrainings(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/dataTypes/exercise/dataPoints":
			writeFakeJSON(w, map[string]any{
				"dataPoints": []map[string]any{
					{
						"name": "users/me/dataTypes/exercise/dataPoints/gps-run",
						"exercise": map[string]any{
							"displayName":      "Trail Run",
							"exerciseType":     "RUNNING",
							"interval":         map[string]any{"startTime": "2025-05-10T07:00:00Z", "endTime": "2025-05-10T07:30:00Z"},
							"exerciseMetadata": map[string]any{"hasGps": true},
						},
					},
					{
						"name": "users/me/dataTypes/exercise/dataPoints/plain-walk",
						"exercise": map[string]any{
							"exerciseType":     "WALKING",
							"interval":         map[string]any{"startTime": "2025-05-10T09:00:00Z", "endTime": "2025-05-10T09:20:00Z"},
							"exerciseMetadata": map[string]any{"hasGps": false},
						},
					},
					{
						"name": "users/me/dataTypes/exercise/dataPoints/paired-gym",
						"exercise": map[string]any{
							"displayName":      "Weights",
							"exerciseType":     "WEIGHTLIFTING",
							"interval":         map[string]any{"startTime": "2025-05-10T11:00:00Z", "endTime": "2025-05-10T12:00:00Z"},
							"exerciseMetadata": map[string]any{"hasGps": false},
						},
					},
				},
			})
		case "/dataTypes/exercise/dataPoints/gps-run":
			writeFakeJSON(w, map[string]any{
				"name":       "users/me/dataTypes/exercise/dataPoints/gps-run",
				"dataSource": map[string]any{"device": map[string]any{"displayName": "Pixel Watch"}},
				"exercise": map[string]any{
					"displayName":      "Trail Run",
					"exerciseType":     "RUNNING",
					"interval":         map[string]any{"startTime": "2025-05-10T07:00:00Z", "endTime": "2025-05-10T07:30:00Z"},
					"exerciseMetadata": map[string]any{"hasGps": true},
				},
			})
		case "/dataTypes/exercise/dataPoints/gps-run:exportExerciseTcx":
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write([]byte(sampleTcxXML))
		case "/dataTypes/exercise/dataPoints/gps-no-hr":
			writeFakeJSON(w, map[string]any{
				"name":       "users/me/dataTypes/exercise/dataPoints/gps-no-hr",
				"dataSource": map[string]any{"device": map[string]any{"displayName": "Pixel Watch"}},
				"exercise": map[string]any{
					"displayName":      "Hike No HR",
					"exerciseType":     "HIKING",
					"interval":         map[string]any{"startTime": "2025-05-10T11:00:00Z", "endTime": "2025-05-10T11:30:00Z"},
					"exerciseMetadata": map[string]any{"hasGps": true},
				},
			})
		case "/dataTypes/exercise/dataPoints/gps-no-hr:exportExerciseTcx":
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase><Activities><Activity Sport="Hiking"><Lap><Track>
<Trackpoint><Time>2025-05-10T11:00:00Z</Time><Position><LatitudeDegrees>52.23</LatitudeDegrees><LongitudeDegrees>21.01</LongitudeDegrees></Position><AltitudeMeters>100</AltitudeMeters></Trackpoint>
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`))
		case "/dataTypes/exercise/dataPoints/paired-gym":
			writeFakeJSON(w, map[string]any{
				"name":       "users/me/dataTypes/exercise/dataPoints/paired-gym",
				"dataSource": map[string]any{"device": map[string]any{"displayName": "Pixel Watch"}},
				"exercise": map[string]any{
					"displayName":      "Weights",
					"exerciseType":     "WEIGHTLIFTING",
					"interval":         map[string]any{"startTime": "2025-05-10T11:00:00Z", "endTime": "2025-05-10T12:00:00Z"},
					"exerciseMetadata": map[string]any{"hasGps": false},
				},
			})
		case "/dataTypes/daily-heart-rate-zones/dataPoints":
			writeFakeJSON(w, map[string]any{"dataPoints": []any{}})
		case "/dataTypes/heart-rate/dataPoints:rollUp":
			writeFakeJSON(w, map[string]any{
				"rollupDataPoints": []map[string]any{{
					"startTime": "2025-05-10T11:00:00Z",
					"endTime":   "2025-05-10T11:01:00Z",
					"heartRate": map[string]any{"beatsPerMinuteAvg": 112, "beatsPerMinuteMin": 98, "beatsPerMinuteMax": 128},
				}},
			})
		default:
			t.Errorf("unexpected fake Google path: %s", r.URL.Path)
			http.NotFound(w, r)
		}
	})

	_, cookie := createUser(t, "Activities User")
	tz := [2]string{"X-Timezone", "UTC"}
	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookie)

	// Seed paired training and manual training
	paired := decodeJSON[responses.Training](t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-10T11:00:00Z",
		GoogleActivityID: new("paired-gym"),
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:  1,
			ExerciseNameID: ex1.ID,
			Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(100.0)},
			SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(102.5)},
		}},
	}, cookie))
	manual := decodeJSON[responses.Training](t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-05-10T15:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{},
	}, cookie))

	// Bad list params
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing from/to expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities?from=2025-05-11&to=2025-05-10", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("from > to expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities?from=2024-01-01&to=2025-05-10", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("range > 366 days expected 400, got %d", rec.Code)
	}

	// Merged list sorted newest-first
	listRec := app.doRequest(t, http.MethodGet, "/api/v1/activities?from=2025-05-10&to=2025-05-10", nil, cookie, tz)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET /activities expected 200, got %d (%s)", listRec.Code, listRec.Body.String())
	}
	list := decodeJSON[responses.ActivitiesResponse](t, listRec)
	if len(list.Items) != 4 {
		t.Fatalf("expected 4 merged activities, got %+v", list.Items)
	}
	if list.Items[0].Kind != "training" || list.Items[0].TrainingID == nil || *list.Items[0].TrainingID != manual.ID {
		t.Fatalf("expected manual training first, got %+v", list.Items[0])
	}
	if list.Items[1].ID != "paired-gym" || list.Items[1].Kind != "training" || list.Items[1].TrainingID == nil || *list.Items[1].TrainingID != paired.ID {
		t.Fatalf("expected paired-gym second, got %+v", list.Items[1])
	}
	if list.Items[2].ID != "plain-walk" || list.Items[2].Kind != "activity" {
		t.Fatalf("expected plain-walk third, got %+v", list.Items[2])
	}
	if list.Items[3].ID != "gps-run" || list.Items[3].Kind != "gps" {
		t.Fatalf("expected gps-run fourth, got %+v", list.Items[3])
	}

	// Detail: manual training
	manualDet := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, "/api/v1/activities/"+list.Items[0].ID, nil, cookie, tz))
	if manualDet.Source != "Manual entry" || manualDet.Training == nil || manualDet.Training.ID != manual.ID {
		t.Fatalf("unexpected manual activity detail: %+v", manualDet)
	}

	// Detail: missing & malformed manual IDs -> 404
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities/t-999999", nil, cookie, tz); rec.Code != http.StatusNotFound {
		t.Fatalf("missing manual training expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities/t-abc", nil, cookie, tz); rec.Code != http.StatusNotFound {
		t.Fatalf("malformed manual id expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities/t-123abc", nil, cookie, tz); rec.Code != http.StatusNotFound {
		t.Fatalf("trailing garbage manual id expected 404, got %d", rec.Code)
	}

	// Detail: GPS activity computes HR min/max from TCX track
	gpsDet := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, "/api/v1/activities/gps-run", nil, cookie, tz))
	if len(gpsDet.Track) != 2 || gpsDet.HeartRate.Min != 130 || gpsDet.HeartRate.Max != 165 {
		t.Fatalf("unexpected GPS activity detail: track=%d hr=%+v", len(gpsDet.Track), gpsDet.HeartRate)
	}

	// Detail: GPS activity without HR in TCX falls back to heart-rate rollups
	gpsNoHrDet := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, "/api/v1/activities/gps-no-hr", nil, cookie, tz))
	if len(gpsNoHrDet.Track) != 1 || len(gpsNoHrDet.HeartRate.Readings) != 1 || gpsNoHrDet.HeartRate.Min != 98 || gpsNoHrDet.HeartRate.Max != 128 {
		t.Fatalf("unexpected GPS fallback HR detail: track=%d hr=%+v", len(gpsNoHrDet.Track), gpsNoHrDet.HeartRate)
	}

	// User isolation on GET /activities list: User B sees only the 3 Google exercises (none paired or manual from User A).
	_, cookieB := createUser(t, "Activities User B")
	listB := decodeJSON[responses.ActivitiesResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/activities?from=2025-05-10&to=2025-05-10", nil, cookieB, tz))
	if len(listB.Items) != 3 || listB.Items[0].ID != "paired-gym" || listB.Items[0].Kind != "activity" || listB.Items[0].TrainingID != nil {
		t.Fatalf("expected user B to see only unpaired Google exercises, got %+v", listB.Items)
	}

	// Detail: paired non-GPS activity fetches HR rollups and joins training name
	pairedDet := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, "/api/v1/activities/paired-gym", nil, cookie, tz))
	if pairedDet.Training == nil || pairedDet.Name != "Strength · Weights" || pairedDet.HeartRate.Min != 98 || pairedDet.HeartRate.Max != 128 {
		t.Fatalf("unexpected paired activity detail: name=%q training=%+v hr=%+v", pairedDet.Name, pairedDet.Training, pairedDet.HeartRate)
	}
}

func TestActivityTcxAndTrack_ServesXmlJsonDownloadsAndRejectsManualIDs(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/dataTypes/exercise/dataPoints/run-42:exportExerciseTcx" {
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write([]byte(sampleTcxXML))
			return
		}
		http.NotFound(w, r)
	})

	_, cookie := createUser(t, "TCX User")

	// TCX inline (no download=true -> no Content-Disposition)
	tcxInlineRec := app.doRequest(t, http.MethodGet, "/api/v1/activities/run-42/tcx", nil, cookie)
	if tcxInlineRec.Code != http.StatusOK || tcxInlineRec.Header().Get("Content-Disposition") != "" {
		t.Fatalf("inline GET /tcx expected 200 without Content-Disposition, got code=%d cd=%q", tcxInlineRec.Code, tcxInlineRec.Header().Get("Content-Disposition"))
	}

	// TCX raw download
	tcxRec := app.doRequest(t, http.MethodGet, "/api/v1/activities/run-42/tcx?download=true", nil, cookie)
	if tcxRec.Code != http.StatusOK {
		t.Fatalf("GET /tcx expected 200, got %d (%s)", tcxRec.Code, tcxRec.Body.String())
	}
	if ct := tcxRec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/xml") {
		t.Fatalf("unexpected TCX Content-Type: %q", ct)
	}
	if cd := tcxRec.Header().Get("Content-Disposition"); cd != `attachment; filename="activity-run-42.tcx"` {
		t.Fatalf("unexpected TCX Content-Disposition: %q", cd)
	}

	// Track inline (no download=true -> no Content-Disposition)
	trackInlineRec := app.doRequest(t, http.MethodGet, "/api/v1/activities/run-42/track", nil, cookie)
	if trackInlineRec.Code != http.StatusOK || trackInlineRec.Header().Get("Content-Disposition") != "" {
		t.Fatalf("inline GET /track expected 200 without Content-Disposition, got code=%d cd=%q", trackInlineRec.Code, trackInlineRec.Header().Get("Content-Disposition"))
	}

	// Track JSON download
	trackRec := app.doRequest(t, http.MethodGet, "/api/v1/activities/run-42/track?download=true", nil, cookie)
	if trackRec.Code != http.StatusOK {
		t.Fatalf("GET /track expected 200, got %d (%s)", trackRec.Code, trackRec.Body.String())
	}
	if cd := trackRec.Header().Get("Content-Disposition"); cd != `attachment; filename="activity-run-42.json"` {
		t.Fatalf("unexpected track Content-Disposition: %q", cd)
	}
	track := decodeJSON[responses.ActivityTrackResponse](t, trackRec)
	if len(track.Points) != 2 || track.Points[0].Latitude != 52.2297 || track.Points[1].HeartRate != 165 {
		t.Fatalf("unexpected track points: %+v", track.Points)
	}

	// Manual training IDs rejected on both endpoints
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities/t-123/tcx", nil, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("manual /tcx expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/activities/t-123/track", nil, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("manual /track expected 404, got %d", rec.Code)
	}
}

func TestGoogleCache_ServesFromPostgresCacheAndRefreshesWhenRequested(t *testing.T) {
	t.Parallel()
	var hits atomic.Int32
	var upstreamGrams atomic.Int64
	upstreamGrams.Store(71000)

	app := newTestApp(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		writeFakeJSON(w, map[string]any{
			"dataPoints": []map[string]any{
				{"weight": map[string]any{"weightGrams": upstreamGrams.Load(), "sampleTime": map[string]any{"physicalTime": "2025-05-10T08:00:00Z"}}},
			},
		})
	})

	userID, cookie := createUser(t, "Cache User")
	tz := [2]string{"X-Timezone", "UTC"}
	const target = "/api/v1/weight?from=2025-05-10&to=2025-05-10"

	readCacheRows := func() []google.CacheRow {
		t.Helper()
		rows, err := testDB.Read[google.CacheRow](context.Background(),
			`SELECT raw_content, expires_at, is_refreshable FROM google_cache WHERE user_id = $1`,
			userID)
		if err != nil {
			t.Fatalf("read google_cache rows: %v", err)
		}
		return rows
	}

	// Before any request -> cache is empty.
	if rows := readCacheRows(); len(rows) != 0 {
		t.Fatalf("expected empty google_cache before first request, got %d rows", len(rows))
	}

	// 1st request -> hits Google and populates google_cache.
	w1 := decodeJSON[responses.WeightResponse](t, app.doRequest(t, http.MethodGet, target, nil, cookie, tz))
	if hits.Load() != 1 || w1.Points[0].Kilograms != 71 {
		t.Fatalf("expected hit 1 and 71kg, got hits=%d points=%+v", hits.Load(), w1.Points)
	}
	c1 := readCacheRows()
	if len(c1) != 1 || !strings.Contains(c1[0].RawContent, "71000") || !c1[0].IsRefreshable || !c1[0].ExpiresAt.After(time.Now().Add(89*24*time.Hour)) {
		t.Fatalf("unexpected cache state after 1st request: %+v", c1)
	}

	// Change upstream value; 2nd request must still serve the cached 71kg.
	upstreamGrams.Store(72500)
	w2 := decodeJSON[responses.WeightResponse](t, app.doRequest(t, http.MethodGet, target, nil, cookie, tz))
	if hits.Load() != 1 || w2.Points[0].Kilograms != 71 {
		t.Fatalf("expected cache hit (hits=1) and 71kg despite upstream change, got hits=%d points=%+v", hits.Load(), w2.Points)
	}
	c2 := readCacheRows()
	if len(c2) != 1 || !strings.Contains(c2[0].RawContent, "71000") || c2[0].ExpiresAt.Before(c1[0].ExpiresAt) {
		t.Fatalf("unexpected cache state after 2nd request: prev=%+v cur=%+v", c1, c2)
	}

	// 3rd request with ?refresh=true -> bypasses cache read, fetches 72.5kg, and overwrites cache.
	w3 := decodeJSON[responses.WeightResponse](t, app.doRequest(t, http.MethodGet, target+"&refresh=true", nil, cookie, tz))
	if hits.Load() != 2 || w3.Points[0].Kilograms != 72.5 {
		t.Fatalf("expected refresh hit 2 and 72.5kg, got hits=%d points=%+v", hits.Load(), w3.Points)
	}
	c3 := readCacheRows()
	if len(c3) != 1 || !strings.Contains(c3[0].RawContent, "72500") {
		t.Fatalf("expected cache overwritten with 72500 after refresh, got %+v", c3)
	}

	// Change upstream again; 4th request must serve the updated cached value (72.5kg).
	upstreamGrams.Store(75000)
	w4 := decodeJSON[responses.WeightResponse](t, app.doRequest(t, http.MethodGet, target, nil, cookie, tz))
	if hits.Load() != 2 || w4.Points[0].Kilograms != 72.5 {
		t.Fatalf("expected updated cache hit (hits=2) and 72.5kg, got hits=%d points=%+v", hits.Load(), w4.Points)
	}
	c4 := readCacheRows()
	if len(c4) != 1 || !strings.Contains(c4[0].RawContent, "72500") {
		t.Fatalf("expected cache to still hold 72500 after 4th request, got %+v", c4)
	}

	// User isolation: User B requesting the same URL must miss User A's cache and get current upstream (75kg).
	_, cookieB := createUser(t, "Cache User B")
	wB := decodeJSON[responses.WeightResponse](t, app.doRequest(t, http.MethodGet, target, nil, cookieB, tz))
	if hits.Load() != 3 || wB.Points[0].Kilograms != 75 {
		t.Fatalf("expected user B to bypass user A's cache (hits=3, 75kg), got hits=%d points=%+v", hits.Load(), wB.Points)
	}
}

func TestGoogleCache_SkipsCacheWhenUserIDIsZero(t *testing.T) {
	t.Parallel()
	client := google.NewGoogleClient("http://127.0.0.1:0", testDB.Pool)
	key := "GET http://127.0.0.1:0/zero-user-cache-test-" + t.Name()

	// Seed a row for user_id=1 if user 1 exists or directly verify zero-user writes nothing.
	client.WriteCache(key, `{"ok":true}`, true)
	if _, ok := client.ReadCache(key); ok {
		t.Fatalf("expected ReadCache to miss when UserID == 0")
	}

	var count int
	if err := testDB.Pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM google_cache WHERE url = $1`, key).Scan(&count); err != nil {
		t.Fatalf("count google_cache: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected no google_cache rows written when UserID == 0, got %d", count)
	}
}

// Rankings endpoint is currently a stub that returns an empty list, but we can at least verify the response shape and status code
func TestRankings_ReturnsEmptyList(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Rankings User")

	rec := app.doRequest(t, http.MethodGet, "/api/v1/rankings", nil, cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /rankings expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	res := decodeJSON[responses.RankingsResponse](t, rec)
	if res.Items == nil || len(res.Items) != 0 {
		t.Fatalf("expected empty non-nil items slice, got %+v", res.Items)
	}
}
