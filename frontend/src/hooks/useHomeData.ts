import { useCallback } from "react";
import { getJson } from "../api/client";
import type { ActivitiesResponse, DailySummary, WeightResponse } from "../api/types";
import { useSettings } from "../settings/SettingsContext";
import type { NumericGoalKey } from "../settings/SettingsContext";
import type { HomeTileData } from "../tiles/types";
import { addDays } from "../utils/format";
import { useApi } from "./useApi";

export function useHomeData(date: string) {
  const { goalOn, weightGoalOn } = useSettings();
  const summary = useApi<DailySummary>(
    (force) => getJson(`/api/v1/dailySummary/${date}`, { refresh: force ? "true" : undefined }),
    [date],
  );
  const activities = useApi<ActivitiesResponse>(
    (force) => getJson("/api/v1/activities", { from: date, to: date, refresh: force ? "true" : undefined }),
    [date],
  );
  const weight = useApi<WeightResponse>(
    (force) => getJson("/api/v1/weight", { from: addDays(date, -90), to: date, refresh: force ? "true" : undefined }),
    [date],
  );

  const goal = useCallback((key: NumericGoalKey) => goalOn(key, date), [goalOn, date]);
  const weightGoal = useCallback(() => weightGoalOn(date), [weightGoalOn, date]);
  const loading = summary.loading || activities.loading || weight.loading;

  const data: HomeTileData = {
    mode: "home",
    date,
    summary: summary.data ?? null,
    activities: activities.data?.items ?? [],
    weight: weight.data?.points ?? [],
    goal,
    weightGoal,
    loading,
  };
  const reload = () => {
    summary.reload();
    activities.reload();
    weight.reload();
  };
  return { data, loading, error: !!(summary.error || activities.error || weight.error), reload };
}
