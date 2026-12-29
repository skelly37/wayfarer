package tests

import (
	"fmt"
	"net/http"
	"testing"
	"wayfarer/handlers"
	"wayfarer/responses"
)

// --- training types -----------------------------------------------------------

func TestGymTypes_CrudAndValidation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Types CRUD")

	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", "{bad", cookie), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: ""}, cookie), http.StatusBadRequest)

	created := mustCreateGymType(t, app, cookie, "Push")
	if created.ID <= 0 || created.Name != "Push" {
		t.Fatalf("unexpected created type: %+v", created)
	}

	listRec := app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/types", nil, cookie)
	mustStatus(t, listRec, http.StatusOK)
	listed := decodeJSON[responses.GymTypesResponse](t, listRec)
	if len(listed.Items) != 1 || listed.Items[0].ID != created.ID {
		t.Fatalf("unexpected listed types: %+v", listed.Items)
	}

	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), handlers.GymTypeInput{Name: "Push A"}, cookie)
	mustStatus(t, updRec, http.StatusOK)
	if updated := decodeJSON[responses.TrainingType](t, updRec); updated.Name != "Push A" {
		t.Fatalf("expected updated name 'Push A', got %q", updated.Name)
	}

	mustStatus(t, app.doRequest(t, http.MethodPut, "/api/v1/gymDictionaries/types/999999", handlers.GymTypeInput{Name: "Ghost"}, cookie), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, "/api/v1/gymDictionaries/types/999999", nil, cookie), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", created.ID), nil, cookie), http.StatusNoContent)
}

func TestGymTypes_DuplicateAndInUseConflicts(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Types Conflicts")

	push := mustCreateGymType(t, app, cookie, "Push")
	pull := mustCreateGymType(t, app, cookie, "Pull")

	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/types", handlers.GymTypeInput{Name: "Push"}, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", pull.ID), handlers.GymTypeInput{Name: "Push"}, cookie), http.StatusConflict)

	preset := mustCreateGymPreset(t, app, cookie, handlers.GymPresetInput{
		Name:           "Push Preset",
		TrainingTypeID: push.ID,
		Components:     []handlers.PresetComponentInput{},
	})

	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", push.ID), nil, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", preset.ID), nil, cookie), http.StatusNoContent)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", push.ID), nil, cookie), http.StatusNoContent)
}

func TestGymTypes_UserIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Types Iso A")
	_, cookieB := createUser(t, "Gym Types Iso B")

	typeA := mustCreateGymType(t, app, cookieA, "Push")

	listB := decodeJSON[responses.GymTypesResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/types", nil, cookieB))
	if len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's types, got %+v", listB.Items)
	}
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", typeA.ID), handlers.GymTypeInput{Name: "Hijack"}, cookieB), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/types/%d", typeA.ID), nil, cookieB), http.StatusNotFound)

	// Uniqueness is scoped per user.
	mustCreateGymType(t, app, cookieB, "Push")
}

// --- exercises ----------------------------------------------------------------

func TestGymExercises_CrudAndTypeFilter(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Exercises CRUD")

	type1 := mustCreateGymType(t, app, cookie, "Upper")
	type2 := mustCreateGymType(t, app, cookie, "Lower")
	bench := mustCreateGymExercise(t, app, cookie, "Bench Press", type1.ID)
	squat := mustCreateGymExercise(t, app, cookie, "Squat", type2.ID)

	mustStatus(t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/exercises?type=abc", nil, cookie), http.StatusBadRequest)

	filtered := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymDictionaries/exercises?type=%d", type1.ID), nil, cookie))
	if len(filtered.Items) != 1 || filtered.Items[0].ID != bench.ID {
		t.Fatalf("expected only Bench Press for type1, got %+v", filtered.Items)
	}

	// Update happy path: rename and assign both types.
	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), handlers.GymExerciseInput{
		Name:            "Back Squat",
		TrainingTypeIDs: []int64{type1.ID, type2.ID},
	}, cookie)
	mustStatus(t, updRec, http.StatusOK)
	if updated := decodeJSON[responses.ExerciseName](t, updRec); updated.Name != "Back Squat" || len(updated.TrainingTypeIDs) != 2 {
		t.Fatalf("unexpected updated exercise: %+v", updated)
	}
	filteredAfter := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, fmt.Sprintf("/api/v1/gymDictionaries/exercises?type=%d", type1.ID), nil, cookie))
	if len(filteredAfter.Items) != 2 {
		t.Fatalf("expected 2 exercises assigned to type1 after update, got %+v", filteredAfter.Items)
	}

	mustStatus(t, app.doRequest(t, http.MethodPut, "/api/v1/gymDictionaries/exercises/999999", handlers.GymExerciseInput{Name: "Ghost"}, cookie), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, "/api/v1/gymDictionaries/exercises/999999", nil, cookie), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), nil, cookie), http.StatusNoContent)
}

