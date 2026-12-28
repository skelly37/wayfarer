import type { LayoutItem, TileSize } from "../../api/types";
import { tileById } from "../../tiles/registry";

const mk = (tile: string, size: TileSize, config?: Record<string, string>): LayoutItem => ({
  uid: `${tile}-default`,
  tile,
  size,
  ...(config ? { config } : {}),
});

export const DEFAULT_HOME_LAYOUT: LayoutItem[] = [
  mk("vitals_hub", "2x1"),
  mk("distance", "1x1"),
  mk("steps", "1x1"),
  mk("heart_rate", "2x2"),
  mk("sleep", "2x2"),
  mk("weight", "2x1"),
  mk("activities", "2x1"),
];
export const DEFAULT_SUMMARIES_LAYOUT: LayoutItem[] = [
  mk("vitals_hub", "2x2"),
  mk("sleep", "2x2"),
  mk("steps", "2x1"),
  mk("distance", "2x1"),
  mk("activities", "2x2"),
  mk("heart_rate", "2x1"),
  mk("weight", "2x1"),
];

const SIZES = ["1x1", "2x1", "2x2", "4x1"];

export function parseLayout(raw: string | undefined, fallback: LayoutItem[]): LayoutItem[] {
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return fallback;
    const out: LayoutItem[] = [];
    v.forEach((x, i) => {
      if (!x || typeof x !== "object" || typeof x.tile !== "string") return;
      out.push({
        uid: typeof x.uid === "string" && x.uid ? x.uid : `${x.tile}-${i}`,
        tile: x.tile,
        size: SIZES.includes(x.size) ? x.size : "1x1",
        config: x.config && typeof x.config === "object" ? x.config : undefined,
      });
    });
    return out;
  } catch {
    return fallback;
  }
}

/** size to render: stored size if the tile supports it, else its first supported size */
export function effectiveSize(item: LayoutItem): TileSize {
  const def = tileById(item.tile);
  if (!def || def.sizes.length === 0 || def.sizes.includes(item.size)) return item.size;
  return def.sizes[0];
}

export const newUid = (tile: string) => `${tile}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
