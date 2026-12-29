package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"
	"wayfarer/connection"
	"wayfarer/responses"

	"github.com/jackc/pgx/v5"
)

func validateSet(set responses.SetValue) error {
	if set.Series < 1 {
		return errors.New("series must be >= 1")
	}
	if set.Reps != nil && *set.Reps < 1 {
		return errors.New("reps must be >= 1 or null")
	}
	if set.Seconds != nil && *set.Seconds < 1 {
		return errors.New("seconds must be >= 1 or null")
	}
	if set.Weight != nil && *set.Weight <= 0 {
		return errors.New("weight must be > 0 or null")
	}
	if set.Reps == nil && set.Seconds == nil {
		return errors.New("either reps or seconds must be provided")
	}
	return nil
}

func validateTrainingInput(input TrainingInput) error {
	if input.TrainingTypeID < 1 {
		return errors.New("trainingTypeId required")
	}
	seenSeqOrders := make(map[int]bool, len(input.Exercises))
	for idx, exercise := range input.Exercises {
		if exercise.SequenceOrder < 1 {
			return fmt.Errorf("exercise %d: sequenceOrder must be >= 1", idx+1)
		}
		if seenSeqOrders[exercise.SequenceOrder] {
			return errors.New("duplicate sequenceOrder")
		}
		seenSeqOrders[exercise.SequenceOrder] = true
		if exercise.ExerciseNameID < 1 {
			return fmt.Errorf("exercise %d: exerciseNameId required", idx+1)
		}
		if exercise.SupersetGroup != nil && *exercise.SupersetGroup < 1 {
			return fmt.Errorf("exercise %d: supersetGroup must be >= 1 or null", idx+1)
		}
		if err := validateSet(exercise.Actual); err != nil {
			return fmt.Errorf("exercise %d actual: %w", idx+1, err)
		}
		if err := validateSet(exercise.SuggestedAfter); err != nil {
			return fmt.Errorf("exercise %d suggestedAfter: %w", idx+1, err)
		}
	}
	return nil
}

func optSet(series, reps, seconds *int, weight *float64) *responses.SetValue {
	if series == nil {
		return nil
	}
	return &responses.SetValue{Series: *series, Reps: reps, Seconds: seconds, Weight: weight}
}

