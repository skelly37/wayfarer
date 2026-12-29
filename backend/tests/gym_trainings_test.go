package tests

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"
	"wayfarer/handlers"
	"wayfarer/responses"
)

func TestGymTrainings_CrudFiltersAndGoogleActivityPairingConflict(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Trainings")
	tz := [2]string{"X-Timezone", "UTC"}

	tt, ex1, ex2 := seedGymTypeAndExercises(t, app, cookie)
	otherType := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Core"}, cookie))

	// Create training #1 paired with a Google activity
	create1 := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Notes:            new("Heavy day"),
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  2,
				ExerciseNameID: ex1.ID,
				Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(120.0)},
				SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(125.0)},
			},
			{
				SequenceOrder:  5,
				ExerciseNameID: ex2.ID,
				Actual:         responses.SetValue{Series: 3, Seconds: new(60)},
				SuggestedAfter: responses.SetValue{Series: 3, Seconds: new(75)},
			},
		},
	}, cookie)
	if create1.Code != http.StatusCreated {
		t.Fatalf("create training 1 expected 201, got %d (%s)", create1.Code, create1.Body.String())
	}
	t1 := decodeJSON[responses.Training](t, create1)
	if len(t1.Exercises) != 2 || t1.Exercises[0].SequenceOrder != 2 || t1.Exercises[1].SequenceOrder != 5 || t1.GoogleActivityID == nil || *t1.GoogleActivityID != "g-act-1" {
		t.Fatalf("unexpected training 1: %+v", t1)
	}

	// Duplicate googleActivityId -> 409 Conflict
	dupPair := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID:   otherType.ID,
		StartedAt:        "2025-05-02T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises:        []handlers.TrainingExerciseInput{},
	}, cookie)
	if dupPair.Code != http.StatusConflict {
		t.Fatalf("duplicate googleActivityId expected 409, got %d (%s)", dupPair.Code, dupPair.Body.String())
	}

	// Create manual training #2 (different type & date)
	t2 := decodeJSON[responses.Training](t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: otherType.ID,
		StartedAt:      "2025-05-10T18:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  1,
				ExerciseNameID: ex2.ID,
				Actual:         responses.SetValue{Series: 4, Seconds: new(45)},
				SuggestedAfter: responses.SetValue{Series: 4, Seconds: new(60)},
			},
		},
	}, cookie))

	// Filters
	all := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings", nil, cookie, tz))
	if len(all.Items) != 2 || all.Items[0].ID != t2.ID || all.Items[0].ActivityID != fmt.Sprintf("t-%d", t2.ID) {
		t.Fatalf("unexpected unfiltered list: %+v", all.Items)
	}
	byType := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?type=%d", tt.ID), nil, cookie, tz))
	if len(byType.Items) != 1 || byType.Items[0].ID != t1.ID {
		t.Fatalf("unexpected filter by type: %+v", byType.Items)
	}
	byEx := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?exercise=%d", ex1.ID), nil, cookie, tz))
	if len(byEx.Items) != 1 || byEx.Items[0].ID != t1.ID {
		t.Fatalf("unexpected filter by exercise: %+v", byEx.Items)
	}
	byDate := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?from=2025-05-05&to=2025-05-15", nil, cookie, tz))
	if len(byDate.Items) != 1 || byDate.Items[0].ID != t2.ID {
		t.Fatalf("unexpected filter by date: %+v", byDate.Items)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?type=abc", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid type query expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?exercise=abc", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid exercise query expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?from=bad", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid from query expected 400, got %d", rec.Code)
	}

	// Update training #1 shrinking exercise list and preserving explicit sequenceOrder
	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:30:00Z",
		GoogleActivityID: new("g-act-1"),
		Notes:            new("Shortened"),
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  3,
				ExerciseNameID: ex1.ID,
				Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(122.5)},
				SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(125.0)},
			},
		},
	}, cookie)
	if updRec.Code != http.StatusOK {
		t.Fatalf("update training 1 expected 200, got %d (%s)", updRec.Code, updRec.Body.String())
	}
	updated := decodeJSON[responses.Training](t, updRec)
	if len(updated.Exercises) != 1 || updated.Exercises[0].SequenceOrder != 3 || updated.Notes == nil || *updated.Notes != "Shortened" {
		t.Fatalf("unexpected updated training: %+v", updated)
	}

	// Update training #1 with unknown exerciseNameId -> 400 and transaction rolls back (keeps 1 exercise).
	badUpdEx := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:30:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:  1,
			ExerciseNameID: 999999,
			Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(122.5)},
			SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(125.0)},
		}},
	}, cookie)
	if badUpdEx.Code != http.StatusBadRequest {
		t.Fatalf("update training with unknown exercise expected 400, got %d (%s)", badUpdEx.Code, badUpdEx.Body.String())
	}
	afterBadUpd := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?type=%d", tt.ID), nil, cookie, tz))
	if len(afterBadUpd.Items) != 1 || afterBadUpd.Items[0].ExerciseCount != 1 {
		t.Fatalf("expected failed update to keep 1 exercise on t1, got %+v", afterBadUpd.Items)
	}

	// Update training #2 clearing all exercises (empty slice).
	clearRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), handlers.TrainingInput{
		TrainingTypeID: otherType.ID,
		StartedAt:      "2025-05-10T18:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{},
	}, cookie)
	if clearRec.Code != http.StatusOK {
		t.Fatalf("clear exercises expected 200, got %d (%s)", clearRec.Code, clearRec.Body.String())
	}
	cleared := decodeJSON[responses.Training](t, clearRec)
	if len(cleared.Exercises) != 0 {
		t.Fatalf("expected 0 exercises after clear, got %+v", cleared.Exercises)
	}

	// Update training #2 trying to steal googleActivityId from #1 -> 409 Conflict
	updDupPair := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), handlers.TrainingInput{
		TrainingTypeID:   otherType.ID,
		StartedAt:        "2025-05-10T18:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  1,
				ExerciseNameID: ex2.ID,
				Actual:         responses.SetValue{Series: 4, Seconds: new(45)},
				SuggestedAfter: responses.SetValue{Series: 4, Seconds: new(60)},
			},
		},
	}, cookie)
	if updDupPair.Code != http.StatusConflict {
		t.Fatalf("update duplicate googleActivityId expected 409, got %d (%s)", updDupPair.Code, updDupPair.Body.String())
	}

	// Type used in training t1 cannot be deleted -> 409 Conflict
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", tt.ID), nil, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("delete type used in training expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}

	// User isolation: User B cannot see, update, delete User A's trainings nor reference User A's type/exercise/prevExercise.
	_, cookieB := createUser(t, "Gym Trainings B")
	listB := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings", nil, cookieB, tz))
	if len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's trainings, got %+v", listB.Items)
	}
	if rec := app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/activities/t-%d", t2.ID), nil, cookieB, tz); rec.Code != http.StatusNotFound {
		t.Fatalf("user B reading user A's manual activity expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
	}, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B updating user A's training expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), nil, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B deleting user A's training expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
	}, cookieB); rec.Code != http.StatusBadRequest {
		t.Fatalf("user B creating training with foreign type expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	ttB, exB, _ := seedGymTypeAndExercises(t, app, cookieB)
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: ttB.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:  1,
			ExerciseNameID: ex1.ID,
			Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(60.0)},
			SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(60.0)},
		}},
	}, cookieB); rec.Code != http.StatusBadRequest {
		t.Fatalf("user B creating training with foreign exercise expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	// User B can reuse the same googleActivityId ("g-act-1"), and foreign previousExerciseId is ignored.
	crossTrainingRec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID:   ttB.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:      1,
			ExerciseNameID:     exB.ID,
			PreviousExerciseID: new(t1.Exercises[0].ID),
			Actual:             responses.SetValue{Series: 3, Reps: new(5), Weight: new(60.0)},
			SuggestedAfter:     responses.SetValue{Series: 3, Reps: new(5), Weight: new(60.0)},
		}},
	}, cookieB)
	if crossTrainingRec.Code != http.StatusCreated {
		t.Fatalf("user B creating training with same googleActivityId expected 201, got %d (%s)", crossTrainingRec.Code, crossTrainingRec.Body.String())
	}
	crossTraining := decodeJSON[responses.Training](t, crossTrainingRec)
	if len(crossTraining.Exercises) != 1 || crossTraining.Exercises[0].PreviousExerciseID != nil || crossTraining.Exercises[0].SuggestedBefore != nil {
		t.Fatalf("expected foreign previousExerciseId to be ignored, got %+v", crossTraining.Exercises)
	}

	// Delete & missing ID
	if rec := app.doRequest(t, http.MethodPut, "/api/v1/gymTrainings/999999", handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
	}, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("update missing training expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("delete training 2 expected 204, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, "/api/v1/gymTrainings/999999", nil, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("delete missing training expected 404, got %d", rec.Code)
	}
}

