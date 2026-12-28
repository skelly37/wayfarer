package responses

type SetValue struct {
	Series  int      `json:"series"`
	Reps    *int     `json:"reps"`
	Seconds *int     `json:"seconds"`
	Weight  *float64 `json:"weight"`
}

type TrainingExercise struct {
	ID                 int64     `json:"id"`
	SequenceOrder      int       `json:"sequenceOrder"`
	SupersetGroup      *int      `json:"supersetGroup"`
	ExerciseNameID     int64     `json:"exerciseNameId"`
	ExerciseName       string    `json:"exerciseName"`
	PreviousExerciseID *int64    `json:"previousExerciseId"`
	SuggestedBefore    *SetValue `json:"suggestedBefore"`
	Actual             SetValue  `json:"actual"`
	SuggestedAfter     SetValue  `json:"suggestedAfter"`
	Notes              *string   `json:"notes"`
}

type Training struct {
	ID               int64              `json:"id"`
	TrainingTypeID   int64              `json:"trainingTypeId"`
	TypeName         string             `json:"typeName"`
	StartedAt        string             `json:"startedAt"`
	GoogleActivityID *string            `json:"googleActivityId"`
	Notes            *string            `json:"notes"`
	Exercises        []TrainingExercise `json:"exercises"`
}

type TrainingListItem struct {
	ID               int64   `json:"id"`
	TypeID           int64   `json:"typeId"`
	TypeName         string  `json:"typeName"`
	StartedAt        string  `json:"startedAt"`
	ExerciseCount    int64   `json:"exerciseCount"`
	NotesSnippet     *string `json:"notesSnippet"`
	GoogleActivityID *string `json:"googleActivityId"`
	ActivityID       string  `json:"activityId"`
}

type TrainingsResponse struct {
	Items []TrainingListItem `json:"items"`
}

type ProgressionPoint struct {
	TrainingID      int64     `json:"trainingId"`
	ActivityID      string    `json:"activityId"`
	StartedAt       string    `json:"startedAt"`
	TypeName        string    `json:"typeName"`
	SuggestedBefore *SetValue `json:"suggestedBefore"`
	Actual          SetValue  `json:"actual"`
	SuggestedAfter  SetValue  `json:"suggestedAfter"`
}

type ProgressionResponse struct {
	Points []ProgressionPoint `json:"points"`
}

type TemplateExercise struct {
	ExerciseNameID int64 `json:"exerciseNameId"`
	SupersetGroup  *int  `json:"supersetGroup"`
}

type ExerciseSuggestion struct {
	PreviousExerciseID int64    `json:"previousExerciseId"`
	Suggested          SetValue `json:"suggested"`
}

type TrainingSuggestionsResponse struct {
	// exercise sequence from the user's most recent training of `type`
	Template []TemplateExercise `json:"template"`
	// latest previous execution (id + suggestedAfter) for each exercise across all trainings
	ByExercise map[string]ExerciseSuggestion `json:"byExercise"`
}
