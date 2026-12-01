import type { GoogleExerciseSummary, HeartRateZone, TrackPoint } from "../../api/types";
import { t } from "../../i18n";

export const ZONE_COLORS: Record<string, string> = {
  below: "#90a4ae",
  light: "#43a047",
  moderate: "#fdd835",
  vigorous: "#fb8c00",
  peak: "#e53935",
};

export interface Zone {
  key: string;
  label: string;
  min: number;
  max: number | null;
  color: string;
}

/** zones[0] is always "below" (0..firstMin) when any zone is defined */
export function buildZones(raw: HeartRateZone[] | undefined): Zone[] {
  const zs = (raw ?? [])
    .map((z) => ({ type: (z.heartRateZoneType || "").toLowerCase(), min: Number(z.minBeatsPerMinute), max: Number(z.maxBeatsPerMinute) }))
    .filter((z) => isFinite(z.min))
    .sort((a, b) => a.min - b.min);
  if (zs.length === 0) return [];
  const out: Zone[] = [{ key: "below", label: t("activity.heart_rate.zones.below"), min: 0, max: zs[0].min, color: ZONE_COLORS.below }];
  zs.forEach((z, i) => {
    const label = t(`activity.heart_rate.zones.${z.type}`);
    out.push({
      key: z.type || `z${i}`,
      label: label.startsWith("activity.") ? z.type : label,
      min: z.min,
      max: i + 1 < zs.length ? zs[i + 1].min : isFinite(z.max) ? z.max : null,
      color: ZONE_COLORS[z.type] ?? "#9c27b0",
    });
  });
  return out;
}

export function zoneIndex(hr: number, zones: Zone[]): number {
  let idx = 0;
  zones.forEach((z, i) => {
    if (hr >= z.min) idx = i;
  });
  return idx;
}

export interface Pt extends TrackPoint {
  ms: number;
}
export const toPts = (pts: TrackPoint[]): Pt[] => pts.map((p) => ({ ...p, ms: new Date(p.time).getTime() }));

export function downsample<T>(arr: T[], max = 700): { item: T; i: number }[] {
  const step = Math.max(1, Math.ceil(arr.length / max));
  const out: { item: T; i: number }[] = [];
  for (let i = 0; i < arr.length; i += step) out.push({ item: arr[i], i });
  if (arr.length && out[out.length - 1].i !== arr.length - 1) out.push({ item: arr[arr.length - 1], i: arr.length - 1 });
  return out;
}

/** seconds per zone (dt between samples capped at 30s) */
export function timeInZones(pts: Pt[], zones: Zone[]): number[] {
  const res = zones.map(() => 0);
  if (zones.length === 0) return res;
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
  return { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), min: Math.min(...v), max: Math.max(...v) };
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

/** offset (ms) of tz at a given instant: local-wall-clock-as-UTC minus real UTC */
function tzOffsetMs(at: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(at));
  const g = (ty: string) => Number(parts.find((p) => p.type === ty)?.value);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(at / 1000) * 1000;
}
/** "YYYY-MM-DD" + "HH:MM" in tz -> ISO UTC */
export function zonedToUtcIso(day: string, time: string, tz: string): string {
  const guess = Date.parse(`${day}T${time}:00Z`);
  let r = guess - tzOffsetMs(guess, tz);
  r = guess - tzOffsetMs(r, tz);
  return new Date(r).toISOString();
}
export function timeOf(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
