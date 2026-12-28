import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { t } from "../../i18n";
import { chartHoverIndex, gridProps, tooltipStyle } from "../../utils/charts";
import type { UserPreferences } from "../../utils/format";
import { formatAverage, formatElevationMeters, formatNumber, formatTime } from "../../utils/format";
import { HR_COLOR } from "../../utils/heartRate";
import type { HrZone } from "../../utils/heartRate";
import { ZoneBar, ZoneTable } from "../hr/HeartRateZones";
import type { TimedTrackPoint } from "./helpers";
import { downsample, elevationStats, formatHoursMinutesSeconds, heartRateStats, timeInZones } from "./helpers";

interface HeartRateSectionProps {
  points: TimedTrackPoint[];
  zones: HrZone[];
  hrMin?: number | null;
  hrMax?: number | null;
  highlightedZone?: string | null;
  onZoneHover?: (zone: string | null) => void;
  hoverIndex: number | null;
  onHover: (index: number | null) => void;
  prefs: UserPreferences;
}

export function HeartRateSection({
  points,
  zones,
  hrMin,
  hrMax,
  highlightedZone: highlightedZoneProp,
  onZoneHover,
  hoverIndex,
  onHover,
  prefs,
}: HeartRateSectionProps) {
  const [localHighlightedZone, setLocalHighlightedZone] = useState<string | null>(null);
  const highlightedZone = onZoneHover ? (highlightedZoneProp ?? null) : localHighlightedZone;
  const setHighlightedZone = onZoneHover ?? setLocalHighlightedZone;
  const stats = useMemo(() => heartRateStats(points), [points]);
  const zoneSeconds = useMemo(() => timeInZones(points, zones), [points, zones]);
  const totalSec = zoneSeconds.reduce((total, seconds) => total + seconds, 0);
  const sampled = useMemo(() => downsample(points, 400).filter((sample) => sample.item.heartRate > 0), [points]);
  const zoneSecondsByType = useMemo(() => {
    const map: Record<string, number> = {};
    zones.forEach((zone, index) => {
      map[zone.type] = zoneSeconds[index] ?? 0;
    });
    return map;
  }, [zones, zoneSeconds]);

  if (!stats || !sampled.length) {
    return (
      <section className="activity-card">
        <h2>{t("activity.heart_rate.title")}</h2>
        <p className="muted">{t("activity.no_data")}</p>
      </section>
    );
  }

  const globalMin = hrMin != null && hrMin > 0 ? hrMin : stats.min;
  const globalMax = hrMax != null && hrMax > 0 ? hrMax : stats.max;
  const hasBand = sampled.some((sample) => sample.item.minHr != null && sample.item.maxHr != null);
  const chartData = sampled.map((sample) => ({
    i: sample.i,
    ms: sample.item.ms,
    hr: sample.item.heartRate,
    band: hasBand ? ([sample.item.minHr ?? sample.item.heartRate, sample.item.maxHr ?? sample.item.heartRate] as [number, number]) : undefined,
  }));
  const hoverPoint = hoverIndex != null && points[hoverIndex]?.heartRate > 0 ? points[hoverIndex] : null;
  const minY = Math.max(30, Math.floor(globalMin / 10) * 10 - 10);
  const maxY = Math.ceil(globalMax / 10) * 10 + 10;

  return (
    <section className="activity-card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2>{t("activity.heart_rate.title")}</h2>
        <div className="activity-meta">
          <span>{t("activity.heart_rate.avg", { bpm: formatAverage(stats.avg, prefs) })}</span>
          <span>{t("activity.heart_rate.min", { bpm: formatNumber(globalMin, prefs, 0) })}</span>
          <span>{t("activity.heart_rate.max", { bpm: formatNumber(globalMax, prefs, 0) })}</span>
        </div>
      </div>

      <div className="activity-chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
            onMouseMove={(event) => {
              const dataIndex = chartHoverIndex(event, chartData.length);
              if (dataIndex != null) onHover(chartData[dataIndex].i);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(value: number) => formatTime(new Date(value).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={36} domain={[minY, maxY]} allowDataOverflow />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(value) => formatTime(new Date(Number(value)).toISOString(), prefs)}
              formatter={(value, name) =>
                Array.isArray(value)
                  ? [`${formatNumber(value[0], prefs, 0)}–${formatNumber(value[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                  : [`${formatAverage(Number(value), prefs)} ${t("tiles_hr.bpm")}`, name === "hr" ? t("tiles_hr.avg") : String(name)]
              }
            />
            {zones.map((zone) => {
              const y1 = Math.max(minY, zone.min);
              const y2 = zone.max != null ? Math.min(zone.max, maxY) : maxY;
              if (y2 <= y1) return null;
              return (
                <ReferenceArea
                  key={`a-${zone.type}`}
                  y1={y1}
                  y2={y2}
                  fill={zone.color}
                  fillOpacity={highlightedZone === zone.type ? 0.28 : 0.05}
                  ifOverflow="hidden"
                />
              );
            })}
            {zones
              .filter((zone) => zone.min >= minY && zone.min <= maxY)
              .map((zone) => (
                <ReferenceLine
                  key={zone.type}
                  y={zone.min}
                  stroke={zone.color}
                  strokeDasharray="3 3"
                  strokeWidth={highlightedZone === zone.type ? 2.5 : 1}
                  ifOverflow="hidden"
                  label={{ value: `${zone.label} ${zone.min}`, position: "insideTopLeft", fontSize: 10, fill: zone.color }}
                />
              ))}
            <ReferenceLine
              y={stats.avg}
              stroke="currentColor"
              strokeOpacity={0.65}
              strokeDasharray="4 4"
              label={{ value: `${t("tiles_hr.avg")} ${formatAverage(stats.avg, prefs)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" }}
            />
            {hasBand && <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.2} isAnimationActive={false} />}
            <Line type="monotone" dataKey="hr" stroke={HR_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
            {hoverPoint && <ReferenceLine x={hoverPoint.ms} stroke="#4285f4" strokeDasharray="3 3" />}
            {hoverPoint && <ReferenceDot x={hoverPoint.ms} y={hoverPoint.heartRate} r={5} fill="#4285f4" stroke="#fff" />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {zones.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="muted" style={{ fontSize: 12 }}>{t("activity.heart_rate.time_in_zones")}</div>
          <ZoneBar zoneSec={zoneSecondsByType} zones={zones} hover={highlightedZone} formatTime={formatHoursMinutesSeconds} />
          <ZoneTable
            zoneSec={zoneSecondsByType}
            totalSec={totalSec}
            zones={zones}
            hover={highlightedZone}
            setHover={setHighlightedZone}
            formatTime={formatHoursMinutesSeconds}
          />
        </div>
      )}
    </section>
  );
}

interface ElevationSectionProps {
  points: TimedTrackPoint[];
  googleGainMm: number | null | undefined;
  hoverIndex: number | null;
  onHover: (index: number | null) => void;
  prefs: UserPreferences;
}

export function ElevationSection({ points, googleGainMm, hoverIndex, onHover, prefs }: ElevationSectionProps) {
  const stats = useMemo(() => elevationStats(points, googleGainMm), [points, googleGainMm]);
  const sampled = useMemo(() => downsample(points, 400), [points]);

  if (!stats) return null;

  const toDisplayElevation = (meters: number) => (prefs.units === "metric" ? meters : meters * 3.28084);
  const chartData = sampled.map((sample) => ({
    i: sample.i,
    ms: sample.item.ms,
    alt: Number(toDisplayElevation(sample.item.altitude).toFixed(1)),
  }));
  const hoverPoint = hoverIndex != null && points[hoverIndex] ? points[hoverIndex] : null;

  return (
    <section className="activity-card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2>{t("activity.elevation.title")}</h2>
        <div className="activity-meta">
          <span>{t("activity.elevation.start", { alt: formatElevationMeters(stats.start, prefs) })}</span>
          <span>{t("activity.elevation.min", { alt: formatElevationMeters(stats.min, prefs) })}</span>
          <span>{t("activity.elevation.max", { alt: formatElevationMeters(stats.max, prefs) })}</span>
          <span>{t("activity.elevation.gain", { gain: formatElevationMeters(stats.gain, prefs) })}</span>
        </div>
      </div>

      <div className="activity-chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 6, right: 8, left: -10, bottom: 0 }}
            onMouseMove={(event) => {
              const dataIndex = chartHoverIndex(event, chartData.length);
              if (dataIndex != null) onHover(chartData[dataIndex].i);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(value: number) => formatTime(new Date(value).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={42} domain={["auto", "auto"]} tickFormatter={(value: number) => formatNumber(value, prefs, 0)} />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(value) => formatTime(new Date(Number(value)).toISOString(), prefs)}
              formatter={(value) => `${formatNumber(Number(value), prefs, 0)} ${prefs.units === "metric" ? "m" : "ft"}`}
            />
            <Area type="monotone" dataKey="alt" stroke="#34a853" fill="#34a853" fillOpacity={0.2} isAnimationActive={false} />
            {hoverPoint && <ReferenceLine x={hoverPoint.ms} stroke="#4285f4" strokeDasharray="3 3" />}
            {hoverPoint && <ReferenceDot x={hoverPoint.ms} y={Number(toDisplayElevation(hoverPoint.altitude).toFixed(1))} r={5} fill="#4285f4" stroke="#fff" />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
