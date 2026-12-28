import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { fmtAvg, fmtDuration } from "../../utils/format";
import { HR_ZONE_COLOR, HR_ZONE_ORDER } from "../../utils/heartRate";
import type { HrZone, HrZoneType } from "../../utils/heartRate";
import "./HeartRateZones.css";

const zoneRangeText = (z: HrZoneType, zones?: HrZone[]): string => {
  const found = zones?.find((x) => x.type === z);
  return found ? ` (${found.rangeLabel} ${t("tiles_hr.bpm")})` : "";
};

export function ZoneBar({
  zoneSec,
  zones,
  hover,
  formatTime = fmtDuration,
}: {
  zoneSec: Record<string, number>;
  zones?: HrZone[];
  hover?: string | null;
  formatTime?: (sec: number) => string;
}) {
  const total = HR_ZONE_ORDER.reduce((a, z) => a + (zoneSec[z] ?? 0), 0);
  return (
    <div className="hr-zonebar">
      {total > 0 &&
        HR_ZONE_ORDER.map((z) => {
          const sec = zoneSec[z] ?? 0;
          if (sec <= 0) return null;
          return (
            <div
              key={z}
              title={`${t(`tiles_hr.zone.${z}`)}${zoneRangeText(z, zones)}: ${formatTime(sec)}`}
              className={hover && hover !== z ? "dim" : ""}
              style={{ width: `${(sec / total) * 100}%`, background: HR_ZONE_COLOR[z] }}
            />
          );
        })}
    </div>
  );
}

export function ZoneChips({ zoneSec, zones }: { zoneSec: Record<string, number>; zones?: HrZone[] }) {
  return (
    <div className="hr-chips">
      {HR_ZONE_ORDER.map((z) => (
        <span key={z} className="hr-chip" title={zoneRangeText(z, zones).trim() || undefined}>
          <i className="hr-dot" style={{ background: HR_ZONE_COLOR[z] }} />
          {t(`tiles_hr.zone.${z}`)} {fmtDuration(zoneSec[z] ?? 0)}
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
  formatTime = fmtDuration,
}: {
  zoneSec: Record<string, number>;
  totalSec: number;
  zones?: HrZone[];
  hover: string | null;
  setHover: (z: string | null) => void;
  formatTime?: (sec: number) => string;
}) {
  const { prefs } = useSettings();
  const hasRanges = !!zones && zones.length > 0;
  return (
    <table className="hr-table">
      <thead>
        <tr>
          <th>{t("tiles_hr.zoneCol")}</th>
          {hasRanges && <th>{t("tiles_hr.rangeCol")}</th>}
          <th className="num">{t("tiles_hr.timeCol")}</th>
          <th className="num">{t("tiles_hr.pctCol")}</th>
        </tr>
      </thead>
      <tbody>
        {HR_ZONE_ORDER.map((z) => {
          const s = zoneSec[z] ?? 0;
          const found = zones?.find((x) => x.type === z);
          return (
            <tr
              key={z}
              className={hover === z ? "hl" : ""}
              onMouseEnter={() => setHover(z)}
              onMouseLeave={() => setHover(null)}
            >
              <td>
                <span className="hr-chip">
                  <i className="hr-dot" style={{ background: HR_ZONE_COLOR[z] }} />
                  {t(`tiles_hr.zone.${z}`)}
                </span>
              </td>
              {hasRanges && <td className="muted">{found ? `${found.rangeLabel} ${t("tiles_hr.bpm")}` : "—"}</td>}
              <td className="num">{formatTime(s)}</td>
              <td className="num">{totalSec > 0 ? `${fmtAvg((s / totalSec) * 100, prefs, 2)}%` : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
