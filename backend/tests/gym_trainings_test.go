package tests

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"
	"wayfarer/handlers"
	"wayfarer/responses"
)

func repsSet(series, reps int, weight float64) responses.SetValue {
	return responses.SetValue{Series: series, Reps: new(reps), Weight: new(weight)}
}

func secsSet(series, seconds int) responses.SetValue {
	return responses.SetValue{Series: series, Seconds: new(seconds)}
}

func TestGymTrainings_CrudFiltersAndSequenceOrder(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Trainings CRUD")

	tt, ex1, ex2 := seedGymTypeAndExercises(t, app, cookie)
	otherType := mustCreateGymType(t, app, cookie, "Core")

	t1 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Notes:            new("Heavy day"),
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 2, ExerciseNameID: ex1.ID, Actual: repsSet(3, 5, 120), SuggestedAfter: repsSet(3, 5, 125)},
			{SequenceOrder: 5, ExerciseNameID: ex2.ID, Actual: secsSet(3, 60), SuggestedAfter: secsSet(3, 75)},
		},
	})
	if len(t1.Exercises) != 2 || t1.Exercises[0].SequenceOrder != 2 || t1.Exercises[1].SequenceOrder != 5 || t1.GoogleActivityID == nil || *t1.GoogleActivityID != "g-act-1" {
		t.Fatalf("unexpected training 1: %+v", t1)
	}

	t2 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID: otherType.ID,
		StartedAt:      "2025-05-10T18:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 1, ExerciseNameID: ex2.ID, Actual: secsSet(4, 45), SuggestedAfter: secsSet(4, 60)},
		},
	})

	// Filters & bad query params
	all := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings", nil, cookie, utcHeader))
	if len(all.Items) != 2 || all.Items[0].ID != t2.ID || all.Items[0].ActivityID != fmt.Sprintf("t-%d", t2.ID) {
		t.Fatalf("unexpected unfiltered list: %+v", all.Items)
	}
	if byType := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?type=%d", tt.ID), nil, cookie, utcHeader)); len(byType.Items) != 1 || byType.Items[0].ID != t1.ID {
		t.Fatalf("unexpected filter by type: %+v", byType.Items)
	}
	if byEx := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?exercise=%d", ex1.ID), nil, cookie, utcHeader)); len(byEx.Items) != 1 || byEx.Items[0].ID != t1.ID {
		t.Fatalf("unexpected filter by exercise: %+v", byEx.Items)
	}
	if byDate := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?from=2025-05-05&to=2025-05-15", nil, cookie, utcHeader)); len(byDate.Items) != 1 || byDate.Items[0].ID != t2.ID {
		t.Fatalf("unexpected filter by date: %+v", byDate.Items)
	}
	mustStatus(t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?type=abc", nil, cookie, utcHeader), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?exercise=abc", nil, cookie, utcHeader), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings?from=bad", nil, cookie, utcHeader), http.StatusBadRequest)

	// Update preserving explicit sequenceOrder and shrinking exercise list.
	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:30:00Z",
		GoogleActivityID: new("g-act-1"),
		Notes:            new("Shortened"),
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 3, ExerciseNameID: ex1.ID, Actual: repsSet(3, 5, 122.5), SuggestedAfter: repsSet(3, 5, 125)},
		},
	}, cookie)
	mustStatus(t, updRec, http.StatusOK)
	if updated := decodeJSON[responses.Training](t, updRec); len(updated.Exercises) != 1 || updated.Exercises[0].SequenceOrder != 3 || updated.Notes == nil || *updated.Notes != "Shortened" {
		t.Fatalf("unexpected updated training: %+v", updated)
	}

	// Update clearing all exercises (empty slice).
	clearRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), handlers.TrainingInput{
		TrainingTypeID: otherType.ID,
		StartedAt:      "2025-05-10T18:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{},
	}, cookie)
	mustStatus(t, clearRec, http.StatusOK)
	if cleared := decodeJSON[responses.Training](t, clearRec); len(cleared.Exercises) != 0 {
		t.Fatalf("expected 0 exercises after clear, got %+v", cleared.Exercises)
	}

	mustStatus(t, app.doRequest(t, http.MethodPut, "/api/v1/gymTrainings/999999", handlers.TrainingInput{TrainingTypeID: tt.ID, StartedAt: "2025-05-01T10:00:00Z"}, cookie), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), nil, cookie), http.StatusNoContent)
	mustStatus(t, app.doRequest(t, http.MethodDelete, "/api/v1/gymTrainings/999999", nil, cookie), http.StatusNotFound)
}

