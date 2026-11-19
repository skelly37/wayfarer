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

CREATE TABLE proxy_response_cache (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Friendly name, e.g. Sleep-2026-10-28
    cache_key TEXT NOT NULL,
    -- For future use – to mark breaking proxy changes. raw_content is still usable, but proxy_response_cache is not
    version INT NOT NULL,
    content TEXT NOT NULL,

    UNIQUE (user_id, cache_key)
);

-- Links each cached proxy response to all google_cache entries it was built from
-- Deleting any underlying google_cache row cascades here and invalidates the proxy response
CREATE TABLE proxy_response_cache_deps (
    proxy_cache_id BIGINT NOT NULL REFERENCES proxy_response_cache(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL,
    google_url TEXT NOT NULL,

    PRIMARY KEY (proxy_cache_id, user_id, google_url),
    FOREIGN KEY (user_id, google_url) REFERENCES google_cache(user_id, url) ON DELETE CASCADE
);

CREATE INDEX idx_proxy_response_cache_deps_google ON proxy_response_cache_deps (user_id, google_url);

CREATE OR REPLACE FUNCTION invalidate_proxy_response_cache()
RETURNS TRIGGER AS $$
BEGIN
    DELETE FROM proxy_response_cache
    WHERE id IN (SELECT DISTINCT proxy_cache_id FROM deleted_deps);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_invalidate_proxy_response_cache
AFTER DELETE ON proxy_response_cache_deps
REFERENCING OLD TABLE AS deleted_deps
FOR EACH STATEMENT
EXECUTE FUNCTION invalidate_proxy_response_cache();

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
