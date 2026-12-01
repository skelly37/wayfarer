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
  cols: string[];
  sort: string;
  limit: Limit;
}

const DEFAULT_COLS = ["distance", "total_duration", "avg_hr"];
const clampTo = (d: string, today: string) => (d > today ? today : d);

export function rangeFor(period: PeriodKind, sp: URLSearchParams, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  if (period === "year") {
    const yr = Number(sp.get("year")) || y;
    return { from: `${yr}-01-01`, to: clampTo(`${yr}-12-31`, today) };
  }
  if (period === "month") {
    const m = /^\d{4}-\d{2}$/.test(sp.get("month") ?? "") ? sp.get("month")! : today.slice(0, 7);
    const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
    return { from: `${m}-01`, to: clampTo(`${m}-${String(last).padStart(2, "0")}`, today) };
  }
  if (period === "30d") {
    const end = clampTo(sp.get("end") || today, today);
    return { from: addDays(end, -29), to: end };
  }
  let to = clampTo(sp.get("to") || today, today);
  let from = sp.get("from") || addDays(to, -29);
  if (from > to) from = to;
  if (diffDays(from, to) > 365) from = addDays(to, -365);
  to = clampTo(to, today);
  return { from, to };
}

export function useRankingsParams(today: string) {
  const [sp, setSp] = useSearchParams();
  const rawPeriod = sp.get("period");
  const period: PeriodKind = rawPeriod === "month" || rawPeriod === "30d" || rawPeriod === "custom" ? rawPeriod : "year";
  const range = rangeFor(period, sp, today);
  const typeRaw = sp.get("type") ?? "";
  const type = ACTIVITY_TYPES.some((t) => t.key === typeRaw) ? typeRaw : "";
  const avail = metricsForType(type).map((m) => m.key as string);
  let cols = (sp.get("cols") ?? "").split(",").filter((c) => avail.includes(c));
  cols = cols.filter((c, i) => cols.indexOf(c) === i).slice(0, 3);
  for (const c of [...DEFAULT_COLS, ...avail]) if (cols.length < 3 && avail.includes(c) && !cols.includes(c)) cols.push(c);
  const sortRaw = sp.get("sort") ?? "";
  const sort = cols.includes(sortRaw) ? sortRaw : cols[0];
  const limit: Limit = sp.get("limit") === "25" ? "25" : sp.get("limit") === "all" ? "all" : "10";
  const state: RankingsState = { period, ...range, type, cols, sort, limit };

  /** merge changes into URL; `drop` removes keys. replace=true keeps history clean. */
  const update = (set: Record<string, string>, drop: string[] = []) => {
    const n = new URLSearchParams(sp);
    // always materialise the full state so Back restores it exactly
    n.set("period", state.period);
    n.set("type", state.type);
    n.set("cols", state.cols.join(","));
    n.set("sort", state.sort);
    n.set("limit", state.limit);
    drop.forEach((k) => n.delete(k));
    Object.entries(set).forEach(([k, v]) => n.set(k, v));
    setSp(n, { replace: true });
  };
  return { state, update, sp };
}
