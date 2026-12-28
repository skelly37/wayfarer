import { useState } from "react";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";

interface Props {
  /** days (YYYY-MM-DD) that have trainings */
  days: Set<string>;
  today: string;
  selected: string | null;
  onPick: (day: string | null) => void;
}

const pad = (n: number) => String(n).padStart(2, "0");

export default function TrainingCalendar({ days, today, selected, onPick }: Props) {
  const { prefs } = useSettings();
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const first = new Date(Date.UTC(ym.y, ym.m, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday first
  const count = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const label = new Intl.DateTimeFormat(prefs.locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const ymStr = `${ym.y}-${pad(ym.m + 1)}`;
  const nextDisabled = ymStr >= today.slice(0, 7);
  const move = (d: number) => setYm((c) => {
    const x = new Date(Date.UTC(c.y, c.m + d, 1));
    const nextYm = `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}`;
    if (nextYm > today.slice(0, 7)) return c;
    return { y: x.getUTCFullYear(), m: x.getUTCMonth() };
  });
  const dowFmt = new Intl.DateTimeFormat(prefs.locale, { weekday: "narrow", timeZone: "UTC" });
  const dow = Array.from({ length: 7 }, (_, i) => dowFmt.format(new Date(Date.UTC(2024, 0, 1 + i))));

  return (
    <div className="tr-cal card">
      <div className="tr-cal-head">
        <button className="btn" onClick={() => move(-1)} aria-label={t("trainings.calendar.prev")}>◀</button>
        <span>{label}</span>
        <button className="btn" disabled={nextDisabled} onClick={() => move(1)} aria-label={t("trainings.calendar.next")}>▶</button>
      </div>
      <div className="tr-cal-grid">
        {dow.map((d, i) => <span key={i} className="tr-cal-dow">{d}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={"e" + i} />)}
        {Array.from({ length: count }, (_, i) => {
          const iso = `${ym.y}-${pad(ym.m + 1)}-${pad(i + 1)}`;
          const has = days.has(iso);
          return (
            <button key={iso} disabled={iso > today} className={`tr-cal-day${has ? " has" : ""}${selected === iso ? " sel" : ""}`}
              onClick={() => has && onPick(selected === iso ? null : iso)}>
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