func TestGymExercises_DuplicateAndInUseConflicts(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Exercises Conflicts")

	type1 := mustCreateGymType(t, app, cookie, "Upper")
	type2 := mustCreateGymType(t, app, cookie, "Lower")
	bench := mustCreateGymExercise(t, app, cookie, "Bench Press", type1.ID)
	squat := mustCreateGymExercise(t, app, cookie, "Squat", type2.ID)

	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/exercises", handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type1.ID},
	}, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), handlers.GymExerciseInput{
		Name:            "Bench Press",
		TrainingTypeIDs: []int64{type2.ID},
	}, cookie), http.StatusConflict)

	// Used in a training -> 409 Conflict.
	mustCreateTraining(t, app, cookie, handlers.TrainingInput{
		TrainingTypeID: type1.ID,
		StartedAt:      "2025-05-01T10:00:00Z",
		Exercises: []handlers.TrainingExerciseInput{{
			SequenceOrder:  1,
			ExerciseNameID: bench.ID,
			Actual:         repsSet(3, 8, 80),
			SuggestedAfter: repsSet(3, 8, 82.5),
		}},
	})
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", bench.ID), nil, cookie), http.StatusConflict)

	// Used in a preset -> 409 Conflict; after deleting preset it succeeds.
	preset := mustCreateGymPreset(t, app, cookie, handlers.GymPresetInput{
		Name:           "Leg Day",
		TrainingTypeID: type2.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: squat.ID}},
	})
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), nil, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", preset.ID), nil, cookie), http.StatusNoContent)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", squat.ID), nil, cookie), http.StatusNoContent)
}

func TestGymExercises_UserIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Exercises Iso A")
	_, cookieB := createUser(t, "Gym Exercises Iso B")

	typeA := mustCreateGymType(t, app, cookieA, "Upper")
	exA := mustCreateGymExercise(t, app, cookieA, "Bench Press", typeA.ID)

	listB := decodeJSON[responses.GymExercisesResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/exercises", nil, cookieB))
	if len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's exercises, got %+v", listB.Items)
	}
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", exA.ID), handlers.GymExerciseInput{Name: "Hijack"}, cookieB), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/exercises/%d", exA.ID), nil, cookieB), http.StatusNotFound)

	// Same name allowed per user, foreign trainingTypeId ignored.
	exB := mustCreateGymExercise(t, app, cookieB, "Bench Press", typeA.ID)
	if len(exB.TrainingTypeIDs) != 0 {
		t.Fatalf("expected foreign trainingTypeId to be ignored, got %+v", exB.TrainingTypeIDs)
	}
}

// --- presets ------------------------------------------------------------------

func TestGymPresets_CrudComponentsOrderAndValidation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Presets CRUD")

	tt := mustCreateGymType(t, app, cookie, "Full Body")
	ex1 := mustCreateGymExercise(t, app, cookie, "Row")
	ex2 := mustCreateGymExercise(t, app, cookie, "Press")

	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{Name: "Bad", TrainingTypeID: 0}, cookie), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{Name: "Bad2", TrainingTypeID: 999999}, cookie), http.StatusBadRequest)

	created := mustCreateGymPreset(t, app, cookie, handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: tt.ID,
		Components: []handlers.PresetComponentInput{
			{ExerciseNameID: ex1.ID, SupersetGroup: new(1)},
			{ExerciseNameID: ex2.ID, SupersetGroup: new(1)},
		},
	})
	if len(created.Components) != 2 ||
		created.Components[0].SequenceOrder != 1 || created.Components[0].ExerciseNameID != ex1.ID ||
		created.Components[0].SupersetGroup == nil || *created.Components[0].SupersetGroup != 1 ||
		created.Components[1].SequenceOrder != 2 || created.Components[1].ExerciseNameID != ex2.ID {
		t.Fatalf("unexpected preset components: %+v", created.Components)
	}

	listed := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if len(listed.Items) != 1 || len(listed.Items[0].Components) != 2 {
		t.Fatalf("unexpected listed presets: %+v", listed.Items)
	}

	updRec := app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), handlers.GymPresetInput{
		Name:           "FB A v2",
		TrainingTypeID: tt.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: ex2.ID}},
	}, cookie)
	mustStatus(t, updRec, http.StatusOK)
	updated := decodeJSON[responses.TrainingPreset](t, updRec)
	if updated.Name != "FB A v2" || len(updated.Components) != 1 || updated.Components[0].ExerciseNameID != ex2.ID || updated.Components[0].SequenceOrder != 1 {
		t.Fatalf("unexpected updated preset: %+v", updated)
	}

	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", created.ID), nil, cookie), http.StatusNoContent)
}

