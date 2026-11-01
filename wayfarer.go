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

	profile, err := profileClient.Get[payloads.ProfileResponse]("")
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Username: %+v\n", profile.Names[0].DisplayName)
	fmt.Printf("Birthday: %+v\n", profile.Birthdays[0].Date)

	sleepData, err := client.Get[payloads.SleepResponse](google.List("sleep"))
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Last Sleep: %+v\n", sleepData.Points[0].Body.Interval)
}
