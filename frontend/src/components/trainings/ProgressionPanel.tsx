import { Link } from "react-router-dom";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getJson } from "../../api/client";
import type { ExerciseName, ProgressionPoint, ProgressionResponse, SetValue } from "../../api/types";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useSettings } from "../../settings/SettingsContext";
import type { Prefs } from "../../utils/format";
import { addDays, fmtDate, fmtNumber, fmtWeightKg, todayIso } from "../../utils/format";

export type Period = "30d" | "90d" | "1y" | "all";
const PERIODS: Period[] = ["30d", "90d", "1y", "all"];
const vol = (s: SetValue, p: Prefs) => {
  const work = s.reps ?? s.seconds ?? 1;
  const w = s.weight != null ? (p.units === "imperial" ? s.weight * 2.20462 : s.weight) : null;
  return w != null ? Number((s.series * work * w).toFixed(1)) : s.series * work;
};

interface Props {
  exercises: ExerciseName[];
  exerciseId: number | null;
  onExercise: (id: number | null) => void;
  period: Period;
  onPeriod: (p: Period) => void;
}

export default function ProgressionPanel({ exercises, exerciseId, onExercise, period, onPeriod }: Props) {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const from = period === "all" ? undefined : addDays(today, period === "30d" ? -30 : period === "90d" ? -90 : -365);
  const { data, loading } = useApi(
    () => (exerciseId ? getJson<ProgressionResponse>("/api/v1/gymTrainings/progression", { exercise: exerciseId, from, to: today }) : Promise.resolve({ points: [] })),
    [exerciseId, from, today],
  );
  const points = data?.points ?? [];
  const name = exercises.find((e) => e.id === exerciseId)?.name ?? "";
  const rows = points.map((p) => ({
    ...p,
    ts: new Date(p.startedAt).getTime(),
    actualV: vol(p.actual, prefs),
    sugV: p.suggestedBefore ? vol(p.suggestedBefore, prefs) : null,
  }));
  const fmtSet = (s: SetValue) => {
    const base =
      s.reps != null && s.seconds != null
        ? `${s.series}×${s.reps} (${s.seconds}s)`
        : s.reps != null
          ? `${s.series}×${s.reps}`
          : `${s.series}×${s.seconds ?? 1}s`;
    const wt = s.weight != null ? ` · ${fmtWeightKg(s.weight, prefs)}` : "";
    return `${fmtNumber(vol(s, prefs), prefs, 1)} (${base}${wt})`;
  };

  const Tip = ({ active, payload }: { active?: boolean; payload?: { payload: (typeof rows)[number] }[] }) => {
    if (!active || !payload?.length) return null;
    const p = payload[0].payload as ProgressionPoint;
    return (
      <div className="tr-tt">
        <div>{t("trainings.progression.tt_date")}: {fmtDate(p.startedAt, prefs)} ({p.typeName})</div>
        <div>{t("trainings.progression.tt_before")}: {p.suggestedBefore ? fmtSet(p.suggestedBefore) : "—"}</div>
        <div>{t("trainings.progression.tt_actual")}: {fmtSet(p.actual)}</div>
        <div>{t("trainings.progression.tt_after")}: {fmtSet(p.suggestedAfter)}</div>
      </div>
    );
  };

  return (
    <section className="tr-col">
      <h2>{t("trainings.progression.title")}</h2>
      <div className="tr-prog-bar">
        <select value={exerciseId ?? ""} onChange={(e) => onExercise(e.target.value ? Number(e.target.value) : null)} aria-label={t("trainings.progression.select_exercise")}>
          <option value="">{t("trainings.progression.select_exercise")}</option>
          {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <span className="tr-seg" role="group" aria-label={t("trainings.progression.period")}>
          {PERIODS.map((p) => (
            <button key={p} className={p === period ? "on" : ""} onClick={() => onPeriod(p)}>{t(`trainings.progression.p${p}`)}</button>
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
          <div className="tr-chart" aria-label={t("trainings.progression.chart_title")}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="ts" type="number" scale="time" domain={["dataMin", "dataMax"]}
                  tickFormatter={(v) => fmtDate(new Date(v).toISOString(), prefs, { year: "2-digit", day: "numeric", month: "short" })} fontSize={11} />
                <YAxis fontSize={11} width={44} />
                <Tooltip content={<Tip />} />
                <Legend />
                <Line type="monotone" dataKey="actualV" name={t("trainings.progression.line_actual")} stroke="#4285f4" strokeWidth={2} />
                <Line type="monotone" dataKey="sugV" name={t("trainings.progression.line_suggested")} stroke="#fa7b17" strokeWidth={2} strokeDasharray="6 4" />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <h3>{t("trainings.progression.history_for", { name })}</h3>
          <ul className="tr-hist">
            {[...points].reverse().map((p, i) => (
              <li key={`${p.trainingId}-${i}`}>
                <span>
                  {fmtDate(p.startedAt, prefs, { year: undefined })}: {t("trainings.progression.tt_actual")} {fmtSet(p.actual)} | {t("trainings.progression.sug_short")} {p.suggestedBefore ? fmtSet(p.suggestedBefore) : "—"}
                </span>
                <Link to={`/activities/${encodeURIComponent(p.activityId)}`} aria-label={t("trainings.actions.open")}>→</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
