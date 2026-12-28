import type { GoogleExerciseSummary, TrackPoint } from "../../api/types";
import { hrZoneForBpm } from "../../utils/heartRate";
import type { HrZone } from "../../utils/heartRate";

export function zoneIndex(bpm: number, zones: HrZone[]): number {
  const zone = hrZoneForBpm(bpm, zones);
  if (!zone) return 0;
  const index = zones.indexOf(zone);
  return index >= 0 ? index : 0;
}

export function isStrengthTraining(exercise: GoogleExerciseSummary): boolean {
  const exerciseType = (exercise.exerciseType || "").trim().toUpperCase();
  const displayName = (exercise.displayName || "").trim().toLowerCase();
  return exerciseType === "STRENGTH_TRAINING" || exerciseType === "WEIGHTLIFTING" || displayName === "strength training";
}

export interface TimedTrackPoint extends TrackPoint {
  ms: number;
  durationSec?: number;
  minHr?: number;
  maxHr?: number;
}

export const toTimedTrackPoints = (points: TrackPoint[]): TimedTrackPoint[] =>
  points.map((point) => ({ ...point, ms: new Date(point.time).getTime() }));

export function downsample<T>(items: T[], max = 700): { item: T; i: number }[] {
  const step = Math.max(1, Math.ceil(items.length / max));
  const result: { item: T; i: number }[] = [];
  for (let index = 0; index < items.length; index += step) result.push({ item: items[index], i: index });
  if (items.length && result[result.length - 1].i !== items.length - 1) {
    result.push({ item: items[items.length - 1], i: items.length - 1 });
  }
  return result;
}

/** seconds per zone (uses explicit bucket duration when available, else delta between TCX samples capped at 30s) */
export function timeInZones(points: TimedTrackPoint[], zones: HrZone[]): number[] {
  const totals = zones.map(() => 0);
  if (zones.length === 0 || points.length === 0) return totals;
  if (points.some((point) => point.durationSec != null)) {
    for (const point of points) {
      if (!(point.heartRate > 0)) continue;
      totals[zoneIndex(point.heartRate, zones)] += point.durationSec ?? 60;
    }
    return totals;
  }
  for (let index = 0; index < points.length - 1; index++) {
    if (!(points[index].heartRate > 0)) continue;
    const deltaSec = Math.min(30, Math.max(0, (points[index + 1].ms - points[index].ms) / 1000));
    totals[zoneIndex(points[index].heartRate, zones)] += deltaSec;
  }
  return totals;
}

export function heartRateStats(points: TimedTrackPoint[]) {
  const values = points.map((point) => point.heartRate).filter((bpm) => bpm > 0);
  if (!values.length) return null;
  return {
    avg: values.reduce((total, value) => total + value, 0) / values.length,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

export function elevationStats(points: TimedTrackPoint[], googleGainMm: number | null | undefined) {
  const altitudes = points.map((point) => point.altitude);
  if (!altitudes.length || altitudes.every((altitude) => !altitude)) return null;
  let gain = 0;
  let reference = altitudes[0];
  for (const altitude of altitudes) {
    if (altitude - reference >= 3) {
      gain += altitude - reference;
      reference = altitude;
    } else if (altitude < reference) reference = altitude;
  }
  if (googleGainMm != null && googleGainMm > 0) gain = googleGainMm / 1000;
  let maxIdx = altitudes.indexOf(Math.max(...altitudes));
  let bestAltitude = -Infinity;
  let gpsMaxIdx = -1;
  points.forEach((point, index) => {
    if ((point.latitude !== 0 || point.longitude !== 0) && point.altitude > bestAltitude) {
      bestAltitude = point.altitude;
      gpsMaxIdx = index;
    }
  });
  if (gpsMaxIdx >= 0) maxIdx = gpsMaxIdx;
  return { start: altitudes[0], min: Math.min(...altitudes), max: altitudes[maxIdx], maxIdx, gain };
}

export function activeSeconds(exercise: GoogleExerciseSummary): { total: number; active: number } {
  const start = new Date(exercise.interval.startTime).getTime();
  const end = new Date(exercise.interval.endTime).getTime();
  const total = Math.max(0, (end - start) / 1000);
  let paused = 0;
  let pauseAt: number | null = null;
  const events = [...(exercise.exerciseEvents ?? [])].sort((a, b) => a.eventTime.localeCompare(b.eventTime));
  for (const event of events) {
    const eventType = (event.exerciseEventType || "").toUpperCase();
    const timestampMs = new Date(event.eventTime).getTime();
    if (eventType.includes("PAUSE") && pauseAt == null) pauseAt = timestampMs;
    else if (eventType.includes("RESUME") && pauseAt != null) {
      paused += (timestampMs - pauseAt) / 1000;
      pauseAt = null;
    }
  }
  if (pauseAt != null) paused += (end - pauseAt) / 1000;
  return { total, active: Math.max(0, total - paused) };
}

export function formatHoursMinutesSeconds(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds)) return "—";
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${hours > 0 ? hours + "h " : ""}${hours > 0 ? String(minutes).padStart(2, "0") : minutes}m ${String(remainingSeconds).padStart(2, "0")}s`;
}

export function formatMinutesSeconds(seconds: number): string {
  const totalSeconds = Math.round(seconds);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

export function timeOf(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}
