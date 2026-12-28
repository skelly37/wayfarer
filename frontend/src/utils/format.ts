/** Formatting helpers. All take the user's preferences (see settings/SettingsContext). */
export interface UserPreferences {
  timezone: string;
  locale: string;
  units: "metric" | "imperial";
  hour12: boolean;
}

export const todayIso = (timezone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** "YYYY-MM-DD" + days (pure calendar arithmetic, no timezone issues) */
export function addDays(iso: string, days: number): string {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const diffDays = (startIso: string, endIso: string): number =>
  Math.round((new Date(endIso + "T00:00:00Z").getTime() - new Date(startIso + "T00:00:00Z").getTime()) / 86400000);

/** day (YYYY-MM-DD) in user's timezone of an ISO instant */
export const dayOf = (iso: string, timezone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export const formatTime = (iso: string, preferences: UserPreferences): string =>
  new Intl.DateTimeFormat(preferences.locale, {
    timeZone: preferences.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: preferences.hour12,
  }).format(new Date(iso));

export const formatTimeWithSeconds = (iso: string, preferences: UserPreferences): string =>
  new Intl.DateTimeFormat(preferences.locale, {
    timeZone: preferences.timezone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: preferences.hour12,
  }).format(new Date(iso));

export const formatDate = (isoOrDay: string, preferences: UserPreferences, options?: Intl.DateTimeFormatOptions): string => {
  const date = isoOrDay.length === 10 ? new Date(isoOrDay + "T12:00:00Z") : new Date(isoOrDay);
  return new Intl.DateTimeFormat(preferences.locale, {
    timeZone: isoOrDay.length === 10 ? "UTC" : preferences.timezone,
    year: "numeric",
    month: "short",
    day: "numeric",
    ...options,
  }).format(date);
};

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds)) return "—";
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return hours > 0 ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m`;
}

export const formatNumber = (value: number | null | undefined, preferences: UserPreferences, digits = 0): string =>
  value == null || !isFinite(value)
    ? "—"
    : new Intl.NumberFormat(preferences.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);

/** Format an average with up to `maxDigits` decimal places (default 2), omitting trailing zeros. */
export const formatAverage = (value: number | null | undefined, preferences: UserPreferences, maxDigits = 2): string =>
  value == null || !isFinite(value)
    ? "—"
    : new Intl.NumberFormat(preferences.locale, { minimumFractionDigits: 0, maximumFractionDigits: maxDigits }).format(value);

/** millimeters -> "8.74 km" / "5.43 mi" */
export function formatDistanceMm(millimeters: number | null | undefined, preferences: UserPreferences, digits = 2): string {
  if (millimeters == null || !isFinite(millimeters)) return "—";
  return preferences.units === "metric"
    ? `${formatNumber(millimeters / 1e6, preferences, digits)} km`
    : `${formatNumber(millimeters / 1609344, preferences, digits)} mi`;
}

/** millimeters -> "8.74 km" / "5.43 mi" (up to 2 decimal places) */
export function formatDistanceAverageMm(millimeters: number | null | undefined, preferences: UserPreferences): string {
  if (millimeters == null || !isFinite(millimeters)) return "—";
  return preferences.units === "metric"
    ? `${formatAverage(millimeters / 1e6, preferences, 2)} km`
    : `${formatAverage(millimeters / 1609344, preferences, 2)} mi`;
}

/** meters (elevation) */
export function formatElevationMeters(meters: number | null | undefined, preferences: UserPreferences): string {
  if (meters == null || !isFinite(meters)) return "—";
  return preferences.units === "metric"
    ? `${formatNumber(meters, preferences, 0)} m`
    : `${formatNumber(meters * 3.28084, preferences, 0)} ft`;
}

export function formatWeightKg(kilograms: number | null | undefined, preferences: UserPreferences, digits = 1): string {
  if (kilograms == null || !isFinite(kilograms)) return "—";
  return preferences.units === "metric"
    ? `${formatNumber(kilograms, preferences, digits)} kg`
    : `${formatNumber(kilograms * 2.20462, preferences, digits)} lb`;
}

export function formatWeightAverageKg(kilograms: number | null | undefined, preferences: UserPreferences): string {
  if (kilograms == null || !isFinite(kilograms)) return "—";
  return preferences.units === "metric"
    ? `${formatAverage(kilograms, preferences, 2)} kg`
    : `${formatAverage(kilograms * 2.20462, preferences, 2)} lb`;
}

export function formatWeightRange(range: { min: number; max: number }, preferences: UserPreferences): string {
  if (range.min === range.max) return formatWeightKg(range.min, preferences);
  const toUnit = (kilograms: number) => (preferences.units === "metric" ? kilograms : kilograms * 2.20462);
  const unit = preferences.units === "metric" ? "kg" : "lb";
  return `${formatAverage(toUnit(range.min), preferences, 1)}–${formatAverage(toUnit(range.max), preferences, 1)} ${unit}`;
}

/** offset (ms) of timezone at a given instant: local-wall-clock-as-UTC minus real UTC */
function timezoneOffsetMs(timestampMs: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(timestampMs));
  const getPart = (partType: string) => Number(parts.find((part) => part.type === partType)?.value);
  return (
    Date.UTC(getPart("year"), getPart("month") - 1, getPart("day"), getPart("hour"), getPart("minute"), getPart("second")) -
    Math.floor(timestampMs / 1000) * 1000
  );
}

/** "YYYY-MM-DD" + "HH:MM" in timezone -> ISO UTC */
export function zonedToUtcIso(day: string, time: string, timezone: string): string {
  const guess = Date.parse(`${day}T${time}:00Z`);
  let timestampMs = guess - timezoneOffsetMs(guess, timezone);
  timestampMs = guess - timezoneOffsetMs(timestampMs, timezone);
  return new Date(timestampMs).toISOString();
}
