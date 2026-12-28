import { Link } from "react-router-dom";
import type { ExerciseName, TrainingListItem, TrainingType } from "../../api/types";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { fmtDate, todayIso } from "../../utils/format";
import { DatePicker } from "../DatePicker";
import TrainingCalendar from "./TrainingCalendar";

export interface Filters { typeId: number | null; exerciseId: number | null; from: string; to: string }

interface Props {
  types: TrainingType[];
  exercises: ExerciseName[];
  filters: Filters;
  onChange: (f: Filters) => void;
  items: TrainingListItem[];
  calendarDays: Set<string>;
  loading: boolean;
}

export default function TrainingSearch({ types, exercises, filters, onChange, items, calendarDays, loading }: Props) {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const set = (p: Partial<Filters>) => onChange({ ...filters, ...p });
  const picked = filters.from && filters.from === filters.to ? filters.from : null;

  return (
    <section className="tr-col">
      <h2>{t("trainings.search.title")}</h2>
      <div className="tr-filters">
        <label htmlFor="tr-type">{t("trainings.search.filter_type")}</label>
        <select id="tr-type" value={filters.typeId ?? ""} onChange={(e) => set({ typeId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{t("trainings.search.all_types")}</option>
          {types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <label htmlFor="tr-ex">{t("trainings.search.filter_exercise")}</label>
        <select id="tr-ex" value={filters.exerciseId ?? ""} onChange={(e) => set({ exerciseId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{t("trainings.search.any_exercise")}</option>
          {exercises.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <span>{t("trainings.search.date_from")}</span>
        <div className="tr-dates">
          <DatePicker
            mode="date"
            allowClear
            value={filters.from}
            max={filters.to || today}
            ariaLabel={t("trainings.search.date_from")}
            onConfirm={(v) => set({ from: v })}
          />
          <span>{t("trainings.search.date_to")}</span>
          <DatePicker
            mode="date"
            allowClear
            value={filters.to}
            min={filters.from || undefined}
            max={today}
            ariaLabel={t("trainings.search.date_to")}
            onConfirm={(v) => set({ to: v && v > today ? today : v })}
          />
        </div>
      </div>
      <TrainingCalendar days={calendarDays} today={today} selected={picked} onPick={(d) => set(d ? { from: d, to: d } : { from: "", to: "" })} />
      <p className="muted">{loading ? t("common.loading") : t("trainings.search.results_count", { count: items.length })}</p>
      {!loading && items.length === 0 && <p className="muted">{t("trainings.search.empty")}</p>}
      <ul className="tr-list">
        {items.map((it) => (
          <li key={it.id}>
            <Link className="tr-row" to={`/activities/${encodeURIComponent(it.activityId)}`}>
              <div className="tr-row-top"><span>🏋️ {it.typeName}</span><span>{fmtDate(it.startedAt, prefs)}</span></div>
              <div className="tr-row-sub">
                <span>
                  {t("trainings.search.exercises_count", { count: it.exerciseCount })} • {it.googleActivityId ? `⌚ ${t("trainings.search.linked_badge")}` : t("trainings.search.manual_badge")}
                </span>
                <span>→</span>
              </div>
              {it.notesSnippet && <div className="tr-snippet">{it.notesSnippet}</div>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
