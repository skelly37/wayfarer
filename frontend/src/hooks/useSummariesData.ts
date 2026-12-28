import { useCallback } from "react";
import { getJson } from "../api/client";
import type { ActivitiesResponse, SummariesResponse, WeightResponse } from "../api/types";
import { useSettings } from "../settings/SettingsContext";
import type { DateRange, SummariesTileData } from "../tiles/types";
import { useApi } from "./useApi";

function useRangeData(r: DateRange) {
  const days = useApi<SummariesResponse>(
    (force) => getJson("/api/v1/summaries", { from: r.from, to: r.to, refresh: force ? "true" : undefined }),
    [r.from, r.to],
  );
  const acts = useApi<ActivitiesResponse>(
    (force) => getJson("/api/v1/activities", { from: r.from, to: r.to, refresh: force ? "true" : undefined }),
    [r.from, r.to],
  );
  const weight = useApi<WeightResponse>(
    (force) => getJson("/api/v1/weight", { from: r.from, to: r.to, refresh: force ? "true" : undefined }),
    [r.from, r.to],
  );
  return {
    days: days.data?.days ?? [],
    activities: acts.data?.items ?? [],
    weight: weight.data?.points ?? [],
    loading: days.loading || acts.loading || weight.loading,
    error: !!(days.error || acts.error || weight.error),
    reload: () => {
      days.reload();
      acts.reload();
      weight.reload();
    },
  };
}

export function useSummariesData(range: DateRange, prevRange: DateRange) {
  const { goalOn, weightGoalOn } = useSettings();
  const cur = useRangeData(range);
  const prev = useRangeData(prevRange);
  const goal = useCallback((key: Parameters<SummariesTileData["goalOn"]>[0], day: string) => goalOn(key, day), [goalOn]);
  const wGoal = useCallback((day: string) => weightGoalOn(day), [weightGoalOn]);
  const loading = cur.loading || prev.loading;
  const data: SummariesTileData = {
    mode: "summaries",
    range,
    prevRange,
    days: cur.days,
    prevDays: prev.days,
    activities: cur.activities,
    prevActivities: prev.activities,
    weight: cur.weight,
    prevWeight: prev.weight,
    goalOn: goal,
    weightGoalOn: wGoal,
    loading,
  };
  return {
    data,
    loading,
    error: cur.error || prev.error,
    reload: () => {
      cur.reload();
      prev.reload();
    },
  };
}
