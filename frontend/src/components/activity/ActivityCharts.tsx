import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { t } from "../../i18n";
import { tooltipStyle } from "../../tiles/_shared/common";
import type { Prefs } from "../../utils/format";
import { fmtAvg, fmtElevationM, fmtNumber, fmtTime } from "../../utils/format";
import { HR_COLOR } from "../../utils/heartRate";
import { ZoneBar, ZoneTable } from "../hr/HeartRateZones";
import type { Pt, Zone } from "./helpers";
import { downsample, elevStats, fmtHms, hrStats, timeInZones } from "./helpers";

interface HrProps {
  pts: Pt[];
  zones: Zone[];
  hrMin?: number | null;
  hrMax?: number | null;
  hlZone?: string | null;
  onZoneHover?: (z: string | null) => void;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  prefs: Prefs;
}

export function HeartRateSection({ pts, zones, hrMin, hrMax, hlZone: hlZoneProp, onZoneHover, hoverIdx, onHover, prefs }: HrProps) {
  const [localHlZone, setLocalHlZone] = useState<string | null>(null);
  const hlZone = onZoneHover ? (hlZoneProp ?? null) : localHlZone;
  const setHlZone = onZoneHover ?? setLocalHlZone;
  const stats = useMemo(() => hrStats(pts), [pts]);
  const zoneSecs = useMemo(() => timeInZones(pts, zones), [pts, zones]);
  const totalSec = zoneSecs.reduce((a, b) => a + b, 0);
  const sampled = useMemo(() => downsample(pts, 400).filter((s) => s.item.hr > 0), [pts]);
  const zoneSecMap = useMemo(() => {
    const out: Record<string, number> = {};
    zones.forEach((z, i) => {
      out[z.type] = zoneSecs[i] ?? 0;
    });
    return out;
  }, [zones, zoneSecs]);

  if (!stats || !sampled.length) {
    return (
      <section className="act-card">
        <h2>{t("activity.heart_rate.title")}</h2>
        <p className="muted">{t("activity.no_data")}</p>
      </section>
    );
  }

  const globalMin = hrMin != null && hrMin > 0 ? hrMin : stats.min;
  const globalMax = hrMax != null && hrMax > 0 ? hrMax : stats.max;
  const hasBand = sampled.some((s) => s.item.minHr != null && s.item.maxHr != null);
  const chartData = sampled.map((s) => ({
    i: s.i,
    ms: s.item.ms,
    hr: s.item.hr,
    band: hasBand ? ([s.item.minHr ?? s.item.hr, s.item.maxHr ?? s.item.hr] as [number, number]) : undefined,
  }));
  const hoverPt = hoverIdx != null && pts[hoverIdx]?.hr > 0 ? pts[hoverIdx] : null;
  const minY = Math.max(30, Math.floor(globalMin / 10) * 10 - 10);
  const maxY = Math.ceil(globalMax / 10) * 10 + 10;

  return (
    <section className="act-card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2>{t("activity.heart_rate.title")}</h2>
        <div className="act-meta">
          <span>{t("activity.heart_rate.avg", { bpm: fmtAvg(stats.avg, prefs) })}</span>
          <span>{t("activity.heart_rate.min", { bpm: fmtNumber(globalMin, prefs, 0) })}</span>
          <span>{t("activity.heart_rate.max", { bpm: fmtNumber(globalMax, prefs, 0) })}</span>
        </div>
      </div>

      <div className="act-chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
            onMouseMove={(e) => {
              const raw = e?.activeTooltipIndex;
              const di = raw != null && raw !== "" ? Number(raw) : NaN;
              if (Number.isInteger(di) && chartData[di]) onHover(chartData[di].i);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid stroke="#8884" strokeDasharray="3 3" />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={36} domain={[minY, maxY]} allowDataOverflow />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), prefs)}
              formatter={(v, name) =>
                Array.isArray(v)
                  ? [`${fmtNumber(v[0], prefs, 0)}–${fmtNumber(v[1], prefs, 0)} ${t("tiles_hr.bpm")}`, t("tiles_hr.band")]
                  : [`${fmtAvg(Number(v), prefs)} ${t("tiles_hr.bpm")}`, name === "hr" ? t("tiles_hr.avg") : String(name)]
              }
            />
            {zones.map((z) => {
              const y1 = Math.max(minY, z.min);
              const y2 = z.max != null ? Math.min(z.max, maxY) : maxY;
              if (y2 <= y1) return null;
              return (
                <ReferenceArea
                  key={`a-${z.key}`}
                  y1={y1}
                  y2={y2}
                  fill={z.color}
                  fillOpacity={hlZone === z.key ? 0.28 : 0.05}
                  ifOverflow="hidden"
                />
              );
            })}
            {zones
              .filter((z) => z.min > 0 && z.min <= maxY)
              .map((z) => (
                <ReferenceLine
                  key={z.key}
                  y={z.min}
                  stroke={z.color}
                  strokeDasharray="3 3"
                  strokeWidth={hlZone === z.key ? 2.5 : 1}
                  ifOverflow="hidden"
                  label={{ value: `${z.label} ${z.min}`, position: "insideTopLeft", fontSize: 10, fill: z.color }}
                />
              ))}
            <ReferenceLine
              y={stats.avg}
              stroke="currentColor"
              strokeOpacity={0.65}
              strokeDasharray="4 4"
              label={{ value: `${t("tiles_hr.avg")} ${fmtAvg(stats.avg, prefs)}`, position: "insideTopRight", fontSize: 10, fill: "currentColor" }}
            />
            {hasBand && <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.2} isAnimationActive={false} />}
            <Line type="monotone" dataKey="hr" stroke={HR_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
            {hoverPt && <ReferenceLine x={hoverPt.ms} stroke="#4285f4" strokeDasharray="3 3" />}
            {hoverPt && <ReferenceDot x={hoverPt.ms} y={hoverPt.hr} r={5} fill="#4285f4" stroke="#fff" />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {zones.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="muted" style={{ fontSize: 12 }}>{t("activity.heart_rate.time_in_zones")}</div>
          <ZoneBar zoneSec={zoneSecMap} zones={zones} hover={hlZone} formatTime={fmtHms} />
          <ZoneTable
            zoneSec={zoneSecMap}
            totalSec={totalSec}
            zones={zones}
            hover={hlZone}
            setHover={setHlZone}
            formatTime={fmtHms}
          />
        </div>
      )}
    </section>
  );
}

