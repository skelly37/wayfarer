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
const parsePositiveInt = (raw: string | null): number | null => {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

export default function TrainingsPage() {
  const { prefs } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();

  const filters: Filters = useMemo(
    () => ({
      typeId: parsePositiveInt(searchParams.get("type")),
      exerciseId: parsePositiveInt(searchParams.get("ex")),
      from: searchParams.get("from") ?? "",
      to: searchParams.get("to") ?? "",
    }),
    [searchParams],
  );
  const progressionExerciseId = parsePositiveInt(searchParams.get("progEx"));
  const rawPeriod = searchParams.get("period") as Period | null;
  const period: Period = rawPeriod && PERIODS.includes(rawPeriod) ? rawPeriod : "90d";

  const updateParams = (patch: Record<string, string | null>) => {
    const nextParams = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value == null || value === "") nextParams.delete(key);
      else nextParams.set(key, value);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const typesApi = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exercisesApi = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);
  const trainingsApi = useApi(
    () =>
      getJson<TrainingsResponse>("/api/v1/gymTrainings", {
        type: filters.typeId,
        exercise: filters.exerciseId,
        from: filters.from,
        to: filters.to,
      }),
    [filters.typeId, filters.exerciseId, filters.from, filters.to],
  );
  const allTrainingsApi = useApi(
    () => getJson<TrainingsResponse>("/api/v1/gymTrainings", { type: filters.typeId, exercise: filters.exerciseId }),
    [filters.typeId, filters.exerciseId],
  );

  const exercises = exercisesApi.data?.items ?? [];
  const calendarDays = useMemo(
    () => new Set((allTrainingsApi.data?.items ?? []).map((item) => dayOf(item.startedAt, prefs.timezone))),
    [allTrainingsApi.data, prefs.timezone],
  );

  const handleFiltersChange = (nextFilters: Filters) => {
    const patch: Record<string, string | null> = {
      type: nextFilters.typeId ? String(nextFilters.typeId) : null,
      ex: nextFilters.exerciseId ? String(nextFilters.exerciseId) : null,
      from: nextFilters.from || null,
      to: nextFilters.to || null,
    };
    if (nextFilters.exerciseId !== filters.exerciseId && nextFilters.exerciseId) {
      patch.progEx = String(nextFilters.exerciseId);
    }
    updateParams(patch);
  };

  return (
    <>
      <div className="trainings-header">
        <h1>{t("trainings.title")}</h1>
        <Link className="btn primary" to="/activities/new">+ {t("trainings.actions.add_training")}</Link>
      </div>
      <div className="trainings-grid">
        <TrainingSearch
          types={typesApi.data?.items ?? []}
          exercises={exercises}
          filters={filters}
          onChange={handleFiltersChange}
          items={trainingsApi.data?.items ?? []}
          calendarDays={calendarDays}
          loading={trainingsApi.loading}
        />
        <ProgressionPanel
          exercises={exercises}
          exerciseId={progressionExerciseId}
          onExercise={(id) => updateParams({ progEx: id ? String(id) : null })}
          period={period}
          onPeriod={(nextPeriod) => updateParams({ period: nextPeriod === "90d" ? null : nextPeriod })}
        />
      </div>
    </>
  );
}
