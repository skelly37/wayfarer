package tests

import (
	"fmt"
	"net/http"
	"testing"
	"wayfarer/handlers"
	"wayfarer/responses"
)

func TestGymTypes_CrudDuplicateInUseConflictAndUserIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Types A")
	_, cookieB := createUser(t, "Gym Types B")

	// Bad payloads
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", "{bad", cookieA); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad JSON expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: ""}, cookieA); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty name expected 400, got %d", rec.Code)
	}

	// Create
	createRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Push"}, cookieA)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create type expected 201, got %d (%s)", createRec.Code, createRec.Body.String())
	}
	created := decodeJSON[responses.TrainingType](t, createRec)
	if created.ID <= 0 || created.Name != "Push" {
		t.Fatalf("unexpected created type: %+v", created)
	}

	// Duplicate name -> 409
	dupRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Push"}, cookieA)
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate type expected 409, got %d (%s)", dupRec.Code, dupRec.Body.String())
	}

	// List
	listRec := app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/types", nil, cookieA)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list types expected 200, got %d", listRec.Code)
	}
	listed := decodeJSON[responses.GymTypesResponse](t, listRec)
	if len(listed.Items) != 1 || listed.Items[0].ID != created.ID {
		t.Fatalf("unexpected listed types: %+v", listed.Items)
	}

	// User isolation: User B cannot see, update, or delete User A's type, and can reuse the same name.
	listB := decodeJSON[responses.GymTypesResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/types", nil, cookieB))
	if len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's types, got %+v", listB.Items)
	}
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), handlers.GymTypeInput{Name: "Hijack"}, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B updating user A's type expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), nil, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B deleting user A's type expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Push"}, cookieB); rec.Code != http.StatusCreated {
		t.Fatalf("user B creating type with same name 'Push' expected 201, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Update
	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), handlers.GymTypeInput{Name: "Push A"}, cookieA)
	if updRec.Code != http.StatusOK {
		t.Fatalf("update type expected 200, got %d (%s)", updRec.Code, updRec.Body.String())
	}
	updated := decodeJSON[responses.TrainingType](t, updRec)
	if updated.Name != "Push A" {
		t.Fatalf("expected updated name 'Push A', got %q", updated.Name)
	}

	// Update to duplicate name -> 409 Conflict
	otherType := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Pull"}, cookieA))
	updDupRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", otherType.ID), handlers.GymTypeInput{Name: "Push A"}, cookieA)
	if updDupRec.Code != http.StatusConflict {
		t.Fatalf("update type to duplicate name expected 409, got %d (%s)", updDupRec.Code, updDupRec.Body.String())
	}

	// Not found
	if rec := app.doRequest(t, http.MethodPut, "/api/v1/gymDictionaries/types/999999", handlers.GymTypeInput{Name: "Ghost"}, cookieA); rec.Code != http.StatusNotFound {
		t.Fatalf("update missing type expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, "/api/v1/gymDictionaries/types/999999", nil, cookieA); rec.Code != http.StatusNotFound {
		t.Fatalf("delete missing type expected 404, got %d", rec.Code)
	}

	// Create preset referencing this type -> delete must return 409 Conflict
	presetRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Push Preset",
		TrainingTypeID: created.ID,
		Components:     []handlers.PresetComponentInput{},
	}, cookieA)
	if presetRec.Code != http.StatusCreated {
		t.Fatalf("create preset expected 201, got %d (%s)", presetRec.Code, presetRec.Body.String())
	}
	preset := decodeJSON[responses.TrainingPreset](t, presetRec)

	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), nil, cookieA); rec.Code != http.StatusConflict {
		t.Fatalf("delete in-use type expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Delete preset, then type can be deleted
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", preset.ID), nil, cookieA); rec.Code != http.StatusNoContent {
		t.Fatalf("delete preset expected 204, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), nil, cookieA); rec.Code != http.StatusNoContent {
		t.Fatalf("delete unused type expected 204, got %d", rec.Code)
	}
}

func TestGymExercises_CrudTypeFilterDuplicateAndInUseConflict(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Exercises")

	type1 := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Upper"}, cookie))
	type2 := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Lower"}, cookie))

	// Create exercises
	benchRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type1.ID},
	}, cookie)
	if benchRec.Code != http.StatusCreated {
		t.Fatalf("create bench expected 201, got %d (%s)", benchRec.Code, benchRec.Body.String())
	}
	bench := decodeJSON[responses.ExerciseName](t, benchRec)

	squatRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            "Squat",
		TrainingTypeIDs: []int64{type2.ID},
	}, cookie)
	if squatRec.Code != http.StatusCreated {
		t.Fatalf("create squat expected 201, got %d (%s)", squatRec.Code, squatRec.Body.String())
	}
	squat := decodeJSON[responses.ExerciseName](t, squatRec)

	// Duplicate name on POST -> 409
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type1.ID},
	}, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("duplicate exercise on POST expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}

	// User isolation: User B cannot see, update, delete User A's exercise, nor attach to User A's type.
	_, cookieB := createUser(t, "Gym Exercises B")
	listB := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/exercises", nil, cookieB))
	if len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's exercises, got %+v", listB.Items)
	}
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", bench.ID), handlers.GymExerciseInput{Name: "Hijack"}, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B updating user A's exercise expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", bench.ID), nil, cookieB); rec.Code != http.StatusNotFound {
		t.Fatalf("user B deleting user A's exercise expected 404, got %d", rec.Code)
	}
	crossRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type1.ID},
	}, cookieB)
	if crossRec.Code != http.StatusCreated {
		t.Fatalf("user B creating exercise with same name expected 201, got %d (%s)", crossRec.Code, crossRec.Body.String())
	}
	crossEx := decodeJSON[responses.ExerciseName](t, crossRec)
	if len(crossEx.TrainingTypeIDs) != 0 {
		t.Fatalf("expected foreign trainingTypeId to be ignored, got %+v", crossEx.TrainingTypeIDs)
	}

	// Invalid type filter -> 400
	if rec := app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/exercises?type=abc", nil, cookie); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid type query expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Filter by type1
	filtered := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymDictionaries/exercises?type=%d", type1.ID), nil, cookie))
	if len(filtered.Items) != 1 || filtered.Items[0].ID != bench.ID {
		t.Fatalf("expected only Bench Press for type1, got %+v", filtered.Items)
	}

	// Update happy path: rename squat and assign both types
	updOkRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), handlers.GymExerciseInput{
		Name:            "Back Squat",
		TrainingTypeIDs: []int64{type1.ID, type2.ID},
	}, cookie)
	if updOkRec.Code != http.StatusOK {
		t.Fatalf("update exercise expected 200, got %d (%s)", updOkRec.Code, updOkRec.Body.String())
	}
	updOk := decodeJSON[responses.ExerciseName](t, updOkRec)
	if updOk.Name != "Back Squat" || len(updOk.TrainingTypeIDs) != 2 {
		t.Fatalf("unexpected updated exercise: %+v", updOk)
	}
	filteredAfterUpd := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymDictionaries/exercises?type=%d", type1.ID), nil, cookie))
	if len(filteredAfterUpd.Items) != 2 {
		t.Fatalf("expected 2 exercises assigned to type1 after update, got %+v", filteredAfterUpd.Items)
	}

	// Update duplicate name -> 409
	updDup := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type2.ID},
	}, cookie)
	if updDup.Code != http.StatusConflict {
		t.Fatalf("update duplicate exercise expected 409, got %d (%s)", updDup.Code, updDup.Body.String())
	}

	// Non-existent ID -> 404
	if rec := app.doRequest(t, http.MethodPut, "/api/v1/gymDictionaries/exercises/999999", handlers.GymExerciseInput{Name: "Ghost"}, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("update missing exercise expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, "/api/v1/gymDictionaries/exercises/999999", nil, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("delete missing exercise expected 404, got %d", rec.Code)
	}

	// Use bench in a training -> delete must return 409
	trainingRec := app.doRequest(t, http.MethodPost, "/api/v1/gymTrainings", handlers.TrainingInput{
		TrainingTypeID: type1.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{
			{
				SequenceOrder:  1,
				ExerciseNameID: bench.ID,
				Actual:         responses.SetValue{Series: 3, Reps: new(8), Weight: new(80.0)},
				SuggestedAfter: responses.SetValue{Series: 3, Reps: new(8), Weight: new(82.5)},
			},
		},
	}, cookie)
	if trainingRec.Code != http.StatusCreated {
		t.Fatalf("create training expected 201, got %d (%s)", trainingRec.Code, trainingRec.Body.String())
	}

	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", bench.ID), nil, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("delete in-use exercise expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}

	// Squat used in a preset -> delete must return 409; after deleting preset it succeeds (204).
	squatPresetRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Leg Day",
		TrainingTypeID: type2.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: squat.ID}},
	}, cookie)
	if squatPresetRec.Code != http.StatusCreated {
		t.Fatalf("create squat preset expected 201, got %d (%s)", squatPresetRec.Code, squatPresetRec.Body.String())
	}
	squatPreset := decodeJSON[responses.TrainingPreset](t, squatPresetRec)
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), nil, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("delete exercise used in preset expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", squatPreset.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("delete squat preset expected 204, got %d", rec.Code)
	}

	// Unused squat can be deleted
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("delete unused exercise expected 204, got %d", rec.Code)
	}
}

