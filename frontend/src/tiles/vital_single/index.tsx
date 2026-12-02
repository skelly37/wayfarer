import { t } from "../../i18n";
import { fmtAvg } from "../../utils/format";
import { Delta, Empty, Shell, mean, present, usePrefs } from "../_shared/common";
import type { TileDefinition, TileProps } from "../types";

type VitalKey = "hrv" | "spo2" | "br";

function Tile({ size, data, config }: TileProps) {
  const p = usePrefs();
  const vital: VitalKey = (config?.vital as VitalKey) || "hrv";
  const label = t(`tiles.vitals_hub.${vital}`);
  const unit = t(`tiles.vitals_hub.${vital}_unit`);

  if (data.mode === "home") {
    const v = data.summary?.dailyVitals;
    const raw =
      vital === "hrv" ? v?.heartRateVariability
      : vital === "spo2" ? v?.avgSaturation
      : v?.breathsPerMinute;

    if (!raw || raw <= 0) return <Shell title={label} size={size}><Empty /></Shell>;

    return (
      <Shell title={label} size={size}>
        <div className="tl-big">
          {fmtAvg(raw, p, 2)}
          <span className="tl-sub" style={{ marginLeft: 4 }}>{unit}</span>
        </div>
        {vital === "spo2" && v?.minSaturation && v?.maxSaturation ? (
          <div className="tl-sub">
            {t("tiles.vitals_hub.spo2_range", { min: fmtAvg(v.minSaturation, p, 2), max: fmtAvg(v.maxSaturation, p, 2) })}
          </div>
        ) : null}
      </Shell>
    );
  }

  const pick = (d: (typeof data.days)[number]) =>
    vital === "hrv" ? d.vitals?.hrv
    : vital === "spo2" ? d.vitals?.spo2Avg
    : d.vitals?.breathsPerMinute;

  const avg = mean(data.days.map(pick).filter(present).filter((x) => x > 0));
  const prevAvg = mean(data.prevDays.map(pick).filter(present).filter((x) => x > 0));
  const spo2Mins = vital === "spo2" ? data.days.map((d) => d.vitals?.spo2Min).filter(present).filter((x) => x > 0) : [];
  const spo2Maxs = vital === "spo2" ? data.days.map((d) => d.vitals?.spo2Max).filter(present).filter((x) => x > 0) : [];
  const spo2Min = spo2Mins.length ? Math.min(...spo2Mins) : null;
  const spo2Max = spo2Maxs.length ? Math.max(...spo2Maxs) : null;

  if (avg == null) return <Shell title={label} size={size}><Empty /></Shell>;

  return (
    <Shell title={label} size={size}>
      <div className="tl-big">
        {fmtAvg(avg, p, 2)}
        <span className="tl-sub" style={{ marginLeft: 4 }}>{unit}</span>
      </div>
      {vital === "spo2" && spo2Min != null && spo2Max != null && (
        <div className="tl-sub">
          {t("tiles.vitals_hub.spo2_range", { min: fmtAvg(spo2Min, p, 2), max: fmtAvg(spo2Max, p, 2) })}
        </div>
      )}
      <Delta cur={avg} prev={prevAvg} />
    </Shell>
  );
}

const def: TileDefinition = {
  id: "vital_single",
  titleKey: "tiles.vital_single.title",
  sizes: ["1x1", "2x1"],
  defaultConfig: { vital: "hrv" },
  Tile,
};

export default def;
