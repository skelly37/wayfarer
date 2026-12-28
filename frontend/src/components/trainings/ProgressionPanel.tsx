import { Link } from "react-router-dom";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getJson } from "../../api/client";
import type { ExerciseName, ProgressionPoint, ProgressionResponse, SetValue } from "../../api/types";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import type { UserPreferences } from "../../utils/format";
import { addDays, formatDate, formatNumber, formatWeightKg, todayIso } from "../../utils/format";

export type Period = "30d" | "90d" | "1y" | "all";
const PERIODS: Period[] = ["30d", "90d", "1y", "all"];
const calculateVolume = (set: SetValue, preferences: UserPreferences) => {
  const work = set.reps ?? set.seconds ?? 1;
  const weight = set.weight != null ? (preferences.units === "imperial" ? set.weight * 2.20462 : set.weight) : null;
  return weight != null ? Number((set.series * work * weight).toFixed(1)) : set.series * work;
};

interface Props {
  exercises: ExerciseName[];
  exerciseId: number | null;
  onExercise: (id: number | null) => void;
  period: Period;
  onPeriod: (period: Period) => void;
}

export default function ProgressionPanel({ exercises, exerciseId, onExercise, period, onPeriod }: Props) {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const from = period === "all" ? undefined : addDays(today, period === "30d" ? -30 : period === "90d" ? -90 : -365);
  const { data, loading } = useApi(
    () =>
      exerciseId
        ? getJson<ProgressionResponse>("/api/v1/gymTrainings/progression", { exercise: exerciseId, from, to: today })
        : Promise.resolve({ points: [] }),
    [exerciseId, from, today],
  );
  const points = data?.points ?? [];
  const name = exercises.find((exercise) => exercise.id === exerciseId)?.name ?? "";
  const rows = points.map((point) => ({
    ...point,
    ts: new Date(point.startedAt).getTime(),
    actualVolume: calculateVolume(point.actual, prefs),
    suggestedVolume: point.suggestedBefore ? calculateVolume(point.suggestedBefore, prefs) : null,
  }));
  const formatSet = (set: SetValue) => {
    const base =
      set.reps != null && set.seconds != null
        ? `${set.series}×${set.reps} (${set.seconds}s)`
        : set.reps != null
          ? `${set.series}×${set.reps}`
          : `${set.series}×${set.seconds ?? 1}s`;
    const weightText = set.weight != null ? ` · ${formatWeightKg(set.weight, prefs)}` : "";
    return `${formatNumber(calculateVolume(set, prefs), prefs, 1)} (${base}${weightText})`;
  };

  const ChartTooltip = ({ active, payload }: { active?: boolean; payload?: { payload: (typeof rows)[number] }[] }) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as ProgressionPoint;
    return (
      <div className="trainings-tooltip">
        <div>{t("trainings.progression.tt_date")}: {formatDate(point.startedAt, prefs)} ({point.typeName})</div>
        <div>{t("trainings.progression.tt_before")}: {point.suggestedBefore ? formatSet(point.suggestedBefore) : "—"}</div>
        <div>{t("trainings.progression.tt_actual")}: {formatSet(point.actual)}</div>
        <div>{t("trainings.progression.tt_after")}: {formatSet(point.suggestedAfter)}</div>
      </div>
    );
  };

  return (
    <section className="trainings-column">
      <h2>{t("trainings.progression.title")}</h2>
      <div className="trainings-progression-bar">
        <select value={exerciseId ?? ""} onChange={(event) => onExercise(event.target.value ? Number(event.target.value) : null)} aria-label={t("trainings.progression.select_exercise")}>
          <option value="">{t("trainings.progression.select_exercise")}</option>
          {exercises.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}
        </select>
        <span className="trainings-segmented" role="group" aria-label={t("trainings.progression.period")}>
          {PERIODS.map((periodOption) => (
            <button key={periodOption} className={periodOption === period ? "is-active" : ""} onClick={() => onPeriod(periodOption)}>
              {t(`trainings.progression.p${periodOption}`)}
            </button>
          ))}
        </span>
      </div>
      {!exerciseId ? (
        <p className="muted">{t("trainings.progression.no_exercise")}</p>
      ) : loading ? (
        <p className="muted">{t("common.loading")}</p>
      ) : points.length === 0 ? (
        <p className="muted">{t("trainings.progression.empty")}</p>
      ) : (
        <>
          <div className="trainings-chart" aria-label={t("trainings.progression.chart_title")}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(value) => formatDate(new Date(value).toISOString(), prefs, { year: "2-digit", day: "numeric", month: "short" })}
                  fontSize={11}
                />
                <YAxis fontSize={11} width={44} />
                <Tooltip content={<ChartTooltip />} />
                <Legend />
                <Line type="monotone" dataKey="actualVolume" name={t("trainings.progression.line_actual")} stroke="#4285f4" strokeWidth={2} />
                <Line type="monotone" dataKey="suggestedVolume" name={t("trainings.progression.line_suggested")} stroke="#fa7b17" strokeWidth={2} strokeDasharray="6 4" />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <h3>{t("trainings.progression.history_for", { name })}</h3>
          <ul className="trainings-history-list">
            {[...points].reverse().map((point, index) => (
              <li key={`${point.trainingId}-${index}`}>
                <span>
                  {formatDate(point.startedAt, prefs, { year: undefined })}: {t("trainings.progression.tt_actual")} {formatSet(point.actual)} | {t("trainings.progression.sug_short")} {point.suggestedBefore ? formatSet(point.suggestedBefore) : "—"}
                </span>
                <Link to={`/activities/${encodeURIComponent(point.activityId)}`} aria-label={t("trainings.actions.open")}>→</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