func loadTraining(ctx context.Context, db *connection.DBClient, currentUserID, trainingID int64) (*responses.Training, error) {
	var training responses.Training
	var startedAt time.Time
	err := db.Pool.QueryRow(ctx,
		`SELECT t.id, t.training_type_id, tt.name, t.started_at, t.google_activity_id, t.notes
		 FROM trainings t JOIN training_types tt ON tt.id = t.training_type_id
		 WHERE t.id = $1 AND t.user_id = $2`, trainingID, currentUserID).
		Scan(&training.ID, &training.TrainingTypeID, &training.TypeName, &startedAt, &training.GoogleActivityID, &training.Notes)
	if err != nil {
		return nil, err
	}
	training.StartedAt = startedAt.UTC().Format(time.RFC3339)
	rows, err := db.Pool.Query(ctx,
		`SELECT te.id, te.seq_order, te.superset_group, te.exercise_name_id, en.name, te.previous_training_exercise_id,
		        prev.suggested_after_series, prev.suggested_after_reps, prev.suggested_after_seconds, prev.suggested_after_weight,
		        te.series, te.reps, te.seconds, te.weight,
		        te.suggested_after_series, te.suggested_after_reps, te.suggested_after_seconds, te.suggested_after_weight,
		        te.notes
		 FROM training_exercises te
		 JOIN training_exercise_names en ON en.id = te.exercise_name_id
		 LEFT JOIN training_exercises prev ON prev.id = te.previous_training_exercise_id
		 WHERE te.training_id = $1 ORDER BY te.seq_order`, trainingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	training.Exercises = []responses.TrainingExercise{}
	for rows.Next() {
		var exercise responses.TrainingExercise
		var prevSeries, prevReps, prevSeconds *int
		var prevWeight *float64
		if err := rows.Scan(&exercise.ID, &exercise.SequenceOrder, &exercise.SupersetGroup, &exercise.ExerciseNameID, &exercise.ExerciseName, &exercise.PreviousExerciseID,
			&prevSeries, &prevReps, &prevSeconds, &prevWeight,
			&exercise.Actual.Series, &exercise.Actual.Reps, &exercise.Actual.Seconds, &exercise.Actual.Weight,
			&exercise.SuggestedAfter.Series, &exercise.SuggestedAfter.Reps, &exercise.SuggestedAfter.Seconds, &exercise.SuggestedAfter.Weight,
			&exercise.Notes); err != nil {
			return nil, err
		}
		exercise.SuggestedBefore = optSet(prevSeries, prevReps, prevSeconds, prevWeight)
		training.Exercises = append(training.Exercises, exercise)
	}
	return &training, rows.Err()
}

func upsertExercises(ctx context.Context, tx pgx.Tx, currentUserID, trainingID int64, input TrainingInput) error {
	for _, exercise := range input.Exercises {
		seqOrder := exercise.SequenceOrder
		var prevExerciseID *int64
		if exercise.PreviousExerciseID != nil && *exercise.PreviousExerciseID > 0 {
			var validPrevID int64
			err := tx.QueryRow(ctx,
				`SELECT te.id FROM training_exercises te
				 JOIN trainings t ON t.id = te.training_id
				 WHERE te.id = $1 AND t.user_id = $2 AND te.training_id <> $3`,
				*exercise.PreviousExerciseID, currentUserID, trainingID).Scan(&validPrevID)
			if err == nil {
				prevExerciseID = &validPrevID
			}
		}
		res, err := tx.Exec(ctx,
			`INSERT INTO training_exercises
			 (training_id, exercise_name_id, previous_training_exercise_id, seq_order, superset_group,
			  series, reps, seconds, weight,
			  suggested_after_series, suggested_after_reps, suggested_after_seconds, suggested_after_weight,
			  notes)
			 SELECT $1, en.id, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
			 FROM training_exercise_names en
			 WHERE en.id = $2 AND en.user_id = $15
			 ON CONFLICT (training_id, seq_order) DO UPDATE SET
			   exercise_name_id=EXCLUDED.exercise_name_id,
			   previous_training_exercise_id=EXCLUDED.previous_training_exercise_id,
			   superset_group=EXCLUDED.superset_group,
			   series=EXCLUDED.series, reps=EXCLUDED.reps, seconds=EXCLUDED.seconds, weight=EXCLUDED.weight,
			   suggested_after_series=EXCLUDED.suggested_after_series, suggested_after_reps=EXCLUDED.suggested_after_reps,
			   suggested_after_seconds=EXCLUDED.suggested_after_seconds, suggested_after_weight=EXCLUDED.suggested_after_weight,
			   notes=EXCLUDED.notes`,
			trainingID, exercise.ExerciseNameID, prevExerciseID, seqOrder, exercise.SupersetGroup,
			exercise.Actual.Series, exercise.Actual.Reps, exercise.Actual.Seconds, exercise.Actual.Weight,
			exercise.SuggestedAfter.Series, exercise.SuggestedAfter.Reps, exercise.SuggestedAfter.Seconds, exercise.SuggestedAfter.Weight,
			exercise.Notes, currentUserID)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return fmt.Errorf("unknown exercise %d", exercise.ExerciseNameID)
		}
	}
	return nil
}

type TrainingExerciseInput struct {
	SequenceOrder      int                `json:"sequenceOrder"`
	SupersetGroup      *int               `json:"supersetGroup"`
	ExerciseNameID     int64              `json:"exerciseNameId"`
	PreviousExerciseID *int64             `json:"previousExerciseId"`
	Actual             responses.SetValue `json:"actual"`
	SuggestedAfter     responses.SetValue `json:"suggestedAfter"`
	Notes              *string            `json:"notes"`
}

type TrainingInput struct {
	TrainingTypeID   int64                   `json:"trainingTypeId"`
	StartedAt        string                  `json:"startedAt"`
	GoogleActivityID *string                 `json:"googleActivityId"`
	Notes            *string                 `json:"notes"`
	Exercises        []TrainingExerciseInput `json:"exercises"`
}

