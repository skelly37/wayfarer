package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"wayfarer/connection"
	"wayfarer/responses"

	"github.com/jackc/pgx/v5"
)

var errUnknownExercise = errors.New("unknown exercise")

type gymTypeInput struct {
	Name string `json:"name"`
}

type gymExerciseInput struct {
	Name            string  `json:"name"`
	TrainingTypeIDs []int64 `json:"trainingTypeIds"`
}

type presetComponentInput struct {
	ExerciseNameID int64 `json:"exerciseNameId"`
	SupersetGroup  *int  `json:"supersetGroup"`
}

type gymPresetInput struct {
	Name           string                 `json:"name"`
	TrainingTypeID int64                  `json:"trainingTypeId"`
	Components     []presetComponentInput `json:"components"`
}

func replaceExerciseAssignments(ctx context.Context, tx pgx.Tx, currentUserID, exerciseID int64, typeIDs []int64) ([]int64, error) {
	if _, err := tx.Exec(ctx, `DELETE FROM training_exercise_assignment WHERE exercise_name_id=$1`, exerciseID); err != nil {
		return nil, err
	}
	if len(typeIDs) > 0 {
		if _, err := tx.Exec(ctx,
			`INSERT INTO training_exercise_assignment (training_type_id, exercise_name_id)
			 SELECT id, $1 FROM training_types WHERE user_id=$2 AND id = ANY($3)
			 ON CONFLICT DO NOTHING`,
			exerciseID, currentUserID, typeIDs); err != nil {
			return nil, err
		}
	}
	var assigned []int64
	err := tx.QueryRow(ctx,
		`SELECT COALESCE(ARRAY(SELECT training_type_id FROM training_exercise_assignment WHERE exercise_name_id=$1 ORDER BY training_type_id), '{}')`,
		exerciseID).Scan(&assigned)
	if assigned == nil {
		assigned = []int64{}
	}
	return assigned, err
}

func loadPreset(ctx context.Context, db *connection.DBClient, currentUserID, presetID int64) (*responses.TrainingPreset, error) {
	var preset responses.TrainingPreset
	err := db.Pool.QueryRow(ctx,
		`SELECT tp.id, tp.name, tp.training_type_id, tt.name
		 FROM training_presets tp
		 JOIN training_types tt ON tt.id = tp.training_type_id
		 WHERE tp.id=$1 AND tp.user_id=$2`, presetID, currentUserID).
		Scan(&preset.ID, &preset.Name, &preset.TrainingTypeID, &preset.TypeName)
	if err != nil {
		return nil, err
	}
	rows, err := db.Pool.Query(ctx,
		`SELECT c.id, c.exercise_name_id, e.name, c.seq_order, c.superset_group
		 FROM training_presets_component c
		 JOIN training_exercise_names e ON e.id = c.exercise_name_id
		 WHERE c.training_preset_id=$1
		 ORDER BY c.seq_order`, presetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	preset.Components = []responses.PresetComponent{}
	for rows.Next() {
		var component responses.PresetComponent
		if err := rows.Scan(&component.ID, &component.ExerciseNameID, &component.ExerciseName, &component.SequenceOrder, &component.SupersetGroup); err != nil {
			return nil, err
		}
		preset.Components = append(preset.Components, component)
	}
	return &preset, rows.Err()
}

func replacePresetComponents(ctx context.Context, tx pgx.Tx, currentUserID, presetID int64, components []presetComponentInput) error {
	if _, err := tx.Exec(ctx, `DELETE FROM training_presets_component WHERE training_preset_id=$1`, presetID); err != nil {
		return err
	}
	for idx, component := range components {
		var supersetGroup *int
		if component.SupersetGroup != nil && *component.SupersetGroup > 0 {
			supersetGroup = component.SupersetGroup
		}
		res, err := tx.Exec(ctx,
			`INSERT INTO training_presets_component (training_preset_id, exercise_name_id, seq_order, superset_group)
			 SELECT $1, id, $2, $3 FROM training_exercise_names WHERE id=$4 AND user_id=$5`,
			presetID, idx+1, supersetGroup, component.ExerciseNameID, currentUserID)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return fmt.Errorf("%w: %d", errUnknownExercise, component.ExerciseNameID)
		}
	}
	return nil
}

// GET /api/v1/gymDictionaries/types
func GymTypes(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		rows, err := db.Pool.Query(r.Context(), `SELECT id, name FROM training_types WHERE user_id=$1 ORDER BY name`, currentUserID)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		items := []responses.TrainingType{}
		for rows.Next() {
			var trainingType responses.TrainingType
			if err := rows.Scan(&trainingType.ID, &trainingType.Name); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			items = append(items, trainingType)
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}
		writeJSON(w, http.StatusOK, responses.GymTypesResponse{Items: items})
	}
}

