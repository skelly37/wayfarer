import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { t } from "../../i18n";
import type { Prefs } from "../../utils/format";
import { fmtElevationM, fmtNumber, fmtTime } from "../../utils/format";
import type { Pt, Zone } from "./helpers";
import { downsample, elevStats, fmtHms, hrStats, timeInZones } from "./helpers";

interface HrProps {
  pts: Pt[];
  zones: Zone[];
  hlZone?: string | null;
  onZoneHover?: (z: string | null) => void;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  prefs: Prefs;
}

export function HeartRateSection({ pts, zones, hlZone: hlZoneProp, onZoneHover, hoverIdx, onHover, prefs }: HrProps) {
  const [localHlZone, setLocalHlZone] = useState<string | null>(null);
  const hlZone = onZoneHover ? (hlZoneProp ?? null) : localHlZone;
  const setHlZone = onZoneHover ?? setLocalHlZone;
  const stats = useMemo(() => hrStats(pts), [pts]);
  const zoneSecs = useMemo(() => timeInZones(pts, zones), [pts, zones]);
  const totalSec = zoneSecs.reduce((a, b) => a + b, 0);
  const sampled = useMemo(() => downsample(pts, 400).filter((s) => s.item.hr > 0), [pts]);

  if (!stats || !sampled.length) {
    return (
      <section className="act-card">
        <h2>{t("activity.heart_rate.title")}</h2>
        <p className="muted">{t("activity.no_data")}</p>
      </section>
    );
  }

  const chartData = sampled.map((s) => ({ i: s.i, ms: s.item.ms, hr: s.item.hr }));
  const hoverPt = hoverIdx != null && pts[hoverIdx]?.hr > 0 ? pts[hoverIdx] : null;
  const maxY = Math.max(stats.max, ...zones.map((z) => z.max ?? z.min)) + 10;

  return (
    <section className="act-card">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2>{t("activity.heart_rate.title")}</h2>
        <div className="act-meta">
          <span>{t("activity.heart_rate.avg", { bpm: stats.avg })}</span>
          <span>{t("activity.heart_rate.min", { bpm: stats.min })}</span>
          <span>{t("activity.heart_rate.max", { bpm: stats.max })}</span>
        </div>
      </div>

      <div className="act-chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
            onMouseMove={(e) => {
              const idx = (e as { activePayload?: { payload?: { i?: number } }[] })?.activePayload?.[0]?.payload?.i;
              if (typeof idx === "number") onHover(idx);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid stroke="#8884" strokeDasharray="3 3" />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={36} domain={[Math.max(40, stats.min - 10), maxY]} />
            <Tooltip labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), prefs)} formatter={(v) => `${v} ${t("tiles_hr.bpm")}`} />
            {zones.map((z) => (
              <ReferenceLine key={z.key} y={z.min} stroke={z.color} strokeDasharray="3 3" />
            ))}
            {hlZone && (() => {
              const z = zones.find((x) => x.key === hlZone);
              return z ? <ReferenceArea y1={z.min} y2={z.max ?? maxY} fill={z.color} fillOpacity={0.18} /> : null;
            })()}
            <ReferenceLine y={stats.avg} stroke="#ea4335" strokeDasharray="5 5" label={t("activity.heart_rate.avg_line_label")} />
            <Line type="monotone" dataKey="hr" stroke="#ea4335" strokeWidth={2} dot={false} isAnimationActive={false} />
            {hoverPt && <ReferenceDot x={hoverPt.ms} y={hoverPt.hr} r={5} fill="#4285f4" stroke="#fff" />}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {zones.length > 0 && (
        <div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{t("activity.heart_rate.time_in_zones")}</div>
          <table className="act-zone-tbl">
            <tbody>
              {zones.map((z, i) => {
                const sec = zoneSecs[i];
                const pct = totalSec > 0 ? Math.round((sec / totalSec) * 100) : 0;
                return (
                  <tr
                    key={z.key}
                    className={hlZone === z.key ? "hl" : undefined}
                    onMouseEnter={() => setHlZone(z.key)}
                    onMouseLeave={() => setHlZone(null)}
                  >
                    <td><span style={{ color: z.color }}>●</span> {z.label}</td>
                    <td className="muted">{z.max ? `${z.min}–${z.max}` : `${z.min}+`}</td>
                    <td>{fmtHms(sec)}</td>
                    <td>{pct}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
              const idx = (e as { activePayload?: { payload?: { i?: number } }[] })?.activePayload?.[0]?.payload?.i;
              if (typeof idx === "number") onHover(idx);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <CartesianGrid stroke="#8884" strokeDasharray="3 3" />
            <XAxis dataKey="ms" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v: number) => fmtTime(new Date(v).toISOString(), prefs)} minTickGap={45} />
            <YAxis width={42} domain={["auto", "auto"]} tickFormatter={(v: number) => fmtNumber(v, prefs, 0)} />
            <Tooltip
              labelFormatter={(v) => fmtTime(new Date(Number(v)).toISOString(), prefs)}
              formatter={(v) => `${fmtNumber(Number(v), prefs, 0)} ${prefs.units === "metric" ? "m" : "ft"}`}
            />
            <Area type="monotone" dataKey="alt" stroke="#34a853" fill="#34a853" fillOpacity={0.2} isAnimationActive={false} />
            {hoverPt && <ReferenceDot x={hoverPt.ms} y={Number(toDisp(hoverPt.altitude).toFixed(1))} r={5} fill="#4285f4" stroke="#fff" />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
