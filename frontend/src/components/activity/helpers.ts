import type { GoogleExerciseSummary, HeartRateZone, TrackPoint } from "../../api/types";
import { HR_ZONE_COLOR, hrZoneForBpm, parseHrZones } from "../../utils/heartRate";
import type { HrZone } from "../../utils/heartRate";

export const ZONE_COLORS: Record<string, string> = HR_ZONE_COLOR;

export type Zone = HrZone;

/** Parse HR zones via shared parser (0–30 merged into LIGHT). */
export function buildZones(raw: HeartRateZone[] | undefined): Zone[] {
  return parseHrZones(raw);
}

export function zoneIndex(hr: number, zones: Zone[]): number {
  const z = hrZoneForBpm(hr, zones);
  if (!z) return 0;
  const idx = zones.indexOf(z);
  return idx >= 0 ? idx : 0;
}

export function isStrengthTraining(ex: GoogleExerciseSummary): boolean {
  const ty = (ex.exerciseType || "").trim().toUpperCase();
  const dn = (ex.displayName || "").trim().toLowerCase();
  return ty === "STRENGTH_TRAINING" || dn === "strength training";
}

export interface Pt extends TrackPoint {
  ms: number;
  durSec?: number;
  minHr?: number;
  maxHr?: number;
}
export const toPts = (pts: TrackPoint[]): Pt[] => pts.map((p) => ({ ...p, ms: new Date(p.time).getTime() }));

export function downsample<T>(arr: T[], max = 700): { item: T; i: number }[] {
  const step = Math.max(1, Math.ceil(arr.length / max));
  const out: { item: T; i: number }[] = [];
  for (let i = 0; i < arr.length; i += step) out.push({ item: arr[i], i });
  if (arr.length && out[out.length - 1].i !== arr.length - 1) out.push({ item: arr[arr.length - 1], i: arr.length - 1 });
  return out;
}

/** seconds per zone (uses explicit bucket duration when available, else dt between TCX samples capped at 30s) */
export function timeInZones(pts: Pt[], zones: Zone[]): number[] {
  const res = zones.map(() => 0);
  if (zones.length === 0 || pts.length === 0) return res;
  if (pts.some((p) => p.durSec != null)) {
    for (const p of pts) {
      if (!(p.hr > 0)) continue;
      res[zoneIndex(p.hr, zones)] += p.durSec ?? 60;
    }
    return res;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    if (!(pts[i].hr > 0)) continue;
    const dt = Math.min(30, Math.max(0, (pts[i + 1].ms - pts[i].ms) / 1000));
    res[zoneIndex(pts[i].hr, zones)] += dt;
  }
  return res;
}

export function hrStats(pts: Pt[]) {
  const v = pts.map((p) => p.hr).filter((h) => h > 0);
  if (!v.length) return null;
  return { avg: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) };
}

export function elevStats(pts: Pt[], googleGainMm: number | null | undefined) {
  const v = pts.map((p) => p.altitude);
  if (!v.length || v.every((a) => !a)) return null;
  let gain = 0;
  let ref = v[0];
  for (const a of v) {
    if (a - ref >= 3) {
      gain += a - ref;
      ref = a;
    } else if (a < ref) ref = a;
  }
  if (googleGainMm != null && googleGainMm > 0) gain = googleGainMm / 1000;
  let maxIdx = v.indexOf(Math.max(...v));
  let bestAlt = -Infinity;
  let gpsMaxIdx = -1;
  pts.forEach((p, i) => {
    if ((p.latitude !== 0 || p.longitude !== 0) && p.altitude > bestAlt) {
      bestAlt = p.altitude;
      gpsMaxIdx = i;
    }
  });
  if (gpsMaxIdx >= 0) maxIdx = gpsMaxIdx;
  return { start: v[0], min: Math.min(...v), max: v[maxIdx], maxIdx, gain };
}

export function activeSeconds(g: GoogleExerciseSummary): { total: number; active: number } {
  const start = new Date(g.interval.startTime).getTime();
  const end = new Date(g.interval.endTime).getTime();
  const total = Math.max(0, (end - start) / 1000);
  let paused = 0;
  let pauseAt: number | null = null;
  const evs = [...(g.exerciseEvents ?? [])].sort((a, b) => a.eventTime.localeCompare(b.eventTime));
  for (const e of evs) {
    const ty = (e.exerciseEventType || "").toUpperCase();
    const ms = new Date(e.eventTime).getTime();
    if (ty.includes("PAUSE") && pauseAt == null) pauseAt = ms;
    else if (ty.includes("RESUME") && pauseAt != null) {
      paused += (ms - pauseAt) / 1000;
      pauseAt = null;
    }
  }
  if (pauseAt != null) paused += (end - pauseAt) / 1000;
  return { total, active: Math.max(0, total - paused) };
}

export function fmtHms(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return "—";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${h > 0 ? h + "h " : ""}${h > 0 ? String(m).padStart(2, "0") : m}m ${String(ss).padStart(2, "0")}s`;
}
export function fmtMinSec(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export { zonedToUtcIso } from "../../utils/format";
export function timeOf(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
