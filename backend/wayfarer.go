package main

import (
	"context"
	"log"
	"net/http"
	"wayfarer/auth"
	"wayfarer/connection"
	"wayfarer/handlers"

	_ "github.com/joho/godotenv/autoload"
)

func main() {
	dbClient, err := connection.NewDBClient(context.Background())
	if err != nil {
		log.Fatalf("failed to connect to postgres: %v", err)
	}
	defer dbClient.Close()

	authSvc, err := auth.NewServiceFromEnv(dbClient)
	if err != nil {
		log.Fatalf("auth config: %v", err)
	}
	server := connection.NewServer(dbClient)

	log.Fatal(http.ListenAndServe(":11110", handlers.NewRouter(server, authSvc)))
}