func TestGymTrainings_GooglePairingConflictRollbackAndTypeInUse(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Trainings Conflicts")

	tt, ex1, ex2 := seedGymTypeAndExercises(t, app, cookie)
	otherType := mustCreateGymType(t, app, cookie, "Core")

	t1 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 1, ExerciseNameID: ex1.ID, Actual: repsSet(3, 5, 120), SuggestedAfter: repsSet(3, 5, 125)},
		},
	})
	t2 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID: otherType.ID,
		StartedAt:      "2025-05-10T18:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 1, ExerciseNameID: ex2.ID, Actual: secsSet(4, 45), SuggestedAfter: secsSet(4, 60)},
		},
	})

	// Duplicate googleActivityId on POST and PUT -> 409 Conflict.
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID:   otherType.ID,
		StartedAt:        "2025-05-02T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
	}, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t2.ID), handlers.TrainingInput{
		TrainingTypeID:   otherType.ID,
		StartedAt:        "2025-05-10T18:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises:        []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: ex2.ID, Actual: secsSet(4, 45), SuggestedAfter: secsSet(4, 60)}},
	}, cookie), http.StatusConflict)

	// PUT with unknown exerciseNameId rolls back and preserves existing exercise.
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), handlers.TrainingInput{
		TrainingTypeID:   tt.ID,
		StartedAt:        "2025-05-01T10:30:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises:        []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: 999999, Actual: repsSet(3, 5, 122.5), SuggestedAfter: repsSet(3, 5, 125)}},
	}, cookie), http.StatusBadRequest)
	afterBadUpd := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings?type=%d", tt.ID), nil, cookie, utcHeader))
	if len(afterBadUpd.Items) != 1 || afterBadUpd.Items[0].ExerciseCount != 1 {
		t.Fatalf("expected failed update to keep 1 exercise on t1, got %+v", afterBadUpd.Items)
	}

	// Type used in training t1 cannot be deleted -> 409 Conflict.
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", tt.ID), nil, cookie), http.StatusConflict)
}

func TestGymTrainings_UserIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Trainings Iso A")
	_, cookieB := createUser(t, "Gym Trainings Iso B")

	ttA, exA, _ := seedGymTypeAndExercises(t, app, cookieA)
	ttB, exB, _ := seedGymTypeAndExercises(t, app, cookieB)

	tA := mustCreateTraining(t, app, cookieA, handlers.TrainingInput{
		TrainingTypeID:   ttA.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{
			{SequenceOrder: 1, ExerciseNameID: exA.ID, Actual: repsSet(3, 5, 100), SuggestedAfter: repsSet(3, 5, 105)},
		},
	})

	if listB := decodeJSON[responses.TrainingsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings", nil, cookieB, utcHeader)); len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's trainings, got %+v", listB.Items)
	}
	mustStatus(t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/activities/t-%d", tA.ID), nil, cookieB, utcHeader), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymTrainings/%d", tA.ID), handlers.TrainingInput{TrainingTypeID: ttA.ID, StartedAt: "2025-05-01T10:00:00Z"}, cookieB), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", tA.ID), nil, cookieB), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{TrainingTypeID: ttA.ID, StartedAt: "2025-05-01T10:00:00Z"}, cookieB), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: ttB.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: exA.ID, Actual: repsSet(3, 5, 60), SuggestedAfter: repsSet(3, 5, 60)}},
	}, cookieB), http.StatusBadRequest)

	// User B can reuse the same googleActivityId, and foreign previousExerciseId is ignored.
	cross := mustCreateTraining(t, app, cookieB, handlers.TrainingInput{
		TrainingTypeID:   ttB.ID,
		StartedAt:        "2025-05-01T10:00:00Z",
		GoogleActivityID: new("g-act-1"),
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:      1,
			ExerciseNameID:     exB.ID,
			PreviousExerciseID: new(tA.Exercises[0].ID),
			Actual:             repsSet(3, 5, 60),
			SuggestedAfter:     repsSet(3, 5, 60),
		}},
	})
	if len(cross.Exercises) != 1 || cross.Exercises[0].PreviousExerciseID != nil || cross.Exercises[0].SuggestedBefore != nil {
		t.Fatalf("expected foreign previousExerciseId to be ignored, got %+v", cross.Exercises)
	}
}