func TestGymTrainings_RejectsInvalidPayloadAndSetValidation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Trainings Bad")
	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookie)

	validSet := responses.SetValue{Series: 3, Reps: new(8), Weight: new(60.0)}
	makePayload := func(mutate func(*handlers.TrainingInput)) handlers.TrainingInput {
		base := handlers.TrainingInput{
			TrainingTypeID: tt.ID,
			StartedAt:      "2025-05-01T10:00:00Z",
			Exercises: []handlers.TrainingExerciseInput{
				{
					SequenceOrder:  1,
					ExerciseNameID: ex1.ID,
					Actual:         validSet,
					SuggestedAfter: validSet,
				},
			},
		}
		if mutate != nil {
			mutate(&base)
		}
		return base
	}

	cases := []struct {
		name string
		body any
	}{
		{"malformed_json", "{invalid"},
		{"missing_trainingTypeId", makePayload(func(in *handlers.TrainingInput) { in.TrainingTypeID = 0 })},
		{"unknown_trainingTypeId", makePayload(func(in *handlers.TrainingInput) { in.TrainingTypeID = 999999 })},
		{"invalid_startedAt", makePayload(func(in *handlers.TrainingInput) { in.StartedAt = "2025-05-01" })},
		{"sequenceOrder_zero", makePayload(func(in *handlers.TrainingInput) { in.Exercises[0].SequenceOrder = 0 })},
		{"duplicate_sequenceOrder", makePayload(func(in *handlers.TrainingInput) {
			in.Exercises = []handlers.TrainingExerciseInput{
				{SequenceOrder: 2, ExerciseNameID: ex1.ID, Actual: validSet, SuggestedAfter: validSet},
				{SequenceOrder: 2, ExerciseNameID: ex1.ID, Actual: validSet, SuggestedAfter: validSet},
			}
		})},
		{"unknown_exerciseNameId", makePayload(func(in *handlers.TrainingInput) { in.Exercises[0].ExerciseNameID = 999999 })},
		{"series_zero", makePayload(func(in *handlers.TrainingInput) {
			in.Exercises[0].Actual = responses.SetValue{Series: 0, Reps: new(8)}
		})},
		{"missing_reps_and_seconds", makePayload(func(in *handlers.TrainingInput) {
			in.Exercises[0].Actual = responses.SetValue{Series: 3}
		})},
		{"weight_non_positive", makePayload(func(in *handlers.TrainingInput) {
			in.Exercises[0].Actual = responses.SetValue{Series: 3, Reps: new(8), Weight: new(0.0)}
		})},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", tc.body, cookie)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d (%s)", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestGymTrainings_SuggestionsAndProgressionLinkPreviousExecution(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Progression")
	tz := [2]string{"X-Timezone", "UTC"}
	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookie)

	// Training #1
	t1Rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-04-01T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  1,
				ExerciseNameID: ex1.ID,
				Actual:         responses.SetValue{Series: 3, Reps: new(5), Weight: new(100.0)},
				SuggestedAfter: responses.SetValue{Series: 3, Reps: new(5), Weight: new(105.0)},
			},
		},
	}, cookie)
	if t1Rec.Code != http.StatusCreated {
		t.Fatalf("create training 1 expected 201, got %d (%s)", t1Rec.Code, t1Rec.Body.String())
	}
	t1 := decodeJSON[responses.Training](t, t1Rec)
	firstExID := t1.Exercises[0].ID

	// Suggestions should return template from Training #1 and suggested weight 105
	sugRec := app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookie)
	if sugRec.Code != http.StatusOK {
		t.Fatalf("suggestions expected 200, got %d (%s)", sugRec.Code, sugRec.Body.String())
	}
	sug := decodeJSON[responses.TrainingSuggestionsResponse](t, sugRec)
	if len(sug.Template) != 1 || sug.Template[0].ExerciseNameID != ex1.ID {
		t.Fatalf("unexpected template: %+v", sug.Template)
	}
	exSug, ok := sug.ByExercise[strconv.FormatInt(ex1.ID, 10)]
	if !ok || exSug.PreviousExerciseID != firstExID || exSug.Suggested.Weight == nil || *exSug.Suggested.Weight != 105 {
		t.Fatalf("unexpected byExercise suggestion: %+v", sug.ByExercise)
	}

	// Training #2 links to firstExID
	t2Rec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-04-08T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:      1,
				ExerciseNameID:     ex1.ID,
				PreviousExerciseID: new(exSug.PreviousExerciseID),
				Actual:             responses.SetValue{Series: 3, Reps: new(5), Weight: new(105.0)},
				SuggestedAfter:     responses.SetValue{Series: 3, Reps: new(5), Weight: new(110.0)},
			},
		},
	}, cookie)
	if t2Rec.Code != http.StatusCreated {
		t.Fatalf("create training 2 expected 201, got %d (%s)", t2Rec.Code, t2Rec.Body.String())
	}
	t2 := decodeJSON[responses.Training](t, t2Rec)

	// Progression should return both points chronologically with suggestedBefore on #2 == suggestedAfter of #1
	progRec := app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookie, tz)
	if progRec.Code != http.StatusOK {
		t.Fatalf("progression expected 200, got %d (%s)", progRec.Code, progRec.Body.String())
	}
	prog := decodeJSON[responses.ProgressionResponse](t, progRec)
	if len(prog.Points) != 2 {
		t.Fatalf("expected 2 progression points, got %+v", prog.Points)
	}
	if prog.Points[0].TrainingID != t1.ID || prog.Points[0].SuggestedBefore != nil {
		t.Fatalf("unexpected first progression point: %+v", prog.Points[0])
	}
	if prog.Points[1].TrainingID != t2.ID || prog.Points[1].SuggestedBefore == nil ||
		prog.Points[1].SuggestedBefore.Weight == nil || *prog.Points[1].SuggestedBefore.Weight != 105 {
		t.Fatalf("unexpected second progression point: %+v", prog.Points[1])
	}

	// Progression date range filter
	progFiltered := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d&from=2025-04-05&to=2025-04-10", ex1.ID), nil, cookie, tz))
	if len(progFiltered.Points) != 1 || progFiltered.Points[0].TrainingID != t2.ID {
		t.Fatalf("expected only training 2 in filtered progression, got %+v", progFiltered.Points)
	}

	// Suggestions with exclude and before fall back to Training #1 instead of Training #2 (110).
	exKey := strconv.FormatInt(ex1.ID, 10)
	sugLatest := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookie, tz))
	if sugLatest.ByExercise[exKey].Suggested.Weight == nil || *sugLatest.ByExercise[exKey].Suggested.Weight != 110 {
		t.Fatalf("expected latest suggestion weight 110, got %+v", sugLatest.ByExercise[exKey])
	}
	sugExclude := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d&exclude=%d", tt.ID, t2.ID), nil, cookie, tz))
	if got := sugExclude.ByExercise[exKey]; got.PreviousExerciseID != firstExID || got.Suggested.Weight == nil || *got.Suggested.Weight != 105 {
		t.Fatalf("expected exclude=%d to fall back to training 1 (105), got %+v", t2.ID, got)
	}
	sugBefore := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d&before=2025-04-05T00:00:00Z", tt.ID), nil, cookie, tz))
	if got := sugBefore.ByExercise[exKey]; got.PreviousExerciseID != firstExID || got.Suggested.Weight == nil || *got.Suggested.Weight != 105 {
		t.Fatalf("expected before filter to fall back to training 1 (105), got %+v", got)
	}

	// User isolation on progression and suggestions
	_, cookieB := createUser(t, "Gym Progression B")
	progB := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookieB, tz))
	if len(progB.Points) != 0 {
		t.Fatalf("user B should not see user A's progression, got %+v", progB.Points)
	}
	sugB := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookieB, tz))
	if len(sugB.Template) != 0 || len(sugB.ByExercise) != 0 {
		t.Fatalf("user B should not see user A's suggestions, got %+v", sugB)
	}

	// Bad progression and suggestions queries
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/progression", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing exercise expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/progression?exercise=abc", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid exercise expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d&from=bad", ex1.ID), nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid from expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/suggestions?type=abc", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid suggestions type expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/suggestions?exclude=abc", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid suggestions exclude expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/suggestions?before=not-a-date", nil, cookie, tz); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid suggestions before expected 400, got %d", rec.Code)
	}

	// Deleting Training #1 triggers ON DELETE SET NULL on Training #2's previous_training_exercise_id.
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("delete training 1 expected 204, got %d", rec.Code)
	}
	progAfterDel := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookie, tz))
	if len(progAfterDel.Points) != 1 || progAfterDel.Points[0].TrainingID != t2.ID || progAfterDel.Points[0].SuggestedBefore != nil {
		t.Fatalf("expected training 2 kept with nil suggestedBefore after deleting training 1, got %+v", progAfterDel.Points)
	}
	det2 := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/activities/t-%d", t2.ID), nil, cookie, tz))
	if det2.Training == nil || len(det2.Training.Exercises) != 1 || det2.Training.Exercises[0].PreviousExerciseID != nil || det2.Training.Exercises[0].SuggestedBefore != nil {
		t.Fatalf("expected previousExerciseId and suggestedBefore cleared on t2, got %+v", det2.Training)
	}
}
