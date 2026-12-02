import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeightPoint } from "../../api/types";
import { t } from "../../i18n";
import type { WeightGoalRange } from "../../settings/SettingsContext";
import { dayOf, fmtAvg, fmtDate, fmtNumber, fmtTime, fmtWeightAvgKg, fmtWeightKg } from "../../utils/format";
import type { Prefs } from "../../utils/format";
import { Empty, GOAL_MET_COLOR, Shell, Stat, gridProps, mean, tooltipStyle, usePrefs } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const toUnit = (kg: number, p: Prefs) => (p.units === "metric" ? kg : kg * 2.20462);
const unitLabel = (p: Prefs) => (p.units === "metric" ? "kg" : "lb");

function movingAvgSeriesKg(pts: WeightPoint[], lookback: WeightPoint[] = []): (number | null)[] {
  const all = lookback.length ? [...lookback, ...pts] : pts;
  return pts.map((pt) => {
    const tMs = new Date(pt.time).getTime();
    const win = all.filter((q) => {
      const qMs = new Date(q.time).getTime();
      return qMs <= tMs && tMs - qMs <= 7 * 86400_000;
    });
    return mean(win.map((q) => q.kg));
  });
}

function latestMovingAvgKg(pts: WeightPoint[], lookback: WeightPoint[] = []): number | null {
  if (!pts.length) return null;
  const series = movingAvgSeriesKg(pts, lookback);
  return series[series.length - 1] ?? null;
}

function withMovingAvg(pts: WeightPoint[], p: Prefs, lookback: WeightPoint[] = []) {
  const maSeries = movingAvgSeriesKg(pts, lookback);
  return pts.map((pt, idx) => {
    const maKg = maSeries[idx];
    return {
      idx,
      ms: new Date(pt.time).getTime(),
      date: fmtDate(pt.time, p, { month: "short", day: "numeric" }),
      v: Number(toUnit(pt.kg, p).toFixed(2)),
      ma: maKg != null ? Number(toUnit(maKg, p).toFixed(2)) : null,
    };
  });
}

function fmtTargetRange(target: WeightGoalRange, p: Prefs): string {
  if (target.min === target.max) return fmtWeightKg(target.min, p);
  return `${fmtAvg(toUnit(target.min, p), p, 1)}–${fmtAvg(toUnit(target.max, p), p, 1)} ${unitLabel(p)}`;
}

interface GoalEval {
  within: boolean;
  diffKg: number;
}

function evalWeightGoal(maKg: number | null, target: WeightGoalRange | null): GoalEval | null {
  if (maKg == null || target == null) return null;
  if (maKg >= target.min && maKg <= target.max) return { within: true, diffKg: 0 };
  return {
    within: false,
    diffKg: maKg > target.max ? maKg - target.max : maKg - target.min,
  };
}

function fmtGoalStatus(status: GoalEval, p: Prefs): string {
  if (status.within) return t("tiles.weight.within_goal");
  return t("tiles.weight.to_goal", { diff: (status.diffKg > 0 ? "+" : "") + fmtWeightAvgKg(status.diffKg, p) });
}