// GET /api/v1/gymTrainings?type=&exercise=&from=&to=
func Trainings(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		timezone := userTz(r, db, currentUserID)
		start, end, _, _, err := dayRange(r, timezone)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}

		query := `SELECT t.id, t.training_type_id, tt.name, t.started_at,
		             (SELECT COUNT(*) FROM training_exercises WHERE training_id = t.id),
		             LEFT(t.notes, 80), t.google_activity_id
		      FROM trainings t JOIN training_types tt ON tt.id = t.training_type_id
		      WHERE t.user_id = $1`
		args := []any{currentUserID}
		if start != nil {
			args = append(args, *start)
			query += fmt.Sprintf(" AND t.started_at >= $%d", len(args))
		}
		if end != nil {
			args = append(args, *end)
			query += fmt.Sprintf(" AND t.started_at < $%d", len(args))
		}
		typeID, err := optInt(r, "type")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if typeID != nil {
			args = append(args, *typeID)
			query += fmt.Sprintf(" AND t.training_type_id = $%d", len(args))
		}
		exerciseID, err := optInt(r, "exercise")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if exerciseID != nil {
			args = append(args, *exerciseID)
			query += fmt.Sprintf(" AND EXISTS (SELECT 1 FROM training_exercises WHERE training_id = t.id AND exercise_name_id = $%d)", len(args))
		}
		query += " ORDER BY t.started_at DESC"

		rows, err := db.Pool.Query(r.Context(), query, args...)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		items := []responses.TrainingListItem{}
		for rows.Next() {
			var item responses.TrainingListItem
			var startedAt time.Time
			if err := rows.Scan(&item.ID, &item.TypeID, &item.TypeName, &startedAt, &item.ExerciseCount, &item.NotesSnippet, &item.GoogleActivityID); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			item.StartedAt = startedAt.UTC().Format(time.RFC3339)
			if item.GoogleActivityID != nil {
				item.ActivityID = *item.GoogleActivityID
			} else {
				item.ActivityID = fmt.Sprintf("%s%d", gymTrainingPrefix, item.ID)
			}
			items = append(items, item)
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}
		writeJSON(w, http.StatusOK, responses.TrainingsResponse{Items: items})
	}
}

// GET /api/v1/gymTrainings/progression?exercise=ID&from=&to=
func TrainingProgression(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		exerciseID, err := optInt(r, "exercise")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if exerciseID == nil {
			WriteErr(w, http.StatusBadRequest, "exercise required")
			return
		}
		timezone := userTz(r, db, currentUserID)
		start, end, _, _, err := dayRange(r, timezone)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		query := `SELECT t.id, tt.name, t.started_at, t.google_activity_id,
		             prev.suggested_after_series, prev.suggested_after_reps, prev.suggested_after_seconds, prev.suggested_after_weight,
		             te.series, te.reps, te.seconds, te.weight,
		             te.suggested_after_series, te.suggested_after_reps, te.suggested_after_seconds, te.suggested_after_weight
		      FROM training_exercises te
		      JOIN trainings t ON t.id = te.training_id
		      JOIN training_types tt ON tt.id = t.training_type_id
		      LEFT JOIN training_exercises prev ON prev.id = te.previous_training_exercise_id
		      WHERE t.user_id = $1 AND te.exercise_name_id = $2`
		args := []any{currentUserID, *exerciseID}
		if start != nil {
			args = append(args, *start)
			query += fmt.Sprintf(" AND t.started_at >= $%d", len(args))
		}
		if end != nil {
			args = append(args, *end)
			query += fmt.Sprintf(" AND t.started_at < $%d", len(args))
		}
		query += " ORDER BY t.started_at"
		rows, err := db.Pool.Query(r.Context(), query, args...)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()
		points := []responses.ProgressionPoint{}
		for rows.Next() {
			var point responses.ProgressionPoint
			var googleActivityID *string
			var startedAt time.Time
			var prevSeries, prevReps, prevSeconds *int
			var prevWeight *float64
			if err := rows.Scan(&point.TrainingID, &point.TypeName, &startedAt, &googleActivityID,
				&prevSeries, &prevReps, &prevSeconds, &prevWeight,
				&point.Actual.Series, &point.Actual.Reps, &point.Actual.Seconds, &point.Actual.Weight,
				&point.SuggestedAfter.Series, &point.SuggestedAfter.Reps, &point.SuggestedAfter.Seconds, &point.SuggestedAfter.Weight); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			point.SuggestedBefore = optSet(prevSeries, prevReps, prevSeconds, prevWeight)
			point.StartedAt = startedAt.UTC().Format(time.RFC3339)
			if googleActivityID != nil {
				point.ActivityID = *googleActivityID
			} else {
				point.ActivityID = fmt.Sprintf("%s%d", gymTrainingPrefix, point.TrainingID)
			}
			points = append(points, point)
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}
		writeJSON(w, http.StatusOK, responses.ProgressionResponse{Points: points})
	}
}

