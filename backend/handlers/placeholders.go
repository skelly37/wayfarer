package handlers

import (
	"net/http"
	"wayfarer/responses"
)

// Summaries PLACEHOLDER: GET /api/v1/summaries?from&to -> { days: [] }
// TODO aggregate per-day data (steps, sleep, hr, vitals) for a range; needs Google rollups
// (dailyRollUp) instead of calling dailySummary once per day.
func Summaries(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, responses.SummariesResponse{Days: []any{}})
}

// Rankings PLACEHOLDER: GET /api/v1/rankings?from&to&type -> { items: [] }
// TODO list Google exercises of the period (+ metrics from metricsSummary / TCX) and return them.
func Rankings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, responses.RankingsResponse{Items: []any{}})
}
