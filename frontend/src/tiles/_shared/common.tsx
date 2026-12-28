import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import type { UserPreferences } from "../../utils/format";
import type { TileSize } from "../types";
import "./tiles.css";

export const usePreferences = (): UserPreferences => useSettings().prefs;

export function minutesOfDay(iso: string, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const hours = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minutes = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hours * 60 + minutes;
}

export function formatHourLabel(minutes: number, preferences: UserPreferences): string {
  const hours = Math.floor(minutes / 60) % 24;
  return new Intl.DateTimeFormat(preferences.locale, {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: preferences.hour12,
  }).format(new Date(Date.UTC(2000, 0, 1, hours, minutes % 60)));
}

/** percent change current vs previous; null when not computable */
export function percentDelta(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null || !isFinite(current) || !isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function Delta({ current, previous }: { current: number | null | undefined; previous: number | null | undefined }) {
  const delta = percentDelta(current, previous);
  if (delta == null) return null;
  const rounded = Math.round(delta);
  const trendClass = rounded > 0 ? "is-up" : rounded < 0 ? "is-down" : "is-flat";
  return <span className={`tile-delta ${trendClass}`}>{t("tiles.common.vs_previous", { delta: (rounded > 0 ? "+" : "") + rounded })}</span>;
}

export const mean = (values: number[]): number | null =>
  values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
export const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
export const present = (value: number | null | undefined): value is number => value != null && isFinite(value);

export function Progress({ percent }: { percent: number | null }) {
  if (percent == null) return null;
  const clampedPercent = Math.max(0, Math.min(100, percent));
  const status = percent >= 100 ? " is-met" : " is-missed";
  return (
    <div className={`tile-progress${status}`}>
      <div style={{ width: `${clampedPercent}%` }} />
    </div>
  );
}

export function Stat({ label, value, valueClassName }: { label: string; value: ReactNode; valueClassName?: string }) {
  return (
    <div className="tile-stat">
      <div className="tile-stat-label">{label}</div>
      <div className={`tile-stat-value${valueClassName ? ` ${valueClassName}` : ""}`}>{value}</div>
    </div>
  );
}

export function Shell({ title, size, onClick, children }: { title: string; size: TileSize; onClick?: () => void; children: ReactNode }) {
  return (
    <div
      className={`tile tile-size-${size}${onClick ? " clickable" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (event) => (event.key === "Enter" || event.key === " ") && onClick() : undefined}
    >
      <div className="tile-title">{title}</div>
      {children}
    </div>
  );
}

export const Empty = ({ loading }: { loading?: boolean }) => (
  <div className="tile-empty">{loading ? t("common.loading") : t("common.empty")}</div>
);

export const GOAL_MET_COLOR = "#34a853";
export const GOAL_MISSED_COLOR = "#ea4335";

export { gridProps, tooltipStyle } from "../../utils/charts";
