import { useEffect, useState } from "react";
import { getJson, sendJson } from "../../api/client";
import type {
  DailySummary,
  ExerciseName,
  GoogleExerciseSummary,
  SetValue,
  Training,
  TrainingInput,
  TrainingListItem,
  TrainingPreset,
  TrainingSuggestionsResponse,
  TrainingType,
} from "../../api/types";
import { t } from "../../i18n";
import type { UserPreferences } from "../../utils/format";
import { formatDate, formatTime, formatWeightKg, todayIso, zonedToUtcIso } from "../../utils/format";
import { DatePicker } from "../DatePicker";
import { isStrengthTraining, timeOf } from "./helpers";

interface RowDraft {
  exerciseNameId: number;
  supersetGroup: number | null;
  previousExerciseId: number | null;
  suggestedBefore: SetValue | null;
  actual: SetValue;
  suggestedAfter: SetValue;
  notes: string;
}

interface Props {
  training: Training | null;
  editing: boolean;
  isNew?: boolean;
  allowGoogleLink?: boolean;
  googleActivityId: string | null;
  defaultStartedAt: string;
  types: TrainingType[];
  exercises: ExerciseName[];
  prefs: UserPreferences;
  onTypesChanged: () => void;
  onSaved: (saved: Training) => void;
  onCancel: () => void;
  onDeleted: () => void;
}