func TestGymTrainings_RejectsInvalidPayloadAndSetValidation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Trainings Bad")
	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookie)

	validSet := repsSet(3, 8, 60)
	makePayload := func(mutate func(*handlers.TrainingInput)) handlers.TrainingInput {
		base := handlers.TrainingInput{
			TrainingTypeID: tt.ID,
			StartedAt:      "2025-05-01T10:00:00Z",
			Exercises:      []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: ex1.ID, Actual: validSet, SuggestedAfter: validSet}},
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
		{"series_zero", makePayload(func(in *handlers.TrainingInput) { in.Exercises[0].Actual = responses.SetValue{Series: 0, Reps: new(8)} })},
		{"missing_reps_and_seconds", makePayload(func(in *handlers.TrainingInput) { in.Exercises[0].Actual = responses.SetValue{Series: 3} })},
		{"weight_non_positive", makePayload(func(in *handlers.TrainingInput) { in.Exercises[0].Actual = repsSet(3, 8, 0) })},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", tc.body, cookie), http.StatusBadRequest)
		})
	}
}

func TestGymTrainings_SuggestionsProgressionAndCascadeUnlink(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Progression")
	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookie)
	exKey := strconv.FormatInt(ex1.ID, 10)

	t1 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-04-01T10:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: ex1.ID, Actual: repsSet(3, 5, 100), SuggestedAfter: repsSet(3, 5, 105)}},
	})
	firstExID := t1.Exercises[0].ID

	sug1 := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookie))
	if len(sug1.Template) != 1 || sug1.Template[0].ExerciseNameID != ex1.ID {
		t.Fatalf("unexpected template: %+v", sug1.Template)
	}
	if exSug := sug1.ByExercise[exKey]; exSug.PreviousExerciseID != firstExID || exSug.Suggested.Weight == nil || *exSug.Suggested.Weight != 105 {
		t.Fatalf("unexpected byExercise suggestion: %+v", sug1.ByExercise)
	}

	t2 := mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-04-08T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:      1,
			ExerciseNameID:     ex1.ID,
			PreviousExerciseID: new(firstExID),
			Actual:             repsSet(3, 5, 105),
			SuggestedAfter:     repsSet(3, 5, 110),
		}},
	})

	// Chronological progression + date filter.
	prog := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookie, utcHeader))
	if len(prog.Points) != 2 || prog.Points[0].TrainingID != t1.ID || prog.Points[0].SuggestedBefore != nil ||
		prog.Points[1].TrainingID != t2.ID || prog.Points[1].SuggestedBefore == nil || *prog.Points[1].SuggestedBefore.Weight != 105 {
		t.Fatalf("unexpected progression points: %+v", prog.Points)
	}
	progFiltered := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d&from=2025-04-05&to=2025-04-10", ex1.ID), nil, cookie, utcHeader))
	if len(progFiltered.Points) != 1 || progFiltered.Points[0].TrainingID != t2.ID {
		t.Fatalf("expected only training 2 in filtered progression, got %+v", progFiltered.Points)
	}

	// Suggestions with exclude and before fall back to Training #1 (105) instead of Training #2 (110).
	sugLatest := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookie, utcHeader))
	if sugLatest.ByExercise[exKey].Suggested.Weight == nil || *sugLatest.ByExercise[exKey].Suggested.Weight != 110 {
		t.Fatalf("expected latest suggestion weight 110, got %+v", sugLatest.ByExercise[exKey])
	}
	for _, query := range []string{
		fmt.Sprintf("type=%d&exclude=%d", tt.ID, t2.ID),
		fmt.Sprintf("type=%d&before=2025-04-05T00:00:00Z", tt.ID),
	} {
		sug := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymTrainings/suggestions?"+query, nil, cookie, utcHeader))
		if got := sug.ByExercise[exKey]; got.PreviousExerciseID != firstExID || got.Suggested.Weight == nil || *got.Suggested.Weight != 105 {
			t.Fatalf("query %q expected fallback to training 1 (105), got %+v", query, got)
		}
	}

	// Deleting Training #1 triggers ON DELETE SET NULL on Training #2's previous_training_exercise_id.
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymTrainings/%d", t1.ID), nil, cookie), http.StatusNoContent)
	progAfterDel := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookie, utcHeader))
	if len(progAfterDel.Points) != 1 || progAfterDel.Points[0].TrainingID != t2.ID || progAfterDel.Points[0].SuggestedBefore != nil {
		t.Fatalf("expected training 2 kept with nil suggestedBefore, got %+v", progAfterDel.Points)
	}
	det2 := decodeJSON[responses.ActivityDetail](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/activities/t-%d", t2.ID), nil, cookie, utcHeader))
	if det2.Training == nil || len(det2.Training.Exercises) != 1 || det2.Training.Exercises[0].PreviousExerciseID != nil || det2.Training.Exercises[0].SuggestedBefore != nil {
		t.Fatalf("expected previousExerciseId and suggestedBefore cleared on t2, got %+v", det2.Training)
	}
}

