import { useState } from "react";
import { ApiError, sendJson } from "../../api/client";
import type { ExerciseName, TrainingPreset, TrainingType } from "../../api/types";
import { t } from "../../i18n";
import { Modal } from "../Modal";

interface TypesProps {
  items: TrainingType[];
  onChanged: () => void;
  onClose: () => void;
}

export function TypesDictModal({ items, onChanged, onClose }: TypesProps) {
  const [q, setQ] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const filtered = items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));

  const add = async () => {
    if (!newName.trim()) return;
    setErr(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/types", { name: newName.trim() });
      setNewName("");
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim()) return;
    setErr(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/types/${editing.id}`, { name: editing.name.trim() });
      setEditing(null);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const del = async (id: number) => {
    setErr(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/types/${id}`);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 409 ? t("settings.gym.in_use_error") : t("common.error"));
    }
  };

  return (
    <Modal title={t("settings.gym.training_types")} onClose={onClose}>
      <div className="set-dict-add">
        <input placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="set-dict-row">
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
            </>
          ) : (
            <>
              <span style={{ flex: 1 }}>{item.name}</span>
              <button className="btn" onClick={() => setEditing({ id: item.id, name: item.name })}>{t("settings.gym.rename")}</button>
              <button className="btn danger" onClick={() => del(item.id)}>{t("common.delete")}</button>
            </>
          )}
        </div>
      ))}
    </Modal>
  );
}

interface ExercisesProps {
  items: ExerciseName[];
  trainingTypes: TrainingType[];
  onChanged: () => void;
  onClose: () => void;
}

export function ExercisesDictModal({ items, trainingTypes, onChanged, onClose }: ExercisesProps) {
  const [q, setQ] = useState("");
  const [newName, setNewName] = useState("");
  const [newTypeIds, setNewTypeIds] = useState<number[]>([]);
  const [editing, setEditing] = useState<{ id: number; name: string; typeIds: number[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const filtered = items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const typeNameById = new Map(trainingTypes.map((tp) => [tp.id, tp.name]));

  const toggleId = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const add = async () => {
    if (!newName.trim()) return;
    setErr(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/exercises", {
        name: newName.trim(),
        trainingTypeIds: newTypeIds,
      });
      setNewName("");
      setNewTypeIds([]);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim()) return;
    setErr(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/exercises/${editing.id}`, {
        name: editing.name.trim(),
        trainingTypeIds: editing.typeIds,
      });
      setEditing(null);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const del = async (id: number) => {
    setErr(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/exercises/${id}`);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 409 ? t("settings.gym.in_use_error") : t("common.error"));
    }
  };

  return (
    <Modal title={t("settings.gym.exercises")} onClose={onClose}>
      <div className="set-dict-add">
        <input placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
      </div>
      {trainingTypes.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10, fontSize: 13 }}>
          <span className="muted">{t("settings.gym.assigned_types")}:</span>
          {trainingTypes.map((tp) => (
            <label key={tp.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={newTypeIds.includes(tp.id)}
                onChange={() => setNewTypeIds((cur) => toggleId(cur, tp.id))}
              />
              {tp.name}
            </label>
          ))}
        </div>
      )}
      {err && <p className="error">{err}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="set-dict-row" style={{ flexWrap: "wrap" }}>
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
              {trainingTypes.length > 0 && (
                <div style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6, fontSize: 13 }}>
                  {trainingTypes.map((tp) => (
                    <label key={tp.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={editing.typeIds.includes(tp.id)}
                        onChange={() => setEditing({ ...editing, typeIds: toggleId(editing.typeIds, tp.id) })}
                      />
                      {tp.name}
                    </label>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <span style={{ flex: 1 }}>
                <strong>{item.name}</strong>
                {item.trainingTypeIds.length > 0 && (
                  <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                    ({item.trainingTypeIds.map((id) => typeNameById.get(id) ?? id).join(", ")})
                  </span>
                )}
              </span>
              <button
                className="btn"
                onClick={() => setEditing({ id: item.id, name: item.name, typeIds: [...item.trainingTypeIds] })}
              >
                {t("settings.gym.edit")}
              </button>
              <button className="btn danger" onClick={() => del(item.id)}>{t("common.delete")}</button>
            </>
          )}
        </div>
      ))}
    </Modal>
  );
}

interface PresetsProps {
  items: TrainingPreset[];
  trainingTypes: TrainingType[];
  exercises: ExerciseName[];
  onChanged: () => void;
  onClose: () => void;
}