export function GymTrainingPanel({
  training,
  editing,
  isNew,
  allowGoogleLink,
  googleActivityId,
  defaultStartedAt,
  types,
  exercises,
  prefs,
  onTypesChanged,
  onSaved,
  onCancel,
  onDeleted,
}: Props) {
  const today = todayIso(prefs.timezone);
  const [typeId, setTypeId] = useState<number>(training?.trainingTypeId ?? 0);
  const [notes, setNotes] = useState(training?.notes ?? "");
  const [date, setDate] = useState(formatDateIso(training?.startedAt ?? defaultStartedAt, prefs.timezone));
  const [time, setTime] = useState(timeOf(training?.startedAt ?? defaultStartedAt, prefs.timezone));
  const [rows, setRows] = useState<RowDraft[]>([]);
  const [template, setTemplate] = useState<{ exerciseNameId: number; supersetGroup: number | null }[]>([]);
  const [byExercise, setByExercise] = useState<Record<string, { previousExerciseId: number; suggested: SetValue }>>({});
  const [presets, setPresets] = useState<TrainingPreset[]>([]);
  const [newTypeOpen, setNewTypeOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [chosenGoogleId, setChosenGoogleId] = useState<string>("");
  const [googleOptions, setGoogleOptions] = useState<{ id: string; label: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toDisplayWeight = (kilograms: number | null | undefined) =>
    kilograms == null ? null : Number((prefs.units === "imperial" ? kilograms * 2.20462 : kilograms).toFixed(2));
  const toKilograms = (weight: number | null | undefined) =>
    weight == null ? null : Number((prefs.units === "imperial" ? weight / 2.20462 : weight).toFixed(2));

  useEffect(() => {
    setTypeId(training?.trainingTypeId ?? types[0]?.id ?? 0);
    setNotes(training?.notes ?? "");
    const baseIso = training?.startedAt ?? defaultStartedAt;
    setDate(formatDateIso(baseIso, prefs.timezone));
    setTime(timeOf(baseIso, prefs.timezone));
    setRows(
      (training?.exercises ?? []).map((exercise) => ({
        exerciseNameId: exercise.exerciseNameId,
        supersetGroup: exercise.supersetGroup,
        previousExerciseId: exercise.previousExerciseId,
        suggestedBefore: exercise.suggestedBefore ? { ...exercise.suggestedBefore } : null,
        actual: { ...exercise.actual, weight: toDisplayWeight(exercise.actual.weight) },
        suggestedAfter: { ...exercise.suggestedAfter, weight: toDisplayWeight(exercise.suggestedAfter.weight) },
        notes: exercise.notes ?? "",
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training, defaultStartedAt, prefs.timezone, prefs.units]);

  useEffect(() => {
    if (!training && typeId === 0 && types[0]) {
      setTypeId(types[0].id);
    }
  }, [training, typeId, types]);

  useEffect(() => {
    if (!allowGoogleLink || !editing || googleActivityId || !date || date > today) {
      setGoogleOptions([]);
      return;
    }
    let alive = true;
    Promise.all([
      getJson<DailySummary>(`/api/v1/dailySummary/${date}`),
      getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: date, to: date }),
    ])
      .then(([summary, linked]) => {
        if (!alive) return;
        const usedIds = new Set(linked.items.map((item) => item.googleActivityId).filter((value): value is string => !!value));
        setGoogleOptions(
          (summary.exercises ?? [])
            .filter((exercise: GoogleExerciseSummary) => isStrengthTraining(exercise) && !exercise.exerciseMetadata?.hasGps && !usedIds.has(exercise.id))
            .map((exercise: GoogleExerciseSummary) => ({
              id: exercise.id,
              label: `${exercise.displayName || exercise.exerciseType} (${formatTime(exercise.interval.startTime, prefs)})`,
            })),
        );
      })
      .catch(() => {
        if (alive) setGoogleOptions([]);
      });
    return () => {
      alive = false;
    };
  }, [allowGoogleLink, editing, googleActivityId, date, today, prefs]);

  const effectiveStartedAt =
    googleActivityId ? defaultStartedAt : zonedToUtcIso(date, time, prefs.timezone);

  // Load previous template for selected type + latest previous suggestion per exercise across all trainings
  useEffect(() => {
    if (!editing) {
      setTemplate([]);
      setByExercise({});
      return;
    }
    let alive = true;
    getJson<TrainingSuggestionsResponse>("/api/v1/gymTrainings/suggestions", {
      type: typeId || undefined,
      before: effectiveStartedAt,
      exclude: training?.id,
    })
      .then((response) => {
        if (!alive) return;
        setTemplate(response.template ?? []);
        setByExercise(response.byExercise ?? {});
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [editing, typeId, effectiveStartedAt, training?.id]);

  useEffect(() => {
    if (!editing) return;
    let alive = true;
    getJson<{ items: TrainingPreset[] }>("/api/v1/gymDictionaries/presets")
      .then((response) => {
        if (alive) setPresets(response.items ?? []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [editing]);

  const DEFAULT_SET: SetValue = { series: 3, reps: 8, seconds: null, weight: null };

  const formatSet = (set: SetValue) => {
    const base =
      set.reps != null && set.seconds != null
        ? `${set.series}×${set.reps} (${set.seconds}s)`
        : set.reps != null
          ? `${set.series}×${set.reps}`
          : `${set.series}×${set.seconds ?? 1}s`;
    const weightText = set.weight != null ? ` · ${formatWeightKg(set.weight, prefs)}` : "";
    return `${base}${weightText}`;
  };

  const exercisesForType = (currentExerciseId: number) =>
    exercises.filter(
      (exercise) =>
        !typeId ||
        exercise.trainingTypeIds.length === 0 ||
        exercise.trainingTypeIds.includes(typeId) ||
        exercise.id === currentExerciseId,
    );

  const rowForExercise = (exerciseId: number, supersetGroup: number | null = null, rowNotes = ""): RowDraft => {
    const previous = exerciseId > 0 ? byExercise[String(exerciseId)] : undefined;
    if (previous) {
      return {
        exerciseNameId: exerciseId,
        supersetGroup,
        previousExerciseId: previous.previousExerciseId,
        suggestedBefore: { ...previous.suggested },
        actual: { ...previous.suggested, weight: toDisplayWeight(previous.suggested.weight) },
        suggestedAfter: { ...previous.suggested, weight: toDisplayWeight(previous.suggested.weight) },
        notes: rowNotes,
      };
    }
    return {
      exerciseNameId: exerciseId,
      supersetGroup,
      previousExerciseId: null,
      suggestedBefore: null,
      actual: { ...DEFAULT_SET },
      suggestedAfter: { ...DEFAULT_SET },
      notes: rowNotes,
    };
  };

  const applyPreset = (presetId: number) => {
    const preset = presets.find((item) => item.id === presetId);
    if (!preset) return;
    setTypeId(preset.trainingTypeId);
    setRows(preset.components.map((component) => rowForExercise(component.exerciseNameId, component.supersetGroup)));
  };

  const addRow = () => {
    const index = rows.length;
    const fromTemplate = template[index];
    if (fromTemplate) {
      setRows([...rows, rowForExercise(fromTemplate.exerciseNameId, fromTemplate.supersetGroup)]);
      return;
    }
    const available = exercisesForType(0);
    const firstExercise = available[0] ?? exercises[0];
    setRows([...rows, rowForExercise(firstExercise?.id ?? 0, null)]);
  };

  const onExerciseChange = (index: number, exerciseId: number) => {
    const next = [...rows];
    next[index] = rowForExercise(exerciseId, next[index].supersetGroup, next[index].notes);
    setRows(next);
  };

  const updateSeries = (index: number, field: "actual" | "suggestedAfter", raw: string) => {
    const value = raw.trim() === "" ? 0 : Math.trunc(Number(raw));
    const series = isFinite(value) && value >= 0 ? value : 1;
    const next = [...rows];
    next[index] = { ...next[index], [field]: { ...next[index][field], series } };
    setRows(next);
  };

  const updateOptionalInt = (index: number, field: "actual" | "suggestedAfter", part: "reps" | "seconds", raw: string) => {
    const next = [...rows];
    const parsed = raw.trim() === "" ? null : Math.trunc(Number(raw));
    next[index] = {
      ...next[index],
      [field]: { ...next[index][field], [part]: parsed !== null && isFinite(parsed) && parsed >= 1 ? parsed : null },
    };
    setRows(next);
  };

  const updateWeight = (index: number, field: "actual" | "suggestedAfter", raw: string) => {
    const next = [...rows];
    const value = raw.trim() === "" ? null : Number(raw);
    next[index] = {
      ...next[index],
      [field]: { ...next[index][field], weight: value !== null && isFinite(value) && value > 0 ? value : null },
    };
    setRows(next);
  };

  const createType = async () => {
    if (!newTypeName.trim()) return;
    const created = await sendJson<TrainingType>("POST", "/api/v1/gymDictionaries/types", { name: newTypeName.trim() });
    setNewTypeName("");
    setNewTypeOpen(false);
    setTypeId(created.id);
    onTypesChanged();
  };

  const submit = async () => {
    if (!typeId) {
      setError(t("activity.training.need_type"));
      return;
    }
    if (date > today) {
      setError(t("activity.training.future_date"));
      return;
    }
    const activeRows = rows.filter((row) => row.exerciseNameId > 0);
    const isSetValid = (set: SetValue) =>
      set.series >= 1 &&
      (set.reps == null || set.reps >= 1) &&
      (set.seconds == null || set.seconds >= 1) &&
      (set.weight == null || set.weight > 0) &&
      (set.reps != null || set.seconds != null);
    if (activeRows.some((row) => !isSetValid(row.actual) || !isSetValid(row.suggestedAfter))) {
      setError(t("activity.training.invalid_set"));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const payload: TrainingInput = {
        trainingTypeId: typeId,
        startedAt: effectiveStartedAt,
        googleActivityId: training ? training.googleActivityId : googleActivityId || chosenGoogleId || null,
        notes: notes.trim() || null,
        exercises: activeRows.map((row, index) => ({
          sequenceOrder: index + 1,
          supersetGroup: row.supersetGroup,
          exerciseNameId: row.exerciseNameId,
          previousExerciseId: row.previousExerciseId,
          actual: { ...row.actual, weight: toKilograms(row.actual.weight) },
          suggestedAfter: { ...row.suggestedAfter, weight: toKilograms(row.suggestedAfter.weight) },
          notes: row.notes.trim() || null,
        })),
      };
      const saved = training
        ? await sendJson<Training>("PUT", `/api/v1/gymTrainings/${training.id}`, payload)
        : await sendJson<Training>("POST", "/api/v1/gymTrainings", payload);
      onSaved(saved);
    } catch {
      setError(t("activity.training.save_error"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!training || !window.confirm(t("activity.training.confirm_delete"))) return;
    await sendJson("DELETE", `/api/v1/gymTrainings/${training.id}`);
    onDeleted();
  };

  if (!editing && training) {
    return (
      <section className="activity-card">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <h2>{t("activity.training.title")}</h2>
          <div className="activity-meta">
            <span><strong>{training.typeName}</strong></span>
            <span>{formatDate(training.startedAt, prefs)} {formatTime(training.startedAt, prefs)}</span>
            {training.notes && <span>“{training.notes}”</span>}
          </div>
        </div>
        {training.exercises.length ? (
          <div style={{ overflowX: "auto" }}>
            <table className="activity-gym-table">
              <thead>
                <tr>
                  <th>{t("activity.training.col_order")}</th>
                  <th>{t("activity.training.col_superset")}</th>
                  <th>{t("activity.training.col_exercise")}</th>
                  <th>{t("activity.training.col_suggested_before")}</th>
                  <th>{t("activity.training.col_actual")}</th>
                  <th>{t("activity.training.col_suggested_after")}</th>
                  <th>{t("activity.training.col_notes")}</th>
                </tr>
              </thead>
              <tbody>
                {training.exercises.map((exercise) => (
                  <tr key={exercise.sequenceOrder}>
                    <td>{exercise.sequenceOrder}</td>
                    <td className="muted">{exercise.supersetGroup != null ? `S${exercise.supersetGroup}` : "—"}</td>
                    <td><strong>{exercise.exerciseName}</strong></td>
                    <td className="muted">{exercise.suggestedBefore ? formatSet(exercise.suggestedBefore) : "—"}</td>
                    <td><strong>{formatSet(exercise.actual)}</strong></td>
                    <td>{formatSet(exercise.suggestedAfter)}</td>
                    <td className="muted">{exercise.notes ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{t("activity.training.empty")}</p>
        )}
      </section>
    );
  }

  return (
    <section className="activity-card">
      <h2>{t("activity.training.title")}</h2>
      <div className="activity-form-row">
        <label>
          {t("activity.training.type")}{" "}
          <select value={typeId} onChange={(event) => setTypeId(Number(event.target.value))}>
            <option value={0}>{t("activity.training.choose_type")}</option>
            {types.map((trainingType) => (
              <option key={trainingType.id} value={trainingType.id}>{trainingType.name}</option>
            ))}
          </select>
        </label>
        <button className="btn" type="button" onClick={() => setNewTypeOpen((open) => !open)}>{t("activity.training.new_type")}</button>
        {presets.length > 0 && (
          <label>
            {t("activity.training.preset")}{" "}
            <select value="" onChange={(event) => { if (event.target.value) applyPreset(Number(event.target.value)); }}>
              <option value="">{t("activity.training.choose_preset")}</option>
              {presets
                .filter((preset) => !typeId || preset.trainingTypeId === typeId)
                .map((preset) => (
                  <option key={preset.id} value={preset.id}>{preset.name}</option>
                ))}
            </select>
          </label>
        )}
        {newTypeOpen && (
          <>
            <input placeholder={t("activity.training.new_type_name")} value={newTypeName} onChange={(event) => setNewTypeName(event.target.value)} />
            <button className="btn primary" type="button" onClick={createType}>{t("activity.training.create")}</button>
          </>
        )}
        {!googleActivityId && (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span>{t("activity.training.date")}</span>
              <DatePicker mode="date" value={date} max={today} ariaLabel={t("activity.training.date")} onConfirm={setDate} />
            </span>
            <label>{t("activity.training.time")} <input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
          </>
        )}
        {allowGoogleLink && !googleActivityId && googleOptions.length > 0 && (
          <label>
            {t("activity.training.google_activity")}{" "}
            <select value={chosenGoogleId} onChange={(event) => setChosenGoogleId(event.target.value)}>
              <option value="">{t("activity.training.none")}</option>
              {googleOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="activity-form-row">
        <label style={{ flex: 1 }}>
          {t("activity.training.notes")}{" "}
          <input style={{ width: "100%", boxSizing: "border-box" }} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="activity-gym-table">
          <thead>
            <tr>
              <th>{t("activity.training.col_order")}</th>
              <th>{t("activity.training.col_superset")}</th>
              <th>{t("activity.training.col_exercise")}</th>
              <th>{t("activity.training.col_suggested_before")}</th>
              <th>{t("activity.training.col_actual")}</th>
              <th>{t("activity.training.col_suggested_after")}</th>
              <th>{t("activity.training.col_notes")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{index + 1}</td>
                <td>
                  <input
                    type="number"
                    min={1}
                    placeholder="—"
                    style={{ width: 46 }}
                    value={row.supersetGroup ?? ""}
                    onChange={(event) => {
                      const raw = event.target.value.trim();
                      const value = raw === "" ? null : Math.trunc(Number(raw));
                      const next = [...rows];
                      next[index] = { ...next[index], supersetGroup: value !== null && isFinite(value) && value > 0 ? value : null };
                      setRows(next);
                    }}
                  />
                </td>
                <td>
                  <select value={row.exerciseNameId} onChange={(event) => onExerciseChange(index, Number(event.target.value))}>
                    <option value={0}>{t("activity.training.choose_exercise")}</option>
                    {exercisesForType(row.exerciseNameId).map((exercise) => (
                      <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
                    ))}
                  </select>
                </td>
                <td className="muted">{row.suggestedBefore ? formatSet(row.suggestedBefore) : "—"}</td>
                {(["actual", "suggestedAfter"] as const).map((field) => (
                  <td key={field}>
                    <div className="activity-gym-set-inputs">
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.series_short")}
                        placeholder={t("activity.training.series_short")}
                        value={row[field].series || ""}
                        onChange={(event) => updateSeries(index, field, event.target.value)}
                      />
                      <span>×</span>
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.reps_short")}
                        placeholder={t("activity.training.reps_short")}
                        value={row[field].reps ?? ""}
                        onChange={(event) => updateOptionalInt(index, field, "reps", event.target.value)}
                      />
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.seconds_short")}
                        placeholder={t("activity.training.seconds_short")}
                        value={row[field].seconds ?? ""}
                        onChange={(event) => updateOptionalInt(index, field, "seconds", event.target.value)}
                      />
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        title={prefs.units === "imperial" ? "lb" : t("activity.training.weight_short")}
                        placeholder={prefs.units === "imperial" ? "lb" : t("activity.training.weight_short")}
                        value={row[field].weight ?? ""}
                        onChange={(event) => updateWeight(index, field, event.target.value)}
                      />
                    </div>
                  </td>
                ))}
                <td>
                  <input
                    value={row.notes}
                    onChange={(event) => {
                      const next = [...rows];
                      next[index] = { ...next[index], notes: event.target.value };
                      setRows(next);
                    }}
                  />
                </td>
                <td>
                  <button className="btn danger" type="button" onClick={() => setRows(rows.filter((_, rowIndex) => rowIndex !== index))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {error && <p className="error">{error}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <button className="btn" type="button" onClick={addRow}>+ {t("activity.training.add_row")}</button>
        <div style={{ display: "flex", gap: 8 }}>
          {training && <button className="btn danger" type="button" onClick={remove}>{t("activity.training.delete")}</button>}
          <button className="btn" type="button" onClick={onCancel}>{t("activity.training.cancel")}</button>
          <button className="btn primary" type="button" disabled={saving} onClick={submit}>
            {saving ? t("activity.training.saving") : t("activity.training.save")}
          </button>
        </div>
      </div>
    </section>
  );
}

function formatDateIso(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
