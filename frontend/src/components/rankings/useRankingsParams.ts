import { useSearchParams } from "react-router-dom";
import { addDays, diffDays } from "../../utils/format";
import { ACTIVITY_TYPES, metricsForType } from "./metrics";

export type PeriodKind = "year" | "month" | "30d" | "custom";
export type Limit = "10" | "25" | "all";

export interface RankingsState {
  period: PeriodKind;
  from: string;
  to: string;
  type: string;
  columns: string[];
  sort: string;
  limit: Limit;
}

const DEFAULT_COLUMNS = ["distance", "total_duration", "avg_hr"];
const clampToToday = (date: string, today: string) => (date > today ? today : date);

export function rangeFor(period: PeriodKind, searchParams: URLSearchParams, today: string): { from: string; to: string } {
  const currentYear = Number(today.slice(0, 4));
  if (period === "year") {
    const year = Number(searchParams.get("year")) || currentYear;
    return { from: `${year}-01-01`, to: clampToToday(`${year}-12-31`, today) };
  }
  if (period === "month") {
    const month = /^\d{4}-\d{2}$/.test(searchParams.get("month") ?? "") ? searchParams.get("month")! : today.slice(0, 7);
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    return { from: `${month}-01`, to: clampToToday(`${month}-${String(lastDay).padStart(2, "0")}`, today) };
  }
  if (period === "30d") {
    const end = clampToToday(searchParams.get("end") || today, today);
    return { from: addDays(end, -29), to: end };
  }
  let to = clampToToday(searchParams.get("to") || today, today);
  let from = searchParams.get("from") || addDays(to, -29);
  if (from > to) from = to;
  if (diffDays(from, to) > 365) from = addDays(to, -365);
  to = clampToToday(to, today);
  return { from, to };
}

export function useRankingsParams(today: string) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawPeriod = searchParams.get("period");
  const period: PeriodKind = rawPeriod === "month" || rawPeriod === "30d" || rawPeriod === "custom" ? rawPeriod : "year";
  const range = rangeFor(period, searchParams, today);
  const rawType = searchParams.get("type") ?? "";
  const type = ACTIVITY_TYPES.some((activityType) => activityType.key === rawType) ? rawType : "";
  const availableMetrics = metricsForType(type).map((metric) => metric.key as string);
  let columns = (searchParams.get("cols") ?? "").split(",").filter((key) => availableMetrics.includes(key));
  columns = columns.filter((key, index) => columns.indexOf(key) === index).slice(0, 3);
  for (const key of [...DEFAULT_COLUMNS, ...availableMetrics]) {
    if (columns.length < 3 && availableMetrics.includes(key) && !columns.includes(key)) columns.push(key);
  }
  const rawSort = searchParams.get("sort") ?? "";
  const sort = columns.includes(rawSort) ? rawSort : columns[0];
  const limit: Limit = searchParams.get("limit") === "25" ? "25" : searchParams.get("limit") === "all" ? "all" : "10";
  const state: RankingsState = { period, ...range, type, columns, sort, limit };

  /** merge changes into URL; `drop` removes keys. replace=true keeps history clean. */
  const update = (set: Record<string, string>, drop: string[] = []) => {
    const nextParams = new URLSearchParams(searchParams);
    // always materialise the full state so Back restores it exactly
    nextParams.set("period", state.period);
    nextParams.set("type", state.type);
    nextParams.set("cols", state.columns.join(","));
    nextParams.set("sort", state.sort);
    nextParams.set("limit", state.limit);
    drop.forEach((key) => nextParams.delete(key));
    Object.entries(set).forEach(([key, value]) => nextParams.set(key, value));
    setSearchParams(nextParams, { replace: true });
  };
  return { state, update, searchParams };
}
