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
  label: string;
  min: number;
  max: number | null;
  rangeLabel: string;
  color: string;
}

const isKnownZone = (value: string): value is HrZoneType => (HR_ZONE_ORDER as readonly string[]).includes(value);

/**
 * Parse Google HeartRateZones into canonical LIGHT / MODERATE / VIGOROUS / PEAK zones.
 * The legacy 0–30 "below" range is merged into LIGHT (min = 0) so every HR reading maps cleanly.
 */
export function parseHrZones(raw: HeartRateZone[] | undefined): HrZone[] {
  const parsed = (raw ?? [])
    .map((zone) => {
      const type = (zone.heartRateZoneType || "").toUpperCase();
      const min = Number(zone.minBeatsPerMinute);
      const max = Number(zone.maxBeatsPerMinute);
      return { type, min, max };
    })
    .filter((zone): zone is { type: HrZoneType; min: number; max: number } => isKnownZone(zone.type) && isFinite(zone.min))
    .sort((a, b) => a.min - b.min);

  if (!parsed.length) return [];

  return parsed.map((zone, index) => {
    const isFirst = index === 0;
    const isLast = index === parsed.length - 1;
    // Merge 0..firstMin into LIGHT (first zone starts at 0)
    const min = isFirst ? 0 : zone.min;
    const nextMin = !isLast ? parsed[index + 1].min : isFinite(zone.max) ? zone.max : null;
    const max = isLast && !isFinite(zone.max) ? null : nextMin;
    const rangeLabel = isFirst && max != null ? `< ${max}` : max != null ? `${min}–${max}` : `${min}+`;
    return {
      type: zone.type,
      label: t(`tiles_hr.zone.${zone.type}`),
      min,
      max,
      rangeLabel,
      color: HR_ZONE_COLOR[zone.type],
    };
  });
}

/** Map a BPM reading to its zone; readings below the second zone always map to LIGHT (zones[0]). */
export function hrZoneForBpm(bpm: number, zones: HrZone[]): HrZone | null {
  if (!zones.length) return null;
  let picked = zones[0];
  for (const zone of zones) {
    if (bpm >= zone.min) picked = zone;
  }
  return picked;
}
