import type { LayoutItem, TileSize } from "../../api/types";
import { tileById } from "../../tiles/registry";

const makeLayoutItem = (tile: string, size: TileSize, config?: Record<string, string>): LayoutItem => ({
  uid: `${tile}-default`,
  tile,
  size,
  ...(config ? { config } : {}),
});

export const DEFAULT_HOME_LAYOUT: LayoutItem[] = [
  makeLayoutItem("vitals_hub", "4x1"),
  makeLayoutItem("distance", "2x1"),
  makeLayoutItem("steps", "2x1"),
  makeLayoutItem("heart_rate", "2x2"),
  makeLayoutItem("sleep", "2x2"),
  makeLayoutItem("weight", "2x1"),
  makeLayoutItem("activities", "2x1"),
];
export const DEFAULT_SUMMARIES_LAYOUT: LayoutItem[] = [
  makeLayoutItem("vitals_hub", "4x1"),
  makeLayoutItem("sleep", "2x2"),
  makeLayoutItem("steps", "2x1"),
  makeLayoutItem("distance", "2x1"),
  makeLayoutItem("activities", "2x2"),
  makeLayoutItem("heart_rate", "2x1"),
  makeLayoutItem("weight", "2x1"),
];

const SIZES = ["1x1", "2x1", "2x2", "4x1"];

export function parseLayout(raw: string | undefined, fallback: LayoutItem[]): LayoutItem[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const items: LayoutItem[] = [];
    parsed.forEach((entry, index) => {
      if (!entry || typeof entry !== "object" || typeof entry.tile !== "string") return;
      items.push({
        uid: typeof entry.uid === "string" && entry.uid ? entry.uid : `${entry.tile}-${index}`,
        tile: entry.tile,
        size: SIZES.includes(entry.size) ? entry.size : "1x1",
        config: entry.config && typeof entry.config === "object" ? entry.config : undefined,
      });
    });
    return items;
  } catch {
    return fallback;
  }
}

/** size to render: stored size if the tile supports it, else its first supported size */
export function effectiveSize(item: LayoutItem): TileSize {
  const tileDefinition = tileById(item.tile);
  if (!tileDefinition || tileDefinition.sizes.length === 0 || tileDefinition.sizes.includes(item.size)) return item.size;
  return tileDefinition.sizes[0];
}

export const newUid = (tile: string) => `${tile}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
