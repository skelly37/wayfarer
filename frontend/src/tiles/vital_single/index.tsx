import { t } from "../../i18n";
import { formatAverage } from "../../utils/format";
import { Delta, Empty, Shell, Stat, usePreferences } from "../_shared/common";
import { VITAL_META, VitalChart, computeVitalSeries } from "../_shared/vitals";
import type { VitalKey } from "../_shared/vitals";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

function Tile({ size, data, config, onOpen }: TileProps) {
  const preferences = usePreferences();
  const vital: VitalKey = (config?.vital as VitalKey) || "hrv";
  const meta = VITAL_META[vital];
  const label = t(meta.labelKey);
  const unit = t(meta.unitKey);

  if (data.mode === "home") {
    const vitals = data.summary?.dailyVitals;
    const rawValue =
      vital === "hrv" ? vitals?.heartRateVariability
      : vital === "spo2" ? vitals?.averageSaturation
      : vitals?.breathsPerMinute;

    if (!rawValue || rawValue <= 0) return <Shell title={label} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;

    return (
      <Shell title={label} size={size} onClick={onOpen}>
        <div className="tile-value-primary">
          {formatAverage(rawValue, preferences, 2)}
          <span className="tile-subtitle" style={{ marginLeft: 4 }}>{unit}</span>
        </div>
        {vital === "spo2" && vitals?.minSaturation && vitals?.maxSaturation ? (
          <div className="tile-subtitle">
            {t("tiles.vitals_hub.spo2_range", {
              min: formatAverage(vitals.minSaturation, preferences, 2),
              max: formatAverage(vitals.maxSaturation, preferences, 2),
            })}
          </div>
        ) : null}
      </Shell>
    );
  }

  const series = computeVitalSeries(data.days, data.prevDays, vital, preferences);
  if (series.avg == null) return <Shell title={label} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;

  const kpi = (
    <>
      <div className="tile-value-primary">
        {formatAverage(series.avg, preferences, 2)}
        <span className="tile-subtitle" style={{ marginLeft: 4 }}>{unit}</span>
      </div>
      {vital === "spo2" && series.min != null && series.max != null && (
        <div className="tile-subtitle">
          {t("tiles.vitals_hub.spo2_range", {
            min: formatAverage(series.min, preferences, 2),
            max: formatAverage(series.max, preferences, 2),
          })}
        </div>
      )}
      <Delta current={series.avg} previous={series.prevAvg} />
    </>
  );

  if (size === "1x1") {
    return <Shell title={label} size={size} onClick={onOpen}>{kpi}</Shell>;
  }

  if (size === "2x1") {
    return (
      <Shell title={label} size={size} onClick={onOpen}>
        <div className="tile-row">
          <div className="tile-column is-fixed">{kpi}</div>
          <div className="tile-chart">
            <VitalChart vital={vital} series={series} compact loading={data.loading} />
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell title={label} size={size} onClick={onOpen}>
      <div className="tile-subtitle" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <strong style={{ fontSize: 20, color: "CanvasText" }}>
          {formatAverage(series.avg, preferences, 2)} <span className="tile-subtitle">{unit}</span>
        </strong>
        <Delta current={series.avg} previous={series.prevAvg} />
      </div>
      {vital === "spo2" && series.min != null && series.max != null && (
        <div className="tile-subtitle">
          {t("tiles.vitals_hub.spo2_range", {
            min: formatAverage(series.min, preferences, 2),
            max: formatAverage(series.max, preferences, 2),
          })}
        </div>
      )}
      <div className="tile-chart">
        <VitalChart vital={vital} series={series} loading={data.loading} />
      </div>
    </Shell>
  );
}

function Modal({ data, config }: ModalContentProps) {
  const preferences = usePreferences();
  const vital: VitalKey = (config?.vital as VitalKey) || "hrv";
  const meta = VITAL_META[vital];
  const unit = t(meta.unitKey);

  if (data.mode === "home") {
    const vitals = data.summary?.dailyVitals;
    const rawValue =
      vital === "hrv" ? vitals?.heartRateVariability
      : vital === "spo2" ? vitals?.averageSaturation
      : vitals?.breathsPerMinute;

    if (!rawValue || rawValue <= 0) return <Empty loading={data.loading} />;
    return (
      <div className="tile-modal">
        <div className="tile-stats">
          <Stat label={t(meta.labelKey)} value={`${formatAverage(rawValue, preferences, 2)} ${unit}`} />
          {vital === "spo2" && vitals?.minSaturation && vitals?.maxSaturation ? (
            <Stat
              label={t("tiles.vitals_hub.min_max")}
              value={`${formatAverage(vitals.minSaturation, preferences, 2)}–${formatAverage(vitals.maxSaturation, preferences, 2)}%`}
            />
          ) : null}
        </div>
      </div>
    );
  }

  const series = computeVitalSeries(data.days, data.prevDays, vital, preferences);
  if (!series.count) return <Empty loading={data.loading} />;

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        <Stat
          label={t("tiles.common.daily_average")}
          value={series.avg != null ? `${formatAverage(series.avg, preferences, 2)} ${unit}` : "—"}
        />
        <Stat
          label={t("tiles.vitals_hub.min_max")}
          value={
            series.min != null && series.max != null
              ? `${formatAverage(series.min, preferences, 2)}–${formatAverage(series.max, preferences, 2)} ${unit}`
              : "—"
          }
        />
        <Stat
          label={t("tiles.common.delta_vs_previous")}
          value={<Delta current={series.avg} previous={series.prevAvg} />}
        />
      </div>
      <VitalChart vital={vital} series={series} loading={data.loading} height={260} />
    </div>
  );
}

const def: TileDefinition = {
  id: "vital_single",
  titleKey: "tiles.vital_single.title",
  sizes: ["1x1", "2x1", "2x2"],
  defaultConfig: { vital: "hrv" },
  Tile,
  Modal,
};

export default def;
