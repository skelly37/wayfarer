import type { HeartRateZone } from "../api/types";
import { t } from "../i18n";

export const HR_ZONE_ORDER = ["LIGHT", "MODERATE", "VIGOROUS", "PEAK"] as const;
export type HrZoneType = (typeof HR_ZONE_ORDER)[number];

export const HR_ZONE_COLOR: Record<HrZoneType, string> = {
  LIGHT: "#66bb6a",
  MODERATE: "#fbc02d",
  VIGOROUS: "#fb8c00",
  PEAK: "#e53935",
};

export const HR_COLOR = "#e91e63";

export interface HrZone {
  type: HrZoneType;
  key: HrZoneType;
  label: string;
  min: number;
  max: number | null;
  rangeLabel: string;
  color: string;
}

const isKnownZone = (s: string): s is HrZoneType => (HR_ZONE_ORDER as readonly string[]).includes(s);

/**
 * Parse Google HeartRateZones into canonical LIGHT / MODERATE / VIGOROUS / PEAK zones.
 * The legacy 0–30 "below" range is merged into LIGHT (min = 0) so every HR reading maps cleanly.
 */
export function parseHrZones(raw: HeartRateZone[] | undefined): HrZone[] {
  const parsed = (raw ?? [])
    .map((z) => {
      const type = (z.heartRateZoneType || "").toUpperCase();
      const min = Number(z.minBeatsPerMinute);
      const max = Number(z.maxBeatsPerMinute);
      return { type, min, max };
    })
    .filter((z): z is { type: HrZoneType; min: number; max: number } => isKnownZone(z.type) && isFinite(z.min))
    .sort((a, b) => a.min - b.min);

  if (!parsed.length) return [];

  return parsed.map((z, i) => {
    const isFirst = i === 0;
    const isLast = i === parsed.length - 1;
    // Merge 0..firstMin into LIGHT (first zone starts at 0)
    const min = isFirst ? 0 : z.min;
    const nextMin = !isLast ? parsed[i + 1].min : isFinite(z.max) ? z.max : null;
    const max = isLast && !isFinite(z.max) ? null : nextMin;
    const rangeLabel = isFirst && max != null ? `< ${max}` : max != null ? `${min}–${max}` : `${min}+`;
    return {
      type: z.type,
      key: z.type,
      label: t(`tiles_hr.zone.${z.type}`),
      min,
      max,
      rangeLabel,
      color: HR_ZONE_COLOR[z.type],
    };
  });
}

/** Map a BPM reading to its zone; readings below the second zone always map to LIGHT (zones[0]). */
export function hrZoneForBpm(hr: number, zones: HrZone[]): HrZone | null {
  if (!zones.length) return null;
  let picked = zones[0];
  for (const z of zones) {
    if (hr >= z.min) picked = z;
  }
  return picked;
}
