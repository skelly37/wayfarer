CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    google_sub TEXT UNIQUE,
    email TEXT
);

-- Google OAuth tokens, AES-GCM encrypted by the backend (TOKEN_ENC_KEY).
-- refresh_token_enc is nullable only because Google may omit it; it is kept once stored.
CREATE TABLE google_tokens (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    access_token_enc BYTEA NOT NULL,
    refresh_token_enc BYTEA,
    access_expires_at TIMESTAMPTZ NOT NULL,
    scopes TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Browser sessions; only a SHA-256 of the cookie value is stored.
CREATE TABLE sessions (
    token_hash BYTEA PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE settings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Settings do not have an expiration date, it's the time when they have been changed
    -- Needed to handle e.g. changed goals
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
    -- Query to the proxy. 
    url TEXT NOT NULL,
    -- Parsed Google response, in the format of our DTOs (pagination handled and merged into one record)
    raw_content TEXT NOT NULL,
    -- 5 minutes for ongoing data (today's HR, distance, etc.)
    -- 3 months for historic data (sleep, activity TCX, previous day summaries, etc.)
    expires_at TIMESTAMPTZ NOT NULL,
    -- Proxy should update expires_at, upon read, based on this thing
    is_refreshable BOOLEAN NOT NULL DEFAULT TRUE,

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

CREATE OR REPLACE FUNCTION prevent_google_cache_is_refreshable_change()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_refreshable IS DISTINCT FROM OLD.is_refreshable THEN
        RAISE EXCEPTION 'google_cache.is_refreshable cannot be modified after creation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_google_cache_immutable_is_refreshable
BEFORE UPDATE ON google_cache
FOR EACH ROW
EXECUTE FUNCTION prevent_google_cache_is_refreshable_change();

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

    UNIQUE (user_id, name)
);

CREATE TABLE training_exercise_assignment (
    training_type_id BIGINT NOT NULL REFERENCES training_types(id) ON DELETE CASCADE,
    exercise_name_id BIGINT NOT NULL REFERENCES training_exercise_names(id) ON DELETE CASCADE,

    PRIMARY KEY (training_type_id, exercise_name_id)
);

CREATE TABLE training_presets (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    training_type_id BIGINT NOT NULL REFERENCES training_types(id) ON DELETE RESTRICT,

    UNIQUE (user_id, name)
);

CREATE TABLE training_presets_component (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    training_preset_id BIGINT NOT NULL REFERENCES training_presets(id) ON DELETE CASCADE,
    exercise_name_id BIGINT NOT NULL REFERENCES training_exercise_names(id) ON DELETE RESTRICT,
    seq_order INT NOT NULL DEFAULT 1 CHECK (seq_order > 0),
    superset_group INT CHECK (superset_group IS NULL OR superset_group > 0),

    UNIQUE (training_preset_id, seq_order)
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
    previous_training_exercise_id BIGINT REFERENCES training_exercises(id) ON DELETE SET NULL,
    seq_order INT NOT NULL CHECK (seq_order > 0),
    superset_group INT CHECK (superset_group IS NULL OR superset_group > 0),
    series INT NOT NULL DEFAULT 1 CHECK (series > 0),
    reps INT CHECK (reps IS NULL OR reps > 0),
    seconds INT CHECK (seconds IS NULL OR seconds > 0),
    weight NUMERIC(6, 2) CHECK (weight IS NULL OR weight > 0),
    -- Suggestion set after this training, for the next time
    suggested_after_series INT NOT NULL DEFAULT 1 CHECK (suggested_after_series > 0),
    suggested_after_reps INT CHECK (suggested_after_reps IS NULL OR suggested_after_reps > 0),
    suggested_after_seconds INT CHECK (suggested_after_seconds IS NULL OR suggested_after_seconds > 0),
    suggested_after_weight NUMERIC(6, 2) CHECK (suggested_after_weight IS NULL OR suggested_after_weight > 0),
    notes TEXT,

    CHECK (reps IS NOT NULL OR seconds IS NOT NULL),
    CHECK (suggested_after_reps IS NOT NULL OR suggested_after_seconds IS NOT NULL),
    CHECK (previous_training_exercise_id IS NULL OR previous_training_exercise_id <> id),
    UNIQUE (training_id, seq_order)
);

CREATE INDEX idx_training_exercises_exercise_name ON training_exercises (exercise_name_id);
CREATE INDEX idx_training_exercises_prev ON training_exercises (previous_training_exercise_id) WHERE previous_training_exercise_id IS NOT NULL;
