import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DailySummary, DayAggregate } from "../../api/types";
import { t } from "../../i18n";
import type { NumericGoalKey } from "../../settings/SettingsContext";
import { chartHoverIndex } from "../../utils/charts";
import { fmtAvg, fmtDate, fmtNumber } from "../../utils/format";
import type { Prefs } from "../../utils/format";
import type { HomeTileData, ModalContentProps, SummariesTileData, TileDefinition, TileProps } from "../types";
import {
  Delta,
  Empty,
  GOAL_MET_COLOR,
  GOAL_MISSED_COLOR,
  Progress,
  Shell,
  Stat,
  fmtHourLabel,
  gridProps,
  mean,
  minutesOfDay,
  present,
  sum,
  tooltipStyle,
  usePrefs,
} from "./common";

/** Generic cumulative-metric tile (steps / distance). Native units: steps, or millimeters. */
export interface MetricSpec {
  id: "steps" | "distance";
  goalKey: NumericGoalKey;
  field: "stepsSoFar" | "distanceSoFar";
  dayVal: (d: DayAggregate) => number | null;
  goalToNative: (g: number) => number;
  toDisplay: (native: number, p: Prefs) => number;
  fmt: (native: number | null | undefined, p: Prefs) => string;
  fmtAvg: (native: number | null | undefined, p: Prefs) => string;
  fmtDisplay: (display: number, p: Prefs) => string;
}

interface Series {
  cum: { m: number; v: number }[];
  hourly: { h: number; label: number; v: number }[];
  total: number | null;
}

function buildSeries(s: DailySummary | null, spec: MetricSpec, p: Prefs): Series {
  const pts = [...(s?.dailyStats?.timePoints ?? [])].sort((a, b) => a.endTime.localeCompare(b.endTime));
  if (!pts.length) return { cum: [], hourly: [], total: null };
  const cum: Series["cum"] = [{ m: 0, v: 0 }];
  const hours = new Array(24).fill(0);
  let prev = 0;
  let max = 0;
  for (const pt of pts) {
    const val = Number(pt[spec.field]) || 0;
    max = Math.max(max, val);
    let m = minutesOfDay(pt.endTime, p.timezone);
    if (m === 0) m = 1440;
    cum.push({ m, v: spec.toDisplay(val, p) });
    const start = Math.floor(minutesOfDay(pt.startTime, p.timezone) / 60) % 24;
    hours[start] += Math.max(0, val - prev);
    prev = val;
  }
  return { cum, hourly: hours.map((v, h) => ({ h, label: h * 60, v: spec.toDisplay(v, p) })), total: max };
}

const xTicks = [0, 360, 720, 1080, 1440];
const hourlyTicks = [0, 360, 720, 1080];

