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

const padTwoDigits = (value: number) => String(value).padStart(2, "0");

export default function TrainingCalendar({ days, today, selected, onPick }: Props) {
  const { prefs } = useSettings();
  const [displayedMonth, setDisplayedMonth] = useState(() => ({
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)) - 1,
  }));
  const firstDay = new Date(Date.UTC(displayedMonth.year, displayedMonth.month, 1));
  const offset = (firstDay.getUTCDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(Date.UTC(displayedMonth.year, displayedMonth.month + 1, 0)).getUTCDate();
  const label = new Intl.DateTimeFormat(prefs.locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(firstDay);
  const monthKey = `${displayedMonth.year}-${padTwoDigits(displayedMonth.month + 1)}`;
  const nextDisabled = monthKey >= today.slice(0, 7);
  const shiftMonth = (delta: number) =>
    setDisplayedMonth((current) => {
      const nextDate = new Date(Date.UTC(current.year, current.month + delta, 1));
      const nextMonthKey = `${nextDate.getUTCFullYear()}-${padTwoDigits(nextDate.getUTCMonth() + 1)}`;
      if (nextMonthKey > today.slice(0, 7)) return current;
      return { year: nextDate.getUTCFullYear(), month: nextDate.getUTCMonth() };
    });
  const weekdayFormatter = new Intl.DateTimeFormat(prefs.locale, { weekday: "narrow", timeZone: "UTC" });
  const weekdayLabels = Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(Date.UTC(2024, 0, 1 + index))));

  return (
    <div className="trainings-calendar card">
      <div className="trainings-calendar-header">
        <button className="btn" onClick={() => shiftMonth(-1)} aria-label={t("trainings.calendar.prev")}>◀</button>
        <span>{label}</span>
        <button className="btn" disabled={nextDisabled} onClick={() => shiftMonth(1)} aria-label={t("trainings.calendar.next")}>▶</button>
      </div>
      <div className="trainings-calendar-grid">
        {weekdayLabels.map((weekday, index) => <span key={index} className="trainings-calendar-weekday">{weekday}</span>)}
        {Array.from({ length: offset }, (_, index) => <span key={"e" + index} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const iso = `${displayedMonth.year}-${padTwoDigits(displayedMonth.month + 1)}-${padTwoDigits(index + 1)}`;
          const hasTraining = days.has(iso);
          return (
            <button
              key={iso}
              disabled={iso > today}
              className={`trainings-calendar-day${hasTraining ? " has-training" : ""}${selected === iso ? " is-selected" : ""}`}
              onClick={() => hasTraining && onPick(selected === iso ? null : iso)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
