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
import { fmtAvg, fmtDate, fmtDuration, fmtTime } from "../../utils/format";
import type { Prefs } from "../../utils/format";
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
  usePrefs,
} from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";
import "./Sleep.css";

type StageKey = "DEEP" | "REM" | "LIGHT" | "AWAKE";
const STAGES: StageKey[] = ["DEEP", "REM", "LIGHT", "AWAKE"];
const HYPN_ROWS: StageKey[] = ["AWAKE", "REM", "LIGHT", "DEEP"];
const STAGE_COLOR: Record<StageKey, string> = {
  DEEP: "#1a73e8",
  REM: "#9334e6",
  LIGHT: "#669df6",
  AWAKE: "#f29900",
};

const durSec = (a: string, b: string) => Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 1000);

function stageTotals(stages: SleepStage[]) {
  const sec: Record<StageKey, number> = { DEEP: 0, REM: 0, LIGHT: 0, AWAKE: 0 };
  for (const s of stages) {
    if (s.type in sec) sec[s.type as StageKey] += durSec(s.startTime, s.endTime);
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
      {STAGES.map((k) =>
        sec[k] > 0 ? (
          <div
            key={k}
            title={`${t(`tiles_sleep.stage.${k}`)}: ${fmtDuration(sec[k])}`}
            style={{
              width: `${(sec[k] / total) * 100}%`,
              background: STAGE_COLOR[k],
              opacity: hover && hover !== k ? 0.3 : 1,
              transition: "opacity .12s",
            }}
            onMouseEnter={onHover ? () => onHover(k) : undefined}
            onMouseLeave={onHover ? () => onHover(null) : undefined}
          />
        ) : null,
      )}
    </div>
  );
}

interface HypnSeg {
  startMs: number;
  endMs: number;
  stage: StageKey;
}

function toHypnSegs(stages: SleepStage[]): HypnSeg[] {
  return [...stages]
    .map((s) => ({
      startMs: new Date(s.startTime).getTime(),
      endMs: new Date(s.endTime).getTime(),
      stage: (s.type in STAGE_COLOR ? s.type : "LIGHT") as StageKey,
    }))
    .filter((s) => isFinite(s.startMs) && isFinite(s.endMs) && s.endMs > s.startMs)
    .sort((a, b) => a.startMs - b.startMs);
}

function stageAtTs(segs: HypnSeg[], ts: number): HypnSeg | null {
  for (const s of segs) {
    if (ts >= s.startMs && ts <= s.endMs) return s;
  }
  return null;
}

