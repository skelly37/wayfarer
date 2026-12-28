import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeightPoint } from "../../api/types";
import { t } from "../../i18n";
import type { WeightGoalRange } from "../../settings/SettingsContext";
import { dayOf, formatAverage, formatDate, formatNumber, formatTime, formatWeightAverageKg, formatWeightKg, formatWeightRange } from "../../utils/format";
import type { UserPreferences } from "../../utils/format";
import { Empty, GOAL_MET_COLOR, Shell, Stat, gridProps, mean, tooltipStyle, usePreferences } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const toUnit = (kg: number, prefs: UserPreferences) => (prefs.units === "metric" ? kg : kg * 2.20462);
const unitLabel = (prefs: UserPreferences) => (prefs.units === "metric" ? "kg" : "lb");

function movingAverageSeriesKg(points: WeightPoint[], lookback: WeightPoint[] = []): (number | null)[] {
  const all = lookback.length ? [...lookback, ...points] : points;
  return points.map((point) => {
    const pointMs = new Date(point.time).getTime();
    const windowPoints = all.filter((other) => {
      const otherMs = new Date(other.time).getTime();
      return otherMs <= pointMs && pointMs - otherMs <= 7 * 86400_000;
    });
    return mean(windowPoints.map((other) => other.kilograms));
  });
}

function latestMovingAverageKg(points: WeightPoint[], lookback: WeightPoint[] = []): number | null {
  if (!points.length) return null;
  const series = movingAverageSeriesKg(points, lookback);
  return series[series.length - 1] ?? null;
}

function withMovingAverage(points: WeightPoint[], prefs: UserPreferences, lookback: WeightPoint[] = []) {
  const movingAvgSeries = movingAverageSeriesKg(points, lookback);
  return points.map((point, idx) => {
    const movingAvgKg = movingAvgSeries[idx];
    return {
      idx,
      ms: new Date(point.time).getTime(),
      date: formatDate(point.time, prefs, { month: "short", day: "numeric" }),
      v: Number(toUnit(point.kilograms, prefs).toFixed(2)),
      ma: movingAvgKg != null ? Number(toUnit(movingAvgKg, prefs).toFixed(2)) : null,
    };
  });
}

interface WeightGoalStatus {
  within: boolean;
  diffKg: number;
}

function evaluateWeightGoal(movingAvgKg: number | null, target: WeightGoalRange | null): WeightGoalStatus | null {
  if (movingAvgKg == null || target == null) return null;
  if (movingAvgKg >= target.min && movingAvgKg <= target.max) return { within: true, diffKg: 0 };
  return {
    within: false,
    diffKg: movingAvgKg > target.max ? movingAvgKg - target.max : movingAvgKg - target.min,
  };
}

function formatGoalStatus(status: WeightGoalStatus, prefs: UserPreferences): string {
  if (status.within) return t("tiles.weight.within_goal");
  return t("tiles.weight.to_goal", { diff: (status.diffKg > 0 ? "+" : "") + formatWeightAverageKg(status.diffKg, prefs) });
}

