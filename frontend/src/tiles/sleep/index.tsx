import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SleepStage } from "../../api/types";
import { t } from "../../i18n";
import { fmtDate, fmtDuration, fmtNumber, fmtTime } from "../../utils/format";
import type { Prefs } from "../../utils/format";
import { Delta, Empty, Progress, Shell, Stat, gridProps, mean, minutesOfDay, sum, usePrefs } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

type StageKey = "DEEP" | "REM" | "LIGHT" | "AWAKE";
const STAGES: StageKey[] = ["DEEP", "REM", "LIGHT", "AWAKE"];
const STAGE_COLOR: Record<StageKey, string> = {
  DEEP: "#1a73e8",
  REM: "#9334e6",
  LIGHT: "#669df6",
  AWAKE: "#f29900",
};
const STAGE_Y: Record<StageKey, number> = { DEEP: 1, LIGHT: 2, REM: 3, AWAKE: 4 };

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

function StageBar({ sec, total }: { sec: Record<StageKey, number>; total: number }) {
  if (total <= 0) return null;
  return (
    <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", width: "100%", background: "#8883" }}>
      {STAGES.map((k) =>
        sec[k] > 0 ? (
          <div key={k} title={`${t(`tiles_sleep.stage.${k}`)}: ${fmtDuration(sec[k])}`} style={{ width: `${(sec[k] / total) * 100}%`, background: STAGE_COLOR[k] }} />
        ) : null,
      )}
    </div>
  );
}

