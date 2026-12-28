import { useMemo } from "react";
import { Link } from "react-router-dom";
import { getJson } from "../api/client";
import type { RankingsResponse } from "../api/types";
import { ACTIVITY_TYPES, metricByKey, metricsForType } from "../components/rankings/metrics";
import { useRankingsParams } from "../components/rankings/useRankingsParams";
import type { Limit, PeriodKind } from "../components/rankings/useRankingsParams";
import { DatePicker } from "../components/DatePicker";
import "../components/rankings/rankings.css";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { addDays, diffDays, formatDate, todayIso } from "../utils/format";

const MEDALS = ["🥇", "🥈", "🥉"];
const PERIODS: PeriodKind[] = ["year", "month", "30d", "custom"];

export default function RankingsPage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const { state, update, searchParams } = useRankingsParams(today);
  const exerciseType = ACTIVITY_TYPES.find((activityType) => activityType.key === state.type)?.exerciseType ?? "";
  const { data, loading, error, reload } = useApi(
    (force) =>
      getJson<RankingsResponse>("/api/v1/rankings", {
        from: state.from,
        to: state.to,
        type: exerciseType,
        refresh: force ? "true" : undefined,
      }),
    [state.from, state.to, exerciseType],
  );

  const metrics = metricsForType(state.type);
  const sortMetric = metricByKey(state.sort);

  const rows = useMemo(() => {
    const items = [...(data?.items ?? [])];
    const direction = sortMetric?.lowerIsBetter ? 1 : -1;
    items.sort((a, b) => {
      const valueA = a.metrics?.[state.sort] ?? null;
      const valueB = b.metrics?.[state.sort] ?? null;
      if (valueA === null && valueB === null) return 0;
      if (valueA === null) return 1;
      if (valueB === null) return -1;
      return (valueA - valueB) * direction;
    });
    return state.limit === "all" ? items : items.slice(0, Number(state.limit));
  }, [data, state.sort, state.limit, sortMetric]);

  const year = Number(state.from.slice(0, 4));
  const shift = (direction: -1 | 1) => {
    if (state.period === "year") update({ year: String(year + direction) });
    else if (state.period === "month") {
      const date = new Date(Date.UTC(Number(state.from.slice(0, 4)), Number(state.from.slice(5, 7)) - 1 + direction, 1));
      update({ month: date.toISOString().slice(0, 7) });
    } else if (state.period === "30d") {
      const shifted = addDays(state.to, 30 * direction);
      update({ end: shifted > today ? today : shifted });
    } else {
      const span = diffDays(state.from, state.to) + 1;
      let to = addDays(state.to, span * direction);
      if (to > today) to = today;
      update({ from: addDays(to, -(span - 1)), to });
    }
  };
  const nextDisabled = state.to >= today;
  const label =
    state.period === "year" ? String(year)
    : state.period === "month" ? formatDate(state.from, prefs, { day: undefined })
    : `${formatDate(state.from, prefs)} – ${formatDate(state.to, prefs)}`;

  const setPeriod = (period: PeriodKind) =>
    update(
      { period, from: state.from, to: state.to, year: String(year), month: state.from.slice(0, 7), end: state.to },
      period === "custom" ? [] : ["from", "to"],
    );
  const setColumn = (index: number, key: string) => {
    const columns = [...state.columns];
    const duplicateIndex = columns.indexOf(key);
    if (duplicateIndex >= 0) columns[duplicateIndex] = columns[index]; // swap
    const previousKey = columns[index];
    columns[index] = key;
    update({ cols: columns.join(","), sort: state.sort === previousKey ? key : state.sort });
  };
  const setType = (type: string) => update({ type, cols: "", sort: "" });

  const customRange = (key: "from" | "to", value: string) => {
    let from = key === "from" ? value : state.from;
    let to = key === "to" ? value : state.to;
    if (!from || !to) return;
    if (to > today) to = today;
    if (from > to) from = to;
    if (diffDays(from, to) > 365) {
      if (key === "from") to = addDays(from, 365) > today ? today : addDays(from, 365);
      else from = addDays(to, -365);
    }
    update({ from, to });
  };

  return (
    <main className="page">
      <div className="rankings-header">
        <h1>{t("rankings.title")}</h1>
        <button className="btn" onClick={reload}>↻ {t("rankings.refresh")}</button>
      </div>
      <div className="rankings-toolbar">
        <span>
          <span className="rankings-label">{t("rankings.filters.period")}</span>
          <span className="rankings-segmented">
            {PERIODS.map((period) => (
              <button key={period} className={period === state.period ? "is-active" : ""} onClick={() => setPeriod(period)}>
                {t(`rankings.filters.${period}`)}
              </button>
            ))}
          </span>
        </span>
        <span className="rankings-range">
          <button className="btn" onClick={() => shift(-1)} aria-label={t("rankings.filters.prev")}>◀</button>
          <strong>{label}</strong>
          <button className="btn" disabled={nextDisabled} onClick={() => shift(1)} aria-label={t("rankings.filters.next")}>▶</button>
        </span>
        {state.period === "custom" && (
          <span className="rankings-range" title={t("rankings.filters.max_year_note")}>
            <DatePicker mode="date" ariaLabel={t("rankings.filters.from")} value={state.from} max={state.to} onConfirm={(value) => customRange("from", value)} />
            –
            <DatePicker mode="date" ariaLabel={t("rankings.filters.to")} value={state.to} max={today} onConfirm={(value) => customRange("to", value)} />
          </span>
        )}
      </div>
      <div className="rankings-toolbar">
        <label>
          <span className="rankings-label">{t("rankings.filters.activity_type")}</span>
          <select value={state.type} onChange={(event) => setType(event.target.value)}>
            {ACTIVITY_TYPES.map((activityType) => (
              <option key={activityType.key} value={activityType.key}>{t(activityType.labelKey)}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="rankings-label">{t("rankings.filters.sort_by")}</span>
          <select value={state.sort} onChange={(event) => update({ sort: event.target.value })}>
            {state.columns.map((columnKey, index) => (
              <option key={columnKey} value={columnKey}>
                {t("rankings.filters.column_n", { n: index + 1 })} ({t(metricByKey(columnKey)!.labelKey)})
              </option>
            ))}
          </select>
        </label>
        <span>
          <span className="rankings-label">{t("rankings.filters.limit")}</span>
          <span className="rankings-segmented">
            {(["10", "25", "all"] as Limit[]).map((limitOption) => (
              <button key={limitOption} className={limitOption === state.limit ? "is-active" : ""} onClick={() => update({ limit: limitOption })}>
                {limitOption === "all" ? t("rankings.filters.all") : t("rankings.filters.top_n", { n: limitOption })}
              </button>
            ))}
          </span>
        </span>
      </div>

      {error && <p className="error">{t("common.error")}</p>}
      <div className="rankings-table-container">
        <table className="rankings-table">
          <thead>
            <tr>
              <th>{t("rankings.table.rank")}</th>
              <th>{t("rankings.table.display_name")}</th>
              <th>{t("rankings.table.date")}</th>
              {state.columns.map((columnKey, index) => (
                <th key={index}>
                  <select value={columnKey} onChange={(event) => setColumn(index, event.target.value)} aria-label={t("rankings.filters.column_n", { n: index + 1 })}>
                    {metrics.map((metric) => <option key={metric.key} value={metric.key}>{t(metric.labelKey)}</option>)}
                  </select>
                  <button className={`rankings-sort-btn${state.sort === columnKey ? " is-active" : ""}`} onClick={() => update({ sort: columnKey })} aria-label={t("rankings.filters.sort_by")}>
                    {state.sort === columnKey ? (metricByKey(columnKey)?.lowerIsBetter ? "↑" : "↓") : "⇅"}
                  </button>
                </th>
              ))}
              <th>{t("rankings.table.action")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.activityId}>
                <td>{MEDALS[index] ?? ""}{index + 1}</td>
                <td className="name">{row.name}</td>
                <td>{formatDate(row.startTime, prefs)}</td>
                {state.columns.map((columnKey) => {
                  const value = row.metrics?.[columnKey];
                  return <td key={columnKey} className="cell-numeric">{value == null ? "—" : metricByKey(columnKey)!.format(value, prefs)}</td>;
                })}
                <td>
                  <Link to={{ pathname: `/activities/${row.activityId}` }} state={{ from: `/rankings?${searchParams.toString()}` }}>
                    {t("rankings.table.view")} →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading && <p className="muted">{t("common.loading")}</p>}
      {!loading && rows.length === 0 && !error && <p className="muted">{t("rankings.empty")}</p>}
    </main>
  );
}
