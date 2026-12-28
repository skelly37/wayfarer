import type { ComponentType } from "react";
import type { ActivityListItem, DailySummary, DayAggregate, TileSize, WeightPoint } from "../api/types";
import type { NumericGoalKey, WeightGoalRange } from "../settings/SettingsContext";

export type { TileSize };

export interface DateRange {
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
}

/** Data handed to every tile + modal. Built by pages/HomePage and pages/SummariesPage. */
export interface HomeTileData {
  mode: "home";
  date: string; // YYYY-MM-DD
  /** null while loading or if the request failed */
  summary: DailySummary | null;
  activities: ActivityListItem[];
  /** weight points (ascending) from ~90 days before `date` up to `date` */
  weight: WeightPoint[];
  /** goal in effect on `date` (units: see api/types.ts SettingRow docs); null = no goal */
  goal: (key: NumericGoalKey) => number | null;
  weightGoal: () => WeightGoalRange | null;
  loading: boolean;
}
export interface SummariesTileData {
  mode: "summaries";
  range: DateRange;
  prevRange: DateRange; // period directly before, same length (see design §6B)
  days: DayAggregate[];
  prevDays: DayAggregate[];
  activities: ActivityListItem[];
  prevActivities: ActivityListItem[];
  weight: WeightPoint[]; // within range
  prevWeight: WeightPoint[];
  /** goal in effect on a given day */
  goalOn: (key: NumericGoalKey, day: string) => number | null;
  weightGoalOn: (day: string) => WeightGoalRange | null;
  loading: boolean;
}
export type TileData = HomeTileData | SummariesTileData;

export interface TileProps {
  size: TileSize;
  data: TileData;
  config?: Record<string, string>;
  /** open the details modal (undefined when the tile has no modal). */
  onOpen?: () => void;
}
export interface ModalContentProps {
  data: TileData;
  config?: Record<string, string>;
}

export interface TileDefinition {
  id: string; // steps | distance | heart_rate | sleep | vitals_hub | vital_single | activities | weight
  titleKey: string; // i18n key
  sizes: TileSize[];
  Tile: ComponentType<TileProps>;
  /** modal body; omit for tiles without modal (vitals) */
  Modal?: ComponentType<ModalContentProps>;
  /** default config when added to the grid */
  defaultConfig?: Record<string, string>;
}
