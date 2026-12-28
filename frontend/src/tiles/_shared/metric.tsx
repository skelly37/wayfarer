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
import { formatAverage, formatDate, formatNumber } from "../../utils/format";
import type { UserPreferences } from "../../utils/format";
import type { HomeTileData, ModalContentProps, SummariesTileData, TileDefinition, TileProps } from "../types";
import {
  Delta,
  Empty,
  GOAL_MET_COLOR,
  GOAL_MISSED_COLOR,
  Progress,
  Shell,
  Stat,
  formatHourLabel,
  gridProps,
  mean,
  minutesOfDay,
  present,
  sum,
  tooltipStyle,
  usePreferences,
} from "./common";

/** Generic cumulative-metric tile (steps / distance). Native units: steps, or millimeters. */
export interface MetricSpec {
  id: "steps" | "distance";
  goalKey: NumericGoalKey;
  field: "stepsSoFar" | "distanceSoFar";
  dayVal: (day: DayAggregate) => number | null;
  goalToNative: (goal: number) => number;
  toDisplay: (native: number, preferences: UserPreferences) => number;
  fmt: (native: number | null | undefined, preferences: UserPreferences) => string;
  fmtAvg: (native: number | null | undefined, preferences: UserPreferences) => string;
  fmtDisplay: (display: number, preferences: UserPreferences) => string;
}

interface Series {
  cumulative: { minutes: number; value: number }[];
  hourly: { hour: number; label: number; value: number }[];
  total: number | null;
}

function buildSeries(summary: DailySummary | null, spec: MetricSpec, preferences: UserPreferences): Series {
  const points = [...(summary?.dailyStats?.timePoints ?? [])].sort((a, b) => a.endTime.localeCompare(b.endTime));
  if (!points.length) return { cumulative: [], hourly: [], total: null };
  const cumulative: Series["cumulative"] = [{ minutes: 0, value: 0 }];
  const hours = new Array(24).fill(0);
  let previous = 0;
  let max = 0;
  for (const point of points) {
    const val = Number(point[spec.field]) || 0;
    max = Math.max(max, val);
    let minutes = minutesOfDay(point.endTime, preferences.timezone);
    if (minutes === 0) minutes = 1440;
    cumulative.push({ minutes, value: spec.toDisplay(val, preferences) });
    const startHour = Math.floor(minutesOfDay(point.startTime, preferences.timezone) / 60) % 24;
    hours[startHour] += Math.max(0, val - previous);
    previous = val;
  }
  return {
    cumulative,
    hourly: hours.map((value, hour) => ({ hour, label: hour * 60, value: spec.toDisplay(value, preferences) })),
    total: max,
  };
}

const xTicks = [0, 360, 720, 1080, 1440];
const hourlyTicks = [0, 360, 720, 1080];