// GET /api/v1/gymTrainings/suggestions?type=ID&before=RFC3339&exclude=ID
func TrainingSuggestions(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		typeID, err := optInt(r, "type")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		excludeTrainingID, err := optInt(r, "exclude")
		if err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		var before *time.Time
		if rawBefore := r.URL.Query().Get("before"); rawBefore != "" {
			parsed, err := time.Parse(time.RFC3339, rawBefore)
			if err != nil {
				WriteErr(w, http.StatusBadRequest, "invalid before")
				return
			}
			before = &parsed
		}

		template := []responses.TemplateExercise{}
		if typeID != nil && *typeID > 0 {
			var prevTrainingID int64
			err := db.Pool.QueryRow(r.Context(),
				`SELECT id FROM trainings
				 WHERE user_id = $1
				   AND training_type_id = $2
				   AND ($3::bigint IS NULL OR id <> $3)
				   AND ($4::timestamptz IS NULL OR started_at <= $4)
				 ORDER BY started_at DESC, id DESC
				 LIMIT 1`,
				currentUserID, *typeID, excludeTrainingID, before).Scan(&prevTrainingID)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				WriteErr(w, http.StatusInternalServerError, "query failed")
				return
			}
			if err == nil {
				templateRows, err := db.Pool.Query(r.Context(),
					`SELECT exercise_name_id, superset_group
					 FROM training_exercises
					 WHERE training_id = $1
					 ORDER BY seq_order`, prevTrainingID)
				if err != nil {
					WriteErr(w, http.StatusInternalServerError, "query failed")
					return
				}
				defer templateRows.Close()
				for templateRows.Next() {
					var templateExercise responses.TemplateExercise
					if err := templateRows.Scan(&templateExercise.ExerciseNameID, &templateExercise.SupersetGroup); err != nil {
						WriteErr(w, http.StatusInternalServerError, "scan failed")
						return
					}
					template = append(template, templateExercise)
				}
				if err := templateRows.Err(); err != nil {
					WriteErr(w, http.StatusInternalServerError, "read failed")
					return
				}
			}
		}

		rows, err := db.Pool.Query(r.Context(),
			`SELECT DISTINCT ON (te.exercise_name_id)
			        te.exercise_name_id, te.id,
			        te.suggested_after_series, te.suggested_after_reps, te.suggested_after_seconds, te.suggested_after_weight
			 FROM training_exercises te
			 JOIN trainings t ON t.id = te.training_id
			 WHERE t.user_id = $1
			   AND ($2::bigint IS NULL OR t.id <> $2)
			   AND ($3::timestamptz IS NULL OR t.started_at <= $3)
			 ORDER BY te.exercise_name_id, t.started_at DESC, te.seq_order DESC, te.id DESC`,
			currentUserID, excludeTrainingID, before)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "query failed")
			return
		}
		defer rows.Close()

		byExercise := map[string]responses.ExerciseSuggestion{}
		for rows.Next() {
			var exerciseID, prevExerciseID int64
			var suggestedSet responses.SetValue
			if err := rows.Scan(&exerciseID, &prevExerciseID, &suggestedSet.Series, &suggestedSet.Reps, &suggestedSet.Seconds, &suggestedSet.Weight); err != nil {
				WriteErr(w, http.StatusInternalServerError, "scan failed")
				return
			}
			byExercise[strconv.FormatInt(exerciseID, 10)] = responses.ExerciseSuggestion{
				PreviousExerciseID: prevExerciseID,
				Suggested:          suggestedSet,
			}
		}
		if err := rows.Err(); err != nil {
			WriteErr(w, http.StatusInternalServerError, "read failed")
			return
		}

		writeJSON(w, http.StatusOK, responses.TrainingSuggestionsResponse{
			Template:   template,
			ByExercise: byExercise,
		})
	}
}