function WeightChart({
  points,
  lookback,
  target,
  showMa,
  compact,
}: {
  points: WeightPoint[];
  lookback?: WeightPoint[];
  target: WeightGoalRange | null;
  showMa?: boolean;
  compact?: boolean;
}) {
  const prefs = usePreferences();
  if (!points.length) return <Empty />;
  const data = withMovingAverage(points, prefs, lookback);
  const minTarget = target != null ? toUnit(target.min, prefs) : null;
  const maxTarget = target != null ? toUnit(target.max, prefs) : null;

  const yValues = data.flatMap((entry) => (showMa && entry.ma != null ? [entry.v, entry.ma] : [entry.v]));
  if (minTarget != null) yValues.push(minTarget);
  if (maxTarget != null) yValues.push(maxTarget);
  const rawMin = Math.min(...yValues);
  const rawMax = Math.max(...yValues);
  const pad = Math.max(0.5, (rawMax - rawMin) * 0.12);
  const domainMin = Math.floor((rawMin - pad) * 2) / 2;
  const domainMax = Math.ceil((rawMax + pad) * 2) / 2;
  const maxNearTop = maxTarget != null && domainMax > domainMin && maxTarget >= domainMax - (domainMax - domainMin) * 0.15;
  const minNearBottom = minTarget != null && domainMax > domainMin && minTarget <= domainMin + (domainMax - domainMin) * 0.15;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 6, right: 8, left: compact ? 0 : -10, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis
          dataKey="ms"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          hide={compact}
          minTickGap={24}
          tickFormatter={(ms: number) => formatDate(new Date(ms).toISOString(), prefs, { month: "short", day: "numeric" })}
        />
        <YAxis
          hide={compact}
          width={42}
          domain={[domainMin, domainMax]}
          tickFormatter={(value: number) => formatNumber(value, prefs, 1)}
        />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(ms) => formatDate(new Date(Number(ms)).toISOString(), prefs)}
            formatter={(value, name) => [`${formatAverage(Number(value), prefs, 2)} ${unitLabel(prefs)}`, String(name)]}
          />
        )}
        {target != null && minTarget != null && maxTarget != null && target.max > target.min && (
          <>
            <ReferenceArea y1={minTarget} y2={maxTarget} fill={GOAL_MET_COLOR} fillOpacity={0.12} />
            <ReferenceLine
              y={maxTarget}
              stroke={GOAL_MET_COLOR}
              strokeDasharray="4 4"
              label={{
                value: compact ? formatWeightKg(target.max, prefs) : `${t("tiles.weight.max_target")} ${formatWeightKg(target.max, prefs)}`,
                position: maxNearTop ? "insideBottomLeft" : "insideTopLeft",
                fontSize: 10,
                fill: GOAL_MET_COLOR,
              }}
            />
            <ReferenceLine
              y={minTarget}
              stroke={GOAL_MET_COLOR}
              strokeDasharray="4 4"
              label={{
                value: compact ? formatWeightKg(target.min, prefs) : `${t("tiles.weight.min_target")} ${formatWeightKg(target.min, prefs)}`,
                position: minNearBottom ? "insideTopLeft" : "insideBottomLeft",
                fontSize: 10,
                fill: GOAL_MET_COLOR,
              }}
            />
          </>
        )}
        {target != null && minTarget != null && target.max === target.min && (
          <ReferenceLine
            y={minTarget}
            stroke={GOAL_MET_COLOR}
            strokeDasharray="4 4"
            label={{
              value: compact ? formatWeightKg(target.min, prefs) : t("tiles.weight.target", { target: formatWeightKg(target.min, prefs) }),
              position: maxNearTop ? "insideBottomLeft" : "insideTopLeft",
              fontSize: 10,
              fill: GOAL_MET_COLOR,
            }}
          />
        )}
        <Line type="monotone" dataKey="v" name={t("tiles.weight.value")} stroke="var(--accent)" strokeWidth={2} dot={!compact} isAnimationActive={false} />
        {showMa && <Line type="monotone" dataKey="ma" name={t("tiles.weight.trend_ma")} stroke="#fbbc04" strokeWidth={2} dot={false} isAnimationActive={false} />}
      </LineChart>
    </ResponsiveContainer>
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const prefs = usePreferences();
  const title = t("tiles.weight.title");
  const points = data.weight ?? [];

  if (data.mode === "home") {
    if (!points.length) return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;
    const last = points[points.length - 1];
    const lastDay = dayOf(last.time, prefs.timezone);
    const isToday = lastDay === data.date;
    const target = data.weightGoal();
    const movingAvgKg = latestMovingAverageKg(points);
    const status = evaluateWeightGoal(movingAvgKg, target);
    const statusClass = status == null ? "" : status.within ? "goal-met" : "goal-missed";

    const kpi = (
      <>
        <div className="tile-value-primary">{formatWeightKg(last.kilograms, prefs)}</div>
        {!isToday && <div className="tile-subtitle">{formatDate(lastDay, prefs, { month: "short", day: "numeric" })}</div>}
        <div className="tile-subtitle">
          {t("tiles.weight.trend_ma")}: <span className={statusClass}>{formatWeightAverageKg(movingAvgKg, prefs)}</span>
        </div>
        <div className="tile-subtitle">
          {target != null ? t("tiles.weight.target", { target: formatWeightRange(target, prefs) }) : t("tiles.common.no_goal")}
          {status != null && <span className={statusClass || undefined}> • {formatGoalStatus(status, prefs)}</span>}
        </div>
      </>
    );

    if (size === "1x1") {
      return <Shell title={title} size={size} onClick={onOpen}>{kpi}</Shell>;
    }
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className={size === "2x1" ? "tile-row" : "tile-column"} style={{ flex: 1, minHeight: 0 }}>
          <div className={size === "2x1" ? "tile-column is-fixed" : "tile-column"}>{kpi}</div>
          <div className="tile-chart"><WeightChart points={points} target={target} showMa compact={size === "2x1"} /></div>
        </div>
      </Shell>
    );
  }

  // Summaries mode
  if (!points.length) return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;
  const avgKg = mean(points.map((point) => point.kilograms));
  const movingAvgKg = latestMovingAverageKg(points, data.prevWeight);
  const endKg = points[points.length - 1].kilograms;
  const changeKg = points.length >= 2 ? endKg - points[0].kilograms : null;
  const target = data.weightGoalOn(data.range.to);
  const status = evaluateWeightGoal(movingAvgKg, target);
  const statusClass = status == null ? "" : status.within ? "goal-met" : "goal-missed";

  const kpi = (
    <>
      <div className="tile-value-primary">{formatWeightAverageKg(avgKg, prefs)}</div>
      <div className="tile-subtitle">
        {t("tiles.weight.avg")} • {t("tiles.weight.trend_ma")}: <span className={statusClass}>{formatWeightAverageKg(movingAvgKg, prefs)}</span>
      </div>
      <div className="tile-subtitle">
        {changeKg != null ? `${t("tiles.weight.change")}: ${(changeKg > 0 ? "+" : "") + formatWeightKg(changeKg, prefs)}` : ""}
        {status != null && (
          <span className={statusClass || undefined}>
            {changeKg != null ? " • " : ""}
            {formatGoalStatus(status, prefs)}
          </span>
        )}
      </div>
    </>
  );

  if (size === "1x1") {
    return <Shell title={title} size={size} onClick={onOpen}>{kpi}</Shell>;
  }
  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className={size === "2x1" ? "tile-row" : "tile-column"} style={{ flex: 1, minHeight: 0 }}>
        <div className={size === "2x1" ? "tile-column is-fixed" : "tile-column"}>{kpi}</div>
        <div className="tile-chart"><WeightChart points={points} lookback={data.prevWeight} target={target} showMa compact={size === "2x1"} /></div>
      </div>
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const prefs = usePreferences();
  const points = data.weight ?? [];

  if (data.mode === "home") {
    const dayPoints = points.filter((point) => dayOf(point.time, prefs.timezone) === data.date);
    const target = data.weightGoal();
    const last = points[points.length - 1];
    const movingAvgKg = latestMovingAverageKg(points);
    const status = evaluateWeightGoal(movingAvgKg, target);
    const statusClass = status == null ? undefined : status.within ? "goal-met" : "goal-missed";
    return (
      <div className="tile-modal">
        <div className="tile-stats">
          <Stat label={t("tiles.weight.title")} value={last ? formatWeightKg(last.kilograms, prefs) : "—"} />
          <Stat label={t("tiles.weight.trend_ma")} value={formatWeightAverageKg(movingAvgKg, prefs)} valueClassName={statusClass} />
          <Stat label={t("tiles.weight.min_target_weight")} value={target != null ? formatWeightKg(target.min, prefs) : "—"} />
          <Stat label={t("tiles.weight.max_target_weight")} value={target != null ? formatWeightKg(target.max, prefs) : "—"} />
          {status != null && (
            <Stat label={t("tiles.weight.goal_status")} value={formatGoalStatus(status, prefs)} valueClassName={statusClass} />
          )}
        </div>
        <div className="tile-chart-fixed"><WeightChart points={points} target={target} showMa /></div>
        <h4 className="tile-section-heading">{t("tiles.weight.measurements")}</h4>
        {dayPoints.length ? (
          <table className="tile-table">
            <thead>
              <tr><th>{t("tiles.weight.time")}</th><th>{t("tiles.weight.value")}</th></tr>
            </thead>
            <tbody>
              {dayPoints.map((point) => (
                <tr key={point.time}>
                  <td>{formatTime(point.time, prefs)}</td>
                  <td>{formatWeightKg(point.kilograms, prefs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty loading={data.loading} />}
      </div>
    );
  }

  const target = data.weightGoalOn(data.range.to);
  const startKg = points[0]?.kilograms ?? null;
  const endKg = points[points.length - 1]?.kilograms ?? null;
  const netKg = startKg != null && endKg != null ? endKg - startKg : null;
  const avgKg = mean(points.map((point) => point.kilograms));
  const movingAvgKg = latestMovingAverageKg(points, data.prevWeight);
  const minKg = points.length ? Math.min(...points.map((point) => point.kilograms)) : null;
  const maxKg = points.length ? Math.max(...points.map((point) => point.kilograms)) : null;
  const status = evaluateWeightGoal(movingAvgKg, target);
  const statusClass = status == null ? undefined : status.within ? "goal-met" : "goal-missed";

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        <Stat label={t("tiles.weight.start")} value={formatWeightKg(startKg, prefs)} />
        <Stat label={t("tiles.weight.end")} value={formatWeightKg(endKg, prefs)} />
        <Stat label={t("tiles.weight.change")} value={netKg != null ? (netKg > 0 ? "+" : "") + formatWeightKg(netKg, prefs) : "—"} />
        <Stat label={t("tiles.weight.avg")} value={formatWeightAverageKg(avgKg, prefs)} />
        <Stat label={t("tiles.weight.trend_ma")} value={formatWeightAverageKg(movingAvgKg, prefs)} valueClassName={statusClass} />
        <Stat label={t("tiles.weight.min_weight")} value={formatWeightKg(minKg, prefs)} />
        <Stat label={t("tiles.weight.max_weight")} value={formatWeightKg(maxKg, prefs)} />
        <Stat label={t("tiles.weight.min_target_weight")} value={target != null ? formatWeightKg(target.min, prefs) : "—"} />
        <Stat label={t("tiles.weight.max_target_weight")} value={target != null ? formatWeightKg(target.max, prefs) : "—"} />
        {status != null && (
          <Stat label={t("tiles.weight.goal_status")} value={formatGoalStatus(status, prefs)} valueClassName={statusClass} />
        )}
      </div>
      <div className="tile-chart-fixed" style={{ height: 260 }}><WeightChart points={points} lookback={data.prevWeight} target={target} showMa /></div>
      <h4 className="tile-section-heading">{t("tiles.weight.measurements")}</h4>
      {points.length ? (
        <table className="tile-table">
          <thead>
            <tr><th>{t("tiles.weight.time")}</th><th>{t("tiles.weight.value")}</th></tr>
          </thead>
          <tbody>
            {[...points].reverse().map((point) => (
              <tr key={point.time}>
                <td>{formatDate(point.time, prefs)} {formatTime(point.time, prefs)}</td>
                <td>{formatWeightKg(point.kilograms, prefs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty loading={data.loading} />}
    </div>
  );
}

const def: TileDefinition = {
  id: "weight",
  titleKey: "tiles.weight.title",
  sizes: ["1x1", "2x1", "2x2"],
  Tile,
  Modal,
};

export default def;