func TestGymPresets_CrudComponentsOrderAndValidation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Presets")

	tt := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Full Body"}, cookie))
	ex1 := decodeJSON[responses.ExerciseName](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{Name: "Row"}, cookie))
	ex2 := decodeJSON[responses.ExerciseName](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{Name: "Press"}, cookie))

	// Invalid trainingTypeId -> 400
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Bad",
		TrainingTypeID: 0,
	}, cookie); rec.Code != http.StatusBadRequest {
		t.Fatalf("zero trainingTypeId expected 400, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Bad2",
		TrainingTypeID: 999999,
	}, cookie); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing trainingTypeId expected 400, got %d", rec.Code)
	}

	// Unknown or other user's exerciseNameId must return 400 and roll back preset creation.
	_, otherCookie := createUser(t, "Gym Presets Other")
	otherEx := decodeJSON[responses.ExerciseName](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{Name: "Other Ex"}, otherCookie))
	for _, badExID := range []int64{999999, otherEx.ID} {
		rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
			Name:           fmt.Sprintf("Orphan %d", badExID),
			TrainingTypeID: tt.ID,
			Components:     []handlers.PresetComponentInput{{ExerciseNameID: badExID}},
		}, cookie)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("preset with invalid exercise %d expected 400, got %d (%s)", badExID, rec.Code, rec.Body.String())
		}
	}
	emptyList := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if len(emptyList.Items) != 0 {
		t.Fatalf("expected rolled back presets not to be saved, got %+v", emptyList.Items)
	}

	// Create preset with components and superset group
	createRec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: tt.ID,
		Components: []handlers.PresetComponentInput{
			{ExerciseNameID: ex1.ID, SupersetGroup: new(1)},
			{ExerciseNameID: ex2.ID, SupersetGroup: new(1)},
		},
	}, cookie)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create preset expected 201, got %d (%s)", createRec.Code, createRec.Body.String())
	}
	created := decodeJSON[responses.TrainingPreset](t, createRec)
	if len(created.Components) != 2 ||
		created.Components[0].SequenceOrder != 1 || created.Components[0].ExerciseNameID != ex1.ID ||
		created.Components[0].SupersetGroup == nil || *created.Components[0].SupersetGroup != 1 ||
		created.Components[1].SequenceOrder != 2 || created.Components[1].ExerciseNameID != ex2.ID {
		t.Fatalf("unexpected preset components: %+v", created.Components)
	}

	// Duplicate name on POST -> 409
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: tt.ID,
	}, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("duplicate preset expected 409, got %d", rec.Code)
	}

	// Duplicate name on PUT -> 409
	secondPreset := decodeJSON[responses.TrainingPreset](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "FB B",
		TrainingTypeID: tt.ID,
	}, cookie))
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", secondPreset.ID), handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: tt.ID,
	}, cookie); rec.Code != http.StatusConflict {
		t.Fatalf("update preset to duplicate name expected 409, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", secondPreset.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("cleanup secondPreset expected 204, got %d", rec.Code)
	}

	// User isolation: otherCookie cannot see, update, delete User A's preset, nor create using User A's training type.
	otherList := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, otherCookie))
	if len(otherList.Items) != 0 {
		t.Fatalf("other user should not see user A's presets, got %+v", otherList.Items)
	}
	if rec := app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Cross Type",
		TrainingTypeID: tt.ID,
	}, otherCookie); rec.Code != http.StatusBadRequest {
		t.Fatalf("other user creating preset with foreign trainingTypeId expected 400, got %d (%s)", rec.Code, rec.Body.String())
	}
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), handlers.GymPresetInput{
		Name:           "Hijack",
		TrainingTypeID: tt.ID,
	}, otherCookie); rec.Code != http.StatusNotFound {
		t.Fatalf("other user updating user A's preset expected 404, got %d", rec.Code)
	}
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), nil, otherCookie); rec.Code != http.StatusNotFound {
		t.Fatalf("other user deleting user A's preset expected 404, got %d", rec.Code)
	}

	// List
	listed := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if len(listed.Items) != 1 || len(listed.Items[0].Components) != 2 {
		t.Fatalf("unexpected listed presets: %+v", listed.Items)
	}

	// Update replaces components
	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), handlers.GymPresetInput{
		Name:           "FB A v2",
		TrainingTypeID: tt.ID,
		Components: []handlers.PresetComponentInput{
			{ExerciseNameID: ex2.ID, SupersetGroup: nil},
		},
	}, cookie)
	if updRec.Code != http.StatusOK {
		t.Fatalf("update preset expected 200, got %d (%s)", updRec.Code, updRec.Body.String())
	}
	updated := decodeJSON[responses.TrainingPreset](t, updRec)
	if updated.Name != "FB A v2" || len(updated.Components) != 1 || updated.Components[0].ExerciseNameID != ex2.ID || updated.Components[0].SequenceOrder != 1 {
		t.Fatalf("unexpected updated preset: %+v", updated)
	}

	// Update with unknown exerciseNameId -> 400 and keeps previous components
	badUpdRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), handlers.GymPresetInput{
		Name:           "FB A broken",
		TrainingTypeID: tt.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: 999999}},
	}, cookie)
	if badUpdRec.Code != http.StatusBadRequest {
		t.Fatalf("update preset with unknown exercise expected 400, got %d (%s)", badUpdRec.Code, badUpdRec.Body.String())
	}
	afterBadUpd := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if len(afterBadUpd.Items) != 1 || afterBadUpd.Items[0].Name != "FB A v2" || len(afterBadUpd.Items[0].Components) != 1 {
		t.Fatalf("expected failed update to roll back, got %+v", afterBadUpd.Items)
	}

	// Update with foreign trainingTypeId -> 404 and leaves preset intact
	otherType := decodeJSON[responses.TrainingType](t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Other Type"}, otherCookie))
	if rec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), handlers.GymPresetInput{
		Name:           "FB A foreign type",
		TrainingTypeID: otherType.ID,
	}, cookie); rec.Code != http.StatusNotFound {
		t.Fatalf("update preset with foreign trainingTypeId expected 404, got %d (%s)", rec.Code, rec.Body.String())
	}
	afterForeignType := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if len(afterForeignType.Items) != 1 || afterForeignType.Items[0].Name != "FB A v2" || afterForeignType.Items[0].TrainingTypeID != tt.ID {
		t.Fatalf("expected failed foreign-type update to leave preset intact, got %+v", afterForeignType.Items)
	}

	// Delete
	if rec := app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), nil, cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("delete preset expected 204, got %d", rec.Code)
	}
}
