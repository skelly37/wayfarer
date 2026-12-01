import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getJson } from "../api/client";
import type { ExerciseName, TrainingType, TrainingsResponse } from "../api/types";
import ProgressionPanel from "../components/trainings/ProgressionPanel";
import type { Period } from "../components/trainings/ProgressionPanel";
import TrainingSearch from "../components/trainings/TrainingSearch";
import type { Filters } from "../components/trainings/TrainingSearch";
import "../components/trainings/trainings.css";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { dayOf } from "../utils/format";

const PERIODS: Period[] = ["30d", "90d", "1y", "all"];
const optNum = (s: string | null): number | null => {
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export default function TrainingsPage() {
  const { prefs } = useSettings();
  const [params, setParams] = useSearchParams();

  const filters: Filters = useMemo(
    () => ({
      typeId: optNum(params.get("type")),
      exerciseId: optNum(params.get("ex")),
      from: params.get("from") ?? "",
      to: params.get("to") ?? "",
    }),
    [params],
  );
  const progEx = optNum(params.get("progEx"));
  const pRaw = params.get("period") as Period | null;
  const period: Period = pRaw && PERIODS.includes(pRaw) ? pRaw : "90d";

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const types = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exs = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);
  const list = useApi(
    () => getJson<TrainingsResponse>("/api/v1/gymTrainings", { type: filters.typeId, exercise: filters.exerciseId, from: filters.from, to: filters.to }),
    [filters.typeId, filters.exerciseId, filters.from, filters.to],
  );
  const all = useApi(() => getJson<TrainingsResponse>("/api/v1/gymTrainings", { type: filters.typeId, exercise: filters.exerciseId }), [filters.typeId, filters.exerciseId]);

  const exercises = exs.data?.items ?? [];
  const calendarDays = useMemo(() => new Set((all.data?.items ?? []).map((i) => dayOf(i.startedAt, prefs.timezone))), [all.data, prefs.timezone]);

  const onChange = (f: Filters) => {
    const patch: Record<string, string | null> = {
      type: f.typeId ? String(f.typeId) : null,
      ex: f.exerciseId ? String(f.exerciseId) : null,
      from: f.from || null,
      to: f.to || null,
    };
    if (f.exerciseId !== filters.exerciseId && f.exerciseId) {
      patch.progEx = String(f.exerciseId);
    }
    updateParams(patch);
  };

  return (
    <>
      <div className="tr-head">
        <h1>{t("trainings.title")}</h1>
        <Link className="btn primary" to="/activities/new">+ {t("trainings.actions.add_training")}</Link>
      </div>
      <div className="tr-grid">
        <TrainingSearch types={types.data?.items ?? []} exercises={exercises} filters={filters} onChange={onChange}
          items={list.data?.items ?? []} calendarDays={calendarDays} loading={list.loading} />
        <ProgressionPanel
          exercises={exercises}
          exerciseId={progEx}
          onExercise={(id) => updateParams({ progEx: id ? String(id) : null })}
          period={period}
          onPeriod={(p) => updateParams({ period: p === "90d" ? null : p })}
        />
      </div>
    </>
  );
}
