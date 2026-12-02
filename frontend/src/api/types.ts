/**
 * API contract between frontend and the Go backend (see backend: responses, handlers).
 * All times are ISO-8601 UTC strings. Days are "YYYY-MM-DD" (the user's timezone).
 * Backend always sends arrays as [] (never null) but use `?? []` defensively.
 * Endpoints that are placeholders return well-formed but EMPTY data: UI must render
 * an empty state ("—") for them, never crash.
 */

// ---------- shared ----------
export interface Interval {
  startTime: string;
  startUtcOffset?: string;
  endTime: string;
  endUtcOffset?: string;
}

// ---------- GET /api/v1/dailySummary/{date}  (REAL) ----------
export interface SleepStage extends Interval {
  type: "AWAKE" | "LIGHT" | "DEEP" | "REM" | string;
}
export interface HeartRateReading {
  start: string;
  end: string;
  average: number;
  min: number;
  max: number;
}
export interface HeartRateZone {
  minBeatsPerMinute: string;
  maxBeatsPerMinute: string;
  heartRateZoneType: string; // LIGHT | MODERATE | VIGOROUS | PEAK
}
export interface DailyStatsTimePoint {
  startTime: string;
  endTime: string;
  stepsSoFar: number;
  distanceSoFar: number; // millimeters
}
/** Exercise as returned inside DailySummary.exercises (REAL). `id` is the Google data point id. */
export interface GoogleExerciseSummary {
  id: string;
  source: string; // device display name or recording method, "" if unknown
  interval: Interval;
  exerciseType: string;
  displayName: string;
  exerciseEvents: { eventTime: string; eventUtcOffset: string; exerciseEventType: string }[] | null;
  metricsSummary: {
    distanceMillimeters: number | null;
    steps: string | null;
    elevationGainMillimeters: number | null;
    totalSwimLengths: number | null;
  };
  exerciseMetadata: { hasGps: boolean | null; poolLengthMillimeters: string | null };
}
export interface DailySummary {
  date: { year: number; month: number; day: number };
  sleep: { interval: Interval; mainSleep: boolean; stages: SleepStage[] };
  heartRate: { readings: HeartRateReading[]; zones: HeartRateZone[]; min: number; max: number };
  dailyVitals: {
    breathsPerMinute: number;
    heartRateVariability: number;
    avgSaturation: number;
    minSaturation: number;
    maxSaturation: number;
    restingHeartRate: number;
  };
  dailyStats: { timePoints: DailyStatsTimePoint[] };
  exercises: GoogleExerciseSummary[];
}

// ---------- settings (REAL) ----------
// GET /api/v1/settings  -> { items: SettingRow[] }   (all rows incl. history, newest first)
// PUT /api/v1/settings/{key}  body { value: string, validFrom?: "YYYY-MM-DD" } -> 204
//   Closes the active row (expires_at = validFrom) and inserts a new one.
//   Keys starting with "dashboard_layout_" are overwritten in place (no history).
export interface SettingRow {
  key: string;
  value: string;
  validFrom: string;
  expiresAt: string | null;
}
/**
 * Known keys / value formats (all values are strings):
 *  user_timezone: IANA ("Europe/Warsaw")      default: browser tz
 *  user_locale: "en"                           default "en"
 *  unit_system: "metric" | "imperial"          default "metric"
 *  time_format: "24h" | "12h"                  default "24h"
 *  goal_steps: steps (number)                  default 10000
 *  goal_distance: meters (number)              default 8000
 *  goal_sleep: minutes (number)                default 480
 *  goal_weight: JSON {"min":number,"max":number} kg (legacy number supported), no default (absent => no goal)
 *  dashboard_layout_home / dashboard_layout_summaries: JSON of LayoutItem[]
 */
export type TileSize = "1x1" | "2x1" | "2x2" | "4x1";
export interface LayoutItem {
  /** unique instance id */
  uid: string;
  /** tile definition id from the registry: steps | distance | heart_rate | sleep | vitals_hub | vital_single | activities | weight */
  tile: string;
  size: TileSize;
  /** tile specific config, e.g. { vital: "hrv" | "spo2" | "br" } for vital_single */
  config?: Record<string, string>;
}

// ---------- GET /api/v1/profile  (REAL) ----------
export interface Profile {
  name: string;
  photoUrl: string | null;
}

// ---------- GET /api/v1/weight?from=YYYY-MM-DD&to=YYYY-MM-DD  (REAL, inclusive) ----------
export interface WeightPoint {
  time: string; // ISO UTC
  kg: number;
}
export interface WeightResponse {
  points: WeightPoint[]; // ascending by time
}

// ---------- GET /api/v1/summaries?from&to  (PLACEHOLDER: returns { days: [] }) ----------
/** One entry per day of the range that has data, ascending. */
export interface DayAggregate {
  date: string; // YYYY-MM-DD
  steps: number | null;
  distanceMm: number | null;
  /** distance recorded inside activities, mm (rest is background movement) */
  activityDistanceMm: number | null;
  sleep: {
    startTime: string;
    endTime: string;
    inBedSec: number;
    deepSec: number;
    remSec: number;
    lightSec: number;
    awakeSec: number;
  } | null;
  heartRate: {
    avg: number | null;
    min: number | null;
    max: number | null;
    resting: number | null;
    /** seconds in zone: LIGHT | MODERATE | VIGOROUS | PEAK */
    zoneSec: Record<string, number>;
  } | null;
  vitals: {
    hrv: number | null;
    spo2Avg: number | null;
    spo2Min: number | null;
    spo2Max: number | null;
    breathsPerMinute: number | null;
  } | null;
}
export interface SummariesResponse {
  days: DayAggregate[];
}

