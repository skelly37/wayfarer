import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import type { Prefs } from "../../utils/format";
import type { TileSize } from "../types";
import "./tiles.css";

export const usePrefs = (): Prefs => useSettings().prefs;

export function minutesOfDay(iso: string, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export function fmtHourLabel(minutes: number, p: Prefs): string {
  const h = Math.floor(minutes / 60) % 24;
  return new Intl.DateTimeFormat(p.locale, { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: p.hour12 }).format(new Date(Date.UTC(2000, 0, 1, h, minutes % 60)));
}

/** percent change cur vs prev; null when not computable */
export function pctDelta(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || !isFinite(cur) || !isFinite(prev) || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export function Delta({ cur, prev }: { cur: number | null | undefined; prev: number | null | undefined }) {
  const d = pctDelta(cur, prev);
  if (d == null) return null;
  const r = Math.round(d);
  const cls = r > 0 ? "up" : r < 0 ? "down" : "flat";
  return <span className={`tl-delta ${cls}`}>{t("tiles.common.vs_previous", { delta: (r > 0 ? "+" : "") + r })}</span>;
}

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
export const present = (v: number | null | undefined): v is number => v != null && isFinite(v);

export function Progress({ pct }: { pct: number | null }) {
  if (pct == null) return null;
  const p = Math.max(0, Math.min(100, pct));
  const status = pct >= 100 ? " met" : " missed";
  return (
    <div className={`tl-progress${status}`}>
      <div style={{ width: `${p}%` }} />
    </div>
  );
}

export function Stat({ label, value, valueClassName }: { label: string; value: ReactNode; valueClassName?: string }) {
  return (
    <div className="tl-stat">
      <div className="l">{label}</div>
      <div className={`v${valueClassName ? ` ${valueClassName}` : ""}`}>{value}</div>
    </div>
  );
}

export function Shell({ title, size, onClick, children }: { title: string; size: TileSize; onClick?: () => void; children: ReactNode }) {
  return (
    <div
      className={`tl s-${size}${onClick ? " clickable" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && onClick() : undefined}
    >
      <div className="tl-title">{title}</div>
      {children}
    </div>
  );
}

export const Empty = () => <div className="tl-empty">{t("common.empty")}</div>;

export const GOAL_MET_COLOR = "#34a853";
export const GOAL_MISSED_COLOR = "#ea4335";

export const tooltipStyle = {
  background: "Canvas",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "CanvasText",
};

export const gridProps = { stroke: "#8884", strokeDasharray: "3 3" };