// POST /api/v1/gymDictionaries/types
func CreateGymType(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		var input gymTypeInput
		if err := decode(r, &input); err != nil || input.Name == "" {
			WriteErr(w, http.StatusBadRequest, "name required")
			return
		}
		var trainingType responses.TrainingType
		err := db.Pool.QueryRow(r.Context(),
			`INSERT INTO training_types (user_id, name) VALUES ($1,$2) RETURNING id,name`, currentUserID, input.Name).
			Scan(&trainingType.ID, &trainingType.Name)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "insert failed")
			return
		}
		writeJSON(w, http.StatusCreated, trainingType)
	}
}

// PUT /api/v1/gymDictionaries/types/{id}
func UpdateGymType(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		var input gymTypeInput
		if err := decode(r, &input); err != nil || input.Name == "" {
			WriteErr(w, http.StatusBadRequest, "name required")
			return
		}
		res, err := db.Pool.Exec(r.Context(), `UPDATE training_types SET name=$2 WHERE id=$1 AND user_id=$3`, id, input.Name, currentUserID)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "update failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		writeJSON(w, http.StatusOK, responses.TrainingType{ID: id, Name: input.Name})
	}
}

// DELETE /api/v1/gymDictionaries/types/{id}
func DeleteGymType(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		res, err := db.Pool.Exec(r.Context(), `DELETE FROM training_types WHERE id=$1 AND user_id=$2`, id, currentUserID)
		if err != nil {
			if pgCode(err) == pgForeign {
				WriteErr(w, http.StatusConflict, "type is in use")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "delete failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /api/v1/gymDictionaries/exercises?type=ID
func GymExercises(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		query := `SELECT e.id, e.name,
		             COALESCE(ARRAY(SELECT a.training_type_id FROM training_exercise_assignment a WHERE a.exercise_name_id = e.id ORDER BY a.training_type_id), '{}')
		      FROM training_exercise_names e
		      WHERE e.user_id=$1`
		args := []any{currentUserID}
		typeID, err := optInt(r, "type")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if typeID != nil {
			args = append(args, *typeID)
			query += fmt.Sprintf(` AND EXISTS (SELECT 1 FROM training_exercise_assignment a WHERE a.exercise_name_id = e.id AND a.training_type_id = $%d)`, len(args))
		}
		query += ` ORDER BY e.name`

		rows, err := db.Pool.Query(r.Context(), query, args...)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		items := []responses.ExerciseName{}
		for rows.Next() {
			var exercise responses.ExerciseName
			if err := rows.Scan(&exercise.ID, &exercise.Name, &exercise.TrainingTypeIDs); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			if exercise.TrainingTypeIDs == nil {
				exercise.TrainingTypeIDs = []int64{}
			}
			items = append(items, exercise)
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}
		writeJSON(w, http.StatusOK, responses.GymExercisesResponse{Items: items})
	}
}

// POST /api/v1/gymDictionaries/exercises
func CreateGymExercise(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		var input gymExerciseInput
		if err := decode(r, &input); err != nil || input.Name == "" {
			WriteErr(w, http.StatusBadRequest, "name required")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		var exercise responses.ExerciseName
		err = tx.QueryRow(r.Context(),
			`INSERT INTO training_exercise_names (user_id,name) VALUES ($1,$2) RETURNING id,name`,
			currentUserID, input.Name).
			Scan(&exercise.ID, &exercise.Name)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "insert failed")
			return
		}
		assigned, err := replaceExerciseAssignments(r.Context(), tx, currentUserID, exercise.ID, input.TrainingTypeIDs)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "assignment failed")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		exercise.TrainingTypeIDs = assigned
		writeJSON(w, http.StatusCreated, exercise)
	}
}

// PUT /api/v1/gymDictionaries/exercises/{id}
func UpdateGymExercise(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		var input gymExerciseInput
		if err := decode(r, &input); err != nil || input.Name == "" {
			WriteErr(w, http.StatusBadRequest, "name required")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		res, err := tx.Exec(r.Context(),
			`UPDATE training_exercise_names SET name=$2 WHERE id=$1 AND user_id=$3`,
			id, input.Name, currentUserID)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "update failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		assigned, err := replaceExerciseAssignments(r.Context(), tx, currentUserID, id, input.TrainingTypeIDs)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "assignment failed")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		writeJSON(w, http.StatusOK, responses.ExerciseName{ID: id, Name: input.Name, TrainingTypeIDs: assigned})
	}
}

