package connection

import (
	"context"
	"fmt"
	"net/url"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func dsnFromEnv() string {
	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		return dsn
	}

	host := mustEnv("POSTGRES_HOST")
	port := mustEnv("POSTGRES_PORT")
	name := mustEnv("POSTGRES_DB")
	user := mustEnv("POSTGRES_USER")
	password := mustEnv("POSTGRES_PASSWORD")

	sslMode := os.Getenv("POSTGRES_SSLMODE")
	if sslMode == "" {
		sslMode = "disable"
	}

	connURL := &url.URL{
		Scheme: "postgres",
		User:   url.UserPassword(user, password),
		Host:   fmt.Sprintf("%s:%s", host, port),
		Path:   name,
	}
	query := connURL.Query()
	query.Set("sslmode", sslMode)
	connURL.RawQuery = query.Encode()

	return connURL.String()
}

func mustEnv(key string) string {
	value := os.Getenv(key)
	if value == "" {
		panic(fmt.Sprintf("missing required environment variable: %s", key))
	}
	return value
}

func (client *DBClient) exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return client.Pool.Exec(ctx, sql, args...)
}

func (client *DBClient) query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	return client.Pool.Query(ctx, sql, args...)
}

type DBClient struct {
	Pool *pgxpool.Pool
}

func NewDBClient(ctx context.Context) (*DBClient, error) {
	dsn := dsnFromEnv()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return nil, fmt.Errorf("create pgx pool: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping postgres: %w", err)
	}

	return &DBClient{Pool: pool}, nil
}

func (client *DBClient) Close() {
	if client != nil && client.Pool != nil {
		client.Pool.Close()
	}
}

func (client *DBClient) Read[T any](ctx context.Context, sql string, args ...any) ([]T, error) {
	rows, err := client.query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[T])
}

func (client *DBClient) Write(ctx context.Context, sql string, args ...any) (int64, error) {
	tag, err := client.exec(ctx, sql, args...)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
