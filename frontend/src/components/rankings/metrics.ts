import type { Prefs } from "../../utils/format";
import { fmtAvg, fmtDistanceMm, fmtDuration, fmtElevationM, fmtNumber } from "../../utils/format";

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
  format: (v: number, p: Prefs) => string;
}

const MI_KM = 1.609344;
const MOVING = ["hiking", "walking", "running", "treadmill", "cycling", "skiing", "rowing"];
const DIST_TYPES = [...MOVING, "swimming", "pool_swimming", "open_water", "elliptical"];

export const RANKING_METRICS: RankingMetric[] = [
  { key: "distance", labelKey: "rankings.metrics.distance", unit: "mm", types: DIST_TYPES, format: (v, p) => fmtDistanceMm(v, p) },
  { key: "steps", labelKey: "rankings.metrics.steps", unit: "count", types: ["hiking", "walking", "running", "treadmill", "elliptical"], format: (v, p) => fmtNumber(v, p) },
  { key: "total_duration", labelKey: "rankings.metrics.total_duration", unit: "s", format: (v) => fmtDuration(v) },
  { key: "active_duration", labelKey: "rankings.metrics.active_duration", unit: "s", format: (v) => fmtDuration(v) },
  {
    key: "pace", labelKey: "rankings.metrics.pace", unit: "s/km", lowerIsBetter: true, types: ["hiking", "walking", "running", "treadmill"],
    format: (v, p) => {
      const s = Math.round(p.units === "metric" ? v : v * MI_KM);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} /${p.units === "metric" ? "km" : "mi"}`;
    },
  },
  {
    key: "speed", labelKey: "rankings.metrics.speed", unit: "km/h", types: MOVING,
    format: (v, p) => (p.units === "metric" ? `${fmtAvg(v, p, 2)} km/h` : `${fmtAvg(v / MI_KM, p, 2)} mph`),
  },
  { key: "avg_hr", labelKey: "rankings.metrics.avg_hr", unit: "bpm", format: (v, p) => `${fmtAvg(v, p, 2)} bpm` },
  { key: "max_hr", labelKey: "rankings.metrics.max_hr", unit: "bpm", format: (v, p) => `${fmtNumber(v, p)} bpm` },
  { key: "min_hr", labelKey: "rankings.metrics.min_hr", unit: "bpm", lowerIsBetter: true, format: (v, p) => `${fmtNumber(v, p)} bpm` },
  { key: "elevation_gain", labelKey: "rankings.metrics.elevation_gain", unit: "mm", types: ["hiking", "walking", "running", "cycling", "skiing"], format: (v, p) => `+${fmtElevationM(v / 1000, p)}` },
  { key: "max_elevation", labelKey: "rankings.metrics.max_elevation", unit: "mm", types: ["hiking", "walking", "running", "cycling", "skiing"], format: (v, p) => fmtElevationM(v / 1000, p) },
  { key: "swim_lengths", labelKey: "rankings.metrics.swim_lengths", unit: "count", types: ["swimming", "pool_swimming"], format: (v, p) => fmtNumber(v, p) },
];

export const metricByKey = (k: string) => RANKING_METRICS.find((m) => m.key === k);
export const metricsForType = (type: string) => RANKING_METRICS.filter((m) => !type || !m.types || m.types.includes(type));

/** key is used in the URL; exerciseType is the Google value sent to GET /api/v1/rankings?type= ("" = all). */
export interface ActivityTypeDef { key: string; labelKey: string; exerciseType: string }
export const ACTIVITY_TYPES: ActivityTypeDef[] = [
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
