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
import type { DayAggregate, DailySummary, HeartRateReading, HeartRateZone } from "../../api/types";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { dayOf, fmtDate, fmtDuration, fmtNumber, fmtTime } from "../../utils/format";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";
import "./HeartRate.css";

const ZONE_ORDER = ["LIGHT", "MODERATE", "VIGOROUS", "PEAK"];
const ZONE_COLOR: Record<string, string> = { LIGHT: "#66bb6a", MODERATE: "#fbc02d", VIGOROUS: "#fb8c00", PEAK: "#e53935" };
const HR_COLOR = "#e91e63";

interface ZoneDef {
  type: string;
  min: number;
  max: number;
}
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return typeof n === "number" && isFinite(n) ? n : null;
};
const mean = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => x != null && isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const parseZones = (zs: HeartRateZone[] | undefined): ZoneDef[] =>
  (zs ?? [])
    .map((z) => ({ type: z.heartRateZoneType, min: num(z.minBeatsPerMinute) ?? 0, max: num(z.maxBeatsPerMinute) ?? 999 }))
    .sort((a, b) => a.min - b.min);

interface Stats {
  avg: number | null;
  min: number | null;
  max: number | null;
  rhr: number | null;
  zoneSec: Record<string, number>;
  totalSec: number;
  zones: ZoneDef[];
  readings: HeartRateReading[];
  hasData: boolean;
}

