package main

import (
	"fmt"
	"os"
	"wayfarer/google"
	google_responses "wayfarer/google/responses"

	_ "github.com/joho/godotenv/autoload"
)

func main() {
	token := os.Getenv("TOKEN")

	client := google.NewGoogleHealthClient(google.API, token)
	profileClient := google.NewGoogleHealthClient(google.ProfileURL, token)

	profile := profileClient.Get[google_responses.ProfileResponse]("")

	fmt.Printf("Username: %+v\n", profile.Names[0].DisplayName)
	fmt.Printf("Birthday: %+v\n", profile.Birthdays[0].Date)

	weight := client.Get[google_responses.WeightResponse](google.List("weight"))

	fmt.Printf("Weight: %+v kg (%+v)\n", float64(weight.Points[0].Weight.Grams)/1000.0, weight.Points[0].Weight.Time.Physical)

	sleepData := client.Get[google_responses.SleepResponse](google.List("sleep"))

	fmt.Printf("Last Sleep: %+v\n", sleepData.Points[0].Body.Interval)

	tcx := client.GetTcx("6667419473379314790")

	fmt.Printf("TCX: %+v\n", tcx.Activities.Activity[0].Laps[0].Tracks[0].Trackpoints[0])
}
