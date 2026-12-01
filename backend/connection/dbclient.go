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
	pass := mustEnv("POSTGRES_PASSWORD")

	sslMode := os.Getenv("POSTGRES_SSLMODE")
	if sslMode == "" {
		sslMode = "disable"
	}

	u := &url.URL{
		Scheme: "postgres",
		User:   url.UserPassword(user, pass),
		Host:   fmt.Sprintf("%s:%s", host, port),
		Path:   name,
	}
	q := u.Query()
	q.Set("sslmode", sslMode)
	u.RawQuery = q.Encode()

	return u.String()
}

func mustEnv(key string) string {
	v := os.Getenv(key)
	if v == "" {
		panic(fmt.Sprintf("missing required environment variable: %s", key))
	}
	return v
}

func (c *DBClient) exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return c.Pool.Exec(ctx, sql, args...)
}

func (c *DBClient) query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	return c.Pool.Query(ctx, sql, args...)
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

func (c *DBClient) Close() {
	if c != nil && c.Pool != nil {
		c.Pool.Close()
	}
}

func (c *DBClient) Read[T any](ctx context.Context, sql string, args ...any) ([]T, error) {
	rows, err := c.query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[T])
}

func (c *DBClient) Write(ctx context.Context, sql string, args ...any) (int64, error) {
	tag, err := c.exec(ctx, sql, args...)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
