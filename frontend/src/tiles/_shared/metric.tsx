import { Bar, BarChart, Cell, ComposedChart, Area, AreaChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { t } from "../../i18n";
import type { DailySummary, DayAggregate } from "../../api/types";
import type { GoalKey } from "../../settings/SettingsContext";
import { fmtDate, fmtNumber } from "../../utils/format";
import type { Prefs } from "../../utils/format";
import type { HomeTileData, ModalContentProps, SummariesTileData, TileDefinition, TileProps } from "../types";
import { Delta, Empty, Progress, Shell, Stat, fmtHourLabel, gridProps, mean, minutesOfDay, present, sum, usePrefs } from "./common";

/** Generic cumulative-metric tile (steps / distance). Native units: steps, or millimeters. */
export interface MetricSpec {
  id: "steps" | "distance";
  goalKey: GoalKey;
  field: "stepsSoFar" | "distanceSoFar";
  dayVal: (d: DayAggregate) => number | null;
  goalToNative: (g: number) => number;
  toDisplay: (native: number, p: Prefs) => number;
  fmt: (native: number | null | undefined, p: Prefs) => string;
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
const COLOR = "var(--accent)";

function CumChart({ series, goal, spec, compact }: { series: Series; goal: number | null; spec: MetricSpec; compact?: boolean }) {
  const p = usePrefs();
  if (!series.cum.length) return <Empty />;
  const g = goal != null ? spec.toDisplay(spec.goalToNative(goal), p) : null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={series.cum} margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="m" type="number" domain={[0, 1440]} ticks={xTicks} tickFormatter={(m: number) => fmtHourLabel(m, p)} hide={compact} />
        <YAxis hide={compact} domain={[0, (max: number) => Math.max(max, g ?? 0) * 1.05]} width={44} tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)} />
        {!compact && <Tooltip labelFormatter={(m) => fmtHourLabel(Number(m), p)} formatter={(v) => [spec.fmtDisplay(Number(v), p), ""]} />}
        {g != null && <ReferenceLine y={g} stroke="#ea4335" strokeDasharray="5 4" />}
        <Area type="monotone" dataKey="v" stroke={COLOR} fill={COLOR} fillOpacity={0.25} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function HourlyChart({ series, spec }: { series: Series; spec: MetricSpec }) {
  const p = usePrefs();
  if (!series.cum.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={series.hourly} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" tickFormatter={(m: number) => fmtHourLabel(m, p)} interval={3} />
        <YAxis width={44} tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)} />
        <Tooltip labelFormatter={(m) => fmtHourLabel(Number(m), p)} formatter={(v) => [spec.fmtDisplay(Number(v), p), ""]} />
        <Bar dataKey="v" fill={COLOR} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

interface SumStats {
  rows: { date: string; label: string; v: number | null; goal: number | null; met: boolean }[];
  total: number;
  avg: number | null;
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
  const best = vals.reduce<SumStats["best"]>((b, r) => (!b || r.v > b.v ? { date: r.date, v: r.v } : b), null);
  return { rows, total: sum(vals.map((r) => r.v)), avg: mean(vals.map((r) => r.v)), n: vals.length, met: rows.filter((r) => r.met).length, best };
}

function DailyBars({ st, spec, compact }: { st: SumStats; spec: MetricSpec; compact?: boolean }) {
  const p = usePrefs();
  if (!st.n) return <Empty />;
  const data = st.rows.map((r) => ({
    label: r.label,
    v: r.v == null ? null : spec.toDisplay(r.v, p),
    goal: r.goal == null ? null : spec.toDisplay(r.goal, p),
    met: r.met,
  }));
  const avg = st.avg != null ? spec.toDisplay(st.avg, p) : null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="label" hide={compact} minTickGap={20} />
        <YAxis hide={compact} width={44} tickFormatter={(v: number) => fmtNumber(v, p, v < 10 && spec.id === "distance" ? 1 : 0)} />
        {!compact && <Tooltip formatter={(v) => [spec.fmtDisplay(Number(v), p), ""]} />}
        <Bar dataKey="v" isAnimationActive={false}>
          {data.map((d, i) => (
            <Cell key={i} fill={COLOR} fillOpacity={d.met ? 1 : 0.4} />
          ))}
        </Bar>
        <Line dataKey="goal" type="stepAfter" stroke="#ea4335" strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
        {avg != null && <ReferenceLine y={avg} stroke="#fbbc04" strokeDasharray="2 3" />}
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
    return (
      <>
        <div className="tl-big">{spec.fmt(series.total, p)}</div>
        <div className="tl-sub">{goal != null ? t("tiles.common.goal", { goal: spec.fmt(gn, p) }) : t("tiles.common.no_goal")}{big && pct != null ? ` • ${Math.round(pct)}%` : ""}</div>
        {!big && <Progress pct={pct} />}
        {!big && <div className="tl-sub">{pct != null ? `${Math.round(pct)}%` : "—"}</div>}
      </>
    );
  }

  function SumInfo({ data, st }: { data: SummariesTileData; st: SumStats }) {
    const p = usePrefs();
    const prev = sumStats(data.prevDays, spec, data.goalOn, p);
    return (
      <>
        <div className="tl-big">{spec.fmt(st.avg, p)}</div>
        <div className="tl-sub">{t("tiles.common.daily_average")}</div>
        <div className="tl-sub">{t("tiles.common.total")}: {spec.fmt(st.n ? st.total : null, p)}</div>
        <Delta cur={st.avg} prev={prev.n ? prev.avg : null} />
        <div className="tl-sub">{t("tiles.common.goal_met_days", { met: st.met, total: st.n })}</div>
      </>
    );
  }

  const Tile = ({ size, data, onOpen }: TileProps) => {
    const p = usePrefs();
    if (data.mode === "home") {
      const series = buildSeries(data.summary, spec, p);
      const goal = data.goal(spec.goalKey);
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
                <CumChart series={series} goal={goal} spec={spec} compact />
              </div>
            </div>
          </Shell>
        );
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <HomeInfo data={data} series={series} big />
          <div className="tl-chart">
            <CumChart series={series} goal={goal} spec={spec} />
          </div>
        </Shell>
      );
    }
    const st = sumStats(data.days, spec, data.goalOn, p);
    if (size === "1x1")
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <SumInfo data={data} st={st} />
        </Shell>
      );
    return (
      <Shell title={t(titleKey)} size={size} onClick={onOpen}>
        <div className="tl-row" style={size === "2x2" ? { flexDirection: "column" } : undefined}>
          <div className="tl-col" style={size === "2x1" ? { flex: "0 0 42%" } : undefined}>
            <SumInfo data={data} st={st} />
          </div>
          <div className="tl-chart">
            <DailyBars st={st} spec={spec} compact={size === "2x1"} />
          </div>
        </div>
      </Shell>
    );
  };

  const Modal = ({ data }: ModalContentProps) => {
    const p = usePrefs();
    if (data.mode === "home") {
      const series = buildSeries(data.summary, spec, p);
      const goal = data.goal(spec.goalKey);
      const gn = goal != null ? spec.goalToNative(goal) : null;
      const pct = series.total != null && gn ? (series.total / gn) * 100 : null;
      const active = series.hourly.filter((h) => h.v > 0);
      const top = active.reduce<{ label: number; v: number } | null>((b, h) => (!b || h.v > b.v ? h : b), null);
      const exDist = sum((data.summary?.exercises ?? []).map((e) => Number(e.metricsSummary?.distanceMillimeters) || 0));
      return (
        <div className="tl-modal">
          <div className="tl-stats">
            <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(series.total, p)} />
            <Stat label={t("tiles.common.daily_goal")} value={pct != null ? `${Math.round(pct)}%` : "—"} />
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
          <div className="tl-chart-fixed"><CumChart series={series} goal={goal} spec={spec} /></div>
          <div className="tl-section">{t("tiles.common.hourly_chart")}</div>
          <div className="tl-chart-fixed"><HourlyChart series={series} spec={spec} /></div>
        </div>
      );
    }
    const st = sumStats(data.days, spec, data.goalOn, p);
    const prev = sumStats(data.prevDays, spec, data.goalOn, p);
    const actSum = sum(data.days.map((d) => d.activityDistanceMm ?? 0));
    const totMm = sum(data.days.map((d) => d.distanceMm ?? 0));
    const actPct = totMm > 0 ? Math.round((Math.min(actSum, totMm) / totMm) * 100) : null;
    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat label={t("tiles.common.daily_average")} value={spec.fmt(st.avg, p)} />
          <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(st.n ? st.total : null, p)} />
          <Stat label={t("tiles.common.days_goal_met")} value={st.n ? `${st.met}/${st.n} - ${Math.round((st.met / st.n) * 100)}%` : "—"} />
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
