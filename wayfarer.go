package main

import (
	"fmt"
	"os"
	"wayfarer/google"
	"wayfarer/payloads"

	_ "github.com/joho/godotenv/autoload"
)

func main() {
	token := os.Getenv("TOKEN")

	client := google.NewGoogleHealthClient(google.API, token)
	profileClient := google.NewGoogleHealthClient(google.ProfileURL, token)

	profile := profileClient.Get[payloads.ProfileResponse]("")

	fmt.Printf("Username: %+v\n", profile.Names[0].DisplayName)
	fmt.Printf("Birthday: %+v\n", profile.Birthdays[0].Date)

	weight := client.Get[payloads.WeightResponse](google.List("weight"))

	fmt.Printf("Weight: %+v kg (%+v)\n", float64(weight.Points[0].Weight.Grams)/1000.0, weight.Points[0].Weight.Time.Physical)

	sleepData := client.Get[payloads.SleepResponse](google.List("sleep"))

	fmt.Printf("Last Sleep: %+v\n", sleepData.Points[0].Body.Interval)
}