function CumChart({
  series,
  goal,
  goalMet,
  spec,
  compact,
  hoverHour,
  onHoverHour,
}: {
  series: Series;
  goal: number | null;
  goalMet: boolean | null;
  spec: MetricSpec;
  compact?: boolean;
  hoverHour?: number | null;
  onHoverHour?: (h: number | null) => void;
}) {
  const p = usePrefs();
  if (!series.cum.length) return <Empty />;
  const g = goal != null ? spec.toDisplay(spec.goalToNative(goal), p) : null;
  const strokeColor = goalMet === true ? GOAL_MET_COLOR : goalMet === false ? GOAL_MISSED_COLOR : "var(--accent)";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={series.cum}
        margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}
        onMouseMove={
          onHoverHour
            ? (e) => {
                const di = chartHoverIndex(e, series.cum.length);
                if (di != null) {
                  const m = series.cum[di].m;
                  onHoverHour(m >= 1440 ? 23 : Math.floor(m / 60));
                }
              }
            : undefined
        }
        onMouseLeave={onHoverHour ? () => onHoverHour(null) : undefined}
      >
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="m" type="number" domain={[0, 1440]} ticks={xTicks} tickFormatter={(m: number) => fmtHourLabel(m, p)} hide={compact} />
        <YAxis
          hide={compact}
          domain={[0, (max: number) => Math.max(max, g ?? 0) * 1.05]}
          width={44}
          tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)}
        />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(m) => fmtHourLabel(Number(m), p)}
            formatter={(v) => [spec.fmtDisplay(Number(v), p), t(`tiles.${spec.id}.title`)]}
          />
        )}
        {!compact && hoverHour != null && (
          <ReferenceArea x1={hoverHour * 60} x2={(hoverHour + 1) * 60} fill="var(--accent)" fillOpacity={0.18} />
        )}
        {g != null && (
          <ReferenceLine
            y={g}
            stroke={GOAL_MET_COLOR}
            strokeDasharray="5 4"
            label={!compact ? { value: t("tiles.common.daily_goal"), position: "insideTopLeft", fontSize: 10, fill: GOAL_MET_COLOR } : undefined}
          />
        )}
        <Area type="monotone" dataKey="v" stroke={strokeColor} fill={strokeColor} fillOpacity={0.25} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function HourlyChart({
  series,
  spec,
  hoverHour,
  onHoverHour,
}: {
  series: Series;
  spec: MetricSpec;
  hoverHour?: number | null;
  onHoverHour?: (h: number | null) => void;
}) {
  const p = usePrefs();
  if (!series.cum.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={series.hourly}
        margin={{ top: 6, right: 8, left: -10, bottom: 0 }}
        onMouseMove={
          onHoverHour
            ? (e) => {
                const di = chartHoverIndex(e, series.hourly.length);
                if (di != null) onHoverHour(series.hourly[di].h);
              }
            : undefined
        }
        onMouseLeave={onHoverHour ? () => onHoverHour(null) : undefined}
      >
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" ticks={hourlyTicks} tickFormatter={(m: number) => fmtHourLabel(m, p)} />
        <YAxis width={44} tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: "var(--accent)" }}
          labelFormatter={(m) => `${fmtHourLabel(Number(m), p)} – ${fmtHourLabel(Number(m) + 60, p)}`}
          formatter={(v) => [spec.fmtDisplay(Number(v), p), t("tiles.common.hourly_chart")]}
        />
        <Bar dataKey="v" fill="var(--accent)" isAnimationActive={false}>
          {series.hourly.map((h) => (
            <Cell
              key={h.h}
              fill="var(--accent)"
              fillOpacity={hoverHour != null && hoverHour !== h.h ? 0.35 : 0.9}
              stroke={hoverHour === h.h ? "CanvasText" : "none"}
              strokeWidth={hoverHour === h.h ? 1 : 0}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

interface SumStats {
  rows: { date: string; label: string; v: number | null; goal: number | null; met: boolean }[];
  total: number;
  avg: number | null;
  avgGoal: number | null;
  n: number;
  met: number;
  best: { date: string; v: number } | null;
}
function sumStats(days: DayAggregate[], spec: MetricSpec, goalOn: SummariesTileData["goalOn"], p: Prefs): SumStats {
  const rows = days.map((d) => {
    const v = spec.dayVal(d);
    const g = goalOn(spec.goalKey, d.date);
    const gn = g != null ? spec.goalToNative(g) : null;
    return { date: d.date, label: fmtDate(d.date, p, { year: undefined }), v, goal: gn, met: present(v) && gn != null && v >= gn };
  });
  const vals = rows.filter((r) => present(r.v)) as (typeof rows[number] & { v: number })[];
  const goalVals = rows.filter((r) => r.goal != null).map((r) => r.goal!);
  const best = vals.reduce<SumStats["best"]>((b, r) => (!b || r.v > b.v ? { date: r.date, v: r.v } : b), null);
  return {
    rows,
    total: sum(vals.map((r) => r.v)),
    avg: mean(vals.map((r) => r.v)),
    avgGoal: mean(goalVals),
    n: vals.length,
    met: rows.filter((r) => r.met).length,
    best,
  };
}

function DailyBars({ st, spec, compact }: { st: SumStats; spec: MetricSpec; compact?: boolean }) {
  const p = usePrefs();
  if (!st.n) return <Empty />;
  const data = st.rows.map((r) => ({
    label: r.label,
    v: r.v == null ? null : spec.toDisplay(r.v, p),
    goal: r.goal == null ? null : spec.toDisplay(r.goal, p),
    hasGoal: r.goal != null,
    met: r.met,
  }));
  const avg = st.avg != null ? spec.toDisplay(st.avg, p) : null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="label" hide={compact} minTickGap={20} />
        <YAxis hide={compact} width={44} tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)} />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v, name) => [spec.fmtDisplay(Number(v), p), String(name)]}
          />
        )}
        <Bar dataKey="v" name={t(`tiles.${spec.id}.title`)} isAnimationActive={false}>
          {data.map((d, i) => (
            <Cell
              key={i}
              fill={d.hasGoal ? (d.met ? GOAL_MET_COLOR : GOAL_MISSED_COLOR) : "var(--accent)"}
              fillOpacity={0.85}
            />
          ))}
        </Bar>
        <Line dataKey="goal" name={t("tiles.common.daily_goal")} type="stepAfter" stroke={GOAL_MET_COLOR} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
        {avg != null && (
          <ReferenceLine
            y={avg}
            stroke="currentColor"
            strokeOpacity={0.65}
            strokeDasharray="2 3"
            label={!compact ? { value: `${t("tiles.common.daily_average")} ${spec.fmtAvg(st.avg, p)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" } : undefined}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function makeMetricTile(spec: MetricSpec, extra?: (data: SummariesTileData | HomeTileData) => void): TileDefinition {
  void extra;
  const titleKey = `tiles.${spec.id}.title`;

  function HomeInfo({ data, series, big }: { data: HomeTileData; series: Series; big?: boolean }) {
    const p = usePrefs();
    const goal = data.goal(spec.goalKey);
    const gn = goal != null ? spec.goalToNative(goal) : null;
    const pct = series.total != null && gn ? (series.total / gn) * 100 : null;
    const goalCls = pct == null ? "" : pct >= 100 ? "goal-met" : "goal-missed";
    return (
      <>
        <div className="tl-big">{spec.fmt(series.total, p)}</div>
        <div className="tl-sub">
          {goal != null ? t("tiles.common.goal", { goal: spec.fmt(gn, p) }) : t("tiles.common.no_goal")}
          {big && pct != null && <span className={goalCls || undefined}> • {Math.round(pct)}%</span>}
        </div>
        {!big && <Progress pct={pct} />}
        {!big && <div className={`tl-sub ${goalCls}`}>{pct != null ? `${Math.round(pct)}%` : "—"}</div>}
      </>
    );
  }

  function SumInfo({ data, st }: { data: SummariesTileData; st: SumStats }) {
    const p = usePrefs();
    const prev = sumStats(data.prevDays, spec, data.goalOn, p);
    const avgMet = st.avg != null && st.avgGoal != null ? st.avg >= st.avgGoal : null;
    const avgCls = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
    const metCls = st.n > 0 && st.avgGoal != null ? (st.met === st.n ? "goal-met" : st.met === 0 ? "goal-missed" : "") : "";
    return (
      <>
        <div className={`tl-big ${avgCls}`}>{spec.fmtAvg(st.avg, p)}</div>
        <div className="tl-sub">{t("tiles.common.daily_average")} • {t("tiles.common.total")}: {spec.fmt(st.n ? st.total : null, p)}</div>
        <Delta cur={st.avg} prev={prev.n ? prev.avg : null} />
        <div className={`tl-sub${metCls ? ` ${metCls}` : ""}`}>{t("tiles.common.goal_met_days", { met: st.met, total: st.n })}</div>
      </>
    );
  }

  const Tile = ({ size, data, onOpen }: TileProps) => {
    const p = usePrefs();
    if (data.mode === "home") {
      const series = buildSeries(data.summary, spec, p);
      const goal = data.goal(spec.goalKey);
      const gn = goal != null ? spec.goalToNative(goal) : null;
      const goalMet = series.total != null && gn != null ? series.total >= gn : null;
      if (size === "1x1")
        return (
          <Shell title={t(titleKey)} size={size} onClick={onOpen}>
            <HomeInfo data={data} series={series} />
          </Shell>
        );
      if (size === "2x1")
        return (
          <Shell title={t(titleKey)} size={size} onClick={onOpen}>
            <div className="tl-row">
              <div className="tl-col fixed">
                <HomeInfo data={data} series={series} />
              </div>
              <div className="tl-chart">
                <CumChart series={series} goal={goal} goalMet={goalMet} spec={spec} compact />
              </div>
            </div>
          </Shell>
        );
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <HomeInfo data={data} series={series} big />
          <div className="tl-chart">
            <CumChart series={series} goal={goal} goalMet={goalMet} spec={spec} />
          </div>
        </Shell>
      );
    }

    const st = sumStats(data.days, spec, data.goalOn, p);
    const prev = sumStats(data.prevDays, spec, data.goalOn, p);
    if (size === "1x1")
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <SumInfo data={data} st={st} />
        </Shell>
      );
    if (size === "2x2") {
      const avgMet = st.avg != null && st.avgGoal != null ? st.avg >= st.avgGoal : null;
      const avgCls = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
      const metCls = st.n > 0 && st.avgGoal != null ? (st.met === st.n ? "goal-met" : st.met === 0 ? "goal-missed" : undefined) : undefined;
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <div className="tl-sub" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <strong style={{ fontSize: 20 }} className={avgCls || undefined}>{spec.fmtAvg(st.avg, p)}</strong>
            <Delta cur={st.avg} prev={prev.n ? prev.avg : null} />
          </div>
          <div className="tl-sub" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>{t("tiles.common.total")}: {spec.fmt(st.n ? st.total : null, p)}</span>
            <span className={metCls}>
              {t("tiles.common.goal_met_days", { met: st.met, total: st.n })}
            </span>
          </div>
          <div className="tl-chart">
            <DailyBars st={st} spec={spec} />
          </div>
        </Shell>
      );
    }
    return (
      <Shell title={t(titleKey)} size={size} onClick={onOpen}>
        <div className="tl-row">
          <div className="tl-col fixed">
            <SumInfo data={data} st={st} />
          </div>
          <div className="tl-chart">
            <DailyBars st={st} spec={spec} compact />
          </div>
        </div>
      </Shell>
    );
  };

  function HomeModal({ data }: { data: HomeTileData }) {
    const p = usePrefs();
    const [hoverHour, setHoverHour] = useState<number | null>(null);
    const series = buildSeries(data.summary, spec, p);
    const goal = data.goal(spec.goalKey);
    const gn = goal != null ? spec.goalToNative(goal) : null;
    const pct = series.total != null && gn ? (series.total / gn) * 100 : null;
    const goalMet = series.total != null && gn != null ? series.total >= gn : null;
    const goalCls = goalMet == null ? undefined : goalMet ? "goal-met" : "goal-missed";
    const active = series.hourly.filter((h) => h.v > 0);
    const top = active.reduce<{ label: number; v: number } | null>((b, h) => (!b || h.v > b.v ? h : b), null);
    const exDist = sum((data.summary?.exercises ?? []).map((e) => Number(e.metricsSummary?.distanceMillimeters) || 0));
    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(series.total, p)} valueClassName={goalCls} />
          <Stat label={t("tiles.common.daily_goal")} value={pct != null ? `${Math.round(pct)}%` : "—"} valueClassName={goalCls} />
          {spec.id === "steps" ? (
            <>
              <Stat label={t("tiles.steps.active_hours")} value={series.total != null ? active.length : "—"} />
              <Stat label={t("tiles.steps.most_active_hour")} value={top ? fmtHourLabel(top.label, p) : "—"} />
            </>
          ) : (
            <>
              <Stat label={t("tiles.distance.from_activities")} value={series.total != null ? spec.fmt(Math.min(exDist, series.total), p) : "—"} />
              <Stat label={t("tiles.distance.background_movement")} value={series.total != null ? spec.fmt(Math.max(0, series.total - exDist), p) : "—"} />
            </>
          )}
        </div>
        <div className="tl-section">{t("tiles.common.cumulative_chart", { name: t(titleKey) })}</div>
        <div className="tl-chart-fixed">
          <CumChart series={series} goal={goal} goalMet={goalMet} spec={spec} hoverHour={hoverHour} onHoverHour={setHoverHour} />
        </div>
        <div className="tl-section">{t("tiles.common.hourly_chart")}</div>
        <div className="tl-chart-fixed">
          <HourlyChart series={series} spec={spec} hoverHour={hoverHour} onHoverHour={setHoverHour} />
        </div>
      </div>
    );
  }

  const Modal = ({ data }: ModalContentProps) => {
    const p = usePrefs();
    if (data.mode === "home") {
      return <HomeModal data={data} />;
    }
    const st = sumStats(data.days, spec, data.goalOn, p);
    const prev = sumStats(data.prevDays, spec, data.goalOn, p);
    const actSum = sum(data.days.map((d) => d.activityDistanceMm ?? 0));
    const totMm = sum(data.days.map((d) => d.distanceMm ?? 0));
    const actPct = totMm > 0 ? Math.round((Math.min(actSum, totMm) / totMm) * 100) : null;
    const avgMet = st.avg != null && st.avgGoal != null ? st.avg >= st.avgGoal : null;
    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat
            label={t("tiles.common.daily_average")}
            value={spec.fmtAvg(st.avg, p)}
            valueClassName={avgMet == null ? undefined : avgMet ? "goal-met" : "goal-missed"}
          />
          <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(st.n ? st.total : null, p)} />
          <Stat
            label={t("tiles.common.days_goal_met")}
            value={st.n ? `${st.met}/${st.n} (${fmtAvg((st.met / st.n) * 100, p, 2)}%)` : "—"}
            valueClassName={st.n > 0 && st.avgGoal != null ? (st.met === st.n ? "goal-met" : st.met === 0 ? "goal-missed" : undefined) : undefined}
          />
          <Stat
            label={t(spec.id === "steps" ? "tiles.common.best_day" : "tiles.distance.longest_day")}
            value={st.best ? `${fmtDate(st.best.date, p)} · ${spec.fmt(st.best.v, p)}` : "—"}
          />
          {spec.id === "distance" && (
            <Stat label={t("tiles.distance.split")} value={actPct != null ? t("tiles.distance.split_value", { act: actPct, bg: 100 - actPct }) : "—"} />
          )}
          <Stat label={t("tiles.common.delta_vs_previous")} value={<Delta cur={st.avg} prev={prev.n ? prev.avg : null} />} />
        </div>
        <div className="tl-chart-fixed" style={{ height: 300 }}><DailyBars st={st} spec={spec} /></div>
      </div>
    );
  };

  return { id: spec.id, titleKey, sizes: ["1x1", "2x1", "2x2"], Tile, Modal };
}
