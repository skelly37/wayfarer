import type { TileDefinition } from "./types";
import steps from "./steps";
import distance from "./distance";
import heartRate from "./heart_rate";
import sleep from "./sleep";
import vitalsHub from "./vitals_hub";
import vitalSingle from "./vital_single";
import activities from "./activities";
import weight from "./weight";

/** Registry of all tiles. Each tile lives in src/tiles/<id>/index.tsx and default-exports its TileDefinition. */
export const TILES: TileDefinition[] = [steps, distance, heartRate, sleep, vitalsHub, vitalSingle, activities, weight];

export const tileById = (id: string): TileDefinition | undefined => TILES.find((t) => t.id === id);