function WeightChart({
  pts,
  lookback,
  target,
  showMa,
  compact,
}: {
  pts: WeightPoint[];
  lookback?: WeightPoint[];
  target: WeightGoalRange | null;
  showMa?: boolean;
  compact?: boolean;
}) {
  const p = usePrefs();
  if (!pts.length) return <Empty />;
  const data = withMovingAvg(pts, p, lookback);
  const minTgt = target != null ? toUnit(target.min, p) : null;
  const maxTgt = target != null ? toUnit(target.max, p) : null;

  const yValues = data.flatMap((d) => (showMa && d.ma != null ? [d.v, d.ma] : [d.v]));
  if (minTgt != null) yValues.push(minTgt);
  if (maxTgt != null) yValues.push(maxTgt);
  const rawMin = Math.min(...yValues);
  const rawMax = Math.max(...yValues);
  const pad = Math.max(0.5, (rawMax - rawMin) * 0.12);
  const domMin = Math.floor((rawMin - pad) * 2) / 2;
  const domMax = Math.ceil((rawMax + pad) * 2) / 2;
  const maxNearTop = maxTgt != null && domMax > domMin && maxTgt >= domMax - (domMax - domMin) * 0.15;
  const minNearBottom = minTgt != null && domMax > domMin && minTgt <= domMin + (domMax - domMin) * 0.15;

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
          tickFormatter={(ms: number) => fmtDate(new Date(ms).toISOString(), p, { month: "short", day: "numeric" })}
        />
        <YAxis
          hide={compact}
          width={42}
          domain={[domMin, domMax]}
          tickFormatter={(v: number) => fmtNumber(v, p, 1)}
        />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(ms) => fmtDate(new Date(Number(ms)).toISOString(), p)}
            formatter={(v, name) => [`${fmtAvg(Number(v), p, 2)} ${unitLabel(p)}`, String(name)]}
          />
        )}
        {target != null && minTgt != null && maxTgt != null && target.max > target.min && (
          <>
            <ReferenceArea y1={minTgt} y2={maxTgt} fill={GOAL_MET_COLOR} fillOpacity={0.12} />
            <ReferenceLine
              y={maxTgt}
              stroke={GOAL_MET_COLOR}
              strokeDasharray="4 4"
              label={{
                value: compact ? fmtWeightKg(target.max, p) : `${t("tiles.weight.max_target")} ${fmtWeightKg(target.max, p)}`,
                position: maxNearTop ? "insideBottomLeft" : "insideTopLeft",
                fontSize: 10,
                fill: GOAL_MET_COLOR,
              }}
            />
            <ReferenceLine
              y={minTgt}
              stroke={GOAL_MET_COLOR}
              strokeDasharray="4 4"
              label={{
                value: compact ? fmtWeightKg(target.min, p) : `${t("tiles.weight.min_target")} ${fmtWeightKg(target.min, p)}`,
                position: minNearBottom ? "insideTopLeft" : "insideBottomLeft",
                fontSize: 10,
                fill: GOAL_MET_COLOR,
              }}
            />
          </>
        )}
        {target != null && minTgt != null && target.max === target.min && (
          <ReferenceLine
            y={minTgt}
            stroke={GOAL_MET_COLOR}
            strokeDasharray="4 4"
            label={{
              value: compact ? fmtWeightKg(target.min, p) : t("tiles.weight.target", { target: fmtWeightKg(target.min, p) }),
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
  const p = usePrefs();
  const title = t("tiles.weight.title");
  const pts = data.weight ?? [];

  if (data.mode === "home") {
    if (!pts.length) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;
    const last = pts[pts.length - 1];
    const lastDay = dayOf(last.time, p.timezone);
    const isToday = lastDay === data.date;
    const target = data.weightGoal();
    const maKg = latestMovingAvgKg(pts);
    const status = evalWeightGoal(maKg, target);
    const statusCls = status == null ? "" : status.within ? "goal-met" : "goal-missed";

    const kpi = (
      <>
        <div className="tl-big">{fmtWeightKg(last.kg, p)}</div>
        {!isToday && <div className="tl-sub">{fmtDate(lastDay, p, { month: "short", day: "numeric" })}</div>}
        <div className="tl-sub">
          {t("tiles.weight.trend_ma")}: <span className={statusCls}>{fmtWeightAvgKg(maKg, p)}</span>
        </div>
        <div className="tl-sub">
          {target != null ? t("tiles.weight.target", { target: fmtTargetRange(target, p) }) : t("tiles.common.no_goal")}
          {status != null && <span className={` ${statusCls}`}> • {fmtGoalStatus(status, p)}</span>}
        </div>
      </>
    );

    if (size === "1x1") {
      return <Shell title={title} size={size} onClick={onOpen}>{kpi}</Shell>;
    }
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className={size === "2x1" ? "tl-row" : "tl-col"} style={{ flex: 1, minHeight: 0 }}>
          <div className={size === "2x1" ? "tl-col fixed" : "tl-col"}>{kpi}</div>
          <div className="tl-chart"><WeightChart pts={pts} target={target} showMa compact={size === "2x1"} /></div>
        </div>
      </Shell>
    );
  }

  // Summaries mode
  if (!pts.length) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;
  const avgKg = mean(pts.map((pt) => pt.kg));
  const maKg = latestMovingAvgKg(pts, data.prevWeight);
  const endKg = pts[pts.length - 1].kg;
  const changeKg = pts.length >= 2 ? endKg - pts[0].kg : null;
  const target = data.weightGoalOn(data.range.to);
  const status = evalWeightGoal(maKg, target);
  const statusCls = status == null ? "" : status.within ? "goal-met" : "goal-missed";

  const kpi = (
    <>
      <div className="tl-big">{fmtWeightAvgKg(avgKg, p)}</div>
      <div className="tl-sub">
        {t("tiles.weight.avg")} • {t("tiles.weight.trend_ma")}: <span className={statusCls}>{fmtWeightAvgKg(maKg, p)}</span>
      </div>
      <div className="tl-sub">
        {changeKg != null ? `${t("tiles.weight.change")}: ${(changeKg > 0 ? "+" : "") + fmtWeightKg(changeKg, p)}` : ""}
        {status != null && (
          <span className={` ${statusCls}`}>
            {changeKg != null ? " • " : ""}
            {fmtGoalStatus(status, p)}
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
      <div className={size === "2x1" ? "tl-row" : "tl-col"} style={{ flex: 1, minHeight: 0 }}>
        <div className={size === "2x1" ? "tl-col fixed" : "tl-col"}>{kpi}</div>
        <div className="tl-chart"><WeightChart pts={pts} lookback={data.prevWeight} target={target} showMa compact={size === "2x1"} /></div>
      </div>
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const p = usePrefs();
  const pts = data.weight ?? [];

  if (data.mode === "home") {
    const dayPts = pts.filter((pt) => dayOf(pt.time, p.timezone) === data.date);
    const target = data.weightGoal();
    const last = pts[pts.length - 1];
    const maKg = latestMovingAvgKg(pts);
    const status = evalWeightGoal(maKg, target);
    const statusCls = status == null ? undefined : status.within ? "goal-met" : "goal-missed";
    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat label={t("tiles.weight.title")} value={last ? fmtWeightKg(last.kg, p) : "—"} />
          <Stat label={t("tiles.weight.trend_ma")} value={fmtWeightAvgKg(maKg, p)} valueClassName={statusCls} />
          <Stat label={t("tiles.weight.min_target_weight")} value={target != null ? fmtWeightKg(target.min, p) : "—"} />
          <Stat label={t("tiles.weight.max_target_weight")} value={target != null ? fmtWeightKg(target.max, p) : "—"} />
          {status != null && (
            <Stat label={t("tiles.weight.goal_status")} value={fmtGoalStatus(status, p)} valueClassName={statusCls} />
          )}
        </div>
        <div className="tl-chart-fixed"><WeightChart pts={pts} target={target} showMa /></div>
        <h4 className="tl-section">{t("tiles.weight.measurements")}</h4>
        {dayPts.length ? (
          <table className="tl-table">
            <thead>
              <tr><th>{t("tiles.weight.time")}</th><th>{t("tiles.weight.value")}</th></tr>
            </thead>
            <tbody>
              {dayPts.map((pt) => (
                <tr key={pt.time}>
                  <td>{fmtTime(pt.time, p)}</td>
                  <td>{fmtWeightKg(pt.kg, p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty />}
      </div>
    );
  }

  const target = data.weightGoalOn(data.range.to);
  const startKg = pts[0]?.kg ?? null;
  const endKg = pts[pts.length - 1]?.kg ?? null;
  const netKg = startKg != null && endKg != null ? endKg - startKg : null;
  const avgKg = mean(pts.map((pt) => pt.kg));
  const maKg = latestMovingAvgKg(pts, data.prevWeight);
  const minKg = pts.length ? Math.min(...pts.map((pt) => pt.kg)) : null;
  const maxKg = pts.length ? Math.max(...pts.map((pt) => pt.kg)) : null;
  const status = evalWeightGoal(maKg, target);
  const statusCls = status == null ? undefined : status.within ? "goal-met" : "goal-missed";

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat label={t("tiles.weight.start")} value={fmtWeightKg(startKg, p)} />
        <Stat label={t("tiles.weight.end")} value={fmtWeightKg(endKg, p)} />
        <Stat label={t("tiles.weight.change")} value={netKg != null ? (netKg > 0 ? "+" : "") + fmtWeightKg(netKg, p) : "—"} />
        <Stat label={t("tiles.weight.avg")} value={fmtWeightAvgKg(avgKg, p)} />
        <Stat label={t("tiles.weight.trend_ma")} value={fmtWeightAvgKg(maKg, p)} valueClassName={statusCls} />
        <Stat label={t("tiles.weight.min_weight")} value={fmtWeightKg(minKg, p)} />
        <Stat label={t("tiles.weight.max_weight")} value={fmtWeightKg(maxKg, p)} />
        <Stat label={t("tiles.weight.min_target_weight")} value={target != null ? fmtWeightKg(target.min, p) : "—"} />
        <Stat label={t("tiles.weight.max_target_weight")} value={target != null ? fmtWeightKg(target.max, p) : "—"} />
        {status != null && (
          <Stat label={t("tiles.weight.goal_status")} value={fmtGoalStatus(status, p)} valueClassName={statusCls} />
        )}
      </div>
      <div className="tl-chart-fixed" style={{ height: 260 }}><WeightChart pts={pts} lookback={data.prevWeight} target={target} showMa /></div>
      <h4 className="tl-section">{t("tiles.weight.measurements")}</h4>
      {pts.length ? (
        <table className="tl-table">
          <thead>
            <tr><th>{t("tiles.weight.time")}</th><th>{t("tiles.weight.value")}</th></tr>
          </thead>
          <tbody>
            {[...pts].reverse().map((pt) => (
              <tr key={pt.time}>
                <td>{fmtDate(pt.time, p)} {fmtTime(pt.time, p)}</td>
                <td>{fmtWeightKg(pt.kg, p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty />}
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
