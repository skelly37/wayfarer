import { useMemo, useState } from "react";
import {
  Area,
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
import type { DayAggregate, DailySummary, HeartRateReading } from "../../api/types";
import { ZoneBar, ZoneChips, ZoneTable } from "../../components/hr/HeartRateZones";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { addDays, fmtAvg, fmtDate, fmtDuration, fmtNumber, fmtTime, zonedToUtcIso } from "../../utils/format";
import { HR_COLOR, HR_ZONE_COLOR, HR_ZONE_ORDER, hrZoneForBpm, parseHrZones } from "../../utils/heartRate";
import type { HrZone } from "../../utils/heartRate";
import { Empty, Shell, Stat, gridProps, mean, tooltipStyle } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";
import "./HeartRate.css";

interface Stats {
  avg: number | null;
  min: number | null;
  max: number | null;
  rhr: number | null;
  zoneSec: Record<string, number>;
  totalSec: number;
  zones: HrZone[];
  readings: HeartRateReading[];
  hasData: boolean;
}

function homeStats(s: DailySummary | null, dateStr?: string, tz?: string): Stats {
  const allReadings = (s?.heartRate?.readings ?? []).filter((r) => r.average > 0);
  let readings = allReadings;
  if (dateStr && tz) {
    const dayStartMs = Date.parse(zonedToUtcIso(dateStr, "00:00", tz));
    const dayEndMs = Date.parse(zonedToUtcIso(addDays(dateStr, 1), "00:00", tz));
    readings = allReadings.filter((r) => {
      const startMs = new Date(r.start).getTime();
      return isFinite(startMs) && startMs >= dayStartMs && startMs < dayEndMs;
    });
  }
  const zones = parseHrZones(s?.heartRate?.zones);
  const zoneSec: Record<string, number> = {};
  let totalSec = 0;
  for (const r of readings) {
    const dur = (new Date(r.end).getTime() - new Date(r.start).getTime()) / 1000;
    const sec = isFinite(dur) && dur > 0 ? dur : 300;
    totalSec += sec;
    const z = hrZoneForBpm(r.average, zones);
    if (z) zoneSec[z.type] = (zoneSec[z.type] ?? 0) + sec;
  }
  const mins = readings.map((r) => r.min).filter((x) => x > 0);
  const maxs = readings.map((r) => r.max).filter((x) => x > 0);
  return {
    avg: mean(readings.map((r) => r.average)),
    min: s?.heartRate?.min || (mins.length ? Math.min(...mins) : null),
    max: s?.heartRate?.max || (maxs.length ? Math.max(...maxs) : null),
    rhr: s?.dailyVitals?.restingHeartRate || null,
    zoneSec,
    totalSec,
    zones,
    readings,
    hasData: readings.length > 0,
  };
}

function periodStats(days: DayAggregate[]) {
  const hr = days.map((d) => d.heartRate).filter((h): h is NonNullable<DayAggregate["heartRate"]> => !!h);
  const zoneSec: Record<string, number> = {};
  for (const h of hr) {
    for (const [k, v] of Object.entries(h.zoneSec ?? {})) {
      const norm = k === "BELOW" ? "LIGHT" : k;
      zoneSec[norm] = (zoneSec[norm] ?? 0) + (v || 0);
    }
  }
  const mins = hr.map((h) => h.min).filter((x): x is number => x != null && x > 0);
  const maxs = hr.map((h) => h.max).filter((x): x is number => x != null && x > 0);
  const rhrs = hr.map((h) => h.resting).filter((x): x is number => x != null && x > 0);
  const avgs = hr.map((h) => h.avg).filter((x): x is number => x != null && isFinite(x));
  return {
    rhr: mean(rhrs),
    avg: mean(avgs),
    min: mins.length ? Math.min(...mins) : null,
    max: maxs.length ? Math.max(...maxs) : null,
    zoneSec,
    totalSec: Object.values(zoneSec).reduce((a, b) => a + b, 0),
    hasData: hr.length > 0,
  };
}

function CompactStat({ l, v }: { l: string; v: string }) {
  return (
    <div className="hr-stat">
      <span className="l">{l}</span>
      <span className="v">{v}</span>
    </div>
  );
}

interface DayChartPoint {
  t: number;
  avg: number | null;
  band: [number, number] | null;
  isolated?: boolean;
}

function DayChart({ st, date, hover, fixed }: { st: Stats; date: string; hover: string | null; fixed?: boolean }) {
  const { prefs } = useSettings();
  const dayStartMs = Date.parse(zonedToUtcIso(date, "00:00", prefs.timezone));
  const dayEndMs = Date.parse(zonedToUtcIso(addDays(date, 1), "00:00", prefs.timezone));
  const ticks = useMemo(
    () => [
      dayStartMs,
      Date.parse(zonedToUtcIso(date, "06:00", prefs.timezone)),
      Date.parse(zonedToUtcIso(date, "12:00", prefs.timezone)),
      Date.parse(zonedToUtcIso(date, "18:00", prefs.timezone)),
      dayEndMs,
    ],
    [date, prefs.timezone, dayStartMs, dayEndMs],
  );

  const data = useMemo<DayChartPoint[]>(() => {
    const valid = st.readings
      .map((r) => ({
        startMs: new Date(r.start).getTime(),
        endMs: new Date(r.end).getTime(),
        avg: r.average,
        band: [r.min || r.average, r.max || r.average] as [number, number],
      }))
      .filter((d) => isFinite(d.startMs) && isFinite(d.endMs) && d.startMs >= dayStartMs && d.startMs < dayEndMs && d.avg > 0)
      .sort((a, b) => a.startMs - b.startMs);

    const out: DayChartPoint[] = [];
    for (let i = 0; i < valid.length; i++) {
      const cur = valid[i];
      if (i > 0) {
        const prev = valid[i - 1];
        if (cur.startMs - prev.endMs > 60_000) {
          out.push({ t: prev.endMs + 1, avg: null, band: null });
        }
      }
      out.push({ t: cur.startMs, avg: cur.avg, band: cur.band });
    }
    for (let i = 0; i < out.length; i++) {
      if (out[i].avg != null) {
        const prevNull = i === 0 || out[i - 1].avg == null;
        const nextNull = i === out.length - 1 || out[i + 1].avg == null;
        if (prevNull && nextNull) out[i].isolated = true;
      }
    }
    return out;
  }, [st.readings, dayStartMs, dayEndMs]);

  const nonNull = data.filter((d): d is DayChartPoint & { avg: number; band: [number, number] } => d.avg != null && d.band != null);
  if (!nonNull.length) return <Empty />;
  const lo = Math.min(...nonNull.map((d) => d.band[0]));
  const hi = Math.max(...nonNull.map((d) => d.band[1]));
  const domain: [number, number] = [Math.max(30, Math.floor(lo / 10) * 10 - 10), Math.ceil(hi / 10) * 10 + 10];
  const fmtT = (v: number) => fmtTime(new Date(v).toISOString(), prefs);
  return (
    <div className={`hr-chart${fixed ? " fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" type="number" scale="time" domain={[dayStartMs, dayEndMs]} ticks={ticks} tickFormatter={fmtT} tick={{ fontSize: 11 }} />
          <YAxis domain={domain} width={34} tick={{ fontSize: 11 }} allowDataOverflow />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(v) => fmtT(Number(v))}
            formatter={(v, name) => {
              if (v == null) return ["—", ""];
              return Array.isArray(v)
                ? [`${fmtNumber(v[0], prefs, 0)}–${fmtNumber(v[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                : [`${fmtAvg(Number(v), prefs)} ${t("tiles_hr.bpm")}`, name === "avg" ? t("tiles_hr.avg") : String(name)];
            }}
          />
          {st.zones.map((z) => {
            const y1 = Math.max(domain[0], z.min);
            const y2 = z.max != null ? Math.min(z.max, domain[1]) : domain[1];
            if (y2 <= y1) return null;
            return (
              <ReferenceArea
                key={`a${z.type}`}
                y1={y1}
                y2={y2}
                fill={z.color}
                fillOpacity={hover === z.type ? 0.32 : 0.06}
                ifOverflow="hidden"
              />
            );
          })}
          {st.zones
            .filter((z) => z.min >= domain[0] && z.min <= domain[1])
            .map((z) => (
              <ReferenceLine
                key={`l${z.type}`}
                y={z.min}
                stroke={z.color}
                strokeDasharray="4 3"
                strokeWidth={hover === z.type ? 2.5 : 1}
                ifOverflow="hidden"
                label={{
                  value: fixed ? `${z.label} ${z.min}` : String(z.min),
                  position: "insideTopLeft",
                  fontSize: 10,
                  fill: z.color,
                }}
              />
            ))}
          <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.22} connectNulls={false} isAnimationActive={false} />
          <Line
            dataKey="avg"
            stroke={HR_COLOR}
            strokeWidth={1.75}
            connectNulls={false}
            isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; payload?: DayChartPoint; index?: number }) =>
              props.payload?.isolated && props.cx != null && props.cy != null ? (
                <circle key={props.index} cx={props.cx} cy={props.cy} r={2} fill={HR_COLOR} />
              ) : (
                <g key={props.index} />
              )
            }
          />
          {st.avg != null && (
            <ReferenceLine
              y={st.avg}
              stroke="currentColor"
              strokeOpacity={0.65}
              strokeDasharray="2 2"
              label={{
                value: `${t("tiles_hr.avg")} ${fmtAvg(st.avg, prefs)}`,
                fontSize: 10,
                position: "insideTopRight",
                fill: "currentColor",
              }}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function HrDelta({ cur, prev, unit = "" }: { cur: number | null; prev: number | null; unit?: string }) {
  const { prefs } = useSettings();
  if (cur == null || prev == null) return null;
  const d = cur - prev;
  const rounded = Math.abs(d) < 0.005 ? 0 : d;
  const formatted = rounded === 0 ? "0" : `${rounded > 0 ? "+" : "-"}${fmtAvg(Math.abs(rounded), prefs, 2)}`;
  return (
    <div className={`hr-delta ${rounded > 0 ? "up" : rounded < 0 ? "down" : ""}`}>
      {rounded > 0 ? "▲ " : rounded < 0 ? "▼ " : "= "}
      {formatted}
      {unit} {t("tiles_hr.vsPrev")}
    </div>
  );
}

function TrendChart({ days, fixed }: { days: DayAggregate[]; fixed?: boolean }) {
  const { prefs } = useSettings();
  const data = days.map((d) => ({
    day: d.date,
    rhr: d.heartRate?.resting || null,
    avg: d.heartRate?.avg ?? null,
    band: d.heartRate?.min && d.heartRate?.max ? ([d.heartRate.min, d.heartRate.max] as [number, number]) : null,
  }));
  if (!data.some((d) => d.rhr != null || d.avg != null)) return <Empty />;
  return (
    <div className={`hr-chart${fixed ? " fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="day" tickFormatter={(d) => fmtDate(d, prefs, { year: undefined })} tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis domain={["dataMin - 5", "dataMax + 5"]} width={34} tick={{ fontSize: 11 }} tickFormatter={(v) => String(Math.round(v))} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(d) => fmtDate(String(d), prefs)}
            formatter={(v, n) =>
              Array.isArray(v)
                ? [`${fmtNumber(v[0], prefs, 0)}–${fmtNumber(v[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                : [`${fmtAvg(Number(v), prefs)} ${t("tiles_hr.bpm")}`, n === "rhr" ? t("tiles_hr.rhr") : t("tiles_hr.avg")]
            }
          />
          <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.15} isAnimationActive={false} connectNulls />
          <Line dataKey="avg" stroke={HR_COLOR} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
          <Line dataKey="rhr" stroke="#42a5f5" dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const home = data.mode === "home";
  const { prefs } = useSettings();
  const hs = useMemo(
    () => homeStats(data.mode === "home" ? data.summary : null, data.mode === "home" ? data.date : undefined, prefs.timezone),
    [data, prefs.timezone],
  );
  const ps = useMemo(() => periodStats(data.mode === "summaries" ? data.days : []), [data]);
  const pp = useMemo(() => periodStats(data.mode === "summaries" ? data.prevDays : []), [data]);

  const title = t("tiles.heart_rate.title");
  const hasData = home ? hs.hasData : ps.hasData;
  if (!hasData) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;

  const avg = home ? hs.avg : ps.avg;
  const rhr = home ? hs.rhr : ps.rhr;
  const min = home ? hs.min : ps.min;
  const max = home ? hs.max : ps.max;
  const zoneSec = home ? hs.zoneSec : ps.zoneSec;
  const zones = home ? hs.zones : undefined;
  const rhrLabel = home ? t("tiles_hr.rhr") : t("tiles_hr.avgRhr");

  const avgStr = fmtAvg(avg, prefs);
  const rhrStr = home ? fmtNumber(rhr, prefs, 0) : fmtAvg(rhr, prefs);
  const minStr = fmtNumber(min, prefs, 0);
  const maxStr = fmtNumber(max, prefs, 0);

  if (size === "1x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tl-sub">{home ? t("tiles_hr.avg") : rhrLabel}</div>
        <div className="tl-big">
          {home ? avgStr : rhrStr}
          <span className="hr-unit">{t("tiles_hr.bpm")}</span>
        </div>
        <div className="tl-sub">
          {home ? `${t("tiles_hr.rhr")}: ${rhrStr} ${t("tiles_hr.bpm")}` : `${t("tiles_hr.avg")}: ${avgStr} ${t("tiles_hr.bpm")}`}
        </div>
        {!home && <HrDelta cur={ps.rhr} prev={pp.rhr} unit={` ${t("tiles_hr.bpm")}`} />}
        <div className="hr-spacer" />
        <div className="tl-sub">{t("tiles_hr.minMax", { min: minStr, max: maxStr })}</div>
      </Shell>
    );
  }
  if (size === "2x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="hr-row">
          <div className="hr-left">
            <CompactStat l={t("tiles_hr.avg")} v={avgStr} />
            <CompactStat l={rhrLabel} v={rhrStr} />
            <CompactStat l={t("tiles_hr.min")} v={minStr} />
            <CompactStat l={t("tiles_hr.max")} v={maxStr} />
          </div>
          <div className="hr-right">
            {!home && <HrDelta cur={ps.rhr} prev={pp.rhr} unit={` ${t("tiles_hr.bpm")}`} />}
            <ZoneBar zoneSec={zoneSec} zones={zones} />
            <ZoneChips zoneSec={zoneSec} zones={zones} />
          </div>
        </div>
      </Shell>
    );
  }
  // 2x2
  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className="hr-header">
        <CompactStat l={t("tiles_hr.avg")} v={avgStr} />
        <CompactStat l={t("tiles_hr.min")} v={minStr} />
        <CompactStat l={t("tiles_hr.max")} v={maxStr} />
        <CompactStat l={rhrLabel} v={rhrStr} />
      </div>
      {data.mode === "home" ? <DayChart st={hs} date={data.date} hover={null} /> : <TrendChart days={data.days} />}
      <ZoneChips zoneSec={zoneSec} zones={zones} />
    </Shell>
  );
}

function HomeModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "home" }> }) {
  const { prefs } = useSettings();
  const st = useMemo(() => homeStats(data.summary, data.date, prefs.timezone), [data.summary, data.date, prefs.timezone]);
  const [hover, setHover] = useState<string | null>(null);
  if (!st.hasData) return <Empty />;
  return (
    <div className="hr-modal">
      <div className="tl-stats">
        <Stat label={t("tiles_hr.avgBpm")} value={`${fmtAvg(st.avg, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.minBpm")} value={`${fmtNumber(st.min, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.maxBpm")} value={`${fmtNumber(st.max, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.rhrLong")} value={`${fmtNumber(st.rhr, prefs, 0)} ${t("tiles_hr.bpm")}`} />
      </div>
      <DayChart st={st} date={data.date} hover={hover} fixed />
      <div>
        <h3>{t("tiles_hr.zonesTitle")}</h3>
        <div style={{ marginBottom: 10 }}>
          <ZoneBar zoneSec={st.zoneSec} zones={st.zones} hover={hover} />
        </div>
        <ZoneTable zoneSec={st.zoneSec} totalSec={st.totalSec} zones={st.zones} hover={hover} setHover={setHover} />
      </div>
    </div>
  );
}

function SummariesModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "summaries" }> }) {
  const { prefs } = useSettings();
  const ps = useMemo(() => periodStats(data.days), [data.days]);
  const pp = useMemo(() => periodStats(data.prevDays), [data.prevDays]);
  const [hover, setHover] = useState<string | null>(null);
  if (!ps.hasData) return <Empty />;
  const bars = HR_ZONE_ORDER.map((z) => ({ zone: z, hours: (ps.zoneSec[z] ?? 0) / 3600 }));
  return (
    <div className="hr-modal">
      <div className="tl-stats">
        <Stat label={t("tiles_hr.avgRhr")} value={`${fmtAvg(ps.rhr, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.avgBpm")} value={`${fmtAvg(ps.avg, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.minBpm")} value={`${fmtNumber(ps.min, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.maxBpm")} value={`${fmtNumber(ps.max, prefs, 0)} ${t("tiles_hr.bpm")}`} />
      </div>
      <HrDelta cur={ps.rhr} prev={pp.rhr} unit={` ${t("tiles_hr.bpm")}`} />
      <div>
        <h3>{t("tiles_hr.trend")}</h3>
        <TrendChart days={data.days} fixed />
      </div>
      <div>
        <h3>{t("tiles_hr.zonesDist")}</h3>
        <div style={{ marginBottom: 10 }}>
          <ZoneBar zoneSec={ps.zoneSec} hover={hover} />
        </div>
        <div className="hr-chart" style={{ height: 180, flex: "none", marginBottom: 10 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="zone" tickFormatter={(z) => t(`tiles_hr.zone.${z}`)} tick={{ fontSize: 11 }} />
              <YAxis width={34} tick={{ fontSize: 11 }} unit="h" tickFormatter={(v) => fmtAvg(Number(v), prefs, 1)} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v) => fmtDuration(Number(v) * 3600)}
                labelFormatter={(z) => t(`tiles_hr.zone.${z}`)}
              />
              <Bar dataKey="hours" isAnimationActive={false} onMouseEnter={(d) => setHover((d as unknown as { zone: string }).zone)} onMouseLeave={() => setHover(null)}>
                {bars.map((b) => (
                  <Cell key={b.zone} fill={HR_ZONE_COLOR[b.zone]} fillOpacity={hover && hover !== b.zone ? 0.35 : 1} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ZoneTable zoneSec={ps.zoneSec} totalSec={ps.totalSec} hover={hover} setHover={setHover} />
      </div>
    </div>
  );
}

function Modal({ data }: ModalContentProps) {
  return data.mode === "home" ? <HomeModal data={data} /> : <SummariesModal data={data} />;
}

const def: TileDefinition = {
  id: "heart_rate",
  titleKey: "tiles.heart_rate.title",
  sizes: ["1x1", "2x1", "2x2"],
  Tile,
  Modal,
};
export default def;