func TestGymTrainings_SuggestionsAndProgressionBadQueriesAndIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Prog Iso A")
	_, cookieB := createUser(t, "Gym Prog Iso B")

	tt, ex1, _ := seedGymTypeAndExercises(t, app, cookieA)
	mustCreateTraining(t, app, cookieA, handlers.TrainingInput{
		TrainingTypeID: tt.ID,
		StartedAt:      "2025-04-01T10:00:00Z",
		Exercises:      []handlers.TrainingExerciseInput{{SequenceOrder: 1, ExerciseNameID: ex1.ID, Actual: repsSet(3, 5, 100), SuggestedAfter: repsSet(3, 5, 105)}},
	})

	// User isolation
	if progB := decodeJSON[responses.ProgressionResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d", ex1.ID), nil, cookieB, utcHeader)); len(progB.Points) != 0 {
		t.Fatalf("user B should not see user A's progression, got %+v", progB.Points)
	}
	if sugB := decodeJSON[responses.TrainingSuggestionsResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymTrainings/suggestions?type=%d", tt.ID), nil, cookieB, utcHeader)); len(sugB.Template) != 0 || len(sugB.ByExercise) != 0 {
		t.Fatalf("user B should not see user A's suggestions, got %+v", sugB)
	}

	// Bad queries
	for _, target := range []string{
		"/api/v1/gymTrainings/progression",
		"/api/v1/gymTrainings/progression?exercise=abc",
		fmt.Sprintf("/api/v1/gymTrainings/progression?exercise=%d&from=bad", ex1.ID),
		"/api/v1/gymTrainings/suggestions?type=abc",
		"/api/v1/gymTrainings/suggestions?exclude=abc",
		"/api/v1/gymTrainings/suggestions?before=not-a-date",
	} {
		mustStatus(t, app.doRequest(t, http.MethodGet, target, nil, cookieA, utcHeader), http.StatusBadRequest)
	}
}
