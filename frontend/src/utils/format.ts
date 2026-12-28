/** Formatting helpers. All take the user's preferences (see settings/SettingsContext). */
export interface Prefs {
  timezone: string;
  locale: string;
  units: "metric" | "imperial";
  hour12: boolean;
}

export const todayIso = (tz: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** "YYYY-MM-DD" + n days (pure calendar arithmetic, no tz issues) */
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diffDays = (a: string, b: string): number =>
  Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);

/** day (YYYY-MM-DD) in user's tz of an ISO instant */
export const dayOf = (iso: string, tz: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export const fmtTime = (iso: string, p: Prefs): string =>
  new Intl.DateTimeFormat(p.locale, { timeZone: p.timezone, hour: "2-digit", minute: "2-digit", hour12: p.hour12 }).format(new Date(iso));

export const fmtTimeSec = (iso: string, p: Prefs): string =>
  new Intl.DateTimeFormat(p.locale, { timeZone: p.timezone, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: p.hour12 }).format(new Date(iso));

export const fmtDate = (isoOrDay: string, p: Prefs, opts?: Intl.DateTimeFormatOptions): string => {
  const d = isoOrDay.length === 10 ? new Date(isoOrDay + "T12:00:00Z") : new Date(isoOrDay);
  return new Intl.DateTimeFormat(p.locale, {
    timeZone: isoOrDay.length === 10 ? "UTC" : p.timezone,
    year: "numeric",
    month: "short",
    day: "numeric",
    ...opts,
  }).format(d);
};

export function fmtDuration(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return "—";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export const fmtNumber = (n: number | null | undefined, p: Prefs, digits = 0): string =>
  n == null || !isFinite(n) ? "—" : new Intl.NumberFormat(p.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);

/** Format an average with up to `maxDigits` decimal places (default 2), omitting trailing zeros. */
export const fmtAvg = (n: number | null | undefined, p: Prefs, maxDigits = 2): string =>
  n == null || !isFinite(n) ? "—" : new Intl.NumberFormat(p.locale, { minimumFractionDigits: 0, maximumFractionDigits: maxDigits }).format(n);

/** millimeters -> "8.74 km" / "5.43 mi" */
export function fmtDistanceMm(mm: number | null | undefined, p: Prefs, digits = 2): string {
  if (mm == null || !isFinite(mm)) return "—";
  return p.units === "metric" ? `${fmtNumber(mm / 1e6, p, digits)} km` : `${fmtNumber(mm / 1609344, p, digits)} mi`;
}
/** millimeters -> "8.74 km" / "5.43 mi" (up to 2 decimal places) */
export function fmtDistanceAvgMm(mm: number | null | undefined, p: Prefs): string {
  if (mm == null || !isFinite(mm)) return "—";
  return p.units === "metric" ? `${fmtAvg(mm / 1e6, p, 2)} km` : `${fmtAvg(mm / 1609344, p, 2)} mi`;
}
/** meters (elevation) */
export function fmtElevationM(m: number | null | undefined, p: Prefs): string {
  if (m == null || !isFinite(m)) return "—";
  return p.units === "metric" ? `${fmtNumber(m, p, 0)} m` : `${fmtNumber(m * 3.28084, p, 0)} ft`;
}
export function fmtWeightKg(kg: number | null | undefined, p: Prefs, digits = 1): string {
  if (kg == null || !isFinite(kg)) return "—";
  return p.units === "metric" ? `${fmtNumber(kg, p, digits)} kg` : `${fmtNumber(kg * 2.20462, p, digits)} lb`;
}
export function fmtWeightAvgKg(kg: number | null | undefined, p: Prefs): string {
  if (kg == null || !isFinite(kg)) return "—";
  return p.units === "metric" ? `${fmtAvg(kg, p, 2)} kg` : `${fmtAvg(kg * 2.20462, p, 2)} lb`;
}
export function fmtWeightRange(range: { min: number; max: number }, p: Prefs): string {
  if (range.min === range.max) return fmtWeightKg(range.min, p);
  const toUnit = (kg: number) => (p.units === "metric" ? kg : kg * 2.20462);
  const unit = p.units === "metric" ? "kg" : "lb";
  return `${fmtAvg(toUnit(range.min), p, 1)}–${fmtAvg(toUnit(range.max), p, 1)} ${unit}`;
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
