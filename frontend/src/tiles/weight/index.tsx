import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeightPoint } from "../../api/types";
import { t } from "../../i18n";
import { dayOf, fmtDate, fmtNumber, fmtTime, fmtWeightKg } from "../../utils/format";
import type { Prefs } from "../../utils/format";
import { Empty, Shell, Stat, gridProps, mean, usePrefs } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const toUnit = (kg: number, p: Prefs) => (p.units === "metric" ? kg : kg * 2.20462);
const unitLabel = (p: Prefs) => (p.units === "metric" ? "kg" : "lb");

function withMovingAvg(pts: WeightPoint[], p: Prefs, lookback: WeightPoint[] = []) {
  const all = lookback.length ? [...lookback, ...pts] : pts;
  return pts.map((pt, idx) => {
    const tMs = new Date(pt.time).getTime();
    const win = all.filter((q) => {
      const qMs = new Date(q.time).getTime();
      return qMs <= tMs && tMs - qMs <= 7 * 86400_000;
    });
    const maKg = mean(win.map((q) => q.kg));
    return {
      idx,
      ms: tMs,
      date: fmtDate(pt.time, p, { month: "short", day: "numeric" }),
      v: Number(toUnit(pt.kg, p).toFixed(2)),
      ma: maKg != null ? Number(toUnit(maKg, p).toFixed(2)) : null,
    };
  });
}

function WeightChart({ pts, lookback, targetKg, showMa, compact }: { pts: WeightPoint[]; lookback?: WeightPoint[]; targetKg: number | null; showMa?: boolean; compact?: boolean }) {
  const p = usePrefs();
  if (!pts.length) return <Empty />;
  const data = withMovingAvg(pts, p, lookback);
  const tgt = targetKg != null ? toUnit(targetKg, p) : null;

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
          domain={["auto", "auto"]}
          tickFormatter={(v: number) => fmtNumber(v, p, 1)}
        />
        {!compact && (
          <Tooltip
            labelFormatter={(ms) => fmtDate(new Date(Number(ms)).toISOString(), p)}
            formatter={(v) => `${fmtNumber(Number(v), p, 1)} ${unitLabel(p)}`}
          />
        )}
        {tgt != null && <ReferenceLine y={tgt} stroke="#34a853" strokeDasharray="4 4" />}
        <Line type="monotone" dataKey="v" stroke="var(--accent)" strokeWidth={2} dot={!compact} isAnimationActive={false} />
        {showMa && <Line type="monotone" dataKey="ma" stroke="#fbbc04" strokeWidth={2} dot={false} isAnimationActive={false} />}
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
    const target = data.goal("goal_weight");
    const diff = target != null ? last.kg - target : null;

    const kpi = (
      <>
        <div className="tl-big">
          {fmtWeightKg(last.kg, p)}
          {!isToday && <span className="tl-sub" style={{ marginLeft: 6 }}>({fmtDate(lastDay, p, { month: "short", day: "numeric" })})</span>}
        </div>
        <div className="tl-sub">
          {target != null ? t("tiles.weight.target", { target: fmtWeightKg(target, p) }) : t("tiles.common.no_goal")}
          {diff != null ? ` • ${t("tiles.weight.to_goal", { diff: (diff > 0 ? "+" : "") + fmtWeightKg(diff, p) })}` : ""}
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
          <div className="tl-chart"><WeightChart pts={pts} targetKg={target} compact={size === "2x1"} /></div>
        </div>
      </Shell>
    );
  }

  // Summaries mode
  if (!pts.length) return <Shell title={title} size={size} onClick={onOpen}><Empty /></Shell>;
  const avgKg = mean(pts.map((pt) => pt.kg));
  const endKg = pts[pts.length - 1].kg;
  const changeKg = pts.length >= 2 ? endKg - pts[0].kg : null;
  const target = data.goalOn("goal_weight", data.range.to);
  const diff = target != null ? endKg - target : null;

  const kpi = (
    <>
      <div className="tl-big">{fmtWeightKg(avgKg, p)}</div>
      <div className="tl-sub">{t("tiles.weight.avg")}</div>
      <div className="tl-sub">
        {changeKg != null ? `${t("tiles.weight.change")}: ${(changeKg > 0 ? "+" : "") + fmtWeightKg(changeKg, p)}` : ""}
        {diff != null ? ` • ${t("tiles.weight.to_goal", { diff: (diff > 0 ? "+" : "") + fmtWeightKg(diff, p) })}` : ""}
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
        <div className="tl-chart"><WeightChart pts={pts} targetKg={target} compact={size === "2x1"} /></div>
      </div>
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const p = usePrefs();
  const pts = data.weight ?? [];

  if (data.mode === "home") {
    const dayPts = pts.filter((pt) => dayOf(pt.time, p.timezone) === data.date);
    const target = data.goal("goal_weight");
    const last = pts[pts.length - 1];
    return (
      <div className="tl-modal">
        <div className="tl-stats">
          <Stat label={t("tiles.weight.title")} value={last ? fmtWeightKg(last.kg, p) : "—"} />
          <Stat label={t("tiles.weight.target_weight")} value={target != null ? fmtWeightKg(target, p) : "—"} />
        </div>
        <div className="tl-chart-fixed"><WeightChart pts={pts} targetKg={target} showMa /></div>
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

  const target = data.goalOn("goal_weight", data.range.to);
  const startKg = pts[0]?.kg ?? null;
  const endKg = pts[pts.length - 1]?.kg ?? null;
  const netKg = startKg != null && endKg != null ? endKg - startKg : null;
  const avgKg = mean(pts.map((pt) => pt.kg));
  const minKg = pts.length ? Math.min(...pts.map((pt) => pt.kg)) : null;
  const maxKg = pts.length ? Math.max(...pts.map((pt) => pt.kg)) : null;

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat label={t("tiles.weight.start")} value={fmtWeightKg(startKg, p)} />
        <Stat label={t("tiles.weight.end")} value={fmtWeightKg(endKg, p)} />
        <Stat label={t("tiles.weight.change")} value={netKg != null ? (netKg > 0 ? "+" : "") + fmtWeightKg(netKg, p) : "—"} />
        <Stat label={t("tiles.weight.avg")} value={fmtWeightKg(avgKg, p)} />
        <Stat label={t("tiles.weight.min_max")} value={minKg != null ? `${fmtWeightKg(minKg, p)} / ${fmtWeightKg(maxKg, p)}` : "—"} />
        <Stat label={t("tiles.weight.target_weight")} value={target != null ? fmtWeightKg(target, p) : "—"} />
      </div>
      <div className="tl-chart-fixed" style={{ height: 260 }}><WeightChart pts={pts} lookback={data.prevWeight} targetKg={target} showMa /></div>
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
