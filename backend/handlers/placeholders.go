package handlers

import (
	"net/http"
	"wayfarer/responses"
)

// Rankings PLACEHOLDER: GET /api/v1/rankings?from&to&type -> { items: [] }
// TODO list Google exercises of the period (+ metrics from metricsSummary / TCX) and return them.
func Rankings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, responses.RankingsResponse{Items: []any{}})
}