// DELETE /api/v1/gymDictionaries/exercises/{id}
func DeleteGymExercise(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		res, err := db.Pool.Exec(r.Context(), `DELETE FROM training_exercise_names WHERE id=$1 AND user_id=$2`, id, currentUserID)
		if err != nil {
			if pgCode(err) == pgForeign {
				WriteErr(w, http.StatusConflict, "exercise is in use")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "delete failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, fmt.Sprintf("exercise %d not found", id))
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /api/v1/gymDictionaries/presets
func GymPresets(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		rows, err := db.Pool.Query(r.Context(),
			`SELECT tp.id, tp.name, tp.training_type_id, tt.name
			 FROM training_presets tp
			 JOIN training_types tt ON tt.id = tp.training_type_id
			 WHERE tp.user_id=$1
			 ORDER BY tp.name`, currentUserID)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		items := []responses.TrainingPreset{}
		presetIndexByID := map[int64]int{}
		for rows.Next() {
			var preset responses.TrainingPreset
			if err := rows.Scan(&preset.ID, &preset.Name, &preset.TrainingTypeID, &preset.TypeName); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			preset.Components = []responses.PresetComponent{}
			presetIndexByID[preset.ID] = len(items)
			items = append(items, preset)
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}
		if len(items) > 0 {
			componentRows, err := db.Pool.Query(r.Context(),
				`SELECT c.training_preset_id, c.id, c.exercise_name_id, e.name, c.seq_order, c.superset_group
				 FROM training_presets_component c
				 JOIN training_presets tp ON tp.id = c.training_preset_id
				 JOIN training_exercise_names e ON e.id = c.exercise_name_id
				 WHERE tp.user_id=$1
				 ORDER BY c.training_preset_id, c.seq_order`, currentUserID)
			if err != nil {
				WriteErr(w, http.StatusInternalServerError, "query components failed")
				return
			}
			defer componentRows.Close()
			for componentRows.Next() {
				var presetID int64
				var component responses.PresetComponent
				if err := componentRows.Scan(&presetID, &component.ID, &component.ExerciseNameID, &component.ExerciseName, &component.SequenceOrder, &component.SupersetGroup); err != nil {
					WriteErr(w, http.StatusInternalServerError, "scan components failed")
					return
				}
				if idx, ok := presetIndexByID[presetID]; ok {
					items[idx].Components = append(items[idx].Components, component)
				}
			}
			if err := componentRows.Err(); err != nil {
				WriteErr(w, http.StatusInternalServerError, "read components failed")
				return
			}
		}
		writeJSON(w, http.StatusOK, responses.GymPresetsResponse{Items: items})
	}
}

// POST /api/v1/gymDictionaries/presets
func CreateGymPreset(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		var input gymPresetInput
		if err := decode(r, &input); err != nil || input.Name == "" || input.TrainingTypeID <= 0 {
			WriteErr(w, http.StatusBadRequest, "name and trainingTypeId required")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		var presetID int64
		err = tx.QueryRow(r.Context(),
			`INSERT INTO training_presets (user_id, name, training_type_id)
			 SELECT $1, $2, id FROM training_types WHERE id=$3 AND user_id=$1
			 RETURNING id`, currentUserID, input.Name, input.TrainingTypeID).Scan(&presetID)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			if errors.Is(err, pgx.ErrNoRows) {
				WriteErr(w, http.StatusBadRequest, "invalid training type")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "insert failed")
			return
		}
		if err := replacePresetComponents(r.Context(), tx, currentUserID, presetID, input.Components); err != nil {
			if errors.Is(err, errUnknownExercise) {
				WriteErr(w, http.StatusBadRequest, err.Error())
				return
			}
			WriteErr(w, http.StatusInternalServerError, "insert components failed")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		preset, err := loadPreset(r.Context(), db, currentUserID, presetID)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "load failed")
			return
		}
		writeJSON(w, http.StatusCreated, preset)
	}
}

// PUT /api/v1/gymDictionaries/presets/{id}
func UpdateGymPreset(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		var input gymPresetInput
		if err := decode(r, &input); err != nil || input.Name == "" || input.TrainingTypeID <= 0 {
			WriteErr(w, http.StatusBadRequest, "name and trainingTypeId required")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		res, err := tx.Exec(r.Context(),
			`UPDATE training_presets SET name=$2, training_type_id=$3
			 WHERE id=$1 AND user_id=$4
			   AND EXISTS (SELECT 1 FROM training_types WHERE id=$3 AND user_id=$4)`,
			id, input.Name, input.TrainingTypeID, currentUserID)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "name already exists")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "update failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		if err := replacePresetComponents(r.Context(), tx, currentUserID, id, input.Components); err != nil {
			if errors.Is(err, errUnknownExercise) {
				WriteErr(w, http.StatusBadRequest, err.Error())
				return
			}
			WriteErr(w, http.StatusInternalServerError, "update components failed")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		preset, err := loadPreset(r.Context(), db, currentUserID, id)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "load failed")
			return
		}
		writeJSON(w, http.StatusOK, preset)
	}
}

// DELETE /api/v1/gymDictionaries/presets/{id}
func DeleteGymPreset(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		res, err := db.Pool.Exec(r.Context(), `DELETE FROM training_presets WHERE id=$1 AND user_id=$2`, id, currentUserID)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "delete failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
