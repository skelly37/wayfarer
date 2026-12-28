import { useMemo, useRef, useState } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SleepStage } from "../../api/types";
import { t } from "../../i18n";
import { chartHoverIndex } from "../../utils/charts";
import { formatAverage, formatDate, formatDuration, formatTime } from "../../utils/format";
import type { UserPreferences } from "../../utils/format";
import { HR_COLOR } from "../../utils/heartRate";
import {
  Delta,
  Empty,
  GOAL_MET_COLOR,
  GOAL_MISSED_COLOR,
  Progress,
  Shell,
  Stat,
  gridProps,
  mean,
  minutesOfDay,
  sum,
  tooltipStyle,
  usePreferences,
} from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";
import "./Sleep.css";

type StageKey = "DEEP" | "REM" | "LIGHT" | "AWAKE";
const STAGES: StageKey[] = ["DEEP", "REM", "LIGHT", "AWAKE"];
const HYPNOGRAM_ROWS: StageKey[] = ["AWAKE", "REM", "LIGHT", "DEEP"];
const STAGE_COLOR: Record<StageKey, string> = {
  DEEP: "#1a73e8",
  REM: "#9334e6",
  LIGHT: "#669df6",
  AWAKE: "#f29900",
};

const durationSeconds = (startIso: string, endIso: string) =>
  Math.max(0, (new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000);

function stageTotals(stages: SleepStage[]) {
  const sec: Record<StageKey, number> = { DEEP: 0, REM: 0, LIGHT: 0, AWAKE: 0 };
  for (const stage of stages) {
    if (stage.type in sec) sec[stage.type as StageKey] += durationSeconds(stage.startTime, stage.endTime);
  }
  const total = sum(Object.values(sec));
  const actual = total - sec.AWAKE;
  return { sec, total, actual };
}

function StageBar({
  sec,
  total,
  hover,
  onHover,
}: {
  sec: Record<StageKey, number>;
  total: number;
  hover?: StageKey | null;
  onHover?: (k: StageKey | null) => void;
}) {
  if (total <= 0) return null;
  return (
    <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", width: "100%", background: "#8883" }}>
      {STAGES.map((stage) =>
        sec[stage] > 0 ? (
          <div
            key={stage}
            title={`${t(`tiles_sleep.stage.${stage}`)}: ${formatDuration(sec[stage])}`}
            style={{
              width: `${(sec[stage] / total) * 100}%`,
              background: STAGE_COLOR[stage],
              opacity: hover && hover !== stage ? 0.3 : 1,
              transition: "opacity .12s",
            }}
            onMouseEnter={onHover ? () => onHover(stage) : undefined}
            onMouseLeave={onHover ? () => onHover(null) : undefined}
          />
        ) : null,
      )}
    </div>
  );
}

interface HypnogramSegment {
  startMs: number;
  endMs: number;
  stage: StageKey;
}

function toHypnogramSegments(stages: SleepStage[]): HypnogramSegment[] {
  return [...stages]
    .map((stage) => ({
      startMs: new Date(stage.startTime).getTime(),
      endMs: new Date(stage.endTime).getTime(),
      stage: (stage.type in STAGE_COLOR ? stage.type : "LIGHT") as StageKey,
    }))
    .filter((segment) => isFinite(segment.startMs) && isFinite(segment.endMs) && segment.endMs > segment.startMs)
    .sort((a, b) => a.startMs - b.startMs);
}

function stageAtTimestamp(segments: HypnogramSegment[], timestamp: number): HypnogramSegment | null {
  for (const segment of segments) {
    if (timestamp >= segment.startMs && timestamp <= segment.endMs) return segment;
  }
  return null;
}

function Hypnogram({
  stages,
  segments: segmentsProp,
  startMs: domainStart,
  endMs: domainEnd,
  highlight,
  hoverTs,
  onHoverChange,
  compact,
}: {
  stages?: SleepStage[];
  segments?: HypnogramSegment[];
  startMs?: number;
  endMs?: number;
  highlight?: StageKey | null;
  hoverTs?: number | null;
  onHoverChange?: (ts: number | null, stage: StageKey | null) => void;
  compact?: boolean;
}) {
  const prefs = usePreferences();
  const plotRef = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => (segmentsProp ? segmentsProp : toHypnogramSegments(stages ?? [])), [segmentsProp, stages]);
  if (!segments.length) return <Empty />;

  const startMs = domainStart ?? segments[0].startMs;
  const endMs = domainEnd ?? segments[segments.length - 1].endMs;
  const span = Math.max(1, endMs - startMs);

  const rowIdx = (st: StageKey) => HYPNOGRAM_ROWS.indexOf(st);
  const hoveredSegment = hoverTs != null ? stageAtTimestamp(segments, hoverTs) : null;
  const hoverPct = hoverTs != null && hoverTs >= startMs && hoverTs <= endMs ? ((hoverTs - startMs) / span) * 100 : null;

  const axisTicks = compact
    ? []
    : Array.from({ length: 5 }, (_, i) => startMs + (span * i) / 4);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onHoverChange || !plotRef.current) return;
    const rect = plotRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ts = startMs + ratio * span;
    const segment = stageAtTimestamp(segments, ts);
    onHoverChange(ts, segment?.stage ?? null);
  };

  return (
    <div className={`sleep-hypnogram${compact ? " is-compact" : ""}`}>
      <div className="sleep-hypnogram-body">
        {!compact && (
          <div className="sleep-hypnogram-labels">
            {HYPNOGRAM_ROWS.map((stage) => (
              <span
                key={stage}
                className={highlight === stage ? "is-highlighted" : undefined}
                onMouseEnter={() => onHoverChange?.(null, stage)}
                onMouseLeave={() => onHoverChange?.(null, null)}
              >
                {t(`tiles_sleep.stage.${stage}`)}
              </span>
            ))}
          </div>
        )}
        <div
          className="sleep-hypnogram-plot"
          ref={plotRef}
          onMouseMove={handleMove}
          onMouseLeave={() => onHoverChange?.(null, null)}
        >
          {HYPNOGRAM_ROWS.map((stage, idx) => (
            <div key={stage} className="sleep-hypnogram-lane" style={{ top: `${idx * 25}%` }} />
          ))}
          {segments.map((segment, i) => {
            if (i === 0) return null;
            const prev = segments[i - 1];
            const prevRow = rowIdx(prev.stage);
            const curRow = rowIdx(segment.stage);
            if (prevRow === curRow || segment.startMs - prev.endMs > 60_000) return null;
            const xPct = Math.max(0, Math.min(100, ((segment.startMs - startMs) / span) * 100));
            const y1 = Math.min(prevRow, curRow) * 25 + 12.5;
            const y2 = Math.max(prevRow, curRow) * 25 + 12.5;
            return <div key={`c-${i}`} className="sleep-hypnogram-connector" style={{ left: `${xPct}%`, top: `${y1}%`, height: `${y2 - y1}%` }} />;
          })}
          {segments.map((segment, i) => {
            const leftPct = Math.max(0, ((segment.startMs - startMs) / span) * 100);
            const rightPct = Math.min(100, ((segment.endMs - startMs) / span) * 100);
            const widthPct = Math.max(0.35, rightPct - leftPct);
            const row = rowIdx(segment.stage);
            const dimmed = highlight != null && highlight !== segment.stage;
            return (
              <div
                key={`s-${i}`}
                className="sleep-hypnogram-segment"
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  top: `${row * 25 + 4}%`,
                  height: "17%",
                  background: STAGE_COLOR[segment.stage],
                  opacity: dimmed ? 0.25 : 1,
                }}
              />
            );
          })}
          {hoverPct != null && <div className="sleep-hypnogram-crosshair" style={{ left: `${hoverPct}%` }} />}
          {hoveredSegment && hoverPct != null && (
            <div
              className="sleep-hypnogram-tooltip"
              style={{ left: `${Math.max(12, Math.min(88, hoverPct))}%` }}
            >
              <span style={{ color: STAGE_COLOR[hoveredSegment.stage] }}>●</span>{" "}
              <strong>{t(`tiles_sleep.stage.${hoveredSegment.stage}`)}</strong>{" "}
              <span className="muted">
                {formatTime(new Date(hoveredSegment.startMs).toISOString(), prefs)}–{formatTime(new Date(hoveredSegment.endMs).toISOString(), prefs)} ·{" "}
                {formatDuration((hoveredSegment.endMs - hoveredSegment.startMs) / 1000)}
              </span>
            </div>
          )}
        </div>
      </div>
      {!compact && (
        <div className="sleep-hypnogram-axis">
          {axisTicks.map((ms, i) => (
            <span key={i}>{formatTime(new Date(ms).toISOString(), prefs)}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function avgClockMinutes(isos: string[], tz: string, wrapMidnight = true): number | null {
  if (!isos.length) return null;
  // Handle midnight wrap by shifting <12:00 by +1440 for bedtime averages
  const mins = isos.map((iso) => {
    const minutes = minutesOfDay(iso, tz);
    return wrapMidnight && minutes < 720 ? minutes + 1440 : minutes;
  });
  return Math.round(mean(mins)!) % 1440;
}

function formatClockMinutes(minutes: number | null, prefs: UserPreferences): string {
  if (minutes == null) return "—";
  const hours = Math.floor(minutes / 60) % 24;
  return new Intl.DateTimeFormat(prefs.locale, { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: prefs.hour12 }).format(
    new Date(Date.UTC(2000, 0, 1, hours, minutes % 60)),
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const prefs = usePreferences();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);
  const [hoverTs, setHoverTs] = useState<number | null>(null);
  const title = t("tiles.sleep.title");

  if (data.mode === "home") {
    const sleep = data.summary?.sleep;
    const hasSleep = !!sleep?.interval?.startTime && !!sleep?.interval?.endTime;
    if (!hasSleep) return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;

    const stages = sleep.stages ?? [];
    const totals = stages.length ? stageTotals(stages) : null;
    const totalSec = totals ? totals.actual || totals.total : durationSeconds(sleep.interval.startTime, sleep.interval.endTime);
    const goalMin = data.goal("goal_sleep");
    const pct = goalMin ? Math.round((totalSec / 60 / goalMin) * 100) : null;
    const goalClass = pct == null ? "" : pct >= 100 ? "goal-met" : "goal-missed";
    const rangeStr = `${formatTime(sleep.interval.startTime, prefs)} – ${formatTime(sleep.interval.endTime, prefs)}`;

    if (size === "1x1") {
      return (
        <Shell title={title} size={size} onClick={onOpen}>
          <div className="tile-value-primary">{formatDuration(totalSec)}</div>
          <div className="tile-subtitle">{rangeStr}</div>
          <Progress percent={pct} />
          <div className={`tile-subtitle ${goalClass}`}>
            {goalMin != null ? t("tiles_sleep.goal", { goal: formatDuration(goalMin * 60), pct: pct ?? 0 }) : t("tiles.common.no_goal")}
          </div>
        </Shell>
      );
    }

    if (size === "2x1") {
      return (
        <Shell title={title} size={size} onClick={onOpen}>
          <div className="tile-row">
            <div className="tile-column is-fixed">
              <div className="tile-value-primary">{formatDuration(totalSec)}</div>
              <div className="tile-subtitle">{rangeStr}</div>
              <Progress percent={pct} />
              <div className={`tile-subtitle ${goalClass}`}>
                {goalMin != null ? t("tiles_sleep.goal", { goal: formatDuration(goalMin * 60), pct: pct ?? 0 }) : t("tiles.common.no_goal")}
              </div>
            </div>
            <div className="tile-column" style={{ flex: 1 }}>
              {totals && <StageBar sec={totals.sec} total={totals.total} hover={hoverStage} onHover={setHoverStage} />}
              <div className="tile-subtitle" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                {totals && STAGES.map((stage) => (
                  <span
                    key={stage}
                    style={{ opacity: hoverStage && hoverStage !== stage ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                    onMouseEnter={() => setHoverStage(stage)}
                    onMouseLeave={() => setHoverStage(null)}
                  >
                    <span style={{ color: STAGE_COLOR[stage] }}>●</span> {t(`tiles_sleep.stage.${stage}`)} {formatDuration(totals.sec[stage])}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Shell>
      );
    }

    // 2x2
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tile-subtitle" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <strong style={{ fontSize: 20, color: "CanvasText" }}>{formatDuration(totalSec)}</strong>
          <span>
            {rangeStr}
            {pct != null && <span className={goalClass || undefined}> • {pct}%</span>}
          </span>
        </div>
        <div className="tile-chart">
          <Hypnogram
            stages={stages}
            highlight={hoverStage}
            hoverTs={hoverTs}
            onHoverChange={(ts, st) => {
              setHoverTs(ts);
              setHoverStage(st);
            }}
            compact
          />
        </div>
        {totals && (
          <div className="tile-subtitle" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {STAGES.map((stage) => (
              <span
                key={stage}
                style={{ opacity: hoverStage && hoverStage !== stage ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                onMouseEnter={() => {
                  setHoverStage(stage);
                  setHoverTs(null);
                }}
                onMouseLeave={() => setHoverStage(null)}
              >
                <span style={{ color: STAGE_COLOR[stage] }}>●</span> {t(`tiles_sleep.stage.${stage}`)}: {formatDuration(totals.sec[stage])}
              </span>
            ))}
          </div>
        )}
      </Shell>
    );
  }

  // Summaries mode
  const sleepDays = data.days.filter((day) => day.sleep != null);
  const prevSleepDays = data.prevDays.filter((day) => day.sleep != null);
  if (!sleepDays.length) return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;

  const sleepDurationSec = (sleep: NonNullable<(typeof sleepDays)[number]["sleep"]>) => (sleep.deepSeconds + sleep.remSeconds + sleep.lightSeconds) || sleep.inBedSeconds;
  const avgSec = mean(sleepDays.map((day) => sleepDurationSec(day.sleep!)));
  const prevAvgSec = mean(prevSleepDays.map((day) => sleepDurationSec(day.sleep!)));
  const goalDays = sleepDays.map((day) => data.goalOn("goal_sleep", day.date)).filter((goalMin): goalMin is number => goalMin != null);
  const avgGoalMin = mean(goalDays);
  const avgMet = avgSec != null && avgGoalMin != null ? avgSec / 60 >= avgGoalMin : null;
  const met = sleepDays.filter((day) => {
    const goalMin = data.goalOn("goal_sleep", day.date);
    return goalMin != null && sleepDurationSec(day.sleep!) / 60 >= goalMin;
  }).length;
  const avgGoalClass = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
  const metDaysClass = goalDays.length ? (met === sleepDays.length ? "goal-met" : met === 0 ? "goal-missed" : undefined) : undefined;

  if (size === "1x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className={`tile-value-primary ${avgGoalClass}`}>{t("tiles_sleep.avgShort", { value: formatDuration(avgSec) })}</div>
        <Delta current={avgSec} previous={prevAvgSec} />
        <div className={`tile-subtitle${metDaysClass ? ` ${metDaysClass}` : ""}`}>
          {t("tiles_sleep.nights", { met, total: sleepDays.length })}
        </div>
      </Shell>
    );
  }

  const avgStages: Record<StageKey, number> = {
    DEEP: mean(sleepDays.map((day) => day.sleep!.deepSeconds)) ?? 0,
    REM: mean(sleepDays.map((day) => day.sleep!.remSeconds)) ?? 0,
    LIGHT: mean(sleepDays.map((day) => day.sleep!.lightSeconds)) ?? 0,
    AWAKE: mean(sleepDays.map((day) => day.sleep!.awakeSeconds)) ?? 0,
  };
  const avgStageTotal = sum(Object.values(avgStages));

  if (size === "2x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tile-row">
          <div className="tile-column is-fixed">
            <div className={`tile-value-primary ${avgGoalClass}`}>{t("tiles_sleep.avgShort", { value: formatDuration(avgSec) })}</div>
            <Delta current={avgSec} previous={prevAvgSec} />
            <div className={`tile-subtitle${metDaysClass ? ` ${metDaysClass}` : ""}`}>
              {t("tiles_sleep.nights", { met, total: sleepDays.length })}
            </div>
          </div>
          <div className="tile-column" style={{ flex: 1 }}>
            <StageBar sec={avgStages} total={avgStageTotal} hover={hoverStage} onHover={setHoverStage} />
            <div className="tile-subtitle" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {STAGES.map((stage) => (
                <span
                  key={stage}
                  style={{ opacity: hoverStage && hoverStage !== stage ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                  onMouseEnter={() => setHoverStage(stage)}
                  onMouseLeave={() => setHoverStage(null)}
                >
                  <span style={{ color: STAGE_COLOR[stage] }}>●</span> {t(`tiles_sleep.stage.${stage}`)} {formatDuration(avgStages[stage])}
                </span>
              ))}
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const chartData = sleepDays.map((day) => {
    const goalMin = data.goalOn("goal_sleep", day.date);
    return {
      date: formatDate(day.date, prefs, { month: "short", day: "numeric" }),
      DEEP: Number((day.sleep!.deepSeconds / 3600).toFixed(2)),
      REM: Number((day.sleep!.remSeconds / 3600).toFixed(2)),
      LIGHT: Number((day.sleep!.lightSeconds / 3600).toFixed(2)),
      AWAKE: Number((day.sleep!.awakeSeconds / 3600).toFixed(2)),
      goal: goalMin != null ? Number((goalMin / 60).toFixed(2)) : null,
    };
  });

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className="tile-subtitle" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <strong style={{ fontSize: 20, color: avgGoalClass ? undefined : "CanvasText" }} className={avgGoalClass || undefined}>
          {t("tiles_sleep.avgShort", { value: formatDuration(avgSec) })}
        </strong>
        <Delta current={avgSec} previous={prevAvgSec} />
      </div>
      <div className="tile-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
            <XAxis dataKey="date" minTickGap={18} />
            <YAxis width={32} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v, name) => [`${formatAverage(Number(v), prefs, 2)}h`, String(name)]}
            />
            <Line dataKey="goal" name={t("tiles_sleep.goalLine")} type="stepAfter" stroke={GOAL_MET_COLOR} strokeDasharray="4 4" dot={false} isAnimationActive={false} connectNulls />
            {avgSec != null && <ReferenceLine y={avgSec / 3600} stroke="var(--accent)" strokeDasharray="2 2" />}
            {STAGES.map((stage) => (
              <Bar key={stage} dataKey={stage} name={t(`tiles_sleep.stage.${stage}`)} stackId="s" fill={STAGE_COLOR[stage]} isAnimationActive={false} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Shell>
  );
}

function HomeModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "home" }> }) {
  const prefs = usePreferences();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);
  const [hoverTs, setHoverTs] = useState<number | null>(null);

  const sleep = data.summary?.sleep;
  const rawStages = sleep?.stages;
  const segments = useMemo(() => toHypnogramSegments(rawStages ?? []), [rawStages]);
  const intervalStartMs = sleep?.interval?.startTime ? new Date(sleep.interval.startTime).getTime() : 0;
  const intervalEndMs = sleep?.interval?.endTime ? new Date(sleep.interval.endTime).getTime() : intervalStartMs;
  const startMs = segments.length ? Math.min(intervalStartMs, segments[0].startMs) : intervalStartMs;
  const endMs = segments.length ? Math.max(intervalEndMs, segments[segments.length - 1].endMs) : intervalEndMs;
  const rawReadings = data.summary?.heartRate?.readings;
  const heartRatePoints = useMemo(
    () =>
      (rawReadings ?? [])
        .map((reading) => ({ ts: new Date(reading.start).getTime(), avg: reading.average }))
        .filter((point) => isFinite(point.ts) && point.avg > 0 && point.ts >= startMs && point.ts <= endMs)
        .sort((a, b) => a.ts - b.ts),
    [rawReadings, startMs, endMs],
  );

  if (!sleep?.interval?.startTime) return <Empty loading={data.loading} />;
  const stages = rawStages ?? [];
  const totals = stageTotals(stages);
  const inBed = durationSeconds(sleep.interval.startTime, sleep.interval.endTime) || totals.total;
  const actual = totals.total ? totals.actual : inBed;
  const goalMin = data.goal("goal_sleep");
  const pct = goalMin ? Math.round((actual / 60 / goalMin) * 100) : null;
  const goalClass = pct == null ? undefined : pct >= 100 ? "goal-met" : "goal-missed";
  const avgHr = mean(heartRatePoints.map((point) => point.avg));

  const nearestHr =
    hoverTs != null && heartRatePoints.length
      ? heartRatePoints.reduce((best, cur) => (Math.abs(cur.ts - hoverTs) < Math.abs(best.ts - hoverTs) ? cur : best))
      : null;

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        <Stat label={t("tiles_sleep.start")} value={formatTime(sleep.interval.startTime, prefs)} />
        <Stat label={t("tiles_sleep.stop")} value={formatTime(sleep.interval.endTime, prefs)} />
        <Stat label={t("tiles_sleep.timeInBed")} value={formatDuration(inBed)} />
        <Stat label={t("tiles_sleep.actual")} value={formatDuration(actual)} />
        <Stat label={t("tiles_sleep.goalPct")} value={pct != null ? `${pct}%` : "—"} valueClassName={goalClass} />
      </div>

      <h4 className="tile-section-heading">
        {t("tiles_sleep.sleepingHr")} {avgHr != null ? `(${t("tiles_sleep.avgHr", { bpm: formatAverage(avgHr, prefs) })})` : ""}
      </h4>
      <div className="tile-chart-fixed" style={{ height: 175 }}>
        {heartRatePoints.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={heartRatePoints}
              margin={{ top: 8, right: 12, left: 6, bottom: 0 }}
              onMouseMove={(e) => {
                const dataIndex = chartHoverIndex(e, heartRatePoints.length);
                if (dataIndex != null) {
                  const ts = heartRatePoints[dataIndex].ts;
                  setHoverTs(ts);
                  setHoverStage(stageAtTimestamp(segments, ts)?.stage ?? null);
                }
              }}
              onMouseLeave={() => {
                setHoverTs(null);
                setHoverStage(null);
              }}
            >
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="ts" type="number" domain={[startMs, endMs]} tickFormatter={(v: number) => formatTime(new Date(v).toISOString(), prefs)} minTickGap={40} />
              <YAxis width={52} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={(v) => formatTime(new Date(Number(v)).toISOString(), prefs)}
                formatter={(v) => [`${formatAverage(Number(v), prefs)} ${t("tiles_hr.bpm")}`, t("tiles_hr.avg")]}
              />
              {hoverStage &&
                segments
                  .filter((segment) => segment.stage === hoverStage)
                  .map((segment, idx) => (
                    <ReferenceArea key={idx} x1={segment.startMs} x2={segment.endMs} fill={STAGE_COLOR[hoverStage]} fillOpacity={0.2} />
                  ))}
              {hoverTs != null && hoverTs >= startMs && hoverTs <= endMs && (
                <ReferenceLine x={hoverTs} stroke="currentColor" strokeOpacity={0.5} strokeDasharray="2 2" />
              )}
              {avgHr != null && (
                <ReferenceLine
                  y={avgHr}
                  stroke="currentColor"
                  strokeOpacity={0.65}
                  strokeDasharray="4 4"
                  label={{ value: `${t("tiles_hr.avg")} ${formatAverage(avgHr, prefs)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" }}
                />
              )}
              <Line type="monotone" dataKey="avg" stroke={HR_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
              {nearestHr && <ReferenceDot x={nearestHr.ts} y={nearestHr.avg} r={4} fill={HR_COLOR} stroke="#fff" />}
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty />}
      </div>

      <h4 className="tile-section-heading">{t("tiles_sleep.hypnogram")}</h4>
      <div className="tile-chart-fixed" style={{ height: 155 }}>
        <Hypnogram
          segments={segments}
          startMs={startMs}
          endMs={endMs}
          highlight={hoverStage}
          hoverTs={hoverTs}
          onHoverChange={(ts, st) => {
            setHoverTs(ts);
            setHoverStage(st);
          }}
        />
      </div>

      <h4 className="tile-section-heading">{t("tiles_sleep.stagesTable")}</h4>
      <table className="tile-table">
        <thead>
          <tr><th>{t("tiles_sleep.stageCol")}</th><th>{t("tiles_sleep.timeCol")}</th><th>{t("tiles_sleep.pctCol")}</th></tr>
        </thead>
        <tbody>
          {STAGES.map((stage) => {
            const sec = totals.sec[stage];
            const pctStr = totals.total > 0 ? `${formatAverage((sec / totals.total) * 100, prefs, 2)}%` : "0%";
            return (
              <tr
                key={stage}
                className={hoverStage === stage ? "is-highlighted" : undefined}
                onMouseEnter={() => {
                  setHoverStage(stage);
                  setHoverTs(null);
                }}
                onMouseLeave={() => setHoverStage(null)}
                style={{ cursor: "pointer" }}
              >
                <td><span style={{ color: STAGE_COLOR[stage] }}>●</span> {t(`tiles_sleep.stage.${stage}`)}</td>
                <td>{formatDuration(sec)}</td>
                <td>{pctStr}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SummariesModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "summaries" }> }) {
  const prefs = usePreferences();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);

  const sleepDays = data.days.filter((day) => day.sleep != null);
  if (!sleepDays.length) return <Empty loading={data.loading} />;
  const sleepDurationSec = (sleep: NonNullable<(typeof sleepDays)[number]["sleep"]>) => (sleep.deepSeconds + sleep.remSeconds + sleep.lightSeconds) || sleep.inBedSeconds;
  const avgSec = mean(sleepDays.map((day) => sleepDurationSec(day.sleep!)));
  const avgBedtime = avgClockMinutes(sleepDays.map((day) => day.sleep!.startTime), prefs.timezone, true);
  const avgWakeTime = avgClockMinutes(sleepDays.map((day) => day.sleep!.endTime), prefs.timezone, false);
  const goalDays = sleepDays.map((day) => data.goalOn("goal_sleep", day.date)).filter((goalMin): goalMin is number => goalMin != null);
  const avgGoalMin = mean(goalDays);
  const avgMet = avgSec != null && avgGoalMin != null ? avgSec / 60 >= avgGoalMin : null;
  const met = sleepDays.filter((day) => {
    const goalMin = data.goalOn("goal_sleep", day.date);
    return goalMin != null && sleepDurationSec(day.sleep!) / 60 >= goalMin;
  }).length;
  const goalMetPercent = (met / sleepDays.length) * 100;
  const metDaysClass = goalDays.length ? (met === sleepDays.length ? "goal-met" : met === 0 ? "goal-missed" : undefined) : undefined;

  const chartData = sleepDays.map((day) => {
    const sleep = day.sleep!;
    const goalMin = data.goalOn("goal_sleep", day.date);
    const dayMet = goalMin != null ? sleepDurationSec(sleep) / 60 >= goalMin : null;
    const bed = minutesOfDay(sleep.startTime, prefs.timezone);
    const wake = minutesOfDay(sleep.endTime, prefs.timezone);
    // Relative to 18:00 (0 = 18:00, 14 = 08:00 next day) so floating bars don't wrap across midnight
    const hoursSince18 = (minutes: number) => ((minutes - 1080 + 1440) % 1440) / 60;
    const bedOffsetHours = hoursSince18(bed);
    let wakeOffsetHours = hoursSince18(wake);
    if (wakeOffsetHours <= bedOffsetHours) wakeOffsetHours += 24;
    return {
      date: formatDate(day.date, prefs, { month: "short", day: "numeric" }),
      DEEP: Number((sleep.deepSeconds / 3600).toFixed(2)),
      REM: Number((sleep.remSeconds / 3600).toFixed(2)),
      LIGHT: Number((sleep.lightSeconds / 3600).toFixed(2)),
      AWAKE: Number((sleep.awakeSeconds / 3600).toFixed(2)),
      goal: goalMin != null ? Number((goalMin / 60).toFixed(2)) : null,
      dayMet,
      base: Number(bedOffsetHours.toFixed(2)),
      span: Number((wakeOffsetHours - bedOffsetHours).toFixed(2)),
      bedLabel: formatTime(sleep.startTime, prefs),
      wakeLabel: formatTime(sleep.endTime, prefs),
    };
  });

  const avgStages: Record<StageKey, number> = {
    DEEP: mean(sleepDays.map((day) => day.sleep!.deepSeconds)) ?? 0,
    REM: mean(sleepDays.map((day) => day.sleep!.remSeconds)) ?? 0,
    LIGHT: mean(sleepDays.map((day) => day.sleep!.lightSeconds)) ?? 0,
    AWAKE: mean(sleepDays.map((day) => day.sleep!.awakeSeconds)) ?? 0,
  };
  const avgStageTotal = sum(Object.values(avgStages));

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        <Stat
          label={t("tiles_sleep.avgDuration")}
          value={formatDuration(avgSec)}
          valueClassName={avgMet == null ? undefined : avgMet ? "goal-met" : "goal-missed"}
        />
        <Stat label={t("tiles_sleep.avgBedtime")} value={formatClockMinutes(avgBedtime, prefs)} />
        <Stat label={t("tiles_sleep.avgWake")} value={formatClockMinutes(avgWakeTime, prefs)} />
        <Stat
          label={t("tiles_sleep.goalMet")}
          value={`${met}/${sleepDays.length} (${formatAverage(goalMetPercent, prefs, 2)}%)`}
          valueClassName={metDaysClass}
        />
      </div>

      <h4 className="tile-section-heading">{t("tiles_sleep.durationStages")}</h4>
      <div className="tile-chart-fixed" style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} syncId="sleep-summaries" margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={36} unit="h" />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v, name) => [`${formatAverage(Number(v), prefs, 2)}h`, String(name)]}
            />
            {STAGES.map((stage) => (
              <Bar
                key={stage}
                dataKey={stage}
                name={t(`tiles_sleep.stage.${stage}`)}
                stackId="s"
                fill={STAGE_COLOR[stage]}
                fillOpacity={hoverStage && hoverStage !== stage ? 0.3 : 1}
                isAnimationActive={false}
                onMouseEnter={() => setHoverStage(stage)}
                onMouseLeave={() => setHoverStage(null)}
              />
            ))}
            <Line dataKey="goal" name={t("tiles_sleep.goalLine")} type="stepAfter" stroke={GOAL_MET_COLOR} strokeDasharray="4 4" dot={false} isAnimationActive={false} connectNulls />
            {avgSec != null && (
              <ReferenceLine y={avgSec / 3600} stroke="currentColor" strokeOpacity={0.55} strokeDasharray="2 3" />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <h4 className="tile-section-heading">{t("tiles_sleep.schedule")}</h4>
      <div className="tile-chart-fixed" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} syncId="sleep-summaries" margin={{ top: 6, right: 8, left: -6, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={48} domain={[0, 18]} tickFormatter={(v: number) => formatClockMinutes((1080 + Math.round(v * 60)) % 1440, prefs)} />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "CanvasText" }}
              formatter={(_, __, item) => [`${item?.payload?.bedLabel ?? ""} – ${item?.payload?.wakeLabel ?? ""}`, t("tiles_sleep.schedule")]}
            />
            <Bar dataKey="base" stackId="f" fill="transparent" tooltipType="none" isAnimationActive={false} />
            <Bar dataKey="span" stackId="f" fill="var(--accent)" radius={[4, 4, 4, 4]} isAnimationActive={false}>
              {chartData.map((d, i) => (
                <Cell
                  key={i}
                  fill={d.dayMet === true ? GOAL_MET_COLOR : d.dayMet === false ? GOAL_MISSED_COLOR : "var(--accent)"}
                />
              ))}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <h4 className="tile-section-heading">{t("tiles_sleep.stagesTable")}</h4>
      <table className="tile-table">
        <thead>
          <tr><th>{t("tiles_sleep.stageCol")}</th><th>{t("tiles_sleep.timeCol")}</th><th>{t("tiles_sleep.pctCol")}</th></tr>
        </thead>
        <tbody>
          {STAGES.map((stage) => {
            const sec = avgStages[stage];
            const pctStr = avgStageTotal > 0 ? `${formatAverage((sec / avgStageTotal) * 100, prefs, 2)}%` : "0%";
            return (
              <tr
                key={stage}
                className={hoverStage === stage ? "is-highlighted" : undefined}
                onMouseEnter={() => setHoverStage(stage)}
                onMouseLeave={() => setHoverStage(null)}
                style={{ cursor: "pointer" }}
              >
                <td><span style={{ color: STAGE_COLOR[stage] }}>●</span> {t(`tiles_sleep.stage.${stage}`)}</td>
                <td>{formatDuration(sec)}</td>
                <td>{pctStr}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Modal({ data }: ModalContentProps) {
  return data.mode === "home" ? <HomeModal data={data} /> : <SummariesModal data={data} />;
}

const def: TileDefinition = {
  id: "sleep",
  titleKey: "tiles.sleep.title",
  sizes: ["1x1", "2x1", "2x2"],
  Tile,
  Modal,
};

export default def;