// POST /api/v1/gymTrainings
func CreateTraining(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		var input TrainingInput
		if err := decode(r, &input); err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid body")
			return
		}
		if err := validateTrainingInput(input); err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		startedAt, err := time.Parse(time.RFC3339, input.StartedAt)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid startedAt")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		var trainingID int64
		err = tx.QueryRow(r.Context(),
			`INSERT INTO trainings (user_id, training_type_id, started_at, google_activity_id, notes)
			 SELECT $1, id, $3, $4, $5 FROM training_types WHERE id = $2 AND user_id = $1
			 RETURNING id`, currentUserID, input.TrainingTypeID, startedAt, input.GoogleActivityID, input.Notes).Scan(&trainingID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) || pgCode(err) == pgForeign {
				WriteErr(w, http.StatusBadRequest, "unknown training type")
				return
			}
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "google activity already paired")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "insert failed")
			return
		}
		if err := upsertExercises(r.Context(), tx, currentUserID, trainingID, input); err != nil {
			WriteErr(w, http.StatusBadRequest, "insert exercises failed: "+err.Error())
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		training, err := loadTraining(r.Context(), db, currentUserID, trainingID)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "load failed")
			return
		}
		writeJSON(w, http.StatusCreated, training)
	}
}

// PUT /api/v1/gymTrainings/{id}
func UpdateTraining(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		var input TrainingInput
		if err := decode(r, &input); err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid body")
			return
		}
		if err := validateTrainingInput(input); err != nil {
			WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		startedAt, err := time.Parse(time.RFC3339, input.StartedAt)
		if err != nil {
			WriteErr(w, http.StatusBadRequest, "invalid startedAt")
			return
		}
		tx, err := db.Pool.Begin(r.Context())
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "tx failed")
			return
		}
		defer tx.Rollback(r.Context())

		res, err := tx.Exec(r.Context(),
			`UPDATE trainings SET training_type_id=$2, started_at=$3, google_activity_id=$4, notes=$5
			 WHERE id=$1 AND user_id=$6
			   AND EXISTS (SELECT 1 FROM training_types WHERE id=$2 AND user_id=$6)`,
			id, input.TrainingTypeID, startedAt, input.GoogleActivityID, input.Notes, currentUserID)
		if err != nil {
			if pgCode(err) == pgUnique {
				WriteErr(w, http.StatusConflict, "google activity already paired")
				return
			}
			WriteErr(w, http.StatusInternalServerError, "update failed")
			return
		}
		if res.RowsAffected() == 0 {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		seqOrders := make([]int, len(input.Exercises))
		for idx, exercise := range input.Exercises {
			seqOrders[idx] = exercise.SequenceOrder
		}
		if _, err := tx.Exec(r.Context(), `DELETE FROM training_exercises WHERE training_id=$1 AND NOT (seq_order = ANY($2::int[]))`, id, seqOrders); err != nil {
			WriteErr(w, http.StatusInternalServerError, "delete exercises failed")
			return
		}
		if err := upsertExercises(r.Context(), tx, currentUserID, id, input); err != nil {
			WriteErr(w, http.StatusBadRequest, "insert exercises failed: "+err.Error())
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			WriteErr(w, http.StatusInternalServerError, "commit failed")
			return
		}
		training, err := loadTraining(r.Context(), db, currentUserID, id)
		if err != nil {
			WriteErr(w, http.StatusInternalServerError, "load failed")
			return
		}
		writeJSON(w, http.StatusOK, training)
	}
}

// DELETE /api/v1/gymTrainings/{id}
func DeleteTraining(db *connection.DBClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		currentUserID := userID(r)
		id, ok := pathID(r)
		if !ok {
			WriteErr(w, http.StatusNotFound, "not found")
			return
		}
		res, err := db.Pool.Exec(r.Context(), `DELETE FROM trainings WHERE id=$1 AND user_id=$2`, id, currentUserID)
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
