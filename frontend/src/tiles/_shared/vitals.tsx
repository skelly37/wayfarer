import {
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DayAggregate } from "../../api/types";
import { t } from "../../i18n";
import { formatAverage, formatDate } from "../../utils/format";
import type { UserPreferences } from "../../utils/format";
import { Empty, gridProps, mean, present, tooltipStyle, usePreferences } from "./common";

export type VitalKey = "hrv" | "spo2" | "br";

export interface VitalMeta {
  color: string;
  labelKey: string;
  unitKey: string;
}

export const VITAL_META: Record<VitalKey, VitalMeta> = {
  hrv: {
    color: "#9334e6",
    labelKey: "tiles.vitals_hub.hrv",
    unitKey: "tiles.vitals_hub.hrv_unit",
  },
  spo2: {
    color: "#00acc1",
    labelKey: "tiles.vitals_hub.spo2",
    unitKey: "tiles.vitals_hub.spo2_unit",
  },
  br: {
    color: "#42a5f5",
    labelKey: "tiles.vitals_hub.br",
    unitKey: "tiles.vitals_hub.br_unit",
  },
};

export interface VitalSeriesRow {
  date: string;
  label: string;
  value: number | null;
  min?: number;
  max?: number;
}

export interface VitalSeries {
  rows: VitalSeriesRow[];
  avg: number | null;
  prevAvg: number | null;
  min: number | null;
  max: number | null;
  count: number;
}

function pickVitalValue(day: DayAggregate, vital: VitalKey): number | null {
  const raw =
    vital === "hrv"
      ? day.vitals?.heartRateVariability
      : vital === "spo2"
        ? day.vitals?.averageSaturation
        : day.vitals?.breathsPerMinute;
  return present(raw) && raw > 0 ? raw : null;
}

export function computeVitalSeries(
  days: DayAggregate[],
  prevDays: DayAggregate[],
  vital: VitalKey,
  prefs: UserPreferences,
): VitalSeries {
  const rows: VitalSeriesRow[] = days.map((day) => {
    const value = pickVitalValue(day, vital);
    const minSat = day.vitals?.minSaturation;
    const maxSat = day.vitals?.maxSaturation;
    return {
      date: day.date,
      label: formatDate(day.date, prefs, { year: undefined }),
      value,
      ...(vital === "spo2" && present(minSat) && minSat > 0 ? { min: minSat } : {}),
      ...(vital === "spo2" && present(maxSat) && maxSat > 0 ? { max: maxSat } : {}),
    };
  });

  const values = rows.map((row) => row.value).filter(present);
  const prevValues = prevDays.map((day) => pickVitalValue(day, vital)).filter(present);

  let min: number | null = values.length ? Math.min(...values) : null;
  let max: number | null = values.length ? Math.max(...values) : null;
  if (vital === "spo2") {
    const bandMins = days
      .map((day) => day.vitals?.minSaturation)
      .filter(present)
      .filter((value) => value > 0);
    const bandMaxs = days
      .map((day) => day.vitals?.maxSaturation)
      .filter(present)
      .filter((value) => value > 0);
    if (bandMins.length) min = Math.min(...bandMins);
    if (bandMaxs.length) max = Math.max(...bandMaxs);
  }

  return {
    rows,
    avg: mean(values),
    prevAvg: mean(prevValues),
    min,
    max,
    count: values.length,
  };
}

export function VitalChart({
  vital,
  series,
  compact,
  loading,
  height,
}: {
  vital: VitalKey;
  series: VitalSeries;
  compact?: boolean;
  loading?: boolean;
  height?: number;
}) {
  const prefs = usePreferences();
  const meta = VITAL_META[vital];
  const label = t(meta.labelKey);
  const unit = t(meta.unitKey);

  if (!series.count) return <Empty loading={loading} />;

  const domain: [number | string, number | string] =
    vital === "spo2" && series.min != null && series.max != null
      ? [Math.max(80, Math.floor(series.min) - 1), Math.min(100, Math.ceil(series.max) + 1)]
      : vital === "br" && series.min != null && series.max != null
        ? [Math.max(0, Math.floor(series.min) - 2), Math.ceil(series.max) + 2]
        : [0, "auto"];

  const chart = (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={series.rows}
        margin={compact ? { top: 4, right: 2, left: 2, bottom: 2 } : { top: 10, right: 8, left: -8, bottom: 0 }}
      >
        {!compact && <CartesianGrid {...gridProps} />}
        <XAxis dataKey="label" hide={compact} minTickGap={20} />
        <YAxis
          hide={compact}
          width={42}
          domain={domain}
          tickFormatter={(value: number) => formatAverage(value, prefs, vital === "spo2" ? 0 : 1)}
        />
        {!compact && (
          <Tooltip
            contentStyle={tooltipStyle}
            itemStyle={{ color: "CanvasText" }}
            formatter={(value, name, item) => {
              if (value == null) return ["—", String(name)];
              const row = item?.payload as VitalSeriesRow | undefined;
              const formatted = `${formatAverage(Number(value), prefs, 2)} ${unit}`;
              if (vital === "spo2" && row?.min != null && row?.max != null) {
                return [
                  `${formatted} (${t("tiles.vitals_hub.min_max")}: ${formatAverage(row.min, prefs, 2)}–${formatAverage(row.max, prefs, 2)} ${unit})`,
                  String(name),
                ];
              }
              return [formatted, String(name)];
            }}
          />
        )}
        <Bar
          dataKey="value"
          name={label}
          fill={meta.color}
          fillOpacity={0.85}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
        {series.avg != null && (
          <ReferenceLine
            y={series.avg}
            stroke="currentColor"
            strokeOpacity={0.75}
            strokeDasharray="3 3"
            label={
              !compact
                ? {
                    value: t("tiles.vitals_hub.avg_line", { value: `${formatAverage(series.avg, prefs, 2)} ${unit}` }),
                    position: "insideTopRight",
                    fontSize: 10,
                    fill: "currentColor",
                  }
                : undefined
            }
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );

  if (height != null) {
    return (
      <div className="tile-chart-fixed" style={{ height }}>
        {chart}
      </div>
    );
  }
  return chart;
}
