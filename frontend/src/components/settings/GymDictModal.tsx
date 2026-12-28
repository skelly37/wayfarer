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
  const [searchQuery, setSearchQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = items.filter((item) => item.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  const add = async () => {
    if (!newName.trim()) return;
    setError(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/types", { name: newName.trim() });
      setNewName("");
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim()) return;
    setError(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/types/${editing.id}`, { name: editing.name.trim() });
      setEditing(null);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const removeItem = async (id: number) => {
    setError(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/types/${id}`);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof ApiError && caughtError.status === 409 ? t("settings.gym.in_use_error") : t("common.error"));
    }
  };

  return (
    <Modal title={t("settings.gym.training_types")} onClose={onClose}>
      <div className="settings-dictionary-add">
        <input placeholder={t("common.search")} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(event) => setNewName(event.target.value)} />
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="settings-dictionary-row">
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
            </>
          ) : (
            <>
              <span style={{ flex: 1 }}>{item.name}</span>
              <button className="btn" onClick={() => setEditing({ id: item.id, name: item.name })}>{t("settings.gym.rename")}</button>
              <button className="btn danger" onClick={() => removeItem(item.id)}>{t("common.delete")}</button>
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
  const [searchQuery, setSearchQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [newTypeIds, setNewTypeIds] = useState<number[]>([]);
  const [editing, setEditing] = useState<{ id: number; name: string; typeIds: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = items.filter((item) => item.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));
  const typeNameById = new Map(trainingTypes.map((trainingType) => [trainingType.id, trainingType.name]));

  const toggleId = (list: number[], id: number) =>
    list.includes(id) ? list.filter((itemId) => itemId !== id) : [...list, id];

  const add = async () => {
    if (!newName.trim()) return;
    setError(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/exercises", {
        name: newName.trim(),
        trainingTypeIds: newTypeIds,
      });
      setNewName("");
      setNewTypeIds([]);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim()) return;
    setError(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/exercises/${editing.id}`, {
        name: editing.name.trim(),
        trainingTypeIds: editing.typeIds,
      });
      setEditing(null);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const removeItem = async (id: number) => {
    setError(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/exercises/${id}`);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof ApiError && caughtError.status === 409 ? t("settings.gym.in_use_error") : t("common.error"));
    }
  };

  return (
    <Modal title={t("settings.gym.exercises")} onClose={onClose}>
      <div className="settings-dictionary-add">
        <input placeholder={t("common.search")} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(event) => setNewName(event.target.value)} />
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
      </div>
      {trainingTypes.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10, fontSize: 13 }}>
          <span className="muted">{t("settings.gym.assigned_types")}:</span>
          {trainingTypes.map((trainingType) => (
            <label key={trainingType.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={newTypeIds.includes(trainingType.id)}
                onChange={() => setNewTypeIds((current) => toggleId(current, trainingType.id))}
              />
              {trainingType.name}
            </label>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="settings-dictionary-row" style={{ flexWrap: "wrap" }}>
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
              {trainingTypes.length > 0 && (
                <div style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6, fontSize: 13 }}>
                  {trainingTypes.map((trainingType) => (
                    <label key={trainingType.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={editing.typeIds.includes(trainingType.id)}
                        onChange={() => setEditing({ ...editing, typeIds: toggleId(editing.typeIds, trainingType.id) })}
                      />
                      {trainingType.name}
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
              <button className="btn danger" onClick={() => removeItem(item.id)}>{t("common.delete")}</button>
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

interface PresetComponentDraft {
  exerciseNameId: number;
  supersetGroup: number | null;
}

export function PresetsDictModal({ items, trainingTypes, exercises, onChanged, onClose }: PresetsProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [newTypeId, setNewTypeId] = useState<number>(trainingTypes[0]?.id ?? 0);
  const [newComponents, setNewComponents] = useState<PresetComponentDraft[]>([]);
  const [editing, setEditing] = useState<{ id: number; name: string; typeId: number; components: PresetComponentDraft[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = items.filter((item) => item.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  const add = async () => {
    if (!newName.trim() || !newTypeId) return;
    setError(null);
    try {
      await sendJson("POST", "/api/v1/gymDictionaries/presets", {
        name: newName.trim(),
        trainingTypeId: newTypeId,
        components: newComponents.filter((component) => component.exerciseNameId > 0),
      });
      setNewName("");
      setNewComponents([]);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const saveEdit = async () => {
    if (!editing || !editing.name.trim() || !editing.typeId) return;
    setError(null);
    try {
      await sendJson("PUT", `/api/v1/gymDictionaries/presets/${editing.id}`, {
        name: editing.name.trim(),
        trainingTypeId: editing.typeId,
        components: editing.components.filter((component) => component.exerciseNameId > 0),
      });
      setEditing(null);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const removeItem = async (id: number) => {
    setError(null);
    try {
      await sendJson("DELETE", `/api/v1/gymDictionaries/presets/${id}`);
      onChanged();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t("common.error"));
    }
  };

  const renderExerciseList = (components: PresetComponentDraft[], onChange: (next: PresetComponentDraft[]) => void) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%", marginTop: 6 }}>
      {components.map((component, index) => (
        <div key={index} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span className="muted" style={{ width: 20 }}>{index + 1}.</span>
          <input
            type="number"
            min={1}
            placeholder="SS"
            title="Superset"
            style={{ width: 46 }}
            value={component.supersetGroup ?? ""}
            onChange={(event) => {
              const raw = event.target.value.trim();
              const parsed = raw === "" ? null : Math.trunc(Number(raw));
              const next = [...components];
              next[index] = { ...component, supersetGroup: parsed !== null && isFinite(parsed) && parsed > 0 ? parsed : null };
              onChange(next);
            }}
          />
          <select
            value={component.exerciseNameId}
            onChange={(event) => {
              const next = [...components];
              next[index] = { ...component, exerciseNameId: Number(event.target.value) };
              onChange(next);
            }}
          >
            <option value={0}>—</option>
            {exercises.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
            ))}
          </select>
          <button
            className="btn danger"
            type="button"
            onClick={() => onChange(components.filter((_, itemIndex) => itemIndex !== index))}
          >
            ✕
          </button>
        </div>
      ))}
      <div>
        <button
          className="btn"
          type="button"
          onClick={() => onChange([...components, { exerciseNameId: exercises[0]?.id ?? 0, supersetGroup: null }])}
        >
          {t("settings.gym.add_exercise")}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={t("settings.gym.presets")} onClose={onClose}>
      <div className="settings-dictionary-add" style={{ flexWrap: "wrap" }}>
        <input placeholder={t("common.search")} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
        <input placeholder={t("settings.gym.add_name")} value={newName} onChange={(event) => setNewName(event.target.value)} />
        <select value={newTypeId} onChange={(event) => setNewTypeId(Number(event.target.value))}>
          <option value={0}>—</option>
          {trainingTypes.map((trainingType) => (
            <option key={trainingType.id} value={trainingType.id}>{trainingType.name}</option>
          ))}
        </select>
        <button className="btn primary" onClick={add}>{t("settings.gym.add")}</button>
        {renderExerciseList(newComponents, setNewComponents)}
      </div>
      {error && <p className="error">{error}</p>}
      {filtered.map((item) => (
        <div key={item.id} className="settings-dictionary-row" style={{ flexWrap: "wrap" }}>
          {editing?.id === item.id ? (
            <>
              <input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
              <select value={editing.typeId} onChange={(event) => setEditing({ ...editing, typeId: Number(event.target.value) })}>
                {trainingTypes.map((trainingType) => (
                  <option key={trainingType.id} value={trainingType.id}>{trainingType.name}</option>
                ))}
              </select>
              <button className="btn primary" onClick={saveEdit}>{t("common.save")}</button>
              <button className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
              {renderExerciseList(editing.components, (components) => setEditing({ ...editing, components }))}
            </>
          ) : (
            <>
              <span style={{ flex: 1 }}>
                <strong>{item.name}</strong>
                <span className="muted" style={{ marginLeft: 8 }}>[{item.typeName}]</span>
                {item.components.length > 0 && (
                  <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                    {item.components
                      .map((component) =>
                        component.supersetGroup != null
                          ? `[S${component.supersetGroup}] ${component.exerciseName}`
                          : component.exerciseName,
                      )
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
                    components: item.components.map((component) => ({
                      exerciseNameId: component.exerciseNameId,
                      supersetGroup: component.supersetGroup,
                    })),
                  })
                }
              >
                {t("settings.gym.edit")}
              </button>
              <button className="btn danger" onClick={() => removeItem(item.id)}>{t("common.delete")}</button>
            </>
          )}
        </div>
      ))}
    </Modal>
  );
}