func TestGymPresets_DuplicateConflictAndRollbackOnInvalidExercise(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookie := createUser(t, "Gym Presets Conflicts")

	tt := mustCreateGymType(t, app, cookie, "Full Body")
	ex := mustCreateGymExercise(t, app, cookie, "Row")

	// Unknown exercise on POST rolls back preset creation.
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Orphan",
		TrainingTypeID: tt.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: 999999}},
	}, cookie), http.StatusBadRequest)
	if list := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie)); len(list.Items) != 0 {
		t.Fatalf("expected rolled back preset not to be saved, got %+v", list.Items)
	}

	first := mustCreateGymPreset(t, app, cookie, handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: tt.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: ex.ID}},
	})
	second := mustCreateGymPreset(t, app, cookie, handlers.GymPresetInput{Name: "FB B", TrainingTypeID: tt.ID})

	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{Name: "FB A", TrainingTypeID: tt.ID}, cookie), http.StatusConflict)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", second.ID), handlers.GymPresetInput{Name: "FB A", TrainingTypeID: tt.ID}, cookie), http.StatusConflict)

	// Unknown exercise on PUT rolls back and preserves existing preset state.
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", first.ID), handlers.GymPresetInput{
		Name:           "FB A broken",
		TrainingTypeID: tt.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: 999999}},
	}, cookie), http.StatusBadRequest)
	after := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookie))
	if after.Items[0].Name != "FB A" || len(after.Items[0].Components) != 1 {
		t.Fatalf("expected failed update to roll back, got %+v", after.Items)
	}
}

func TestGymPresets_UserIsolation(t *testing.T) {
	t.Parallel()
	app := newTestApp(t, nil)
	_, cookieA := createUser(t, "Gym Presets Iso A")
	_, cookieB := createUser(t, "Gym Presets Iso B")

	typeA := mustCreateGymType(t, app, cookieA, "Full Body")
	exA := mustCreateGymExercise(t, app, cookieA, "Row")
	typeB := mustCreateGymType(t, app, cookieB, "Other Type")
	exB := mustCreateGymExercise(t, app, cookieB, "Other Ex")

	presetA := mustCreateGymPreset(t, app, cookieA, handlers.GymPresetInput{
		Name:           "FB A",
		TrainingTypeID: typeA.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: exA.ID}},
	})

	// User A cannot create a preset with User B's exercise (rolled back).
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{
		Name:           "Cross Ex",
		TrainingTypeID: typeA.ID,
		Components:     []handlers.PresetComponentInput{{ExerciseNameID: exB.ID}},
	}, cookieA), http.StatusBadRequest)
	if listA := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookieA)); len(listA.Items) != 1 {
		t.Fatalf("expected cross-user failed preset to roll back, got %+v", listA.Items)
	}

	// User A cannot update preset to User B's training type.
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", presetA.ID), handlers.GymPresetInput{
		Name:           "FB A foreign type",
		TrainingTypeID: typeB.ID,
	}, cookieA), http.StatusNotFound)
	if afterA := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookieA)); afterA.Items[0].TrainingTypeID != typeA.ID {
		t.Fatalf("expected presetA trainingTypeId unchanged, got %+v", afterA.Items[0])
	}

	// User B cannot see, update, delete User A's preset, nor reference User A's type.
	if listB := decodeJSON[responses.GymPresetsResponse](t, app.doRequest(t, http.MethodGet, "/api/v1/gymDictionaries/presets", nil, cookieB)); len(listB.Items) != 0 {
		t.Fatalf("user B should not see user A's presets, got %+v", listB.Items)
	}
	mustStatus(t, app.doRequest(t, http.MethodPost, "/api/v1/gymDictionaries/presets", handlers.GymPresetInput{Name: "Cross Type", TrainingTypeID: typeA.ID}, cookieB), http.StatusBadRequest)
	mustStatus(t, app.doRequest(t, http.MethodPut, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", presetA.ID), handlers.GymPresetInput{Name: "Hijack", TrainingTypeID: typeA.ID}, cookieB), http.StatusNotFound)
	mustStatus(t, app.doRequest(t, http.MethodDelete, fmt.Sprintf("/api/v1/gymDictionaries/presets/%d", presetA.ID), nil, cookieB), http.StatusNotFound)
}
