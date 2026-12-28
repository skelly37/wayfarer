import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { formatAverage, formatDuration } from "../../utils/format";
import { HR_ZONE_COLOR, HR_ZONE_ORDER } from "../../utils/heartRate";
import type { HrZone, HrZoneType } from "../../utils/heartRate";
import "./HeartRateZones.css";

const zoneRangeText = (zoneType: HrZoneType, zones?: HrZone[]): string => {
  const found = zones?.find((entry) => entry.type === zoneType);
  return found ? ` (${found.rangeLabel} ${t("tiles_hr.bpm")})` : "";
};

export function ZoneBar({
  zoneSec,
  zones,
  hover,
  formatTime = formatDuration,
}: {
  zoneSec: Record<string, number>;
  zones?: HrZone[];
  hover?: string | null;
  formatTime?: (sec: number) => string;
}) {
  const total = HR_ZONE_ORDER.reduce((sum, zone) => sum + (zoneSec[zone] ?? 0), 0);
  return (
    <div className="hr-zone-bar">
      {total > 0 &&
        HR_ZONE_ORDER.map((zone) => {
          const seconds = zoneSec[zone] ?? 0;
          if (seconds <= 0) return null;
          return (
            <div
              key={zone}
              title={`${t(`tiles_hr.zone.${zone}`)}${zoneRangeText(zone, zones)}: ${formatTime(seconds)}`}
              className={hover && hover !== zone ? "is-dimmed" : ""}
              style={{ width: `${(seconds / total) * 100}%`, background: HR_ZONE_COLOR[zone] }}
            />
          );
        })}
    </div>
  );
}

export function ZoneChips({ zoneSec, zones }: { zoneSec: Record<string, number>; zones?: HrZone[] }) {
  return (
    <div className="hr-zone-chips">
      {HR_ZONE_ORDER.map((zone) => (
        <span key={zone} className="hr-zone-chip" title={zoneRangeText(zone, zones).trim() || undefined}>
          <i className="hr-zone-dot" style={{ background: HR_ZONE_COLOR[zone] }} />
          {t(`tiles_hr.zone.${zone}`)} {formatDuration(zoneSec[zone] ?? 0)}
        </span>
      ))}
    </div>
  );
}

export function ZoneTable({
  zoneSec,
  totalSec,
  zones,
  hover,
  setHover,
  formatTime = formatDuration,
}: {
  zoneSec: Record<string, number>;
  totalSec: number;
  zones?: HrZone[];
  hover: string | null;
  setHover: (zone: string | null) => void;
  formatTime?: (sec: number) => string;
}) {
  const { prefs } = useSettings();
  const hasRanges = !!zones && zones.length > 0;
  return (
    <table className="hr-zone-table">
      <thead>
        <tr>
          <th>{t("tiles_hr.zoneCol")}</th>
          {hasRanges && <th>{t("tiles_hr.rangeCol")}</th>}
          <th className="cell-numeric">{t("tiles_hr.timeCol")}</th>
          <th className="cell-numeric">{t("tiles_hr.pctCol")}</th>
        </tr>
      </thead>
      <tbody>
        {HR_ZONE_ORDER.map((zone) => {
          const seconds = zoneSec[zone] ?? 0;
          const found = zones?.find((entry) => entry.type === zone);
          return (
            <tr
              key={zone}
              className={hover === zone ? "is-highlighted" : ""}
              onMouseEnter={() => setHover(zone)}
              onMouseLeave={() => setHover(null)}
            >
              <td>
                <span className="hr-zone-chip">
                  <i className="hr-zone-dot" style={{ background: HR_ZONE_COLOR[zone] }} />
                  {t(`tiles_hr.zone.${zone}`)}
                </span>
              </td>
              {hasRanges && <td className="muted">{found ? `${found.rangeLabel} ${t("tiles_hr.bpm")}` : "—"}</td>}
              <td className="cell-numeric">{formatTime(seconds)}</td>
              <td className="cell-numeric">{totalSec > 0 ? `${formatAverage((seconds / totalSec) * 100, prefs, 2)}%` : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
