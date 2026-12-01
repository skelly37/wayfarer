import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { addDays, fmtDate, todayIso } from "../utils/format";
import { useHomeData } from "../hooks/useHomeData";
import { TileGrid } from "../components/grid/TileGrid";
import { LayoutActions } from "../components/grid/LayoutActions";
import { useGridLayout } from "../components/grid/useGridLayout";
import { DEFAULT_HOME_LAYOUT } from "../components/grid/layout";
import "../components/grid/grid.css";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default function HomePage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const [params, setParams] = useSearchParams();
  const raw = params.get("date");
  const valid = !!raw && ISO.test(raw) && !isNaN(new Date(raw + "T00:00:00Z").getTime());
  const date = valid && raw! <= today ? raw! : today;

  // invalid / future date in URL -> replace with today (and omit ?date= when today)
  useEffect(() => {
    if (raw && raw !== date) {
      const p = new URLSearchParams(params);
      if (date === today) p.delete("date");
      else p.set("date", date);
      setParams(p, { replace: true });
    }
  }, [raw, date, today, params, setParams]);

  const setDate = (d: string) => {
    if (!ISO.test(d) || d > today) return;
    const p = new URLSearchParams(params);
    p.delete("detail");
    if (d === today) p.delete("date");
    else p.set("date", d);
    setParams(p);
  };

  const grid = useGridLayout("dashboard_layout_home", DEFAULT_HOME_LAYOUT);
  const { data, loading, error, reload } = useHomeData(date);

  return (
    <>
      <div className="page-bar">
        <div className="date-nav">
          <button className="btn" onClick={() => setDate(addDays(date, -1))} aria-label={t("home.date_picker.prev_day_aria")}>
            ◀
          </button>
          <label title={fmtDate(date, prefs, { weekday: "long" })}>
            <span className="muted" style={{ marginRight: 6 }}>{fmtDate(date, prefs, { weekday: "long", year: undefined, month: undefined, day: undefined })}</span>
            <input
              type="date"
              value={date}
              max={today}
              aria-label={t("home.date_picker.pick_aria")}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </label>
          <button className="btn" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label={t("home.date_picker.next_day_aria")}>
            ▶
          </button>
          {date < today && (
            <button className="btn" onClick={() => setDate(today)}>
              {t("home.date_picker.today")}
            </button>
          )}
        </div>
        <span className="spacer" />
        <LayoutActions grid={grid} onRefresh={reload} refreshing={loading} />
      </div>
      {error && <p className="error page-error">{t("home.load_error")}</p>}
      <TileGrid grid={grid} data={data} />
    </>
  );
}
