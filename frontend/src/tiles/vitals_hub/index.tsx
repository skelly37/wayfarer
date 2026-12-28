import { t } from "../../i18n";
import { fmtAvg } from "../../utils/format";
import { Delta, Empty, Shell, mean, present, usePrefs } from "../_shared/common";
import type { TileDefinition, TileProps } from "../types";

function VitalValue({ val, unit }: { val: number | null | undefined; unit: string }) {
  const p = usePrefs();
  const ok = present(val) && val > 0;
  return (
    <span className="n">
      {ok ? fmtAvg(val, p, 2) : "—"}
      {ok && <span className="u">{unit}</span>}
    </span>
  );
}

function Tile({ size, data }: TileProps) {
  const p = usePrefs();
  const title = t("tiles.vitals_hub.title");

  const layoutCls = size === "4x1" ? "h" : size === "2x1" ? "compact" : "v";

  if (data.mode === "home") {
    const v = data.summary?.dailyVitals;
    if (!v || (!v.heartRateVariability && !v.avgSaturation && !v.breathsPerMinute)) {
      return <Shell title={title} size={size}><Empty /></Shell>;
    }
    return (
      <Shell title={title} size={size}>
        <div className={`tl-vitals ${layoutCls}`}>
          <div className="tl-vital">
            <div className="tl-vital-meta">
              <span className="tl-sub">{t("tiles.vitals_hub.hrv")}</span>
            </div>
            <div className="tl-vital-val">
              <VitalValue val={v.heartRateVariability} unit={t("tiles.vitals_hub.hrv_unit")} />
            </div>
          </div>
          <div className="tl-vital">
            <div className="tl-vital-meta">
              <span className="tl-sub">{t("tiles.vitals_hub.spo2")}</span>
              {size !== "2x1" && v.minSaturation > 0 && v.maxSaturation > 0 && (
                <span className="tl-sub">
                  {t("tiles.vitals_hub.spo2_range", { min: fmtAvg(v.minSaturation, p, 2), max: fmtAvg(v.maxSaturation, p, 2) })}
                </span>
              )}
            </div>
            <div className="tl-vital-val">
              <VitalValue val={v.avgSaturation} unit={t("tiles.vitals_hub.spo2_unit")} />
            </div>
          </div>
          <div className="tl-vital">
            <div className="tl-vital-meta">
              <span className="tl-sub">{t("tiles.vitals_hub.br")}</span>
            </div>
            <div className="tl-vital-val">
              <VitalValue val={v.breathsPerMinute} unit={t("tiles.vitals_hub.br_unit")} />
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const hrv = mean(data.days.map((d) => d.vitals?.hrv).filter(present).filter((x) => x > 0));
  const prevHrv = mean(data.prevDays.map((d) => d.vitals?.hrv).filter(present).filter((x) => x > 0));
  const spo2 = mean(data.days.map((d) => d.vitals?.spo2Avg).filter(present).filter((x) => x > 0));
  const prevSpo2 = mean(data.prevDays.map((d) => d.vitals?.spo2Avg).filter(present).filter((x) => x > 0));
  const spo2Mins = data.days.map((d) => d.vitals?.spo2Min).filter(present).filter((x) => x > 0);
  const spo2Maxs = data.days.map((d) => d.vitals?.spo2Max).filter(present).filter((x) => x > 0);
  const spo2Min = spo2Mins.length ? Math.min(...spo2Mins) : null;
  const spo2Max = spo2Maxs.length ? Math.max(...spo2Maxs) : null;
  const br = mean(data.days.map((d) => d.vitals?.breathsPerMinute).filter(present).filter((x) => x > 0));
  const prevBr = mean(data.prevDays.map((d) => d.vitals?.breathsPerMinute).filter(present).filter((x) => x > 0));

  if (hrv == null && spo2 == null && br == null) {
    return <Shell title={title} size={size}><Empty /></Shell>;
  }

  return (
    <Shell title={title} size={size}>
      <div className={`tl-vitals ${layoutCls}`}>
        <div className="tl-vital">
          <div className="tl-vital-meta">
            <span className="tl-sub">{t("tiles.vitals_hub.hrv")}</span>
            <Delta cur={hrv} prev={prevHrv} />
          </div>
          <div className="tl-vital-val">
            <VitalValue val={hrv} unit={t("tiles.vitals_hub.hrv_unit")} />
          </div>
        </div>
        <div className="tl-vital">
          <div className="tl-vital-meta">
            <span className="tl-sub">{t("tiles.vitals_hub.spo2")}</span>
            {size !== "2x1" && spo2Min != null && spo2Max != null && (
              <span className="tl-sub">
                {t("tiles.vitals_hub.spo2_range", { min: fmtAvg(spo2Min, p, 2), max: fmtAvg(spo2Max, p, 2) })}
              </span>
            )}
            <Delta cur={spo2} prev={prevSpo2} />
          </div>
          <div className="tl-vital-val">
            <VitalValue val={spo2} unit={t("tiles.vitals_hub.spo2_unit")} />
          </div>
        </div>
        <div className="tl-vital">
          <div className="tl-vital-meta">
            <span className="tl-sub">{t("tiles.vitals_hub.br")}</span>
            <Delta cur={br} prev={prevBr} />
          </div>
          <div className="tl-vital-val">
            <VitalValue val={br} unit={t("tiles.vitals_hub.br_unit")} />
          </div>
        </div>
      </div>
    </Shell>
  );
}

const def: TileDefinition = {
  id: "vitals_hub",
  titleKey: "tiles.vitals_hub.title",
  sizes: ["4x1", "2x1", "2x2"],
  Tile,
};

export default def;
