import { Link } from "react-router-dom";
import type { ExerciseName, TrainingListItem, TrainingType } from "../../api/types";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import { formatDate, todayIso } from "../../utils/format";
import { DatePicker } from "../DatePicker";
import TrainingCalendar from "./TrainingCalendar";

export interface Filters {
  typeId: number | null;
  exerciseId: number | null;
  from: string;
  to: string;
}

interface Props {
  types: TrainingType[];
  exercises: ExerciseName[];
  filters: Filters;
  onChange: (filters: Filters) => void;
  items: TrainingListItem[];
  calendarDays: Set<string>;
  loading: boolean;
}

export default function TrainingSearch({ types, exercises, filters, onChange, items, calendarDays, loading }: Props) {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const updateFilters = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const picked = filters.from && filters.from === filters.to ? filters.from : null;

  return (
    <section className="trainings-column">
      <h2>{t("trainings.search.title")}</h2>
      <div className="trainings-filters">
        <label htmlFor="tr-type">{t("trainings.search.filter_type")}</label>
        <select id="tr-type" value={filters.typeId ?? ""} onChange={(event) => updateFilters({ typeId: event.target.value ? Number(event.target.value) : null })}>
          <option value="">{t("trainings.search.all_types")}</option>
          {types.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <label htmlFor="tr-ex">{t("trainings.search.filter_exercise")}</label>
        <select id="tr-ex" value={filters.exerciseId ?? ""} onChange={(event) => updateFilters({ exerciseId: event.target.value ? Number(event.target.value) : null })}>
          <option value="">{t("trainings.search.any_exercise")}</option>
          {exercises.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <span>{t("trainings.search.date_from")}</span>
        <div className="trainings-date-range">
          <DatePicker
            mode="date"
            allowClear
            value={filters.from}
            max={filters.to || today}
            ariaLabel={t("trainings.search.date_from")}
            onConfirm={(value) => updateFilters({ from: value })}
          />
          <span>{t("trainings.search.date_to")}</span>
          <DatePicker
            mode="date"
            allowClear
            value={filters.to}
            min={filters.from || undefined}
            max={today}
            ariaLabel={t("trainings.search.date_to")}
            onConfirm={(value) => updateFilters({ to: value && value > today ? today : value })}
          />
        </div>
      </div>
      <TrainingCalendar
        days={calendarDays}
        today={today}
        selected={picked}
        onPick={(day) => updateFilters(day ? { from: day, to: day } : { from: "", to: "" })}
      />
      <p className="muted">{loading ? t("common.loading") : t("trainings.search.results_count", { count: items.length })}</p>
      {!loading && items.length === 0 && <p className="muted">{t("trainings.search.empty")}</p>}
      <ul className="trainings-list">
        {items.map((training) => (
          <li key={training.id}>
            <Link className="trainings-list-item" to={`/activities/${encodeURIComponent(training.activityId)}`}>
              <div className="trainings-list-item-header"><span>🏋️ {training.typeName}</span><span>{formatDate(training.startedAt, prefs)}</span></div>
              <div className="trainings-list-item-meta">
                <span>
                  {t("trainings.search.exercises_count", { count: training.exerciseCount })} • {training.googleActivityId ? `⌚ ${t("trainings.search.linked_badge")}` : t("trainings.search.manual_badge")}
                </span>
                <span>→</span>
              </div>
              {training.notesSnippet && <div className="trainings-list-item-notes">{training.notesSnippet}</div>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