function Hypnogram({ stages, highlight, compact }: { stages: SleepStage[]; highlight?: StageKey | null; compact?: boolean }) {
  const p = usePrefs();
  if (!stages.length) return <Empty />;
  const sorted = [...stages].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const data = sorted.map((s) => ({
    ts: new Date(s.startTime).getTime(),
    y: STAGE_Y[s.type as StageKey] ?? 2,
    stage: s.type,
  }));
  const last = sorted[sorted.length - 1];
  data.push({ ts: new Date(last.endTime).getTime(), y: STAGE_Y[last.type as StageKey] ?? 2, stage: last.type });

  const startMs = data[0].ts;
  const endMs = data[data.length - 1].ts;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 6, right: 8, left: compact ? 0 : 6, bottom: 0 }}>
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis
          dataKey="ts"
          type="number"
          domain={[startMs, endMs]}
          hide={compact}
          tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), p)}
          minTickGap={40}
        />
        <YAxis
          domain={[0.5, 4.5]}
          ticks={[1, 2, 3, 4]}
          hide={compact}
          width={52}
          tickFormatter={(y: number) => {
            const k = (Object.keys(STAGE_Y) as StageKey[]).find((s) => STAGE_Y[s] === y);
            return k ? t(`tiles_sleep.stage.${k}`) : "";
          }}
        />
        {highlight &&
          sorted
            .filter((s) => s.type === highlight)
            .map((s, idx) => (
              <ReferenceArea
                key={idx}
                x1={new Date(s.startTime).getTime()}
                x2={new Date(s.endTime).getTime()}
                fill={STAGE_COLOR[highlight]}
                fillOpacity={0.22}
              />
            ))}
        {!compact && (
          <Tooltip
            labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), p)}
            formatter={(v) => {
              const k = (Object.keys(STAGE_Y) as StageKey[]).find((s) => STAGE_Y[s] === Number(v));
              return k ? t(`tiles_sleep.stage.${k}`) : String(v);
            }}
          />
        )}
        <Line type="stepAfter" dataKey="y" stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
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
    const rangeStr = `${fmtTime(sl.interval.startTime, p)} – ${fmtTime(sl.interval.endTime, p)}`;

    if (size === "1x1") {
      return (
        <Shell title={title} size={size} onClick={onOpen}>
          <div className="tl-big">{fmtDuration(totalSec)}</div>
          <div className="tl-sub">{rangeStr}</div>
          <Progress pct={pct} />
          <div className="tl-sub">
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
              <div className="tl-sub">
                {goalMin != null ? t("tiles_sleep.goal", { goal: fmtDuration(goalMin * 60), pct: pct ?? 0 }) : t("tiles.common.no_goal")}
              </div>
            </div>
            <div className="tl-col" style={{ flex: 1 }}>
              {totals && <StageBar sec={totals.sec} total={totals.total} />}
              <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                {totals && STAGES.map((k) => (
                  <span key={k}>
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
          <span>{rangeStr} {pct != null ? `• ${pct}%` : ""}</span>
        </div>
        <div className="tl-chart"><Hypnogram stages={stages} /></div>
        {totals && (
          <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {STAGES.map((k) => (
              <span key={k}><span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)}: {fmtDuration(totals.sec[k])}</span>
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
  const met = slDays.filter((d) => {
    const g = data.goalOn("goal_sleep", d.date);
    return g != null && durOf(d.sleep!) / 60 >= g;
  }).length;

  if (size === "1x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tl-big">{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</div>
        <Delta cur={avgSec} prev={prevAvgSec} />
        <div className="tl-sub">{t("tiles_sleep.nights", { met, total: slDays.length })}</div>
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
            <div className="tl-big">{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</div>
            <Delta cur={avgSec} prev={prevAvgSec} />
            <div className="tl-sub">{t("tiles_sleep.nights", { met, total: slDays.length })}</div>
          </div>
          <div className="tl-col" style={{ flex: 1 }}>
            <StageBar sec={avgStages} total={avgTot} />
            <div className="tl-sub" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {STAGES.map((k) => (
                <span key={k}><span style={{ color: STAGE_COLOR[k] }}>●</span> {t(`tiles_sleep.stage.${k}`)} {fmtDuration(avgStages[k])}</span>
              ))}
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const chartData = slDays.map((d) => ({
    date: fmtDate(d.date, p, { month: "short", day: "numeric" }),
    DEEP: Number((d.sleep!.deepSec / 3600).toFixed(2)),
    REM: Number((d.sleep!.remSec / 3600).toFixed(2)),
    LIGHT: Number((d.sleep!.lightSec / 3600).toFixed(2)),
    AWAKE: Number((d.sleep!.awakeSec / 3600).toFixed(2)),
  }));
  const goalH = (data.goalOn("goal_sleep", data.range.to) ?? 480) / 60;

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className="tl-sub" style={{ display: "flex", justifyContent: "space-between" }}>
        <span>{t("tiles_sleep.avgShort", { value: fmtDuration(avgSec) })}</span>
        <Delta cur={avgSec} prev={prevAvgSec} />
      </div>
      <div className="tl-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
            <XAxis dataKey="date" minTickGap={18} />
            <YAxis width={32} />
            <ReferenceLine y={goalH} stroke="#34a853" strokeDasharray="4 4" />
            {avgSec != null && <ReferenceLine y={avgSec / 3600} stroke="var(--accent)" strokeDasharray="2 2" />}
            {STAGES.map((k) => <Bar key={k} dataKey={k} stackId="s" fill={STAGE_COLOR[k]} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const p = usePrefs();
  const [hoverStage, setHoverStage] = useState<StageKey | null>(null);

  if (data.mode === "home") {
    const sl = data.summary?.sleep;
    if (!sl?.interval?.startTime) return <Empty />;
    const stages = sl.stages ?? [];
    const totals = stageTotals(stages);
    const inBed = durSec(sl.interval.startTime, sl.interval.endTime) || totals.total;
    const actual = totals.total ? totals.actual : inBed;
    const goalMin = data.goal("goal_sleep");
    const pct = goalMin ? Math.round((actual / 60 / goalMin) * 100) : null;

    const startMs = new Date(sl.interval.startTime).getTime();
    const endMs = new Date(sl.interval.endTime).getTime();
    const hrPts = (data.summary?.heartRate?.readings ?? [])
      .map((r) => ({ ts: new Date(r.start).getTime(), avg: r.average }))
      .filter((r) => r.ts >= startMs && r.ts <= endMs);
    const avgHr = mean(hrPts.map((r) => r.avg));

    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat label={t("tiles_sleep.start")} value={fmtTime(sl.interval.startTime, p)} />
          <Stat label={t("tiles_sleep.stop")} value={fmtTime(sl.interval.endTime, p)} />
          <Stat label={t("tiles_sleep.timeInBed")} value={fmtDuration(inBed)} />
          <Stat label={t("tiles_sleep.actual")} value={fmtDuration(actual)} />
          <Stat label={t("tiles_sleep.goalPct")} value={pct != null ? `${pct}%` : "—"} />
        </div>

        <h4 className="tl-section">{t("tiles_sleep.hypnogram")}</h4>
        <div className="tl-chart-fixed" style={{ height: 200 }}><Hypnogram stages={stages} highlight={hoverStage} /></div>

        <h4 className="tl-section">{t("tiles_sleep.sleepingHr")} {avgHr != null ? `(${t("tiles_sleep.avgHr", { bpm: fmtNumber(avgHr, p, 0) })})` : ""}</h4>
        <div className="tl-chart-fixed" style={{ height: 170 }}>
          {hrPts.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hrPts} margin={{ top: 6, right: 8, left: 6, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="ts" type="number" domain={[startMs, endMs]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), p)} minTickGap={40} />
                <YAxis width={52} domain={["auto", "auto"]} />
                <Tooltip labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), p)} />
                {avgHr != null && <ReferenceLine y={avgHr} stroke="#ea4335" strokeDasharray="4 4" />}
                <Line type="monotone" dataKey="avg" stroke="#ea4335" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : <Empty />}
        </div>

        <h4 className="tl-section">{t("tiles_sleep.stagesTable")}</h4>
        <table className="tl-table">
          <thead>
            <tr><th>{t("tiles_sleep.stageCol")}</th><th>{t("tiles_sleep.timeCol")}</th><th>{t("tiles_sleep.pctCol")}</th></tr>
          </thead>
          <tbody>
            {STAGES.map((k) => {
              const s = totals.sec[k];
              const pStr = totals.total > 0 ? `${Math.round((s / totals.total) * 100)}%` : "0%";
              return (
                <tr key={k} onMouseEnter={() => setHoverStage(k)} onMouseLeave={() => setHoverStage(null)} style={{ cursor: "pointer" }}>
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

  // Summaries modal
  const slDays = data.days.filter((d) => d.sleep != null);
  if (!slDays.length) return <Empty />;
  const durOf = (s: NonNullable<(typeof slDays)[number]["sleep"]>) => s.deepSec + s.remSec + s.lightSec;
  const avgSec = mean(slDays.map((d) => durOf(d.sleep!)));
  const avgBed = avgClockMinutes(slDays.map((d) => d.sleep!.startTime), p.timezone, true);
  const avgWake = avgClockMinutes(slDays.map((d) => d.sleep!.endTime), p.timezone, false);
  const met = slDays.filter((d) => {
    const g = data.goalOn("goal_sleep", d.date);
    return g != null && durOf(d.sleep!) / 60 >= g;
  }).length;
  const goalH = (data.goalOn("goal_sleep", data.range.to) ?? 480) / 60;

  const chartData = slDays.map((d) => {
    const s = d.sleep!;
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
        <Stat label={t("tiles_sleep.avgDuration")} value={fmtDuration(avgSec)} />
        <Stat label={t("tiles_sleep.avgBedtime")} value={fmtClockMin(avgBed, p)} />
        <Stat label={t("tiles_sleep.avgWake")} value={fmtClockMin(avgWake, p)} />
        <Stat label={t("tiles_sleep.goalMet")} value={`${Math.round((met / slDays.length) * 100)}%`} />
      </div>

      <h4 className="tl-section">{t("tiles_sleep.durationStages")}</h4>
      <div className="tl-chart-fixed" style={{ height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={36} unit="h" />
            <Tooltip />
            <ReferenceLine y={goalH} stroke="#34a853" strokeDasharray="4 4" />
            {STAGES.map((k) => <Bar key={k} dataKey={k} name={t(`tiles_sleep.stage.${k}`)} stackId="s" fill={STAGE_COLOR[k]} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <h4 className="tl-section">{t("tiles_sleep.schedule")}</h4>
      <div className="tl-chart-fixed" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 6, right: 8, left: -6, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" minTickGap={20} />
            <YAxis width={48} domain={[0, 18]} tickFormatter={(v: number) => fmtClockMin((1080 + Math.round(v * 60)) % 1440, p)} />
            <Tooltip formatter={(_, __, item) => `${item?.payload?.bedLabel ?? ""} – ${item?.payload?.wakeLabel ?? ""}`} />
            <Bar dataKey="base" stackId="f" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="span" stackId="f" fill="var(--accent)" radius={[4, 4, 4, 4]} isAnimationActive={false} />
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
            const pStr = avgTot > 0 ? `${Math.round((s / avgTot) * 100)}%` : "0%";
            return (
              <tr key={k}>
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

const def: TileDefinition = {
  id: "sleep",
  titleKey: "tiles.sleep.title",
  sizes: ["1x1", "2x1", "2x2"],
  Tile,
  Modal,
};

export default def;
