# Wayfarer — ERD (`db/schema.sql`)

This diagram covers all **12 tables** from [schema.sql](file:///home/skelly/wayfarer/db/schema.sql), including primary keys (`PK`), foreign keys (`FK`), unique constraints (`UK`), and `ON DELETE` rules.

```mermaid
erDiagram
    users ||--o| google_tokens : "1:0..1 (CASCADE)"
    users ||--o{ sessions : "1:N (CASCADE)"
    users ||--o{ settings : "1:N (CASCADE)"
    users ||--o{ google_cache : "1:N (CASCADE)"
    users ||--o{ training_types : "1:N (CASCADE)"
    users ||--o{ training_exercise_names : "1:N (CASCADE)"
    users ||--o{ training_presets : "1:N (CASCADE)"
    users ||--o{ trainings : "1:N (CASCADE)"

    training_types ||--o{ training_exercise_assignment : "1:N (CASCADE)"
    training_exercise_names ||--o{ training_exercise_assignment : "1:N (CASCADE)"

    training_types ||--o{ training_presets : "1:N (RESTRICT)"
    training_presets ||--o{ training_presets_component : "1:N (CASCADE)"
    training_exercise_names ||--o{ training_presets_component : "1:N (RESTRICT)"

    training_types ||--o{ trainings : "1:N (RESTRICT)"
    trainings ||--o{ training_exercises : "1:N (CASCADE)"
    training_exercise_names ||--o{ training_exercises : "1:N (RESTRICT)"
    training_exercises |o--o{ training_exercises : "prev_exercise (SET NULL)"

    users {
        bigint id PK
        text name "NOT NULL"
        text google_sub UK "nullable"
        text email "nullable"
    }

    google_tokens {
        bigint user_id PK,FK
        bytea access_token_enc "NOT NULL (AES-GCM)"
        bytea refresh_token_enc "nullable (AES-GCM)"
        timestamptz access_expires_at "NOT NULL"
        text scopes "NOT NULL DEFAULT ''"
        timestamptz updated_at "NOT NULL DEFAULT now()"
    }

    sessions {
        bytea token_hash PK "SHA-256 cookie"
        bigint user_id FK "NOT NULL"
        timestamptz expires_at "NOT NULL (indexed)"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }

    settings {
        bigint id PK
        bigint user_id FK "NOT NULL"
        text key "NOT NULL"
        text value "NOT NULL"
        timestamptz valid_from "NOT NULL DEFAULT now()"
        timestamptz expires_at "nullable (GiST no-overlap)"
    }

    google_cache {
        bigint user_id PK,FK
        text url PK
        text raw_content "NOT NULL"
        timestamptz expires_at "NOT NULL (indexed)"
        boolean is_refreshable "NOT NULL DEFAULT TRUE (immutable)"
    }

    training_types {
        bigint id PK
        bigint user_id FK,UK "NOT NULL"
        text name UK "NOT NULL, UNIQUE(user_id, name)"
    }

    training_exercise_names {
        bigint id PK
        bigint user_id FK,UK "NOT NULL"
        text name UK "NOT NULL, UNIQUE(user_id, name)"
    }

    training_exercise_assignment {
        bigint training_type_id PK,FK
        bigint exercise_name_id PK,FK
    }

    training_presets {
        bigint id PK
        bigint user_id FK,UK "NOT NULL"
        text name UK "NOT NULL, UNIQUE(user_id, name)"
        bigint training_type_id FK "NOT NULL"
    }

    training_presets_component {
        bigint id PK
        bigint training_preset_id FK,UK "NOT NULL"
        bigint exercise_name_id FK "NOT NULL"
        int seq_order UK "NOT NULL DEFAULT 1 (> 0), UNIQUE(training_preset_id, seq_order)"
        int superset_group "nullable (> 0)"
    }

    trainings {
        bigint id PK
        bigint user_id FK,UK "NOT NULL"
        bigint training_type_id FK "NOT NULL"
        timestamptz started_at "NOT NULL (indexed)"
        text google_activity_id UK "nullable, UNIQUE(user_id, google_activity_id)"
        text notes "nullable"
    }

    training_exercises {
        bigint id PK
        bigint training_id FK,UK "NOT NULL"
        bigint exercise_name_id FK "NOT NULL (indexed)"
        bigint previous_training_exercise_id FK "nullable (<> id, partial index)"
        int seq_order UK "NOT NULL (> 0), UNIQUE(training_id, seq_order)"
        int superset_group "nullable (> 0)"
        int series "NOT NULL DEFAULT 1 (> 0)"
        int reps "nullable (> 0)"
        int seconds "nullable (> 0)"
        numeric weight "nullable NUMERIC(6,2) (> 0)"
        int suggested_after_series "NOT NULL DEFAULT 1 (> 0)"
        int suggested_after_reps "nullable (> 0)"
        int suggested_after_seconds "nullable (> 0)"
        numeric suggested_after_weight "nullable NUMERIC(6,2) (> 0)"
        text notes "nullable"
    }
```

## Additional Integrity Rules, Indexes, and Database Automation

| Table | Mechanism | Behavior |
| :--- | :--- | :--- |
| **`sessions`** | `idx_sessions_expires_at` | Indexes `expires_at` for efficient cleanup and lookup of expired sessions. |
| **`settings`** | `EXCLUDE USING gist` (`btree_gist`) + `CHECK` | Prevents overlapping `[valid_from, expires_at)` ranges per `(user_id, key)` and enforces `expires_at > valid_from`. |
| **`google_cache`** | `idx_google_cache_expires_at` + `trg_delete_expired_google_cache` | Indexes `expires_at`; statement-level `BEFORE INSERT` trigger purges expired entries (`expires_at <= now()`). |
| **`google_cache`** | `trg_google_cache_immutable_is_refreshable` | Row-level `BEFORE UPDATE` trigger prevents changing `is_refreshable` after record creation. |
| **`trainings`** | `UNIQUE (user_id, google_activity_id)` + `idx_trainings_user_started` | Enforces a `1:0..1` relationship with a Google activity and indexes lookups by `(user_id, started_at DESC)`. |
| **`training_exercises`** | Positive values (`> 0` or `NULL`) + `CHECK` constraints | Disallows `0` in all numeric fields (optional fields use `NULL`, required fields are at least `1`); enforces `reps IS NOT NULL OR seconds IS NOT NULL` and `suggested_after_reps IS NOT NULL OR suggested_after_seconds IS NOT NULL`. |
| **`training_exercises`** | `idx_training_exercises_exercise_name` + `idx_training_exercises_prev` | Indexes for progression charts, exercise lookups, fetching the latest suggestion, and `ON DELETE RESTRICT / SET NULL`. |