function CumulativeChart({
  series,
  goal,
  goalMet,
  spec,
  compact,
  loading,
  hoverHour,
  onHoverHour,
}: {
  series: Series;
  goal: number | null;
  goalMet: boolean | null;
  spec: MetricSpec;
  compact?: boolean;
  loading?: boolean;
  hoverHour?: number | null;
  onHoverHour?: (hour: number | null) => void;
}) {
  const preferences = usePreferences();
  if (!series.cumulative.length) return <Empty loading={loading} />;
  const goalDisplay = goal != null ? spec.toDisplay(spec.goalToNative(goal), preferences) : null;
  const strokeColor = goalMet === true ? GOAL_MET_COLOR : goalMet === false ? GOAL_MISSED_COLOR : "var(--accent)";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={series.cumulative}
        margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}
        onMouseMove={
          onHoverHour
            ? (event) => {
                const dataIndex = chartHoverIndex(event, series.cumulative.length);
                if (dataIndex != null) {
                  const minutes = series.cumulative[dataIndex].minutes;
                  onHoverHour(minutes >= 1440 ? 23 : Math.floor(minutes / 60));
                }
              }
            : undefined
        }
        onMouseLeave={onHoverHour ? () => onHoverHour(null) : undefined}
      >
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis
          dataKey="minutes"
          type="number"
          domain={[0, 1440]}
          ticks={xTicks}
          tickFormatter={(minutes: number) => formatHourLabel(minutes, preferences)}
          hide={compact}
        />
        <YAxis
          hide={compact}
          domain={[0, (max: number) => Math.max(max, goalDisplay ?? 0) * 1.05]}
          width={44}
          tickFormatter={(value: number) => formatNumber(value, preferences, value < 10 && spec.id === "distance" ? 1 : 0)}
        />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(minutes) => formatHourLabel(Number(minutes), preferences)}
            formatter={(value) => [spec.fmtDisplay(Number(value), preferences), t(`tiles.${spec.id}.title`)]}
          />
        )}
        {!compact && hoverHour != null && (
          <ReferenceArea x1={hoverHour * 60} x2={(hoverHour + 1) * 60} fill="var(--accent)" fillOpacity={0.18} />
        )}
        {goalDisplay != null && (
          <ReferenceLine
            y={goalDisplay}
            stroke={GOAL_MET_COLOR}
            strokeDasharray="5 4"
            label={!compact ? { value: t("tiles.common.daily_goal"), position: "insideTopLeft", fontSize: 10, fill: GOAL_MET_COLOR } : undefined}
          />
        )}
        <Area type="monotone" dataKey="value" stroke={strokeColor} fill={strokeColor} fillOpacity={0.25} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function HourlyChart({
  series,
  spec,
  loading,
  hoverHour,
  onHoverHour,
}: {
  series: Series;
  spec: MetricSpec;
  loading?: boolean;
  hoverHour?: number | null;
  onHoverHour?: (hour: number | null) => void;
}) {
  const preferences = usePreferences();
  if (!series.cumulative.length) return <Empty loading={loading} />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={series.hourly}
        margin={{ top: 6, right: 8, left: -10, bottom: 0 }}
        onMouseMove={
          onHoverHour
            ? (event) => {
                const dataIndex = chartHoverIndex(event, series.hourly.length);
                if (dataIndex != null) onHoverHour(series.hourly[dataIndex].hour);
              }
            : undefined
        }
        onMouseLeave={onHoverHour ? () => onHoverHour(null) : undefined}
      >
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" ticks={hourlyTicks} tickFormatter={(minutes: number) => formatHourLabel(minutes, preferences)} />
        <YAxis width={44} tickFormatter={(value: number) => formatNumber(value, preferences, value < 10 && spec.id === "distance" ? 1 : 0)} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: "var(--accent)" }}
          labelFormatter={(minutes) => `${formatHourLabel(Number(minutes), preferences)} – ${formatHourLabel(Number(minutes) + 60, preferences)}`}
          formatter={(value) => [spec.fmtDisplay(Number(value), preferences), t("tiles.common.hourly_chart")]}
        />
        <Bar dataKey="value" fill="var(--accent)" isAnimationActive={false}>
          {series.hourly.map((entry) => (
            <Cell
              key={entry.hour}
              fill="var(--accent)"
              fillOpacity={hoverHour != null && hoverHour !== entry.hour ? 0.35 : 0.9}
              stroke={hoverHour === entry.hour ? "CanvasText" : "none"}
              strokeWidth={hoverHour === entry.hour ? 1 : 0}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

interface SummaryStats {
  rows: { date: string; label: string; value: number | null; goal: number | null; met: boolean }[];
  total: number;
  avg: number | null;
  avgGoal: number | null;
  count: number;
  metCount: number;
  best: { date: string; value: number } | null;
}

function computeSummaryStats(days: DayAggregate[], spec: MetricSpec, goalOn: SummariesTileData["goalOn"], preferences: UserPreferences): SummaryStats {
  const rows = days.map((day) => {
    const value = spec.dayVal(day);
    const goal = goalOn(spec.goalKey, day.date);
    const goalNative = goal != null ? spec.goalToNative(goal) : null;
    return {
      date: day.date,
      label: formatDate(day.date, preferences, { year: undefined }),
      value,
      goal: goalNative,
      met: present(value) && goalNative != null && value >= goalNative,
    };
  });
  const presentRows = rows.filter((row) => present(row.value)) as (typeof rows[number] & { value: number })[];
  const goalValues = rows.filter((row) => row.goal != null).map((row) => row.goal!);
  const best = presentRows.reduce<SummaryStats["best"]>(
    (currentBest, row) => (!currentBest || row.value > currentBest.value ? { date: row.date, value: row.value } : currentBest),
    null,
  );
  return {
    rows,
    total: sum(presentRows.map((row) => row.value)),
    avg: mean(presentRows.map((row) => row.value)),
    avgGoal: mean(goalValues),
    count: presentRows.length,
    metCount: rows.filter((row) => row.met).length,
    best,
  };
}

function DailyBars({ stats, spec, compact, loading }: { stats: SummaryStats; spec: MetricSpec; compact?: boolean; loading?: boolean }) {
  const preferences = usePreferences();
  if (!stats.count) return <Empty loading={loading} />;
  const data = stats.rows.map((row) => ({
    label: row.label,
    value: row.value == null ? null : spec.toDisplay(row.value, preferences),
    goal: row.goal == null ? null : spec.toDisplay(row.goal, preferences),
    hasGoal: row.goal != null,
    met: row.met,
  }));
  const avgDisplay = stats.avg != null ? spec.toDisplay(stats.avg, preferences) : null;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="label" hide={compact} minTickGap={20} />
        <YAxis hide={compact} width={44} tickFormatter={(value: number) => formatNumber(value, preferences, value < 10 && spec.id === "distance" ? 1 : 0)} />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            itemStyle={{ color: "CanvasText" }}
            formatter={(value, name) => [spec.fmtDisplay(Number(value), preferences), String(name)]}
          />
        )}
        <Bar dataKey="value" name={t(`tiles.${spec.id}.title`)} fill="var(--accent)" isAnimationActive={false}>
          {data.map((entry, index) => (
            <Cell
              key={index}
              fill={entry.hasGoal ? (entry.met ? GOAL_MET_COLOR : GOAL_MISSED_COLOR) : "var(--accent)"}
              fillOpacity={0.85}
            />
          ))}
        </Bar>
        <Line dataKey="goal" name={t("tiles.common.daily_goal")} type="stepAfter" stroke={GOAL_MET_COLOR} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
        {avgDisplay != null && (
          <ReferenceLine
            y={avgDisplay}
            stroke="currentColor"
            strokeOpacity={0.65}
            strokeDasharray="2 3"
            label={!compact ? { value: `${t("tiles.common.daily_average")} ${spec.fmtAvg(stats.avg, preferences)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" } : undefined}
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
    const preferences = usePreferences();
    const goal = data.goal(spec.goalKey);
    const goalNative = goal != null ? spec.goalToNative(goal) : null;
    const goalPercent = series.total != null && goalNative ? (series.total / goalNative) * 100 : null;
    const goalClass = goalPercent == null ? "" : goalPercent >= 100 ? "goal-met" : "goal-missed";
    return (
      <>
        <div className="tile-value-primary">{spec.fmt(series.total, preferences)}</div>
        <div className="tile-subtitle">
          {goal != null ? t("tiles.common.goal", { goal: spec.fmt(goalNative, preferences) }) : t("tiles.common.no_goal")}
          {big && goalPercent != null && <span className={goalClass || undefined}> • {Math.round(goalPercent)}%</span>}
        </div>
        {!big && <Progress percent={goalPercent} />}
        {!big && <div className={`tile-subtitle ${goalClass}`}>{goalPercent != null ? `${Math.round(goalPercent)}%` : "—"}</div>}
      </>
    );
  }

  function SummaryInfo({ data, stats }: { data: SummariesTileData; stats: SummaryStats }) {
    const preferences = usePreferences();
    const prevStats = computeSummaryStats(data.prevDays, spec, data.goalOn, preferences);
    const avgMet = stats.avg != null && stats.avgGoal != null ? stats.avg >= stats.avgGoal : null;
    const avgClass = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
    const metClass = stats.count > 0 && stats.avgGoal != null ? (stats.metCount === stats.count ? "goal-met" : stats.metCount === 0 ? "goal-missed" : "") : "";
    return (
      <>
        <div className={`tile-value-primary ${avgClass}`}>{spec.fmtAvg(stats.avg, preferences)}</div>
        <div className="tile-subtitle">{t("tiles.common.daily_average")} • {t("tiles.common.total")}: {spec.fmt(stats.count ? stats.total : null, preferences)}</div>
        <Delta current={stats.avg} previous={prevStats.count ? prevStats.avg : null} />
        <div className={`tile-subtitle${metClass ? ` ${metClass}` : ""}`}>{t("tiles.common.goal_met_days", { met: stats.metCount, total: stats.count })}</div>
      </>
    );
  }

  const Tile = ({ size, data, onOpen }: TileProps) => {
    const preferences = usePreferences();
    if (data.mode === "home") {
      const series = buildSeries(data.summary, spec, preferences);
      const goal = data.goal(spec.goalKey);
      const goalNative = goal != null ? spec.goalToNative(goal) : null;
      const goalMet = series.total != null && goalNative != null ? series.total >= goalNative : null;
      if (size === "1x1")
        return (
          <Shell title={t(titleKey)} size={size} onClick={onOpen}>
            <HomeInfo data={data} series={series} />
          </Shell>
        );
      if (size === "2x1")
        return (
          <Shell title={t(titleKey)} size={size} onClick={onOpen}>
            <div className="tile-row">
              <div className="tile-column is-fixed">
                <HomeInfo data={data} series={series} />
              </div>
              <div className="tile-chart">
                <CumulativeChart series={series} goal={goal} goalMet={goalMet} spec={spec} compact loading={data.loading} />
              </div>
            </div>
          </Shell>
        );
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <HomeInfo data={data} series={series} big />
          <div className="tile-chart">
            <CumulativeChart series={series} goal={goal} goalMet={goalMet} spec={spec} loading={data.loading} />
          </div>
        </Shell>
      );
    }

    const stats = computeSummaryStats(data.days, spec, data.goalOn, preferences);
    const prevStats = computeSummaryStats(data.prevDays, spec, data.goalOn, preferences);
    if (size === "1x1")
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <SummaryInfo data={data} stats={stats} />
        </Shell>
      );
    if (size === "2x2") {
      const avgMet = stats.avg != null && stats.avgGoal != null ? stats.avg >= stats.avgGoal : null;
      const avgClass = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
      const metClass = stats.count > 0 && stats.avgGoal != null ? (stats.metCount === stats.count ? "goal-met" : stats.metCount === 0 ? "goal-missed" : undefined) : undefined;
      return (
        <Shell title={t(titleKey)} size={size} onClick={onOpen}>
          <div className="tile-subtitle" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <strong style={{ fontSize: 20, color: avgClass ? undefined : "CanvasText" }} className={avgClass || undefined}>{spec.fmtAvg(stats.avg, preferences)}</strong>
            <Delta current={stats.avg} previous={prevStats.count ? prevStats.avg : null} />
          </div>
          <div className="tile-subtitle" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>{t("tiles.common.total")}: {spec.fmt(stats.count ? stats.total : null, preferences)}</span>
            <span className={metClass}>
              {t("tiles.common.goal_met_days", { met: stats.metCount, total: stats.count })}
            </span>
          </div>
          <div className="tile-chart">
            <DailyBars stats={stats} spec={spec} loading={data.loading} />
          </div>
        </Shell>
      );
    }
    return (
      <Shell title={t(titleKey)} size={size} onClick={onOpen}>
        <div className="tile-row">
          <div className="tile-column is-fixed">
            <SummaryInfo data={data} stats={stats} />
          </div>
          <div className="tile-chart">
            <DailyBars stats={stats} spec={spec} compact loading={data.loading} />
          </div>
        </div>
      </Shell>
    );
  };

  function HomeModal({ data }: { data: HomeTileData }) {
    const preferences = usePreferences();
    const [hoverHour, setHoverHour] = useState<number | null>(null);
    const series = buildSeries(data.summary, spec, preferences);
    const goal = data.goal(spec.goalKey);
    const goalNative = goal != null ? spec.goalToNative(goal) : null;
    const goalPercent = series.total != null && goalNative ? (series.total / goalNative) * 100 : null;
    const goalMet = series.total != null && goalNative != null ? series.total >= goalNative : null;
    const goalClass = goalMet == null ? undefined : goalMet ? "goal-met" : "goal-missed";
    const activeHours = series.hourly.filter((entry) => entry.value > 0);
    const topHour = activeHours.reduce<{ label: number; value: number } | null>(
      (best, entry) => (!best || entry.value > best.value ? entry : best),
      null,
    );
    const exerciseDistanceMm = sum((data.summary?.exercises ?? []).map((exercise) => Number(exercise.metricsSummary?.distanceMillimeters) || 0));
    return (
      <div className="tile-modal">
        <div className="tile-stats">
          <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(series.total, preferences)} valueClassName={goalClass} />
          <Stat label={t("tiles.common.daily_goal")} value={goalPercent != null ? `${Math.round(goalPercent)}%` : "—"} valueClassName={goalClass} />
          {spec.id === "steps" ? (
            <>
              <Stat label={t("tiles.steps.active_hours")} value={series.total != null ? activeHours.length : "—"} />
              <Stat label={t("tiles.steps.most_active_hour")} value={topHour ? formatHourLabel(topHour.label, preferences) : "—"} />
            </>
          ) : (
            <>
              <Stat label={t("tiles.distance.from_activities")} value={series.total != null ? spec.fmt(Math.min(exerciseDistanceMm, series.total), preferences) : "—"} />
              <Stat label={t("tiles.distance.background_movement")} value={series.total != null ? spec.fmt(Math.max(0, series.total - exerciseDistanceMm), preferences) : "—"} />
            </>
          )}
        </div>
        <div className="tile-section-heading">{t("tiles.common.cumulative_chart", { name: t(titleKey) })}</div>
        <div className="tile-chart-fixed">
          <CumulativeChart series={series} goal={goal} goalMet={goalMet} spec={spec} loading={data.loading} hoverHour={hoverHour} onHoverHour={setHoverHour} />
        </div>
        <div className="tile-section-heading">{t("tiles.common.hourly_chart")}</div>
        <div className="tile-chart-fixed">
          <HourlyChart series={series} spec={spec} loading={data.loading} hoverHour={hoverHour} onHoverHour={setHoverHour} />
        </div>
      </div>
    );
  }

  const Modal = ({ data }: ModalContentProps) => {
    const preferences = usePreferences();
    if (data.mode === "home") {
      return <HomeModal data={data} />;
    }
    const stats = computeSummaryStats(data.days, spec, data.goalOn, preferences);
    const prevStats = computeSummaryStats(data.prevDays, spec, data.goalOn, preferences);
    const activityDistanceSum = sum(data.days.map((day) => day.activityDistanceMillimeters ?? 0));
    const totalDistanceMm = sum(data.days.map((day) => day.distanceMillimeters ?? 0));
    const activityPercent = totalDistanceMm > 0 ? Math.round((Math.min(activityDistanceSum, totalDistanceMm) / totalDistanceMm) * 100) : null;
    const avgMet = stats.avg != null && stats.avgGoal != null ? stats.avg >= stats.avgGoal : null;
    return (
      <div className="tile-modal">
        <div className="tile-stats">
          <Stat
            label={t("tiles.common.daily_average")}
            value={spec.fmtAvg(stats.avg, preferences)}
            valueClassName={avgMet == null ? undefined : avgMet ? "goal-met" : "goal-missed"}
          />
          <Stat label={t(`tiles.${spec.id}.total`)} value={spec.fmt(stats.count ? stats.total : null, preferences)} />
          <Stat
            label={t("tiles.common.days_goal_met")}
            value={stats.count ? `${stats.metCount}/${stats.count} (${formatAverage((stats.metCount / stats.count) * 100, preferences, 2)}%)` : "—"}
            valueClassName={stats.count > 0 && stats.avgGoal != null ? (stats.metCount === stats.count ? "goal-met" : stats.metCount === 0 ? "goal-missed" : undefined) : undefined}
          />
          <Stat
            label={t(spec.id === "steps" ? "tiles.common.best_day" : "tiles.distance.longest_day")}
            value={stats.best ? `${formatDate(stats.best.date, preferences)} · ${spec.fmt(stats.best.value, preferences)}` : "—"}
          />
          {spec.id === "distance" && (
            <Stat label={t("tiles.distance.split")} value={activityPercent != null ? t("tiles.distance.split_value", { act: activityPercent, bg: 100 - activityPercent }) : "—"} />
          )}
          <Stat label={t("tiles.common.delta_vs_previous")} value={<Delta current={stats.avg} previous={prevStats.count ? prevStats.avg : null} />} />
        </div>
        <div className="tile-chart-fixed" style={{ height: 300 }}><DailyBars stats={stats} spec={spec} loading={data.loading} /></div>
      </div>
    );
  };

  return { id: spec.id, titleKey, sizes: ["1x1", "2x1", "2x2"], Tile, Modal };
}
