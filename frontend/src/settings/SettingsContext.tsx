import { createContext, useCallback, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import { getJson, sendJson } from "../api/client";
import type { SettingRow } from "../api/types";
import { useApi } from "../hooks/useApi";
import type { Prefs } from "../utils/format";

export type NumericGoalKey = "goal_steps" | "goal_distance" | "goal_sleep";
export type GoalKey = NumericGoalKey | "goal_weight";

export interface WeightGoalRange {
  min: number;
  max: number;
}

export function parseWeightGoal(raw: string | undefined): WeightGoalRange | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const min = Number(parsed.min);
      const max = Number(parsed.max);
      if (isFinite(min) && isFinite(max) && min > 0 && max > 0 && min <= max) {
        return { min, max };
      }
      return null;
    }
  } catch {
    // fallback for legacy single numeric string
  }
  const n = Number(raw);
  return isFinite(n) && n > 0 ? { min: n, max: n } : null;
}

interface SettingsState {
  loading: boolean;
  rows: SettingRow[];
  prefs: Prefs;
  /** current (active now) raw value of a key */
  get: (key: string) => string | undefined;
  /** value of a key that was in effect on a given day ("YYYY-MM-DD"), numeric goal helper below */
  getOn: (key: string, day: string) => string | undefined;
  goalOn: (key: NumericGoalKey, day: string) => number | null;
  weightGoalOn: (day: string) => WeightGoalRange | null;
  /** all rows for key, newest first */
  history: (key: string) => SettingRow[];
  /** Save a setting (see api/types.ts for semantics) and reload. */
  save: (key: string, value: string, validFrom?: string) => Promise<void>;
  reload: () => void;
}

const DEFAULT_GOALS: Record<NumericGoalKey, number> = {
  goal_steps: 10000,
  goal_distance: 8000, // meters
  goal_sleep: 480, // minutes
};

const Ctx = createContext<SettingsState | undefined>(undefined);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { data, loading, reload } = useApi(() => getJson<{ items: SettingRow[] }>("/api/v1/settings"), []);
  const rows = useMemo(() => data?.items ?? [], [data]);

  const getOn = useCallback(
    (key: string, day: string) =>
      rows.find((r) => r.key === key && r.validFrom <= day && (!r.expiresAt || r.expiresAt > day))?.value,
    [rows],
  );
  const get = useCallback(
    (key: string) => rows.find((r) => r.key === key && !r.expiresAt)?.value,
    [rows],
  );

  const prefs: Prefs = useMemo(
    () => ({
      timezone: get("user_timezone") || Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: get("user_locale") || "en",
      units: get("unit_system") === "imperial" ? "imperial" : "metric",
      hour12: get("time_format") === "12h",
    }),
    [get],
  );

  const goalOn = useCallback(
    (key: NumericGoalKey, day: string) => {
      const v = getOn(key, day);
      const n = v === undefined ? NaN : Number(v);
      return isFinite(n) ? n : DEFAULT_GOALS[key];
    },
    [getOn],
  );

  const weightGoalOn = useCallback(
    (day: string) => parseWeightGoal(getOn("goal_weight", day)),
    [getOn],
  );

  const history = useCallback((key: string) => rows.filter((r) => r.key === key), [rows]);

  const save = useCallback(
    async (key: string, value: string, validFrom?: string) => {
      await sendJson("PUT", `/api/v1/settings/${key}`, { value, validFrom });
      reload();
    },
    [reload],
  );

  return <Ctx.Provider value={{ loading, rows, prefs, get, getOn, goalOn, weightGoalOn, history, save, reload }}>{children}</Ctx.Provider>;
}

export function useSettings(): SettingsState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSettings must be used within SettingsProvider");
  return c;
}
