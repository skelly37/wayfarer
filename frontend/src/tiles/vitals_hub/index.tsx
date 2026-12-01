import { t } from "../../i18n";
import { fmtNumber } from "../../utils/format";
import { Delta, Empty, Shell, mean, present, usePrefs } from "../_shared/common";
import type { TileDefinition, TileProps } from "../types";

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
            <span className="tl-sub">{t("tiles.vitals_hub.hrv")}</span>
            <span className="n">
              {v.heartRateVariability ? fmtNumber(v.heartRateVariability, p, 0) : "—"}
              {v.heartRateVariability ? <span className="u">{t("tiles.vitals_hub.hrv_unit")}</span> : null}
            </span>
          </div>
          <div className="tl-vital">
            <span className="tl-sub">{t("tiles.vitals_hub.spo2")}</span>
            <span className="n">
              {v.avgSaturation ? fmtNumber(v.avgSaturation, p, 1) : "—"}
              {v.avgSaturation ? <span className="u">{t("tiles.vitals_hub.spo2_unit")}</span> : null}
            </span>
            {v.minSaturation && v.maxSaturation ? (
              <span className="tl-sub">{t("tiles.vitals_hub.spo2_range", { min: fmtNumber(v.minSaturation, p, 0), max: fmtNumber(v.maxSaturation, p, 0) })}</span>
            ) : null}
          </div>
          <div className="tl-vital">
            <span className="tl-sub">{t("tiles.vitals_hub.br")}</span>
            <span className="n">
              {v.breathsPerMinute ? fmtNumber(v.breathsPerMinute, p, 0) : "—"}
              {v.breathsPerMinute ? <span className="u">{t("tiles.vitals_hub.br_unit")}</span> : null}
            </span>
          </div>
        </div>
      </Shell>
    );
  }

  const hrv = mean(data.days.map((d) => d.vitals?.hrv).filter(present));
  const prevHrv = mean(data.prevDays.map((d) => d.vitals?.hrv).filter(present));
  const spo2 = mean(data.days.map((d) => d.vitals?.spo2Avg).filter(present));
  const prevSpo2 = mean(data.prevDays.map((d) => d.vitals?.spo2Avg).filter(present));
  const spo2Min = mean(data.days.map((d) => d.vitals?.spo2Min).filter(present));
  const spo2Max = mean(data.days.map((d) => d.vitals?.spo2Max).filter(present));
  const br = mean(data.days.map((d) => d.vitals?.breathsPerMinute).filter(present));
  const prevBr = mean(data.prevDays.map((d) => d.vitals?.breathsPerMinute).filter(present));

  if (hrv == null && spo2 == null && br == null) {
    return <Shell title={title} size={size}><Empty /></Shell>;
  }

  return (
    <Shell title={title} size={size}>
      <div className={`tl-vitals ${layoutCls}`}>
        <div className="tl-vital">
          <span className="tl-sub">{t("tiles.vitals_hub.hrv")}</span>
          <span className="n">{fmtNumber(hrv, p, 0)}<span className="u">{t("tiles.vitals_hub.hrv_unit")}</span></span>
          <Delta cur={hrv} prev={prevHrv} />
        </div>
        <div className="tl-vital">
          <span className="tl-sub">{t("tiles.vitals_hub.spo2")}</span>
          <span className="n">{fmtNumber(spo2, p, 1)}<span className="u">{t("tiles.vitals_hub.spo2_unit")}</span></span>
          {spo2Min != null && spo2Max != null && (
            <span className="tl-sub">{t("tiles.vitals_hub.spo2_range", { min: fmtNumber(spo2Min, p, 0), max: fmtNumber(spo2Max, p, 0) })}</span>
          )}
          <Delta cur={spo2} prev={prevSpo2} />
        </div>
        <div className="tl-vital">
          <span className="tl-sub">{t("tiles.vitals_hub.br")}</span>
          <span className="n">{fmtNumber(br, p, 1)}<span className="u">{t("tiles.vitals_hub.br_unit")}</span></span>
          <Delta cur={br} prev={prevBr} />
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
