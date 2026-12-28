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
import { addDays, formatAverage, formatDate, formatDuration, formatNumber, formatTime, zonedToUtcIso } from "../../utils/format";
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

function homeStats(summary: DailySummary | null, dateStr?: string, timezone?: string): Stats {
  const allReadings = (summary?.heartRate?.readings ?? []).filter((reading) => reading.average > 0);
  let readings = allReadings;
  if (dateStr && timezone) {
    const dayStartMs = Date.parse(zonedToUtcIso(dateStr, "00:00", timezone));
    const dayEndMs = Date.parse(zonedToUtcIso(addDays(dateStr, 1), "00:00", timezone));
    readings = allReadings.filter((reading) => {
      const startMs = new Date(reading.start).getTime();
      return isFinite(startMs) && startMs >= dayStartMs && startMs < dayEndMs;
    });
  }
  const zones = parseHrZones(summary?.heartRate?.zones);
  const zoneSec: Record<string, number> = {};
  let totalSec = 0;
  for (const reading of readings) {
    const duration = (new Date(reading.end).getTime() - new Date(reading.start).getTime()) / 1000;
    const seconds = isFinite(duration) && duration > 0 ? duration : 300;
    totalSec += seconds;
    const zone = hrZoneForBpm(reading.average, zones);
    if (zone) zoneSec[zone.type] = (zoneSec[zone.type] ?? 0) + seconds;
  }
  const mins = readings.map((reading) => reading.min).filter((value) => value > 0);
  const maxs = readings.map((reading) => reading.max).filter((value) => value > 0);
  return {
    avg: mean(readings.map((reading) => reading.average)),
    min: summary?.heartRate?.min || (mins.length ? Math.min(...mins) : null),
    max: summary?.heartRate?.max || (maxs.length ? Math.max(...maxs) : null),
    rhr: summary?.dailyVitals?.restingHeartRate || null,
    zoneSec,
    totalSec,
    zones,
    readings,
    hasData: readings.length > 0,
  };
}

function periodStats(days: DayAggregate[]) {
  const heartRates = days.map((day) => day.heartRate).filter((item): item is NonNullable<DayAggregate["heartRate"]> => !!item);
  const zoneSec: Record<string, number> = {};
  for (const heartRate of heartRates) {
    for (const [zoneKey, seconds] of Object.entries(heartRate.zoneSeconds ?? {})) {
      const normalized = zoneKey === "BELOW" ? "LIGHT" : zoneKey;
      zoneSec[normalized] = (zoneSec[normalized] ?? 0) + (seconds || 0);
    }
  }
  const mins = heartRates.map((item) => item.min).filter((value): value is number => value != null && value > 0);
  const maxs = heartRates.map((item) => item.max).filter((value): value is number => value != null && value > 0);
  const restingValues = heartRates.map((item) => item.resting).filter((value): value is number => value != null && value > 0);
  const avgValues = heartRates.map((item) => item.average).filter((value): value is number => value != null && isFinite(value));
  return {
    rhr: mean(restingValues),
    avg: mean(avgValues),
    min: mins.length ? Math.min(...mins) : null,
    max: maxs.length ? Math.max(...maxs) : null,
    zoneSec,
    totalSec: Object.values(zoneSec).reduce((total, seconds) => total + seconds, 0),
    hasData: heartRates.length > 0,
  };
}

function CompactStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="heart-rate-stat">
      <span className="heart-rate-stat-label">{label}</span>
      <span className="heart-rate-stat-value">{value}</span>
    </div>
  );
}

interface DayChartPoint {
  t: number;
  avg: number | null;
  band: [number, number] | null;
  isolated?: boolean;
}

