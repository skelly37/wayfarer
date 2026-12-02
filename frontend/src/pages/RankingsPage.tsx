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
import { addDays, diffDays, fmtDate, todayIso } from "../utils/format";

const MEDALS = ["🥇", "🥈", "🥉"];
const PERIODS: PeriodKind[] = ["year", "month", "30d", "custom"];

export default function RankingsPage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const { state, update, sp } = useRankingsParams(today);
  const exerciseType = ACTIVITY_TYPES.find((a) => a.key === state.type)?.exerciseType ?? "";
  const { data, loading, error, reload } = useApi(
    (force) => getJson<RankingsResponse>("/api/v1/rankings", { from: state.from, to: state.to, type: exerciseType, refresh: force ? "true" : undefined }),
    [state.from, state.to, exerciseType],
  );

  const metrics = metricsForType(state.type);
  const sortMetric = metricByKey(state.sort);

  const rows = useMemo(() => {
    const items = [...(data?.items ?? [])];
    const dir = sortMetric?.lowerIsBetter ? 1 : -1;
    items.sort((a, b) => {
      const x = a.metrics?.[state.sort] ?? null;
      const y = b.metrics?.[state.sort] ?? null;
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x - y) * dir;
    });
    return state.limit === "all" ? items : items.slice(0, Number(state.limit));
  }, [data, state.sort, state.limit, sortMetric]);

  const year = Number(state.from.slice(0, 4));
  const shift = (dir: -1 | 1) => {
    if (state.period === "year") update({ year: String(year + dir) });
    else if (state.period === "month") {
      const d = new Date(Date.UTC(Number(state.from.slice(0, 4)), Number(state.from.slice(5, 7)) - 1 + dir, 1));
      update({ month: d.toISOString().slice(0, 7) });
    } else if (state.period === "30d") update({ end: addDays(state.to, 30 * dir) > today ? today : addDays(state.to, 30 * dir) });
    else {
      const span = diffDays(state.from, state.to) + 1;
      let to = addDays(state.to, span * dir);
      if (to > today) to = today;
      update({ from: addDays(to, -(span - 1)), to });
    }
  };
  const nextDisabled = state.to >= today;
  const label =
    state.period === "year" ? String(year)
    : state.period === "month" ? fmtDate(state.from, prefs, { day: undefined })
    : `${fmtDate(state.from, prefs)} – ${fmtDate(state.to, prefs)}`;

  const setPeriod = (p: PeriodKind) => update({ period: p, from: state.from, to: state.to, year: String(year), month: state.from.slice(0, 7), end: state.to }, p === "custom" ? [] : ["from", "to"]);
  const setCol = (i: number, key: string) => {
    const cols = [...state.cols];
    const dup = cols.indexOf(key);
    if (dup >= 0) cols[dup] = cols[i]; // swap
    const old = cols[i];
    cols[i] = key;
    update({ cols: cols.join(","), sort: state.sort === old ? key : state.sort });
  };
  const setType = (type: string) => update({ type, cols: "", sort: "" });

  const customRange = (key: "from" | "to", v: string) => {
    let from = key === "from" ? v : state.from;
    let to = key === "to" ? v : state.to;
    if (!from || !to) return;
    if (to > today) to = today;
    if (from > to) from = to;
    if (diffDays(from, to) > 365) { if (key === "from") to = addDays(from, 365) > today ? today : addDays(from, 365); else from = addDays(to, -365); }
    update({ from, to });
  };

  return (
    <main className="page">
      <div className="rk-head">
        <h1>{t("rankings.title")}</h1>
        <button className="btn" onClick={reload}>↻ {t("rankings.refresh")}</button>
      </div>
      <div className="rk-bar">
        <span>
          <span className="rk-label">{t("rankings.filters.period")}</span>
          <span className="rk-seg">
            {PERIODS.map((p) => <button key={p} className={p === state.period ? "on" : ""} onClick={() => setPeriod(p)}>{t(`rankings.filters.${p}`)}</button>)}
          </span>
        </span>
        <span className="rk-range">
          <button className="btn" onClick={() => shift(-1)} aria-label={t("rankings.filters.prev")}>◀</button>
          <strong>{label}</strong>
          <button className="btn" disabled={nextDisabled} onClick={() => shift(1)} aria-label={t("rankings.filters.next")}>▶</button>
        </span>
        {state.period === "custom" && (
          <span className="rk-range" title={t("rankings.filters.max_year_note")}>
            <DatePicker mode="date" ariaLabel={t("rankings.filters.from")} value={state.from} max={state.to} onConfirm={(v) => customRange("from", v)} />
            –
            <DatePicker mode="date" ariaLabel={t("rankings.filters.to")} value={state.to} max={today} onConfirm={(v) => customRange("to", v)} />
          </span>
        )}
      </div>
      <div className="rk-bar">
        <label>
          <span className="rk-label">{t("rankings.filters.activity_type")}</span>
          <select value={state.type} onChange={(e) => setType(e.target.value)}>
            {ACTIVITY_TYPES.map((a) => <option key={a.key} value={a.key}>{t(a.labelKey)}</option>)}
          </select>
        </label>
        <label>
          <span className="rk-label">{t("rankings.filters.sort_by")}</span>
          <select value={state.sort} onChange={(e) => update({ sort: e.target.value })}>
            {state.cols.map((c, i) => <option key={c} value={c}>{t("rankings.filters.column_n", { n: i + 1 })} ({t(metricByKey(c)!.labelKey)})</option>)}
          </select>
        </label>
        <span>
          <span className="rk-label">{t("rankings.filters.limit")}</span>
          <span className="rk-seg">
            {(["10", "25", "all"] as Limit[]).map((l) => (
              <button key={l} className={l === state.limit ? "on" : ""} onClick={() => update({ limit: l })}>{l === "all" ? t("rankings.filters.all") : t("rankings.filters.top_n", { n: l })}</button>
            ))}
          </span>
        </span>
      </div>

      {error && <p className="error">{t("common.error")}</p>}
      <div className="rk-table-wrap">
        <table className="rk-table">
          <thead>
            <tr>
              <th>{t("rankings.table.rank")}</th>
              <th>{t("rankings.table.display_name")}</th>
              <th>{t("rankings.table.date")}</th>
              {state.cols.map((c, i) => (
                <th key={i}>
                  <select value={c} onChange={(e) => setCol(i, e.target.value)} aria-label={t("rankings.filters.column_n", { n: i + 1 })}>
                    {metrics.map((m) => <option key={m.key} value={m.key}>{t(m.labelKey)}</option>)}
                  </select>
                  <button className={`rk-sort${state.sort === c ? " on" : ""}`} onClick={() => update({ sort: c })} aria-label={t("rankings.filters.sort_by")}>
                    {state.sort === c ? (metricByKey(c)?.lowerIsBetter ? "↑" : "↓") : "⇅"}
                  </button>
                </th>
              ))}
              <th>{t("rankings.table.action")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.activityId}>
                <td>{MEDALS[i] ?? ""}{i + 1}</td>
                <td className="name">{r.name}</td>
                <td>{fmtDate(r.startTime, prefs)}</td>
                {state.cols.map((c) => {
                  const v = r.metrics?.[c];
                  return <td key={c} className="num">{v == null ? "—" : metricByKey(c)!.format(v, prefs)}</td>;
                })}
                <td><Link to={{ pathname: `/activities/${r.activityId}` }} state={{ from: `/rankings?${sp.toString()}` }}>{t("rankings.table.view")} →</Link></td>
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
