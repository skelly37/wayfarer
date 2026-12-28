import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { addDays, formatDate, todayIso } from "../utils/format";
import { useHomeData } from "../hooks/useHomeData";
import { TileGrid } from "../components/grid/TileGrid";
import { LayoutActions } from "../components/grid/LayoutActions";
import { useGridLayout } from "../components/grid/useGridLayout";
import { DEFAULT_HOME_LAYOUT } from "../components/grid/layout";
import { DatePicker } from "../components/DatePicker";
import "../components/grid/grid.css";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default function HomePage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawDate = searchParams.get("date");
  const isValid = !!rawDate && ISO.test(rawDate) && !isNaN(new Date(rawDate + "T00:00:00Z").getTime());
  const date = isValid && rawDate! <= today ? rawDate! : today;

  // invalid / future date in URL -> replace with today (and omit ?date= when today)
  useEffect(() => {
    if (rawDate && rawDate !== date) {
      const nextParams = new URLSearchParams(searchParams);
      if (date === today) nextParams.delete("date");
      else nextParams.set("date", date);
      setSearchParams(nextParams, { replace: true });
    }
  }, [rawDate, date, today, searchParams, setSearchParams]);

  const setDate = (nextDate: string) => {
    if (!ISO.test(nextDate) || nextDate > today) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("detail");
    if (nextDate === today) nextParams.delete("date");
    else nextParams.set("date", nextDate);
    setSearchParams(nextParams);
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
          <span className="muted" style={{ marginRight: 2 }}>
            {formatDate(date, prefs, { weekday: "long", year: undefined, month: undefined, day: undefined })}
          </span>
          <DatePicker
            mode="date"
            value={date}
            max={today}
            ariaLabel={t("home.date_picker.pick_aria")}
            onConfirm={setDate}
          />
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