// ---------- activities ----------
export type ActivityKind = "gps" | "training" | "activity";
export interface ActivityListItem {
  /** route id for /activities/:id. Google exercise: its data point id. Standalone training: "t-<trainingId>" */
  id: string;
  kind: ActivityKind;
  name: string;
  startTime: string; // ISO UTC
  /** Google activity duration in seconds; null for standalone manual trainings */
  durationSec: number | null;
  trainingId: number | null;
  googleId: string | null;
}
// GET /api/v1/activities?from&to  (PLACEHOLDER-ish: Google exercises + trainings, may be empty) -> { items }
export interface ActivitiesResponse {
  items: ActivityListItem[];
}

export interface SetValue {
  series: number;
  reps: number | null;
  seconds: number | null;
  weight: number | null; // kg
}
export interface TrainingExercise {
  id: number;
  seqOrder: number;
  supersetGroup: number | null;
  exerciseNameId: number;
  exerciseName: string;
  previousExerciseId: number | null;
  suggestedBefore: SetValue | null;
  actual: SetValue;
  suggestedAfter: SetValue;
  notes: string | null;
}
export interface Training {
  id: number;
  trainingTypeId: number;
  typeName: string;
  startedAt: string;
  googleActivityId: string | null;
  notes: string | null;
  exercises: TrainingExercise[];
}
export interface TrainingInput {
  trainingTypeId: number;
  startedAt: string;
  googleActivityId: string | null;
  notes: string | null;
  exercises: Omit<TrainingExercise, "id" | "exerciseName" | "suggestedBefore">[];
}
export interface TrackPoint {
  time: string;
  latitude: number;
  longitude: number;
  altitude: number;
  hr: number;
}
/**
 * GET /api/v1/activities/{id}   (REAL for Google ids and "t-<id>")
 *   -> ActivityDetail (includes `track` for GPS exercises, or 1-min `heartRate` for non-GPS exercises). 404 when nothing found.
 * GET /api/v1/activities/{id}/tcx -> raw XML forwarded from Google TCX (?download=true adds attachment disposition)
 * GET /api/v1/activities/{id}/track -> { points: TrackPoint[] } (?download=true adds indented attachment disposition)
 * Query ?refresh=true bypasses cache.
 */
export interface ActivityDetail {
  id: string;
  name: string;
  startTime: string;
  endTime: string | null;
  source: string; // device name | "Manual entry"
  google: GoogleExerciseSummary | null;
  training: Training | null;
  track: TrackPoint[];
  heartRate: {
    readings: HeartRateReading[];
    zones: HeartRateZone[];
    min: number;
    max: number;
  };
}

// ---------- trainings ----------
export interface TrainingListItem {
  id: number;
  typeId: number;
  typeName: string;
  startedAt: string;
  exerciseCount: number;
  notesSnippet: string | null;
  googleActivityId: string | null;
  /** route id for /activities/:id  (google id when linked, else "t-<id>") */
  activityId: string;
}
// GET /api/v1/gymTrainings?type=ID&exercise=ID&from=YYYY-MM-DD&to=YYYY-MM-DD -> { items }   (REAL)
// POST /api/v1/gymTrainings  body TrainingInput -> Training (201)                         (REAL)
// PUT /api/v1/gymTrainings/{id} body TrainingInput -> Training                            (REAL)
// DELETE /api/v1/gymTrainings/{id} -> 204                                                 (REAL)
export interface TrainingsResponse {
  items: TrainingListItem[];
}
export interface ProgressionPoint {
  trainingId: number;
  activityId: string;
  startedAt: string;
  typeName: string;
  suggestedBefore: SetValue | null;
  actual: SetValue;
  suggestedAfter: SetValue;
}
// GET /api/v1/gymTrainings/progression?exercise=ID&from&to -> { points } ascending         (REAL)
export interface ProgressionResponse {
  points: ProgressionPoint[];
}
export interface TrainingSuggestionsResponse {
  template: { exerciseNameId: number; supersetGroup: number | null }[];
  byExercise: Record<string, { previousExerciseId: number; suggested: SetValue }>;
}

// ---------- gym dictionaries (REAL) ----------
export interface TrainingType {
  id: number;
  name: string;
}
export interface ExerciseName {
  id: number;
  name: string;
  trainingTypeIds: number[];
}
export interface PresetComponent {
  id: number;
  exerciseNameId: number;
  exerciseName: string;
  seqOrder: number;
  supersetGroup: number | null;
}
export interface TrainingPreset {
  id: number;
  name: string;
  trainingTypeId: number;
  typeName: string;
  components: PresetComponent[];
}
// GET /api/v1/gymDictionaries/types -> { items }; POST {name} -> TrainingType; PUT /{id} {name}; DELETE /{id} (409 if used)
// GET /api/v1/gymDictionaries/exercises -> { items }; POST {name, trainingTypeIds?}; PUT /{id} same; DELETE /{id} (409 if used)
// GET /api/v1/gymDictionaries/presets -> { items }; POST {name, trainingTypeId, components}; PUT /{id} same; DELETE /{id}

// ---------- GET /api/v1/rankings?from&to&type=<exerciseType|"">  (PLACEHOLDER: { items: [] }) ----------
export interface RankingItem {
  activityId: string;
  name: string;
  startTime: string;
  exerciseType: string;
  /** metric key -> value in base units (see RANKING_METRICS in pages/rankings), null if not available */
  metrics: Record<string, number | null>;
}
export interface RankingsResponse {
  items: RankingItem[];
}
