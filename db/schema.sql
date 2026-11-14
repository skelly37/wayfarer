CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL
);

CREATE TABLE settings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ,

    CONSTRAINT settings_valid_time_order CHECK (expires_at IS NULL OR expires_at > valid_from),
    CONSTRAINT settings_no_overlapping_time EXCLUDE USING gist (
        user_id WITH =,
        key WITH =,
        tstzrange(valid_from, expires_at, '[)') WITH &&
    )
);

CREATE TABLE google_cache (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    content TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    proxy_content TEXT,
    proxy_version INT,

    PRIMARY KEY (user_id, url)
);

CREATE INDEX idx_google_cache_expires_at ON google_cache (expires_at);

CREATE OR REPLACE FUNCTION delete_expired_google_cache()
RETURNS TRIGGER AS $$
BEGIN
    DELETE FROM google_cache WHERE expires_at <= now();
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_delete_expired_google_cache
BEFORE INSERT ON google_cache
FOR EACH STATEMENT
EXECUTE FUNCTION delete_expired_google_cache();

CREATE TABLE training_types (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,

    UNIQUE (user_id, name)
);

CREATE TABLE training_exercise_names (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    suggested_reps INT CHECK (suggested_reps IS NULL OR suggested_reps >= 0),
    suggested_weight NUMERIC(6, 2) CHECK (suggested_weight IS NULL OR suggested_weight >= 0),

    UNIQUE (user_id, name)
);

CREATE TABLE trainings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    training_type_id BIGINT NOT NULL REFERENCES training_types(id) ON DELETE RESTRICT,
    started_at TIMESTAMPTZ NOT NULL,
    google_activity_id TEXT,
    notes TEXT,

    UNIQUE (user_id, google_activity_id)
);

CREATE INDEX idx_trainings_user_started ON trainings (user_id, started_at DESC);

CREATE TABLE training_exercises (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    training_id BIGINT NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
    exercise_name_id BIGINT NOT NULL REFERENCES training_exercise_names(id) ON DELETE RESTRICT,
    seq_order INT NOT NULL,
    reps INT NOT NULL CHECK (reps >= 0),
    weight NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (weight >= 0),
    suggested_reps INT NOT NULL CHECK (suggested_reps >= 0),
    suggested_weight NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (suggested_weight >= 0),
    notes TEXT,

    UNIQUE (training_id, seq_order)
);
