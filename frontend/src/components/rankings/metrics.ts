import type { UserPreferences } from "../../utils/format";
import { formatAverage, formatDistanceMm, formatDuration, formatElevationMeters, formatNumber } from "../../utils/format";

/**
 * Base units of values in RankingItem.metrics (as sent by the backend):
 *  distance, elevation_gain, max_elevation: millimeters
 *  total_duration, active_duration: seconds
 *  pace: seconds per km        speed: km/h
 *  avg_hr, max_hr, min_hr: bpm  steps, swim_lengths: count
 */
export type MetricKey =
  | "distance" | "steps" | "total_duration" | "active_duration" | "pace" | "speed"
  | "avg_hr" | "max_hr" | "min_hr" | "elevation_gain" | "max_elevation" | "swim_lengths";

export interface RankingMetric {
  key: MetricKey;
  labelKey: string;
  /** base unit documentation */
  unit: "mm" | "s" | "s/km" | "km/h" | "bpm" | "count";
  /** true when smaller is better (default sort ascending) */
  lowerIsBetter?: boolean;
  /** activity type keys (see ACTIVITY_TYPES) that support it; undefined = all */
  types?: string[];
  format: (value: number, preferences: UserPreferences) => string;
}

const MILES_TO_KM = 1.609344;
const MOVING_TYPES = ["hiking", "walking", "running", "treadmill", "cycling", "skiing", "rowing"];
const DISTANCE_TYPES = [...MOVING_TYPES, "swimming", "pool_swimming", "open_water", "elliptical"];

export const RANKING_METRICS: RankingMetric[] = [
  { key: "distance", labelKey: "rankings.metrics.distance", unit: "mm", types: DISTANCE_TYPES, format: (value, preferences) => formatDistanceMm(value, preferences) },
  { key: "steps", labelKey: "rankings.metrics.steps", unit: "count", types: ["hiking", "walking", "running", "treadmill", "elliptical"], format: (value, preferences) => formatNumber(value, preferences) },
  { key: "total_duration", labelKey: "rankings.metrics.total_duration", unit: "s", format: (value) => formatDuration(value) },
  { key: "active_duration", labelKey: "rankings.metrics.active_duration", unit: "s", format: (value) => formatDuration(value) },
  {
    key: "pace",
    labelKey: "rankings.metrics.pace",
    unit: "s/km",
    lowerIsBetter: true,
    types: ["hiking", "walking", "running", "treadmill"],
    format: (value, preferences) => {
      const seconds = Math.round(preferences.units === "metric" ? value : value * MILES_TO_KM);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} /${preferences.units === "metric" ? "km" : "mi"}`;
    },
  },
  {
    key: "speed",
    labelKey: "rankings.metrics.speed",
    unit: "km/h",
    types: MOVING_TYPES,
    format: (value, preferences) =>
      preferences.units === "metric"
        ? `${formatAverage(value, preferences, 2)} km/h`
        : `${formatAverage(value / MILES_TO_KM, preferences, 2)} mph`,
  },
  { key: "avg_hr", labelKey: "rankings.metrics.avg_hr", unit: "bpm", format: (value, preferences) => `${formatAverage(value, preferences, 2)} bpm` },
  { key: "max_hr", labelKey: "rankings.metrics.max_hr", unit: "bpm", format: (value, preferences) => `${formatNumber(value, preferences)} bpm` },
  { key: "min_hr", labelKey: "rankings.metrics.min_hr", unit: "bpm", lowerIsBetter: true, format: (value, preferences) => `${formatNumber(value, preferences)} bpm` },
  { key: "elevation_gain", labelKey: "rankings.metrics.elevation_gain", unit: "mm", types: ["hiking", "walking", "running", "cycling", "skiing"], format: (value, preferences) => `+${formatElevationMeters(value / 1000, preferences)}` },
  { key: "max_elevation", labelKey: "rankings.metrics.max_elevation", unit: "mm", types: ["hiking", "walking", "running", "cycling", "skiing"], format: (value, preferences) => formatElevationMeters(value / 1000, preferences) },
  { key: "swim_lengths", labelKey: "rankings.metrics.swim_lengths", unit: "count", types: ["swimming", "pool_swimming"], format: (value, preferences) => formatNumber(value, preferences) },
];

export const metricByKey = (key: string) => RANKING_METRICS.find((metric) => metric.key === key);
export const metricsForType = (type: string) => RANKING_METRICS.filter((metric) => !type || !metric.types || metric.types.includes(type));

/** key is used in the URL; exerciseType is the Google value sent to GET /api/v1/rankings?type= ("" = all). */
export interface ActivityTypeDefinition {
  key: string;
  labelKey: string;
  exerciseType: string;
}

export const ACTIVITY_TYPES: ActivityTypeDefinition[] = [
  { key: "", labelKey: "rankings.filters.all_types", exerciseType: "" },
  { key: "hiking", labelKey: "rankings.types.hiking", exerciseType: "HIKING" },
  { key: "walking", labelKey: "rankings.types.walking", exerciseType: "WALKING" },
  { key: "running", labelKey: "rankings.types.running", exerciseType: "RUNNING" },
  { key: "treadmill", labelKey: "rankings.types.treadmill", exerciseType: "TREADMILL" },
  { key: "cycling", labelKey: "rankings.types.cycling", exerciseType: "BIKING" },
  { key: "swimming", labelKey: "rankings.types.swimming", exerciseType: "SWIMMING" },
  { key: "pool_swimming", labelKey: "rankings.types.pool_swimming", exerciseType: "SWIMMING_POOL" },
  { key: "open_water", labelKey: "rankings.types.open_water", exerciseType: "SWIMMING_OPEN_WATER" },
  { key: "elliptical", labelKey: "rankings.types.elliptical", exerciseType: "ELLIPTICAL" },
  { key: "rowing", labelKey: "rankings.types.rowing", exerciseType: "ROWING" },
  { key: "skiing", labelKey: "rankings.types.skiing", exerciseType: "SKIING" },
  { key: "weightlifting", labelKey: "rankings.types.weightlifting", exerciseType: "WEIGHTLIFTING" },
  { key: "yoga", labelKey: "rankings.types.yoga", exerciseType: "YOGA" },
];
