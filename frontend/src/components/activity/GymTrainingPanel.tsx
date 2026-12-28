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
import type { Prefs } from "../../utils/format";
import { fmtDate, fmtTime, fmtWeightKg, todayIso, zonedToUtcIso } from "../../utils/format";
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
  prefs: Prefs;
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
  const [date, setDate] = useState(fmtDateIso(training?.startedAt ?? defaultStartedAt, prefs.timezone));
  const [time, setTime] = useState(timeOf(training?.startedAt ?? defaultStartedAt, prefs.timezone));
  const [rows, setRows] = useState<RowDraft[]>([]);
  const [template, setTemplate] = useState<{ exerciseNameId: number; supersetGroup: number | null }[]>([]);
  const [byExercise, setByExercise] = useState<Record<string, { previousExerciseId: number; suggested: SetValue }>>({});
  const [presets, setPresets] = useState<TrainingPreset[]>([]);
  const [newTypeOpen, setNewTypeOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [chosenGoogleId, setChosenGoogleId] = useState<string>("");
  const [googleOpts, setGoogleOpts] = useState<{ id: string; label: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toDispW = (kg: number | null | undefined) =>
    kg == null ? null : Number((prefs.units === "imperial" ? kg * 2.20462 : kg).toFixed(2));
  const toKgW = (w: number | null | undefined) =>
    w == null ? null : Number((prefs.units === "imperial" ? w / 2.20462 : w).toFixed(2));

  useEffect(() => {
    setTypeId(training?.trainingTypeId ?? types[0]?.id ?? 0);
    setNotes(training?.notes ?? "");
    const baseIso = training?.startedAt ?? defaultStartedAt;
    setDate(fmtDateIso(baseIso, prefs.timezone));
    setTime(timeOf(baseIso, prefs.timezone));
    setRows(
      (training?.exercises ?? []).map((e) => ({
        exerciseNameId: e.exerciseNameId,
        supersetGroup: e.supersetGroup,
        previousExerciseId: e.previousExerciseId,
        suggestedBefore: e.suggestedBefore ? { ...e.suggestedBefore } : null,
        actual: { ...e.actual, weight: toDispW(e.actual.weight) },
        suggestedAfter: { ...e.suggestedAfter, weight: toDispW(e.suggestedAfter.weight) },
        notes: e.notes ?? "",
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
      setGoogleOpts([]);
      return;
    }
    let alive = true;
    Promise.all([
      getJson<DailySummary>(`/api/v1/dailySummary/${date}`),
      getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: date, to: date }),
    ])
      .then(([sum, linked]) => {
        if (!alive) return;
        const used = new Set(linked.items.map((it) => it.googleActivityId).filter((v): v is string => !!v));
        setGoogleOpts(
          (sum.exercises ?? [])
            .filter((ex: GoogleExerciseSummary) => isStrengthTraining(ex) && !ex.exerciseMetadata?.hasGps && !used.has(ex.id))
            .map((ex: GoogleExerciseSummary) => ({
              id: ex.id,
              label: `${ex.displayName || ex.exerciseType} (${fmtTime(ex.interval.startTime, prefs)})`,
            })),
        );
      })
      .catch(() => {
        if (alive) setGoogleOpts([]);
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
      .then((res) => {
        if (!alive) return;
        setTemplate(res.template ?? []);
        setByExercise(res.byExercise ?? {});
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
      .then((res) => { if (alive) setPresets(res.items ?? []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [editing]);

  const DEFAULT_SET: SetValue = { series: 3, reps: 8, seconds: null, weight: null };

  const fmtSet = (s: SetValue) => {
    const base =
      s.reps != null && s.seconds != null
        ? `${s.series}×${s.reps} (${s.seconds}s)`
        : s.reps != null
          ? `${s.series}×${s.reps}`
          : `${s.series}×${s.seconds ?? 1}s`;
    const wt = s.weight != null ? ` · ${fmtWeightKg(s.weight, prefs)}` : "";
    return `${base}${wt}`;
  };

  const exercisesForType = (currentExId: number) =>
    exercises.filter(
      (ex) => !typeId || ex.trainingTypeIds.length === 0 || ex.trainingTypeIds.includes(typeId) || ex.id === currentExId,
    );

  const rowForExercise = (exId: number, supersetGroup: number | null = null, rowNotes = ""): RowDraft => {
    const prev = exId > 0 ? byExercise[String(exId)] : undefined;
    if (prev) {
      return {
        exerciseNameId: exId,
        supersetGroup,
        previousExerciseId: prev.previousExerciseId,
        suggestedBefore: { ...prev.suggested },
        actual: { ...prev.suggested, weight: toDispW(prev.suggested.weight) },
        suggestedAfter: { ...prev.suggested, weight: toDispW(prev.suggested.weight) },
        notes: rowNotes,
      };
    }
    return {
      exerciseNameId: exId,
      supersetGroup,
      previousExerciseId: null,
      suggestedBefore: null,
      actual: { ...DEFAULT_SET },
      suggestedAfter: { ...DEFAULT_SET },
      notes: rowNotes,
    };
  };

  const applyPreset = (presetId: number) => {
    const p = presets.find((pr) => pr.id === presetId);
    if (!p) return;
    setTypeId(p.trainingTypeId);
    setRows(p.components.map((c) => rowForExercise(c.exerciseNameId, c.supersetGroup)));
  };

  const addRow = () => {
    const idx = rows.length;
    const fromTemplate = template[idx];
    if (fromTemplate) {
      setRows([...rows, rowForExercise(fromTemplate.exerciseNameId, fromTemplate.supersetGroup)]);
      return;
    }
    const available = exercisesForType(0);
    const firstEx = available[0] ?? exercises[0];
    setRows([...rows, rowForExercise(firstEx?.id ?? 0, null)]);
  };

  const onExerciseChange = (idx: number, exId: number) => {
    const next = [...rows];
    next[idx] = rowForExercise(exId, next[idx].supersetGroup, next[idx].notes);
    setRows(next);
  };

  const updateSeries = (idx: number, field: "actual" | "suggestedAfter", raw: string) => {
    const val = raw.trim() === "" ? 0 : Math.trunc(Number(raw));
    const series = isFinite(val) && val >= 0 ? val : 1;
    const next = [...rows];
    next[idx] = { ...next[idx], [field]: { ...next[idx][field], series } };
    setRows(next);
  };

  const updateOptInt = (idx: number, field: "actual" | "suggestedAfter", part: "reps" | "seconds", raw: string) => {
    const next = [...rows];
    const parsed = raw.trim() === "" ? null : Math.trunc(Number(raw));
    next[idx] = {
      ...next[idx],
      [field]: { ...next[idx][field], [part]: parsed !== null && isFinite(parsed) && parsed >= 1 ? parsed : null },
    };
    setRows(next);
  };

  const updateWeight = (idx: number, field: "actual" | "suggestedAfter", raw: string) => {
    const next = [...rows];
    const val = raw.trim() === "" ? null : Number(raw);
    next[idx] = {
      ...next[idx],
      [field]: { ...next[idx][field], [partWeight]: val !== null && isFinite(val) && val > 0 ? val : null },
    };
    setRows(next);
  };
  const partWeight = "weight" as const;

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
      setErr(t("activity.training.need_type"));
      return;
    }
    if (date > today) {
      setErr(t("activity.training.future_date"));
      return;
    }
    const activeRows = rows.filter((r) => r.exerciseNameId > 0);
    const setValid = (s: SetValue) =>
      s.series >= 1 &&
      (s.reps == null || s.reps >= 1) &&
      (s.seconds == null || s.seconds >= 1) &&
      (s.weight == null || s.weight > 0) &&
      (s.reps != null || s.seconds != null);
    if (activeRows.some((r) => !setValid(r.actual) || !setValid(r.suggestedAfter))) {
      setErr(t("activity.training.invalid_set"));
      return;
    }
    setErr(null);
    setSaving(true);
    try {
      const payload: TrainingInput = {
        trainingTypeId: typeId,
        startedAt: effectiveStartedAt,
        googleActivityId: training ? training.googleActivityId : googleActivityId || chosenGoogleId || null,
        notes: notes.trim() || null,
        exercises: activeRows.map((r, i) => ({
          seqOrder: i + 1,
          supersetGroup: r.supersetGroup,
          exerciseNameId: r.exerciseNameId,
          previousExerciseId: r.previousExerciseId,
          actual: { ...r.actual, weight: toKgW(r.actual.weight) },
          suggestedAfter: { ...r.suggestedAfter, weight: toKgW(r.suggestedAfter.weight) },
          notes: r.notes.trim() || null,
        })),
      };
      const saved = training
        ? await sendJson<Training>("PUT", `/api/v1/gymTrainings/${training.id}`, payload)
        : await sendJson<Training>("POST", "/api/v1/gymTrainings", payload);
      onSaved(saved);
    } catch {
      setErr(t("activity.training.save_error"));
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
      <section className="act-card">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <h2>{t("activity.training.title")}</h2>
          <div className="act-meta">
            <span><strong>{training.typeName}</strong></span>
            <span>{fmtDate(training.startedAt, prefs)} {fmtTime(training.startedAt, prefs)}</span>
            {training.notes && <span>“{training.notes}”</span>}
          </div>
        </div>
        {training.exercises.length ? (
          <div style={{ overflowX: "auto" }}>
            <table className="act-gym-tbl">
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
                {training.exercises.map((e) => (
                  <tr key={e.seqOrder}>
                    <td>{e.seqOrder}</td>
                    <td className="muted">{e.supersetGroup != null ? `S${e.supersetGroup}` : "—"}</td>
                    <td><strong>{e.exerciseName}</strong></td>
                    <td className="muted">{e.suggestedBefore ? fmtSet(e.suggestedBefore) : "—"}</td>
                    <td><strong>{fmtSet(e.actual)}</strong></td>
                    <td>{fmtSet(e.suggestedAfter)}</td>
                    <td className="muted">{e.notes ?? "—"}</td>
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
    <section className="act-card">
      <h2>{t("activity.training.title")}</h2>
      <div className="act-form-row">
        <label>
          {t("activity.training.type")}{" "}
          <select value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>
            <option value={0}>{t("activity.training.choose_type")}</option>
            {types.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
          </select>
        </label>
        <button className="btn" type="button" onClick={() => setNewTypeOpen((v) => !v)}>{t("activity.training.new_type")}</button>
        {presets.length > 0 && (
          <label>
            {t("activity.training.preset")}{" "}
            <select value="" onChange={(e) => { if (e.target.value) applyPreset(Number(e.target.value)); }}>
              <option value="">{t("activity.training.choose_preset")}</option>
              {presets
                .filter((p) => !typeId || p.trainingTypeId === typeId)
                .map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {newTypeOpen && (
          <>
            <input placeholder={t("activity.training.new_type_name")} value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} />
            <button className="btn primary" type="button" onClick={createType}>{t("activity.training.create")}</button>
          </>
        )}
        {!googleActivityId && (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span>{t("activity.training.date")}</span>
              <DatePicker mode="date" value={date} max={today} ariaLabel={t("activity.training.date")} onConfirm={setDate} />
            </span>
            <label>{t("activity.training.time")} <input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </>
        )}
        {allowGoogleLink && !googleActivityId && googleOpts.length > 0 && (
          <label>
            {t("activity.training.google_activity")}{" "}
            <select value={chosenGoogleId} onChange={(e) => setChosenGoogleId(e.target.value)}>
              <option value="">{t("activity.training.none")}</option>
              {googleOpts.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="act-form-row">
        <label style={{ flex: 1 }}>
          {t("activity.training.notes")}{" "}
          <input style={{ width: "100%", boxSizing: "border-box" }} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="act-gym-tbl">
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
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <input
                    type="number"
                    min={1}
                    placeholder="—"
                    style={{ width: 46 }}
                    value={r.supersetGroup ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const v = raw === "" ? null : Math.trunc(Number(raw));
                      const next = [...rows];
                      next[i] = { ...next[i], supersetGroup: v !== null && isFinite(v) && v > 0 ? v : null };
                      setRows(next);
                    }}
                  />
                </td>
                <td>
                  <select value={r.exerciseNameId} onChange={(e) => onExerciseChange(i, Number(e.target.value))}>
                    <option value={0}>{t("activity.training.choose_exercise")}</option>
                    {exercisesForType(r.exerciseNameId).map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                  </select>
                </td>
                <td className="muted">{r.suggestedBefore ? fmtSet(r.suggestedBefore) : "—"}</td>
                {(["actual", "suggestedAfter"] as const).map((field) => (
                  <td key={field}>
                    <div className="act-gym-set">
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.series_short")}
                        placeholder={t("activity.training.series_short")}
                        value={r[field].series || ""}
                        onChange={(e) => updateSeries(i, field, e.target.value)}
                      />
                      <span>×</span>
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.reps_short")}
                        placeholder={t("activity.training.reps_short")}
                        value={r[field].reps ?? ""}
                        onChange={(e) => updateOptInt(i, field, "reps", e.target.value)}
                      />
                      <input
                        type="number"
                        min={1}
                        title={t("activity.training.seconds_short")}
                        placeholder={t("activity.training.seconds_short")}
                        value={r[field].seconds ?? ""}
                        onChange={(e) => updateOptInt(i, field, "seconds", e.target.value)}
                      />
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        title={prefs.units === "imperial" ? "lb" : t("activity.training.weight_short")}
                        placeholder={prefs.units === "imperial" ? "lb" : t("activity.training.weight_short")}
                        value={r[field].weight ?? ""}
                        onChange={(e) => updateWeight(i, field, e.target.value)}
                      />
                    </div>
                  </td>
                ))}
                <td>
                  <input
                    value={r.notes}
                    onChange={(e) => {
                      const next = [...rows];
                      next[i] = { ...next[i], notes: e.target.value };
                      setRows(next);
                    }}
                  />
                </td>
                <td>
                  <button className="btn danger" type="button" onClick={() => setRows(rows.filter((_, idx) => idx !== i))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {err && <p className="error">{err}</p>}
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

function fmtDateIso(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
