package responses

type TrainingType struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type GymTypesResponse struct {
	Items []TrainingType `json:"items"`
}

type ExerciseName struct {
	ID              int64   `json:"id"`
	Name            string  `json:"name"`
	TrainingTypeIDs []int64 `json:"trainingTypeIds"`
}

type GymExercisesResponse struct {
	Items []ExerciseName `json:"items"`
}

type PresetComponent struct {
	ID             int64  `json:"id"`
	ExerciseNameID int64  `json:"exerciseNameId"`
	ExerciseName   string `json:"exerciseName"`
	SequenceOrder  int    `json:"sequenceOrder"`
	SupersetGroup  *int   `json:"supersetGroup"`
}

type TrainingPreset struct {
	ID             int64             `json:"id"`
	Name           string            `json:"name"`
	TrainingTypeID int64             `json:"trainingTypeId"`
	TypeName       string            `json:"typeName"`
	Components     []PresetComponent `json:"components"`
}

type GymPresetsResponse struct {
	Items []TrainingPreset `json:"items"`
}