function Hypnogram({
  stages,
  segs: segsProp,
  startMs: domainStart,
  endMs: domainEnd,
  highlight,
  hoverTs,
  onHoverChange,
  compact,
}: {
  stages?: SleepStage[];
  segs?: HypnSeg[];
  startMs?: number;
  endMs?: number;
  highlight?: StageKey | null;
  hoverTs?: number | null;
  onHoverChange?: (ts: number | null, stage: StageKey | null) => void;
  compact?: boolean;
}) {
  const p = usePrefs();
  const plotRef = useRef<HTMLDivElement>(null);
  const segs = useMemo(() => (segsProp ? segsProp : toHypnSegs(stages ?? [])), [segsProp, stages]);
  if (!segs.length) return <Empty />;

  const startMs = domainStart ?? segs[0].startMs;
  const endMs = domainEnd ?? segs[segs.length - 1].endMs;
  const span = Math.max(1, endMs - startMs);

  const rowIdx = (st: StageKey) => HYPN_ROWS.indexOf(st);
  const hoveredSeg = hoverTs != null ? stageAtTs(segs, hoverTs) : null;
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
    const seg = stageAtTs(segs, ts);
    onHoverChange(ts, seg?.stage ?? null);
  };

  return (
    <div className={`sl-hypn${compact ? " compact" : ""}`}>
      <div className="sl-hypn-body">
        {!compact && (
          <div className="sl-hypn-labels">
            {HYPN_ROWS.map((k) => (
              <span
                key={k}
                className={highlight === k ? "hl" : undefined}
                onMouseEnter={() => onHoverChange?.(null, k)}
                onMouseLeave={() => onHoverChange?.(null, null)}
              >
                {t(`tiles_sleep.stage.${k}`)}
              </span>
            ))}
          </div>
        )}
        <div
          className="sl-hypn-plot"
          ref={plotRef}
          onMouseMove={handleMove}
          onMouseLeave={() => onHoverChange?.(null, null)}
        >
          {HYPN_ROWS.map((k, idx) => (
            <div key={k} className="sl-hypn-lane" style={{ top: `${idx * 25}%` }} />
          ))}
          {segs.map((seg, i) => {
            if (i === 0) return null;
            const prev = segs[i - 1];
            const prevR = rowIdx(prev.stage);
            const curR = rowIdx(seg.stage);
            if (prevR === curR || seg.startMs - prev.endMs > 60_000) return null;
            const xPct = Math.max(0, Math.min(100, ((seg.startMs - startMs) / span) * 100));
            const y1 = Math.min(prevR, curR) * 25 + 12.5;
            const y2 = Math.max(prevR, curR) * 25 + 12.5;
            return <div key={`c-${i}`} className="sl-hypn-conn" style={{ left: `${xPct}%`, top: `${y1}%`, height: `${y2 - y1}%` }} />;
          })}
          {segs.map((seg, i) => {
            const leftPct = Math.max(0, ((seg.startMs - startMs) / span) * 100);
            const rightPct = Math.min(100, ((seg.endMs - startMs) / span) * 100);
            const widthPct = Math.max(0.35, rightPct - leftPct);
            const r = rowIdx(seg.stage);
            const dimmed = highlight != null && highlight !== seg.stage;
            return (
              <div
                key={`s-${i}`}
                className="sl-hypn-seg"
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  top: `${r * 25 + 4}%`,
                  height: "17%",
                  background: STAGE_COLOR[seg.stage],
                  opacity: dimmed ? 0.25 : 1,
                }}
              />
            );
          })}
          {hoverPct != null && <div className="sl-hypn-crosshair" style={{ left: `${hoverPct}%` }} />}
          {hoveredSeg && hoverPct != null && (
            <div
              className="sl-hypn-tip"
              style={{ left: `${Math.max(12, Math.min(88, hoverPct))}%` }}
            >
              <span style={{ color: STAGE_COLOR[hoveredSeg.stage] }}>●</span>{" "}
              <strong>{t(`tiles_sleep.stage.${hoveredSeg.stage}`)}</strong>{" "}
              <span className="muted">
                {fmtTime(new Date(hoveredSeg.startMs).toISOString(), p)}–{fmtTime(new Date(hoveredSeg.endMs).toISOString(), p)} ·{" "}
                {fmtDuration((hoveredSeg.endMs - hoveredSeg.startMs) / 1000)}
              </span>
            </div>
          )}
        </div>
      </div>
      {!compact && (
        <div className="sl-hypn-axis">
          {axisTicks.map((ms, i) => (
            <span key={i}>{fmtTime(new Date(ms).toISOString(), p)}</span>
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
    const m = minutesOfDay(iso, tz);
    return wrapMidnight && m < 720 ? m + 1440 : m;
  });
  return Math.round(mean(mins)!) % 1440;
}

function fmtClockMin(m: number | null, p: Prefs): string {
  if (m == null) return "—";
  const h = Math.floor(m / 60) % 24;
  return new Intl.DateTimeFormat(p.locale, { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: p.hour12 }).format(
    new Date(Date.UTC(2000, 0, 1, h, m % 60)),
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const p = usePrefs();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);
  const [hoverTs, setHoverTs] = useState<number | null>(null);
  const title = t("tiles.sleep.title");

  if (data.mode === "home") {
    const sl = data.summary?.sleep;
    const hasSleep = !!sl?.interval?.startTime && !!sl?.interval?.endTime;
    if (!hasSleep) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;

    const stages = sl.stages ?? [];
    const totals = stages.length ? stageTotals(stages) : null;
    const totalSec = totals ? totals.actual || totals.total : durSec(sl.interval.startTime, sl.interval.endTime);
    const goalMin = data.goal("goal_sleep");
    const pct = goalMin ? Math.round((totalSec / 60 / goalMin) * 100) : null;
    const goalCls = pct == null ? "" : pct >= 100 ? "goal-met" : "goal-missed";
    const rangeStr = `${fmtTime(sl.interval.startTime, p)} – ${fmtTime(sl.interval.endTime, p)}`;

    if (size === "1x1") {
      return (
        <Shell title={title} size={size} onClick={onOpen}>
          <div className="tl-big">{fmtDuration(totalSec)}</div>
          <div className="tl-sub">{rangeStr}</div>
          <Progress pct={pct} />
          <div className={`tl-sub ${goalCls}`}>
            {goalMin != null ? t("tiles_sleep.goal", { goal: fmtDuration(goalMin * 60), pct: pct ?? 0 }) : t("tiles.common.no_goal")}
          </div>
        </Shell>
      );
    }

    if (size === "2x1") {
      return (
        <Shell title={title} size={size} onClick={onOpen}>
          <div className="tl-row">
            <div className="tl-col fixed">
              <div className="tl-big">{fmtDuration(totalSec)}</div>
              <div className="tl-sub">{rangeStr}</div>
              <Progress pct={pct} />
              <div className={`tl-sub ${goalCls}`}>
                {goalMin != null ? t("tiles_sleep.goal", { goal: fmtDuration(goalMin * 60), pct: pct ?? 0 }) : t("tiles.common.no_goal")}
              </div>
            </div>
            <div className="tl-col" style={{ flex: 1 }}>
              {totals && <StageBar sec={totals.sec} total={totals.total} hover={hoverStage} onHover={setHoverStage} />}
              <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                {totals && STAGES.map((k) => (
                  <span
                    key={k}
                    style={{ opacity: hoverStage && hoverStage !== k ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                    onMouseEnter={() => setHoverStage(k)}
                    onMouseLeave={() => setHoverStage(null)}
                  >
                    <span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)} {fmtDuration(totals.sec[k])}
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
        <div className="tl-sub" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <strong style={{ fontSize: 20, color: "CanvasText" }}>{fmtDuration(totalSec)}</strong>
          <span>
            {rangeStr}
            {pct != null && <span className={goalCls || undefined}> • {pct}%</span>}
          </span>
        </div>
        <div className="tl-chart">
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
          <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {STAGES.map((k) => (
              <span
                key={k}
                style={{ opacity: hoverStage && hoverStage !== k ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                onMouseEnter={() => {
                  setHoverStage(k);
                  setHoverTs(null);
                }}
                onMouseLeave={() => setHoverStage(null)}
              >
                <span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)}: {fmtDuration(totals.sec[k])}
              </span>
            ))}
          </div>
        )}
      </Shell>
    );
  }

  // Summaries mode
  const slDays = data.days.filter((d) => d.sleep != null);
  const prevSlDays = data.prevDays.filter((d) => d.sleep != null);
  if (!slDays.length) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;

  const durOf = (s: NonNullable<(typeof slDays)[number]["sleep"]>) => s.deepSec + s.remSec + s.lightSec;
  const avgSec = mean(slDays.map((d) => durOf(d.sleep!)));
  const prevAvgSec = mean(prevSlDays.map((d) => durOf(d.sleep!)));
  const goalDays = slDays.map((d) => data.goalOn("goal_sleep", d.date)).filter((g): g is number => g != null);
  const avgGoalMin = mean(goalDays);
  const avgMet = avgSec != null && avgGoalMin != null ? avgSec / 60 >= avgGoalMin : null;
  const met = slDays.filter((d) => {
    const g = data.goalOn("goal_sleep", d.date);
    return g != null && durOf(d.sleep!) / 60 >= g;
  }).length;
  const metCls = avgMet == null ? "" : avgMet ? "goal-met" : "goal-missed";
  const metDaysCls = goalDays.length ? (met === slDays.length ? "goal-met" : met === 0 ? "goal-missed" : undefined) : undefined;

  if (size === "1x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className={`tl-big ${metCls}`}>{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</div>
        <Delta cur={avgSec} prev={prevAvgSec} />
        <div className={`tl-sub${metDaysCls ? ` ${metDaysCls}` : ""}`}>
          {t("tiles_sleep.nights", { met, total: slDays.length })}
        </div>
      </Shell>
    );
  }

  const avgStages: Record<StageKey, number> = {
    DEEP: mean(slDays.map((d) => d.sleep!.deepSec)) ?? 0,
    REM: mean(slDays.map((d) => d.sleep!.remSec)) ?? 0,
    LIGHT: mean(slDays.map((d) => d.sleep!.lightSec)) ?? 0,
    AWAKE: mean(slDays.map((d) => d.sleep!.awakeSec)) ?? 0,
  };
  const avgTot = sum(Object.values(avgStages));

  if (size === "2x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tl-row">
          <div className="tl-col fixed">
            <div className={`tl-big ${metCls}`}>{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</div>
            <Delta cur={avgSec} prev={prevAvgSec} />
            <div className={`tl-sub${metDaysCls ? ` ${metDaysCls}` : ""}`}>
              {t("tiles_sleep.nights", { met, total: slDays.length })}
            </div>
          </div>
          <div className="tl-col" style={{ flex: 1 }}>
            <StageBar sec={avgStages} total={avgTot} hover={hoverStage} onHover={setHoverStage} />
            <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {STAGES.map((k) => (
                <span
                  key={k}
                  style={{ opacity: hoverStage && hoverStage !== k ? 0.4 : 1, transition: "opacity .12s", cursor: "default" }}
                  onMouseEnter={() => setHoverStage(k)}
                  onMouseLeave={() => setHoverStage(null)}
                >
                  <span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)} {fmtDuration(avgStages[k])}
                </span>
              ))}
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const chartData = slDays.map((d) => {
    const gMin = data.goalOn("goal_sleep", d.date);
    return {
      date: fmtDate(d.date, p, { month: "short", day: "numeric" }),
      DEEP: Number((d.sleep!.deepSec / 3600).toFixed(2)),
      REM: Number((d.sleep!.remSec / 3600).toFixed(2)),
      LIGHT: Number((d.sleep!.lightSec / 3600).toFixed(2)),
      AWAKE: Number((d.sleep!.awakeSec / 3600).toFixed(2)),
      goal: gMin != null ? Number((gMin / 60).toFixed(2)) : null,
    };
  });

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className="tl-sub" style={{ display: "flex", justifyContent: "space-between" }}>
        <span className={metCls}>{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</span>
        <Delta cur={avgSec} prev={prevAvgSec} />
      </div>
      <div className="tl-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
            <XAxis dataKey="date" minTickGap={18} />
            <YAxis width={32} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v, name) => [`${fmtAvg(Number(v), p, 2)}h`, String(name)]}
            />
            <Line dataKey="goal" name={t("tiles_sleep.goalLine")} type="stepAfter" stroke={GOAL_MET_COLOR} strokeDasharray="4 4" dot={false} isAnimationActive={false} connectNulls />
            {avgSec != null && <ReferenceLine y={avgSec / 3600} stroke="var(--accent)" strokeDasharray="2 2" />}
            {STAGES.map((k) => (
              <Bar key={k} dataKey={k} name={t(`tiles_sleep.stage.${k}`)} stackId="s" fill={STAGE_COLOR[k]} isAnimationActive={false} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Shell>
  );
}

function HomeModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "home" }> }) {
  const p = usePrefs();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);
  const [hoverTs, setHoverTs] = useState<number | null>(null);

  const sl = data.summary?.sleep;
  const rawStages = sl?.stages;
  const segs = useMemo(() => toHypnSegs(rawStages ?? []), [rawStages]);
  const intStart = sl?.interval?.startTime ? new Date(sl.interval.startTime).getTime() : 0;
  const intEnd = sl?.interval?.endTime ? new Date(sl.interval.endTime).getTime() : intStart;
  const startMs = segs.length ? Math.min(intStart, segs[0].startMs) : intStart;
  const endMs = segs.length ? Math.max(intEnd, segs[segs.length - 1].endMs) : intEnd;
  const rawReadings = data.summary?.heartRate?.readings;
  const hrPts = useMemo(
    () =>
      (rawReadings ?? [])
        .map((r) => ({ ts: new Date(r.start).getTime(), avg: r.average }))
        .filter((r) => isFinite(r.ts) && r.avg > 0 && r.ts >= startMs && r.ts <= endMs)
        .sort((a, b) => a.ts - b.ts),
    [rawReadings, startMs, endMs],
  );

  if (!sl?.interval?.startTime) return <Empty />;
  const stages = rawStages ?? [];
  const totals = stageTotals(stages);
  const inBed = durSec(sl.interval.startTime, sl.interval.endTime) || totals.total;
  const actual = totals.total ? totals.actual : inBed;
  const goalMin = data.goal("goal_sleep");
  const pct = goalMin ? Math.round((actual / 60 / goalMin) * 100) : null;
  const goalCls = pct == null ? undefined : pct >= 100 ? "goal-met" : "goal-missed";
  const avgHr = mean(hrPts.map((r) => r.avg));

  const nearestHr =
    hoverTs != null && hrPts.length
      ? hrPts.reduce((best, cur) => (Math.abs(cur.ts - hoverTs) < Math.abs(best.ts - hoverTs) ? cur : best))
      : null;

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat label={t("tiles_sleep.start")} value={fmtTime(sl.interval.startTime, p)} />
        <Stat label={t("tiles_sleep.stop")} value={fmtTime(sl.interval.endTime, p)} />
        <Stat label={t("tiles_sleep.timeInBed")} value={fmtDuration(inBed)} />
        <Stat label={t("tiles_sleep.actual")} value={fmtDuration(actual)} />
        <Stat label={t("tiles_sleep.goalPct")} value={pct != null ? `${pct}%` : "—"} valueClassName={goalCls} />
      </div>

      <h4 className="tl-section">
        {t("tiles_sleep.sleepingHr")} {avgHr != null ? `(${t("tiles_sleep.avgHr", { bpm: fmtAvg(avgHr, p) })})` : ""}
      </h4>
      <div className="tl-chart-fixed" style={{ height: 175 }}>
        {hrPts.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={hrPts}
              margin={{ top: 8, right: 12, left: 6, bottom: 0 }}
              onMouseMove={(e) => {
                const di = chartHoverIndex(e, hrPts.length);
                if (di != null) {
                  const ts = hrPts[di].ts;
                  setHoverTs(ts);
                  setHoverStage(stageAtTs(segs, ts)?.stage ?? null);
                }
              }}
              onMouseLeave={() => {
                setHoverTs(null);
                setHoverStage(null);
              }}
            >
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="ts" type="number" domain={[startMs, endMs]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), p)} minTickGap={40} />
              <YAxis width={52} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), p)}
                formatter={(v) => [`${fmtAvg(Number(v), p)} ${t("tiles_hr.bpm")}`, t("tiles_hr.avg")]}
              />
              {hoverStage &&
                segs
                  .filter((s) => s.stage === hoverStage)
                  .map((s, idx) => (
                    <ReferenceArea key={idx} x1={s.startMs} x2={s.endMs} fill={STAGE_COLOR[hoverStage]} fillOpacity={0.2} />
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
                  label={{ value: `${t("tiles_hr.avg")} ${fmtAvg(avgHr, p)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" }}
                />
              )}
              <Line type="monotone" dataKey="avg" stroke={HR_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
              {nearestHr && <ReferenceDot x={nearestHr.ts} y={nearestHr.avg} r={4} fill={HR_COLOR} stroke="#fff" />}
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty />}
      </div>

      <h4 className="tl-section">{t("tiles_sleep.hypnogram")}</h4>
      <div className="tl-chart-fixed" style={{ height: 155 }}>
        <Hypnogram
          segs={segs}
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

      <h4 className="tl-section">{t("tiles_sleep.stagesTable")}</h4>
      <table className="tl-table">
        <thead>
          <tr><th>{t("tiles_sleep.stageCol")}</th><th>{t("tiles_sleep.timeCol")}</th><th>{t("tiles_sleep.pctCol")}</th></tr>
        </thead>
        <tbody>
          {STAGES.map((k) => {
            const s = totals.sec[k];
            const pStr = totals.total > 0 ? `${fmtAvg((s / totals.total) * 100, p, 2)}%` : "0%";
            return (
              <tr
                key={k}
                className={hoverStage === k ? "hl" : undefined}
                onMouseEnter={() => {
                  setHoverStage(k);
                  setHoverTs(null);
                }}
                onMouseLeave={() => setHoverStage(null)}
                style={{ cursor: "pointer" }}
              >
                <td><span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)}</td>
                <td>{fmtDuration(s)}</td>
                <td>{pStr}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SummariesModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "summaries" }> }) {
  const p = usePrefs();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);

  const slDays = data.days.filter((d) => d.sleep != null);
  if (!slDays.length) return <Empty />;
  const durOf = (s: NonNullable<(typeof slDays)[number]["sleep"]>) => s.deepSec + s.remSec + s.lightSec;
  const avgSec = mean(slDays.map((d) => durOf(d.sleep!)));
  const avgBed = avgClockMinutes(slDays.map((d) => d.sleep!.startTime), p.timezone, true);
  const avgWake = avgClockMinutes(slDays.map((d) => d.sleep!.endTime), p.timezone, false);
  const goalDays = slDays.map((d) => data.goalOn("goal_sleep", d.date)).filter((g): g is number => g != null);
  const avgGoalMin = mean(goalDays);
  const avgMet = avgSec != null && avgGoalMin != null ? avgSec / 60 >= avgGoalMin : null;
  const met = slDays.filter((d) => {
    const g = data.goalOn("goal_sleep", d.date);
    return g != null && durOf(d.sleep!) / 60 >= g;
  }).length;
  const metPct = (met / slDays.length) * 100;
  const metDaysCls = goalDays.length ? (met === slDays.length ? "goal-met" : met === 0 ? "goal-missed" : undefined) : undefined;

  const chartData = slDays.map((d) => {
    const s = d.sleep!;
    const gMin = data.goalOn("goal_sleep", d.date);
    const dayMet = gMin != null ? durOf(s) / 60 >= gMin : null;
    const bed = minutesOfDay(s.startTime, p.timezone);
    const wake = minutesOfDay(s.endTime, p.timezone);
    // Relative to 18:00 (0 = 18:00, 14 = 08:00 next day) so floating bars don't wrap across midnight
    const rel = (m: number) => ((m - 1080 + 1440) % 1440) / 60;
    const b = rel(bed);
    let w = rel(wake);
    if (w <= b) w += 24;
    return {
      date: fmtDate(d.date, p, { month: "short", day: "numeric" }),
      DEEP: Number((s.deepSec / 3600).toFixed(2)),
      REM: Number((s.remSec / 3600).toFixed(2)),
      LIGHT: Number((s.lightSec / 3600).toFixed(2)),
      AWAKE: Number((s.awakeSec / 3600).toFixed(2)),
      goal: gMin != null ? Number((gMin / 60).toFixed(2)) : null,
      dayMet,
      base: Number(b.toFixed(2)),
      span: Number((w - b).toFixed(2)),
      bedLabel: fmtTime(s.startTime, p),
      wakeLabel: fmtTime(s.endTime, p),
    };
  });

  const avgStages: Record<StageKey, number> = {
    DEEP: mean(slDays.map((d) => d.sleep!.deepSec)) ?? 0,
    REM: mean(slDays.map((d) => d.sleep!.remSec)) ?? 0,
    LIGHT: mean(slDays.map((d) => d.sleep!.lightSec)) ?? 0,
    AWAKE: mean(slDays.map((d) => d.sleep!.awakeSec)) ?? 0,
  };
  const avgTot = sum(Object.values(avgStages));

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat
          label={t("tiles_sleep.avgDuration")}
          value={fmtDuration(avgSec)}
          valueClassName={avgMet == null ? undefined : avgMet ? "goal-met" : "goal-missed"}
        />
        <Stat label={t("tiles_sleep.avgBedtime")} value={fmtClockMin(avgBed, p)} />
        <Stat label={t("tiles_sleep.avgWake")} value={fmtClockMin(avgWake, p)} />
        <Stat
          label={t("tiles_sleep.goalMet")}
          value={`${met}/${slDays.length} (${fmtAvg(metPct, p, 2)}%)`}
          valueClassName={metDaysCls}
        />
      </div>

      <h4 className="tl-section">{t("tiles_sleep.durationStages")}</h4>
      <div className="tl-chart-fixed" style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} syncId="sleep-summaries" margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={36} unit="h" />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v, name) => [`${fmtAvg(Number(v), p, 2)}h`, String(name)]}
            />
            {STAGES.map((k) => (
              <Bar
                key={k}
                dataKey={k}
                name={t(`tiles_sleep.stage.${k}`)}
                stackId="s"
                fill={STAGE_COLOR[k]}
                fillOpacity={hoverStage && hoverStage !== k ? 0.3 : 1}
                isAnimationActive={false}
                onMouseEnter={() => setHoverStage(k)}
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

      <h4 className="tl-section">{t("tiles_sleep.schedule")}</h4>
      <div className="tl-chart-fixed" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} syncId="sleep-summaries" margin={{ top: 6, right: 8, left: -6, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={48} domain={[0, 18]} tickFormatter={(v: number) => fmtClockMin((1080 + Math.round(v * 60)) % 1440, p)} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(_, __, item) => [`${item?.payload?.bedLabel ?? ""} – ${item?.payload?.wakeLabel ?? ""}`, t("tiles_sleep.schedule")]}
            />
            <Bar dataKey="base" stackId="f" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="span" stackId="f" radius={[4, 4, 4, 4]} isAnimationActive={false}>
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

      <h4 className="tl-section">{t("tiles_sleep.stagesTable")}</h4>
      <table className="tl-table">
        <thead>
          <tr><th>{t("tiles_sleep.stageCol")}</th><th>{t("tiles_sleep.timeCol")}</th><th>{t("tiles_sleep.pctCol")}</th></tr>
        </thead>
        <tbody>
          {STAGES.map((k) => {
            const s = avgStages[k];
            const pStr = avgTot > 0 ? `${fmtAvg((s / avgTot) * 100, p, 2)}%` : "0%";
            return (
              <tr
                key={k}
                className={hoverStage === k ? "hl" : undefined}
                onMouseEnter={() => setHoverStage(k)}
                onMouseLeave={() => setHoverStage(null)}
                style={{ cursor: "pointer" }}
              >
                <td><span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)}</td>
                <td>{fmtDuration(s)}</td>
                <td>{pStr}</td>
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
