package responses

import (
	google "wayfarer/google/responses"
)

type GoogleExercise struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	google.ExerciseBody
}

type ProfileResponse struct {
	Name     string  `json:"name"`
	PhotoURL *string `json:"photoUrl"`
}

type WeightPoint struct {
	Time      string  `json:"time"`
	Kilograms float64 `json:"kilograms"`
}

type WeightResponse struct {
	Points []WeightPoint `json:"points"`
}

type ActivityItem struct {
	ID              string   `json:"id"`
	Kind            string   `json:"kind"` // gps | training | activity
	Name            string   `json:"name"`
	StartTime       string   `json:"startTime"`
	DurationSeconds *float64 `json:"durationSeconds"`
	TrainingID      *int64   `json:"trainingId"`
	GoogleID        *string  `json:"googleId"`
}

type ActivitiesResponse struct {
	Items []ActivityItem `json:"items"`
}

type ActivityDetail struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	StartTime string          `json:"startTime"`
	EndTime   *string         `json:"endTime"`
	Source    string          `json:"source"`
	Google    *GoogleExercise `json:"google"`
	Training  *Training       `json:"training"`
	Track     []TrackPoint    `json:"track"`
	HeartRate HeartRate       `json:"heartRate"`
}

type TrackPoint struct {
	Time      string  `json:"time"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Altitude  float64 `json:"altitude"`
	HeartRate int64   `json:"heartRate"`
}

type ActivityTrackResponse struct {
	Points []TrackPoint `json:"points"`
}
