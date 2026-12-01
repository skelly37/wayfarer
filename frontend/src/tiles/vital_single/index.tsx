import { t } from "../../i18n";
import { fmtNumber } from "../../utils/format";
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

    if (!raw) return <Shell title={label} size={size}><Empty /></Shell>;

    return (
      <Shell title={label} size={size}>
        <div className="tl-big">
          {fmtNumber(raw, p, vital === "spo2" ? 1 : 0)}
          <span className="tl-sub" style={{ marginLeft: 4 }}>{unit}</span>
        </div>
        {vital === "spo2" && v?.minSaturation && v?.maxSaturation ? (
          <div className="tl-sub">
            {t("tiles.vitals_hub.spo2_range", { min: fmtNumber(v.minSaturation, p, 0), max: fmtNumber(v.maxSaturation, p, 0) })}
          </div>
        ) : null}
      </Shell>
    );
  }

  const pick = (d: (typeof data.days)[number]) =>
    vital === "hrv" ? d.vitals?.hrv
    : vital === "spo2" ? d.vitals?.spo2Avg
    : d.vitals?.breathsPerMinute;

  const avg = mean(data.days.map(pick).filter(present));
  const prevAvg = mean(data.prevDays.map(pick).filter(present));

  if (avg == null) return <Shell title={label} size={size}><Empty /></Shell>;

  return (
    <Shell title={label} size={size}>
      <div className="tl-big">
        {fmtNumber(avg, p, vital === "hrv" ? 0 : 1)}
        <span className="tl-sub" style={{ marginLeft: 4 }}>{unit}</span>
      </div>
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
