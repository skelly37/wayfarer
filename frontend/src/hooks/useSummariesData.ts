import { useCallback } from "react";
import { getJson } from "../api/client";
import type { ActivitiesResponse, SummariesResponse, WeightResponse } from "../api/types";
import { useSettings } from "../settings/SettingsContext";
import type { DateRange, SummariesTileData } from "../tiles/types";
import { addDays } from "../utils/format";
import { useApi } from "./useApi";

function useRangeData(range: DateRange, weightFrom = range.from) {
  const days = useApi<SummariesResponse>(
    (force) => getJson("/api/v1/summaries", { from: range.from, to: range.to, refresh: force ? "true" : undefined }),
    [range.from, range.to],
  );
  const activities = useApi<ActivitiesResponse>(
    (force) => getJson("/api/v1/activities", { from: range.from, to: range.to, refresh: force ? "true" : undefined }),
    [range.from, range.to],
  );
  const weight = useApi<WeightResponse>(
    (force) => getJson("/api/v1/weight", { from: weightFrom, to: range.to, refresh: force ? "true" : undefined }),
    [weightFrom, range.to],
  );
  return {
    days: days.data?.days ?? [],
    activities: activities.data?.items ?? [],
    weight: weight.data?.points ?? [],
    loading: days.loading || activities.loading || weight.loading,
    error: !!(days.error || activities.error || weight.error),
    reload: () => {
      days.reload();
      activities.reload();
      weight.reload();
    },
  };
}

export function useSummariesData(range: DateRange, prevRange: DateRange) {
  const { goalOn, weightGoalOn } = useSettings();
  const current = useRangeData(range);
  const lookbackFrom = addDays(range.from, -7);
  const prevWeightFrom = lookbackFrom < prevRange.from ? lookbackFrom : prevRange.from;
  const previous = useRangeData(prevRange, prevWeightFrom);
  const goal = useCallback((key: Parameters<SummariesTileData["goalOn"]>[0], day: string) => goalOn(key, day), [goalOn]);
  const weightGoal = useCallback((day: string) => weightGoalOn(day), [weightGoalOn]);
  const loading = current.loading || previous.loading;
  const data: SummariesTileData = {
    mode: "summaries",
    range,
    prevRange,
    days: current.days,
    prevDays: previous.days,
    activities: current.activities,
    prevActivities: previous.activities,
    weight: current.weight,
    prevWeight: previous.weight,
    goalOn: goal,
    weightGoalOn: weightGoal,
    loading,
  };
  return {
    data,
    loading,
    error: current.error || previous.error,
    reload: () => {
      current.reload();
      previous.reload();
    },
  };
}