interface ElevProps {
  pts: Pt[];
  googleGainMm: number | null | undefined;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  prefs: Prefs;
}

export function ElevationSection({ pts, googleGainMm, hoverIdx, onHover, prefs }: ElevProps) {
  const stats = useMemo(() => elevStats(pts, googleGainMm), [pts, googleGainMm]);
  const sampled = useMemo(() => downsample(pts, 400), [pts]);

  if (!stats) return null;

  const toDisp = (m: number) => (prefs.units === "metric" ? m : m * 3.28084);
  const chartData = sampled.map((s) => ({ i: s.i, ms: s.item.ms, alt: Number(toDisp(s.item.altitude).toFixed(1)) }));
  const hoverPt = hoverIdx != null && pts[hoverIdx] ? pts[hoverIdx] : null;

  return (
    <section className="act-card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2>{t("activity.elevation.title")}</h2>
        <div className="act-meta">
          <span>{t("activity.elevation.start", { alt: fmtElevationM(stats.start, prefs) })}</span>
          <span>{t("activity.elevation.min", { alt: fmtElevationM(stats.min, prefs) })}</span>
          <span>{t("activity.elevation.max", { alt: fmtElevationM(stats.max, prefs) })}</span>
          <span>{t("activity.elevation.gain", { gain: fmtElevationM(stats.gain, prefs) })}</span>
        </div>
      </div>

      <div className="act-chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 6, right: 8, left: -10, bottom: 0 }}
            onMouseMove={(e) => {
              const raw = e?.activeTooltipIndex;
              const di = raw != null && raw !== "" ? Number(raw) : NaN;
              if (Number.isInteger(di) && chartData[di]) onHover(chartData[di].i);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid stroke="#8884" strokeDasharray="3 3" />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={42} domain={["auto", "auto"]} tickFormatter={(v: number) => fmtNumber(v, prefs, 0)} />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), prefs)}
              formatter={(v) => `${fmtNumber(Number(v), prefs, 0)} ${prefs.units === "metric" ? "m" : "ft"}`}
            />
            <Area type="monotone" dataKey="alt" stroke="#34a853" fill="#34a853" fillOpacity={0.2} isAnimationActive={false} />
            {hoverPt && <ReferenceLine x={hoverPt.ms} stroke="#4285f4" strokeDasharray="3 3" />}
            {hoverPt && <ReferenceDot x={hoverPt.ms} y={Number(toDisp(hoverPt.altitude).toFixed(1))} r={5} fill="#4285f4" stroke="#fff" />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