interface PresetCompDraft {
  exerciseNameId: number;
  supersetGroup: number | null;
}

export function PresetsDictModal({ items, trainingTypes, exercises, onChanged, onClose }: PresetsProps) {
  const [q, setQ] = useState("");
  const [newName, setNewName] = useState("");
  const [newTypeId, setNewTypeId] = useState<number>(trainingTypes[0]?.id ?? 0);
  const [newComps, setNewComps] = useState<PresetCompDraft[]>([]);
  const [editing, setEditing] = useState<{ id: number; name: string; typeId: number; comps: PresetCompDraft[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const filtered = items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));

  const add = async () => {
    if (!newName.trim() || !newTypeId) return;
    setErr(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/presets", {
        name: newName.trim(),
        trainingTypeId: newTypeId,
        components: newComps.filter((c) => c.exerciseNameId > 0),
      });
      setNewName("");
      setNewComps([]);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim() || !editing.typeId) return;
    setErr(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/presets/${editing.id}`, {
        name: editing.name.trim(),
        trainingTypeId: editing.typeId,
        components: editing.comps.filter((c) => c.exerciseNameId > 0),
      });
      setEditing(null);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const del = async (id: number) => {
    setErr(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/presets/${id}`);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("common.error"));
    }
  };

  const renderExerciseList = (comps: PresetCompDraft[], onChange: (next: PresetCompDraft[]) => void) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%", marginTop: 6 }}>
      {comps.map((comp, idx) => (
        <div key={idx} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span className="muted" style={{ width: 20 }}>{idx + 1}.</span>
          <input
            type="number"
            min={1}
            placeholder="SS"
            title="Superset"
            style={{ width: 46 }}
            value={comp.supersetGroup ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              const v = raw === "" ? null : Math.trunc(Number(raw));
              const next = [...comps];
              next[idx] = { ...comp, supersetGroup: v !== null && isFinite(v) && v > 0 ? v : null };
              onChange(next);
            }}
          />
          <select
            value={comp.exerciseNameId}
            onChange={(e) => {
              const next = [...comps];
              next[idx] = { ...comp, exerciseNameId: Number(e.target.value) };
              onChange(next);
            }}
          >
            <option value={0}>—</option>
            {exercises.map((ex) => (
              <option key={ex.id} value={ex.id}>{ex.name}</option>
            ))}
          </select>
          <button
            className="btn danger"
            type="button"
            onClick={() => onChange(comps.filter((_, i) => i !== idx))}
          >
            ✕
          </button>
        </div>
      ))}
      <div>
        <button
          className="btn"
          type="button"
          onClick={() => onChange([...comps, { exerciseNameId: exercises[0]?.id ?? 0, supersetGroup: null }])}
        >
          {t("settings.gym.add_exercise")}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={t("settings.gym.presets")} onClose={onClose}>
      <div className="set-dict-add" style={{ flexWrap: "wrap" }}>
        <input placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <select value={newTypeId} onChange={(e) => setNewTypeId(Number(e.target.value))}>
          <option value={0}>—</option>
          {trainingTypes.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
        </select>
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
        {renderExerciseList(newComps, setNewComps)}
      </div>
      {err && <p className="error">{err}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="set-dict-row" style={{ flexWrap: "wrap" }}>
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              <select value={editing.typeId} onChange={(e) => setEditing({ ...editing, typeId: Number(e.target.value) })}>
                {trainingTypes.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
              </select>
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
              {renderExerciseList(editing.comps, (comps) => setEditing({ ...editing, comps }))}
            </>
          ) : (
            <>
              <span style={{ flex: 1 }}>
                <strong>{item.name}</strong>
                <span className="muted" style={{ marginLeft: 8 }}>[{item.typeName}]</span>
                {item.components.length > 0 && (
                  <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                    {item.components
                      .map((c) => (c.supersetGroup != null ? `[S${c.supersetGroup}] ${c.exerciseName}` : c.exerciseName))
                      .join(" → ")}
                  </span>
                )}
              </span>
              <button
                className="btn"
                onClick={() =>
                  setEditing({
                    id: item.id,
                    name: item.name,
                    typeId: item.trainingTypeId,
                    comps: item.components.map((c) => ({ exerciseNameId: c.exerciseNameId, supersetGroup: c.supersetGroup })),
                  })
                }
              >
                {t("settings.gym.edit")}
              </button>
              <button className="btn danger" onClick={() => del(item.id)}>{t("common.delete")}</button>
            </>
          )}
        </div>
      ))}
    </Modal>
  );
}