function homeStats(s: DailySummary | null, dateStr?: string, tz?: string): Stats {
  const allReadings = s?.heartRate?.readings ?? [];
  const readings =
    dateStr && tz
      ? allReadings.filter((r) => dayOf(r.end, tz) === dateStr || dayOf(r.start, tz) === dateStr)
      : allReadings;
  const zones = parseZones(s?.heartRate?.zones);
  const zoneSec: Record<string, number> = {};
  let totalSec = 0;
  for (const r of readings) {
    const dur = (new Date(r.end).getTime() - new Date(r.start).getTime()) / 1000;
    const sec = isFinite(dur) && dur > 0 ? dur : 300;
    totalSec += sec;
    let z: ZoneDef | null = null;
    for (const d of zones) if (r.average >= d.min) z = d;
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
  for (const h of hr) for (const [k, v] of Object.entries(h.zoneSec ?? {})) zoneSec[k] = (zoneSec[k] ?? 0) + (v || 0);
  const mins = hr.map((h) => h.min).filter((x): x is number => x != null && x > 0);
  const maxs = hr.map((h) => h.max).filter((x): x is number => x != null && x > 0);
  return {
    rhr: mean(hr.map((h) => h.resting || null)),
    avg: mean(hr.map((h) => h.avg)),
    min: mins.length ? Math.min(...mins) : null,
    max: maxs.length ? Math.max(...maxs) : null,
    zoneSec,
    totalSec: Object.values(zoneSec).reduce((a, b) => a + b, 0),
    hasData: hr.length > 0,
  };
}

const bpm = (n: number | null | undefined) => (n == null || !isFinite(n) ? "—" : String(Math.round(n)));

function Stat({ l, v }: { l: string; v: string }) {
  return (
    <div className="hr-stat">
      <span className="l">{l}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function ZoneBar({ zoneSec, hover }: { zoneSec: Record<string, number>; hover?: string | null }) {
  const total = ZONE_ORDER.reduce((a, z) => a + (zoneSec[z] ?? 0), 0);
  return (
    <div className="hr-zonebar">
      {total > 0 &&
        ZONE_ORDER.map((z) => (
          <div
            key={z}
            title={`${t(`tiles_hr.zone.${z}`)}: ${fmtDuration(zoneSec[z] ?? 0)}`}
            className={hover && hover !== z ? "dim" : ""}
            style={{ width: `${((zoneSec[z] ?? 0) / total) * 100}%`, background: ZONE_COLOR[z] }}
          />
        ))}
    </div>
  );
}

function ZoneChips({ zoneSec }: { zoneSec: Record<string, number> }) {
  return (
    <div className="hr-chips">
      {ZONE_ORDER.map((z) => (
        <span key={z} className="hr-chip">
          <i className="hr-dot" style={{ background: ZONE_COLOR[z] }} />
          {t(`tiles_hr.zone.${z}`)} {fmtDuration(zoneSec[z] ?? 0)}
        </span>
      ))}
    </div>
  );
}

function ZoneTable({
  zoneSec,
  totalSec,
  hover,
  setHover,
}: {
  zoneSec: Record<string, number>;
  totalSec: number;
  hover: string | null;
  setHover: (z: string | null) => void;
}) {
  const { prefs } = useSettings();
  return (
    <table className="hr-table">
      <thead>
        <tr>
          <th>{t("tiles_hr.zoneCol")}</th>
          <th className="num">{t("tiles_hr.timeCol")}</th>
          <th className="num">{t("tiles_hr.pctCol")}</th>
        </tr>
      </thead>
      <tbody>
        {ZONE_ORDER.map((z) => {
          const s = zoneSec[z] ?? 0;
          return (
            <tr key={z} className={hover === z ? "hl" : ""} onMouseEnter={() => setHover(z)} onMouseLeave={() => setHover(null)}>
              <td>
                <span className="hr-chip">
                  <i className="hr-dot" style={{ background: ZONE_COLOR[z] }} />
                  {t(`tiles_hr.zone.${z}`)}
                </span>
              </td>
              <td className="num">{fmtDuration(s)}</td>
              <td className="num">{totalSec > 0 ? `${fmtNumber((s / totalSec) * 100, prefs, 1)}%` : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DayChart({ st, hover, fixed }: { st: Stats; hover: string | null; fixed?: boolean }) {
  const { prefs } = useSettings();
  const data = useMemo(
    () =>
      st.readings
        .map((r) => ({ t: new Date(r.start).getTime(), avg: r.average, band: [r.min || r.average, r.max || r.average] as [number, number] }))
        .filter((d) => isFinite(d.t))
        .sort((a, b) => a.t - b.t),
    [st.readings],
  );
  if (!data.length) return <div className="hr-empty">{t("tiles_hr.noData")}</div>;
  const lo = Math.min(...data.map((d) => d.band[0]), ...(st.zones.length ? [st.zones[0].min] : []));
  const hi = Math.max(...data.map((d) => d.band[1]));
  const domain: [number, number] = [Math.max(0, Math.floor(lo / 10) * 10 - 10), Math.ceil(hi / 10) * 10 + 10];
  const fmtT = (v: number) => fmtTime(new Date(v).toISOString(), prefs);
  return (
    <div className={`hr-chart${fixed ? " fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#8883" />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={fmtT} tick={{ fontSize: 11 }} tickCount={6} />
          <YAxis domain={domain} width={34} tick={{ fontSize: 11 }} allowDataOverflow />
          <Tooltip
            labelFormatter={(v) => fmtT(Number(v))}
            formatter={(v, name) => (Array.isArray(v) ? [`${v[0]}–${v[1]}`, t("tiles_hr.band")] : [`${v}`, name === "avg" ? t("tiles_hr.avg") : String(name)])}
          />
          {st.zones.map((z) => (
            <ReferenceArea
              key={`a${z.type}`}
              y1={z.min}
              y2={Math.min(z.max, domain[1])}
              fill={ZONE_COLOR[z.type] ?? "#888"}
              fillOpacity={hover === z.type ? 0.35 : 0.05}
              ifOverflow="hidden"
            />
          ))}
          {st.zones.map((z) => (
            <ReferenceLine key={`l${z.type}`} y={z.min} stroke={ZONE_COLOR[z.type] ?? "#888"} strokeDasharray="4 3" strokeWidth={hover === z.type ? 2.5 : 1} ifOverflow="hidden" />
          ))}
          <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.25} isAnimationActive={false} />
          <Line dataKey="avg" stroke={HR_COLOR} dot={false} strokeWidth={1.5} isAnimationActive={false} />
          {st.avg != null && <ReferenceLine y={st.avg} stroke="currentColor" strokeOpacity={0.6} strokeDasharray="2 2" label={{ value: `${t("tiles_hr.avg")} ${bpm(st.avg)}`, fontSize: 10, position: "insideTopRight", fill: "currentColor" }} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Delta({ cur, prev, unit = "" }: { cur: number | null; prev: number | null; unit?: string }) {
  if (cur == null || prev == null) return null;
  const d = Math.round(cur - prev);
  return (
    <div className={`hr-delta ${d > 0 ? "up" : d < 0 ? "down" : ""}`}>
      {d > 0 ? "▲ +" : d < 0 ? "▼ " : "= "}
      {d}
      {unit} {t("tiles_hr.vsPrev")}
    </div>
  );
}

function TrendChart({ days, fixed }: { days: DayAggregate[]; fixed?: boolean }) {
  const { prefs } = useSettings();
  const data = days.map((d) => ({ day: d.date, rhr: d.heartRate?.resting || null, avg: d.heartRate?.avg ?? null, band: d.heartRate?.min && d.heartRate?.max ? ([d.heartRate.min, d.heartRate.max] as [number, number]) : null }));
  if (!data.some((d) => d.rhr != null || d.avg != null)) return <div className="hr-empty">{t("tiles_hr.noData")}</div>;
  return (
    <div className={`hr-chart${fixed ? " fixed" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#8883" />
          <XAxis dataKey="day" tickFormatter={(d) => fmtDate(d, prefs, { year: undefined })} tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis domain={["dataMin - 5", "dataMax + 5"]} width={34} tick={{ fontSize: 11 }} tickFormatter={(v) => String(Math.round(v))} />
          <Tooltip labelFormatter={(d) => fmtDate(String(d), prefs)} formatter={(v, n) => (Array.isArray(v) ? [`${v[0]}–${v[1]}`, t("tiles_hr.band")] : [`${Math.round(Number(v))}`, n === "rhr" ? t("tiles_hr.rhr") : t("tiles_hr.avg")])} />
          <Area dataKey="band" stroke="none" fill={HR_COLOR} fillOpacity={0.15} isAnimationActive={false} connectNulls />
          <Line dataKey="avg" stroke={HR_COLOR} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
          <Line dataKey="rhr" stroke="#42a5f5" dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Shell({ onOpen, children }: { onOpen?: () => void; children: React.ReactNode }) {
  return (
    <div
      className={`hr-tile${onOpen ? " clickable" : ""}`}
      onClick={onOpen}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onKeyDown={onOpen ? (e) => (e.key === "Enter" || e.key === " ") && onOpen() : undefined}
    >
      <div className="hr-title">{t("tiles.heart_rate.title")}</div>
      {children}
    </div>
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const home = data.mode === "home";
  const { prefs } = useSettings();
  const hs = useMemo(() => homeStats(data.mode === "home" ? data.summary : null, data.mode === "home" ? data.date : undefined, prefs.timezone), [data, prefs.timezone]);
  const ps = useMemo(() => periodStats(data.mode === "summaries" ? data.days : []), [data]);
  const pp = useMemo(() => periodStats(data.mode === "summaries" ? data.prevDays : []), [data]);

  const avg = home ? hs.avg : ps.avg;
  const rhr = home ? hs.rhr : ps.rhr;
  const min = home ? hs.min : ps.min;
  const max = home ? hs.max : ps.max;
  const zoneSec = home ? hs.zoneSec : ps.zoneSec;
  const rhrLabel = home ? t("tiles_hr.rhr") : t("tiles_hr.avgRhr");

  if (size === "1x1") {
    return (
      <Shell onOpen={onOpen}>
        <div className="hr-sub">{home ? t("tiles_hr.avg") : rhrLabel}</div>
        <div className="hr-big">
          {bpm(home ? avg : rhr)}
          <small>{t("tiles_hr.bpm")}</small>
        </div>
        <div className="hr-sub">
          {home ? `${t("tiles_hr.rhr")}: ${bpm(rhr)} ${t("tiles_hr.bpm")}` : `${t("tiles_hr.avg")}: ${bpm(avg)} ${t("tiles_hr.bpm")}`}
        </div>
        {!home && <Delta cur={ps.rhr} prev={pp.rhr} unit={` ${t("tiles_hr.bpm")}`} />}
        <div className="hr-spacer" />
        <div className="hr-sub">{t("tiles_hr.minMax", { min: bpm(min), max: bpm(max) })}</div>
      </Shell>
    );
  }
  if (size === "2x1") {
    return (
      <Shell onOpen={onOpen}>
        <div className="hr-row">
          <div className="hr-left">
            <Stat l={t("tiles_hr.avg")} v={bpm(avg)} />
            <Stat l={rhrLabel} v={bpm(rhr)} />
            <Stat l={t("tiles_hr.min")} v={bpm(min)} />
            <Stat l={t("tiles_hr.max")} v={bpm(max)} />
          </div>
          <div className="hr-right">
            {!home && <Delta cur={ps.rhr} prev={pp.rhr} unit=" bpm" />}
            <ZoneBar zoneSec={zoneSec} />
            <ZoneChips zoneSec={zoneSec} />
          </div>
        </div>
      </Shell>
    );
  }
  // 2x2
  return (
    <Shell onOpen={onOpen}>
      <div className="hr-header">
        <Stat l={t("tiles_hr.avg")} v={bpm(avg)} />
        <Stat l={t("tiles_hr.min")} v={bpm(min)} />
        <Stat l={t("tiles_hr.max")} v={bpm(max)} />
        <Stat l={rhrLabel} v={bpm(rhr)} />
      </div>
      {data.mode === "home" ? <DayChart st={hs} hover={null} /> : <TrendChart days={data.days} />}
      <ZoneChips zoneSec={zoneSec} />
    </Shell>
  );
}

function HomeModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "home" }> }) {
  const { prefs } = useSettings();
  const st = useMemo(() => homeStats(data.summary, data.date, prefs.timezone), [data.summary, data.date, prefs.timezone]);
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div className="hr-modal">
      <div className="hr-header">
        <Stat l={t("tiles_hr.avgBpm")} v={bpm(st.avg)} />
        <Stat l={t("tiles_hr.minBpm")} v={bpm(st.min)} />
        <Stat l={t("tiles_hr.maxBpm")} v={bpm(st.max)} />
        <Stat l={t("tiles_hr.rhrLong")} v={bpm(st.rhr)} />
      </div>
      <DayChart st={st} hover={hover} fixed />
      <div>
        <h3>{t("tiles_hr.zonesTitle")}</h3>
        <ZoneTable zoneSec={st.zoneSec} totalSec={st.totalSec} hover={hover} setHover={setHover} />
      </div>
    </div>
  );
}

function SummariesModal({ data }: { data: Extract<ModalContentProps["data"], { mode: "summaries" }> }) {
  const ps = useMemo(() => periodStats(data.days), [data.days]);
  const pp = useMemo(() => periodStats(data.prevDays), [data.prevDays]);
  const [hover, setHover] = useState<string | null>(null);
  const bars = ZONE_ORDER.map((z) => ({ zone: z, hours: (ps.zoneSec[z] ?? 0) / 3600 }));
  return (
    <div className="hr-modal">
      <div className="hr-header">
        <Stat l={t("tiles_hr.avgRhr")} v={bpm(ps.rhr)} />
        <Stat l={t("tiles_hr.avgBpm")} v={bpm(ps.avg)} />
        <Stat l={t("tiles_hr.minBpm")} v={bpm(ps.min)} />
        <Stat l={t("tiles_hr.maxBpm")} v={bpm(ps.max)} />
      </div>
      <Delta cur={ps.rhr} prev={pp.rhr} unit=" bpm" />
      <div>
        <h3>{t("tiles_hr.trend")}</h3>
        <TrendChart days={data.days} fixed />
      </div>
      <div>
        <h3>{t("tiles_hr.zonesDist")}</h3>
        <div className="hr-chart" style={{ height: 180, flex: "none" }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#8883" />
              <XAxis dataKey="zone" tickFormatter={(z) => t(`tiles_hr.zone.${z}`)} tick={{ fontSize: 11 }} />
              <YAxis width={34} tick={{ fontSize: 11 }} unit="h" tickFormatter={(v) => String(Math.round(v * 10) / 10)} />
              <Tooltip formatter={(v) => fmtDuration(Number(v) * 3600)} labelFormatter={(z) => t(`tiles_hr.zone.${z}`)} />
              <Bar dataKey="hours" isAnimationActive={false} onMouseEnter={(d) => setHover((d as unknown as { zone: string }).zone)} onMouseLeave={() => setHover(null)}>
                {bars.map((b) => (
                  <Cell key={b.zone} fill={ZONE_COLOR[b.zone]} fillOpacity={hover && hover !== b.zone ? 0.35 : 1} />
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