function DayChart({ stats, date, hover, fixed }: { stats: Stats; date: string; hover: string | null; fixed?: boolean }) {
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
    const valid = stats.readings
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
  }, [stats.readings, dayStartMs, dayEndMs]);

  const nonNull = data.filter((d): d is DayChartPoint & { avg: number; band: [number, number] } => d.avg != null && d.band != null);
  if (!nonNull.length) return <Empty />;
  const minBpm = Math.min(...nonNull.map((d) => d.band[0]));
  const maxBpm = Math.max(...nonNull.map((d) => d.band[1]));
  const domain: [number, number] = [Math.max(30, Math.floor(minBpm / 10) * 10 - 10), Math.ceil(maxBpm / 10) * 10 + 10];
  const formatPointTime = (value: number) => formatTime(new Date(value).toISOString(), prefs);
  return (
    <div className={`heart-rate-chart${fixed ? " is-fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" type="number" scale="time" domain={[dayStartMs, dayEndMs]} ticks={ticks} tickFormatter={formatPointTime} tick={{ fontSize: 11 }} />
          <YAxis domain={domain} width={34} tick={{ fontSize: 11 }} allowDataOverflow />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(value) => formatPointTime(Number(value))}
            formatter={(value, name) => {
              if (value == null) return ["—", ""];
              return Array.isArray(value)
                ? [`${formatNumber(value[0], prefs, 0)}–${formatNumber(value[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                : [`${formatAverage(Number(value), prefs)} ${t("tiles_hr.bpm")}`, name === "avg" ? t("tiles_hr.avg") : String(name)];
            }}
          />
          {stats.zones.map((zone) => {
            const y1 = Math.max(domain[0], zone.min);
            const y2 = zone.max != null ? Math.min(zone.max, domain[1]) : domain[1];
            if (y2 <= y1) return null;
            return (
              <ReferenceArea
                key={`a${zone.type}`}
                y1={y1}
                y2={y2}
                fill={zone.color}
                fillOpacity={hover === zone.type ? 0.32 : 0.06}
                ifOverflow="hidden"
              />
            );
          })}
          {stats.zones
            .filter((zone) => zone.min >= domain[0] && zone.min <= domain[1])
            .map((zone) => (
              <ReferenceLine
                key={`l${zone.type}`}
                y={zone.min}
                stroke={zone.color}
                strokeDasharray="4 3"
                strokeWidth={hover === zone.type ? 2.5 : 1}
                ifOverflow="hidden"
                label={{
                  value: fixed ? `${zone.label} ${zone.min}` : String(zone.min),
                  position: "insideTopLeft",
                  fontSize: 10,
                  fill: zone.color,
                }}
              />
            ))}
          <Area dataKey="band" stroke={HR_COLOR} strokeWidth={0} fill={HR_COLOR} fillOpacity={0.22} connectNulls={false} isAnimationActive={false} />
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
          {stats.avg != null && (
            <ReferenceLine
              y={stats.avg}
              stroke="currentColor"
              strokeOpacity={0.65}
              strokeDasharray="2 2"
              label={{
                value: `${t("tiles_hr.avg")} ${formatAverage(stats.avg, prefs)}`,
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

function HrDelta({ current, previous, unit = "" }: { current: number | null; previous: number | null; unit?: string }) {
  const { prefs } = useSettings();
  if (current == null || previous == null) return null;
  const delta = current - previous;
  const rounded = Math.abs(delta) < 0.005 ? 0 : delta;
  const formatted = rounded === 0 ? "0" : `${rounded > 0 ? "+" : "-"}${formatAverage(Math.abs(rounded), prefs, 2)}`;
  return (
    <div className={`heart-rate-delta ${rounded > 0 ? "is-up" : rounded < 0 ? "is-down" : ""}`}>
      {rounded > 0 ? "▲ " : rounded < 0 ? "▼ " : "= "}
      {formatted}
      {unit} {t("tiles_hr.vsPrev")}
    </div>
  );
}

function TrendChart({ days, fixed }: { days: DayAggregate[]; fixed?: boolean }) {
  const { prefs } = useSettings();
  const data = days.map((day) => ({
    day: day.date,
    rhr: day.heartRate?.resting || null,
    avg: day.heartRate?.average ?? null,
    band: day.heartRate?.min && day.heartRate?.max ? ([day.heartRate.min, day.heartRate.max] as [number, number]) : null,
  }));
  if (!data.some((entry) => entry.rhr != null || entry.avg != null)) return <Empty />;
  return (
    <div className={`heart-rate-chart${fixed ? " is-fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="day" tickFormatter={(day) => formatDate(day, prefs, { year: undefined })} tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis domain={["dataMin - 5", "dataMax + 5"]} width={34} tick={{ fontSize: 11 }} tickFormatter={(value) => String(Math.round(value))} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(day) => formatDate(String(day), prefs)}
            formatter={(value, name) =>
              Array.isArray(value)
                ? [`${formatNumber(value[0], prefs, 0)}–${formatNumber(value[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                : [`${formatAverage(Number(value), prefs)} ${t("tiles_hr.bpm")}`, name === "rhr" ? t("tiles_hr.rhr") : t("tiles_hr.avg")]
            }
          />
          <Area dataKey="band" stroke={HR_COLOR} strokeWidth={0} fill={HR_COLOR} fillOpacity={0.15} isAnimationActive={false} connectNulls />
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
  const homeData = useMemo(
    () => homeStats(data.mode === "home" ? data.summary : null, data.mode === "home" ? data.date : undefined, prefs.timezone),
    [data, prefs.timezone],
  );
  const periodData = useMemo(() => periodStats(data.mode === "summaries" ? data.days : []), [data]);
  const prevPeriodData = useMemo(() => periodStats(data.mode === "summaries" ? data.prevDays : []), [data]);

  const title = t("tiles.heart_rate.title");
  const hasData = home ? homeData.hasData : periodData.hasData;
  if (!hasData) return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;

  const avg = home ? homeData.avg : periodData.avg;
  const restingHr = home ? homeData.rhr : periodData.rhr;
  const min = home ? homeData.min : periodData.min;
  const max = home ? homeData.max : periodData.max;
  const zoneSec = home ? homeData.zoneSec : periodData.zoneSec;
  const zones = home ? homeData.zones : undefined;
  const restingHrLabel = home ? t("tiles_hr.rhr") : t("tiles_hr.avgRhr");

  const avgText = formatAverage(avg, prefs);
  const restingHrText = home ? formatNumber(restingHr, prefs, 0) : formatAverage(restingHr, prefs);
  const minText = formatNumber(min, prefs, 0);
  const maxText = formatNumber(max, prefs, 0);

  if (size === "1x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tile-subtitle">{home ? t("tiles_hr.avg") : restingHrLabel}</div>
        <div className="tile-value-primary">
          {home ? avgText : restingHrText}
          <span className="heart-rate-unit">{t("tiles_hr.bpm")}</span>
        </div>
        <div className="tile-subtitle">
          {home ? `${t("tiles_hr.rhr")}: ${restingHrText} ${t("tiles_hr.bpm")}` : `${t("tiles_hr.avg")}: ${avgText} ${t("tiles_hr.bpm")}`}
        </div>
        {!home && <HrDelta current={periodData.rhr} previous={prevPeriodData.rhr} unit={` ${t("tiles_hr.bpm")}`} />}
        <div className="heart-rate-spacer" />
        <div className="tile-subtitle">{t("tiles_hr.minMax", { min: minText, max: maxText })}</div>
      </Shell>
    );
  }
  if (size === "2x1") {
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="heart-rate-row">
          <div className="heart-rate-stats-grid">
            <CompactStat label={t("tiles_hr.avg")} value={avgText} />
            <CompactStat label={restingHrLabel} value={restingHrText} />
            <CompactStat label={t("tiles_hr.min")} value={minText} />
            <CompactStat label={t("tiles_hr.max")} value={maxText} />
          </div>
          <div className="heart-rate-zones-column">
            {!home && <HrDelta current={periodData.rhr} previous={prevPeriodData.rhr} unit={` ${t("tiles_hr.bpm")}`} />}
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
      <div className="heart-rate-header">
        <CompactStat label={t("tiles_hr.avg")} value={avgText} />
        <CompactStat label={t("tiles_hr.min")} value={minText} />
        <CompactStat label={t("tiles_hr.max")} value={maxText} />
        <CompactStat label={restingHrLabel} value={restingHrText} />
      </div>
      {data.mode === "home" ? <DayChart stats={homeData} date={data.date} hover={null} /> : <TrendChart days={data.days} />}
      <ZoneChips zoneSec={zoneSec} zones={zones} />
    </Shell>
  );
}

function HomeModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "home" }> }) {
  const { prefs } = useSettings();
  const stats = useMemo(() => homeStats(data.summary, data.date, prefs.timezone), [data.summary, data.date, prefs.timezone]);
  const [hover, setHover] = useState<string | null>(null);
  if (!stats.hasData) return <Empty loading={data.loading} />;
  return (
    <div className="tile-modal heart-rate-modal">
      <div className="tile-stats">
        <Stat label={t("tiles_hr.avgBpm")} value={`${formatAverage(stats.avg, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.minBpm")} value={`${formatNumber(stats.min, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.maxBpm")} value={`${formatNumber(stats.max, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.rhrLong")} value={`${formatNumber(stats.rhr, prefs, 0)} ${t("tiles_hr.bpm")}`} />
      </div>
      <DayChart stats={stats} date={data.date} hover={hover} fixed />
      <div>
        <h3>{t("tiles_hr.zonesTitle")}</h3>
        <div style={{ marginBottom: 10 }}>
          <ZoneBar zoneSec={stats.zoneSec} zones={stats.zones} hover={hover} />
        </div>
        <ZoneTable zoneSec={stats.zoneSec} totalSec={stats.totalSec} zones={stats.zones} hover={hover} setHover={setHover} />
      </div>
    </div>
  );
}

function SummariesModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "summaries" }> }) {
  const { prefs } = useSettings();
  const periodData = useMemo(() => periodStats(data.days), [data.days]);
  const prevPeriodData = useMemo(() => periodStats(data.prevDays), [data.prevDays]);
  const [hover, setHover] = useState<string | null>(null);
  if (!periodData.hasData) return <Empty loading={data.loading} />;
  const bars = HR_ZONE_ORDER.map((zone) => ({ zone, hours: (periodData.zoneSec[zone] ?? 0) / 3600 }));
  return (
    <div className="tile-modal heart-rate-modal">
      <div className="tile-stats">
        <Stat label={t("tiles_hr.avgRhr")} value={`${formatAverage(periodData.rhr, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.avgBpm")} value={`${formatAverage(periodData.avg, prefs)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.minBpm")} value={`${formatNumber(periodData.min, prefs, 0)} ${t("tiles_hr.bpm")}`} />
        <Stat label={t("tiles_hr.maxBpm")} value={`${formatNumber(periodData.max, prefs, 0)} ${t("tiles_hr.bpm")}`} />
      </div>
      <HrDelta current={periodData.rhr} previous={prevPeriodData.rhr} unit={` ${t("tiles_hr.bpm")}`} />
      <div>
        <h3>{t("tiles_hr.trend")}</h3>
        <TrendChart days={data.days} fixed />
      </div>
      <div>
        <h3>{t("tiles_hr.zonesDist")}</h3>
        <div style={{ marginBottom: 10 }}>
          <ZoneBar zoneSec={periodData.zoneSec} hover={hover} />
        </div>
        <div className="heart-rate-chart" style={{ height: 180, flex: "none", marginBottom: 10 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="zone" tickFormatter={(zone) => t(`tiles_hr.zone.${zone}`)} tick={{ fontSize: 11 }} />
              <YAxis width={34} tick={{ fontSize: 11 }} unit="h" tickFormatter={(value) => formatAverage(Number(value), prefs, 1)} />
              <Tooltip
                cursor={false}
                contentStyle={tooltipStyle}
                itemStyle={{ color: "CanvasText" }}
                formatter={(value) => formatDuration(Number(value) * 3600)}
                labelFormatter={(zone) => t(`tiles_hr.zone.${zone}`)}
              />
              <Bar dataKey="hours" name={t("tiles_hr.timeCol")} fill="var(--accent)" isAnimationActive={false} onMouseEnter={(entry) => setHover((entry as unknown as { zone: string }).zone)} onMouseLeave={() => setHover(null)}>
                {bars.map((bar) => (
                  <Cell
                    key={bar.zone}
                    fill={HR_ZONE_COLOR[bar.zone]}
                    fillOpacity={hover && hover !== bar.zone ? 0.35 : 1}
                    stroke={hover === bar.zone ? "CanvasText" : "none"}
                    strokeWidth={hover === bar.zone ? 1 : 0}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ZoneTable zoneSec={periodData.zoneSec} totalSec={periodData.totalSec} hover={hover} setHover={setHover} />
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
