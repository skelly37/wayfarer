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

/** millimeters -> "8.74 km" / "5.43 mi" */
export function fmtDistanceMm(mm: number | null | undefined, p: Prefs, digits = 2): string {
  if (mm == null) return "—";
  return p.units === "metric" ? `${fmtNumber(mm / 1e6, p, digits)} km` : `${fmtNumber(mm / 1609344, p, digits)} mi`;
}
/** meters (elevation) */
export function fmtElevationM(m: number | null | undefined, p: Prefs): string {
  if (m == null) return "—";
  return p.units === "metric" ? `${fmtNumber(m, p, 0)} m` : `${fmtNumber(m * 3.28084, p, 0)} ft`;
}
export function fmtWeightKg(kg: number | null | undefined, p: Prefs, digits = 1): string {
  if (kg == null) return "—";
  return p.units === "metric" ? `${fmtNumber(kg, p, digits)} kg` : `${fmtNumber(kg * 2.20462, p, digits)} lb`;
}
