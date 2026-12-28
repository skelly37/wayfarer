import { t } from "../../i18n";
import { formatAverage } from "../../utils/format";
import { Delta, Empty, Shell, Stat, present, usePreferences } from "../_shared/common";
import { VITAL_META, VitalChart, computeVitalSeries } from "../_shared/vitals";
import type { VitalKey } from "../_shared/vitals";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const VITAL_KEYS: VitalKey[] = ["hrv", "spo2", "br"];

function VitalValue({ value, unit }: { value: number | null | undefined; unit: string }) {
  const preferences = usePreferences();
  const hasValue = present(value) && value > 0;
  return (
    <span className="tile-vital-number">
      {hasValue ? formatAverage(value, preferences, 2) : "—"}
      {hasValue && <span className="tile-vital-unit">{unit}</span>}
    </span>
  );
}

function Tile({ size, data, onOpen }: TileProps) {
  const preferences = usePreferences();
  const title = t("tiles.vitals_hub.title");

  const layoutClass = size === "4x1" ? "layout-horizontal" : size === "2x1" ? "layout-compact" : "layout-vertical";

  if (data.mode === "home") {
    const vitals = data.summary?.dailyVitals;
    if (!vitals || (!vitals.heartRateVariability && !vitals.averageSaturation && !vitals.breathsPerMinute)) {
      return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;
    }
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className={`tile-vitals ${layoutClass}`}>
          <div className="tile-vital-card">
            <div className="tile-vital-meta">
              <span className="tile-subtitle">{t("tiles.vitals_hub.hrv")}</span>
            </div>
            <div className="tile-vital-value">
              <VitalValue value={vitals.heartRateVariability} unit={t("tiles.vitals_hub.hrv_unit")} />
            </div>
          </div>
          <div className="tile-vital-card">
            <div className="tile-vital-meta">
              <span className="tile-subtitle">{t("tiles.vitals_hub.spo2")}</span>
              {size !== "2x1" && vitals.minSaturation > 0 && vitals.maxSaturation > 0 && (
                <span className="tile-subtitle">
                  {t("tiles.vitals_hub.spo2_range", {
                    min: formatAverage(vitals.minSaturation, preferences, 2),
                    max: formatAverage(vitals.maxSaturation, preferences, 2),
                  })}
                </span>
              )}
            </div>
            <div className="tile-vital-value">
              <VitalValue value={vitals.averageSaturation} unit={t("tiles.vitals_hub.spo2_unit")} />
            </div>
          </div>
          <div className="tile-vital-card">
            <div className="tile-vital-meta">
              <span className="tile-subtitle">{t("tiles.vitals_hub.br")}</span>
            </div>
            <div className="tile-vital-value">
              <VitalValue value={vitals.breathsPerMinute} unit={t("tiles.vitals_hub.br_unit")} />
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const seriesByKey = {
    hrv: computeVitalSeries(data.days, data.prevDays, "hrv", preferences),
    spo2: computeVitalSeries(data.days, data.prevDays, "spo2", preferences),
    br: computeVitalSeries(data.days, data.prevDays, "br", preferences),
  };

  if (seriesByKey.hrv.avg == null && seriesByKey.spo2.avg == null && seriesByKey.br.avg == null) {
    return <Shell title={title} size={size} onClick={onOpen}><Empty loading={data.loading} /></Shell>;
  }

  const showCharts = size !== "2x1";

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      <div className={`tile-vitals ${layoutClass}`}>
        {VITAL_KEYS.map((key) => {
          const meta = VITAL_META[key];
          const series = seriesByKey[key];
          return (
            <div key={key} className={`tile-vital-card${showCharts ? " has-chart" : ""}`}>
              <div className="tile-vital-header">
                <div className="tile-vital-meta">
                  <span className="tile-subtitle">{t(meta.labelKey)}</span>
                  {key === "spo2" && size === "2x2" && series.min != null && series.max != null && (
                    <span className="tile-subtitle">
                      {t("tiles.vitals_hub.spo2_range", {
                        min: formatAverage(series.min, preferences, 2),
                        max: formatAverage(series.max, preferences, 2),
                      })}
                    </span>
                  )}
                  <Delta current={series.avg} previous={series.prevAvg} />
                </div>
                <div className="tile-vital-value">
                  <VitalValue value={series.avg} unit={t(meta.unitKey)} />
                </div>
              </div>
              {showCharts && (
                <div className="tile-vital-chart">
                  <div className="tile-vital-chart-inner">
                    <VitalChart vital={key} series={series} compact loading={data.loading} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const preferences = usePreferences();

  if (data.mode === "home") {
    const vitals = data.summary?.dailyVitals;
    if (!vitals || (!vitals.heartRateVariability && !vitals.averageSaturation && !vitals.breathsPerMinute)) {
      return <Empty loading={data.loading} />;
    }
    return (
      <div className="tile-modal">
        <div className="tile-stats">
          <Stat
            label={t("tiles.vitals_hub.hrv")}
            value={
              vitals.heartRateVariability > 0
                ? `${formatAverage(vitals.heartRateVariability, preferences, 2)} ${t("tiles.vitals_hub.hrv_unit")}`
                : "—"
            }
          />
          <Stat
            label={t("tiles.vitals_hub.spo2")}
            value={
              vitals.averageSaturation > 0
                ? `${formatAverage(vitals.averageSaturation, preferences, 2)} ${t("tiles.vitals_hub.spo2_unit")}`
                : "—"
            }
          />
          {vitals.minSaturation > 0 && vitals.maxSaturation > 0 && (
            <Stat
              label={t("tiles.vitals_hub.min_max")}
              value={`${formatAverage(vitals.minSaturation, preferences, 2)}–${formatAverage(vitals.maxSaturation, preferences, 2)}%`}
            />
          )}
          <Stat
            label={t("tiles.vitals_hub.br")}
            value={
              vitals.breathsPerMinute > 0
                ? `${formatAverage(vitals.breathsPerMinute, preferences, 2)} ${t("tiles.vitals_hub.br_unit")}`
                : "—"
            }
          />
        </div>
      </div>
    );
  }

  const seriesByKey = {
    hrv: computeVitalSeries(data.days, data.prevDays, "hrv", preferences),
    spo2: computeVitalSeries(data.days, data.prevDays, "spo2", preferences),
    br: computeVitalSeries(data.days, data.prevDays, "br", preferences),
  };
  const availableKeys = VITAL_KEYS.filter((key) => seriesByKey[key].count > 0);
  if (!availableKeys.length) return <Empty loading={data.loading} />;

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        {VITAL_KEYS.map((key) => {
          const meta = VITAL_META[key];
          const series = seriesByKey[key];
          const unit = t(meta.unitKey);
          return (
            <Stat
              key={key}
              label={t(meta.labelKey)}
              value={
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>{series.avg != null ? `${formatAverage(series.avg, preferences, 2)} ${unit}` : "—"}</span>
                  <Delta current={series.avg} previous={series.prevAvg} />
                </div>
              }
            />
          );
        })}
      </div>

      {availableKeys.map((key) => {
        const meta = VITAL_META[key];
        const series = seriesByKey[key];
        const unit = t(meta.unitKey);
        return (
          <div key={key}>
            <div className="tile-section-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <span>{t(meta.labelKey)}</span>
              {series.min != null && series.max != null && (
                <span className="tile-subtitle">
                  {t("tiles.vitals_hub.min_max")}: {formatAverage(series.min, preferences, 2)}–{formatAverage(series.max, preferences, 2)} {unit}
                </span>
              )}
            </div>
            <VitalChart vital={key} series={series} loading={data.loading} height={190} />
          </div>
        );
      })}
    </div>
  );
}

const def: TileDefinition = {
  id: "vitals_hub",
  titleKey: "tiles.vitals_hub.title",
  sizes: ["4x1", "2x1", "2x2"],
  Tile,
  Modal,
};

export default def;
