import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getJson } from "../api/client";
import type { ExerciseName, TrainingPreset, TrainingType } from "../api/types";
import { DatePicker } from "../components/DatePicker";
import { Modal } from "../components/Modal";
import { ExercisesDictModal, PresetsDictModal, TypesDictModal } from "../components/settings/GymDictModal";
import "../components/settings/settings.css";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";
import type { GoalKey, NumericGoalKey } from "../settings/SettingsContext";
import { parseWeightGoal, useSettings } from "../settings/SettingsContext";
import { formatDate, formatDuration, formatNumber, formatWeightRange, todayIso } from "../utils/format";

const TIMEZONES = (() => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC", "Europe/Warsaw", "America/New_York"];
  }
})();

const GOAL_KEYS: { key: GoalKey; icon: string; labelKey: string }[] = [
  { key: "goal_steps", icon: "👟", labelKey: "settings.goals.steps" },
  { key: "goal_distance", icon: "📏", labelKey: "settings.goals.distance" },
  { key: "goal_sleep", icon: "🌙", labelKey: "settings.goals.sleep" },
  { key: "goal_weight", icon: "⚖️", labelKey: "settings.goals.weight" },
];

export default function SettingsPage() {
  const { prefs, get, goalOn, weightGoalOn, history, save } = useSettings();
  const today = todayIso(prefs.timezone);

  const [timezone, setTimezone] = useState(prefs.timezone);
  const [locale, setLocale] = useState(prefs.locale);
  const [units, setUnits] = useState<"metric" | "imperial">(prefs.units);
  const [timeFormat, setTimeFormat] = useState<"24h" | "12h">(prefs.hour12 ? "12h" : "24h");
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setTimezone(get("user_timezone") || prefs.timezone);
    setLocale(get("user_locale") || prefs.locale);
    setUnits(get("unit_system") === "imperial" ? "imperial" : "metric");
    setTimeFormat(get("time_format") === "12h" ? "12h" : "24h");
  }, [get, prefs.timezone, prefs.locale]);

  const [searchParams, setSearchParams] = useSearchParams();
  const modalParam = searchParams.get("modal");
  const editGoal = GOAL_KEYS.some((goal) => goal.key === modalParam) ? (modalParam as GoalKey) : null;
  const dictionaryModal = modalParam === "types" || modalParam === "exercises" || modalParam === "presets" ? modalParam : null;
  const openModal = (modalName: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("modal", modalName);
    setSearchParams(nextParams);
  };
  const closeModal = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("modal");
    setSearchParams(nextParams, { replace: true });
  };

  const [openHistory, setOpenHistory] = useState<Record<string, boolean>>({});
  const [goalValue, setGoalValue] = useState("");
  const [goalWeightMin, setGoalWeightMin] = useState("");
  const [goalWeightMax, setGoalWeightMax] = useState("");
  const [goalSleepHours, setGoalSleepHours] = useState("8");
  const [goalSleepMinutes, setGoalSleepMinutes] = useState("0");
  const [goalFrom, setGoalFrom] = useState(today);
  const [goalError, setGoalError] = useState<string | null>(null);

  const typesApi = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exercisesApi = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);
  const presetsApi = useApi(() => getJson<{ items: TrainingPreset[] }>("/api/v1/gymDictionaries/presets"), []);

  const saveGeneral = async () => {
    await save("user_timezone", timezone);
    await save("user_locale", locale);
    await save("unit_system", units);
    await save("time_format", timeFormat);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 2000);
  };

  const weightUnitLabel = prefs.units === "metric" ? "kg" : "lb";

  const formatGoalValue = (key: NumericGoalKey, raw: number | null) => {
    if (raw == null) return t("settings.goals.not_set");
    if (key === "goal_steps") return `${formatNumber(raw, prefs, 0)} ${t("tiles.steps.title").toLowerCase()}`;
    if (key === "goal_distance") {
      return prefs.units === "metric" ? `${formatNumber(raw / 1000, prefs, 1)} km` : `${formatNumber(raw / 1609.344, prefs, 1)} mi`;
    }
    return formatDuration(raw * 60);
  };

  useEffect(() => {
    if (!editGoal) return;
    setGoalError(null);
    setGoalFrom(today);
    if (editGoal === "goal_weight") {
      const current = weightGoalOn(today);
      setGoalWeightMin(current ? String(Number((prefs.units === "metric" ? current.min : current.min * 2.20462).toFixed(1))) : "");
      setGoalWeightMax(current ? String(Number((prefs.units === "metric" ? current.max : current.max * 2.20462).toFixed(1))) : "");
    } else if (editGoal === "goal_sleep") {
      const current = goalOn(editGoal, today);
      const totalMinutes = current ?? 480;
      setGoalSleepHours(String(Math.floor(totalMinutes / 60)));
      setGoalSleepMinutes(String(totalMinutes % 60));
    } else if (editGoal === "goal_distance") {
      const current = goalOn(editGoal, today);
      const meters = current ?? 8000;
      setGoalValue(prefs.units === "metric" ? String((meters / 1000).toFixed(1)) : String((meters / 1609.344).toFixed(1)));
    } else {
      const current = goalOn(editGoal, today);
      setGoalValue(current != null ? String(current) : "10000");
    }
  }, [editGoal, today, prefs.units, goalOn, weightGoalOn]);

  const openGoalEditor = (key: GoalKey) => {
    openModal(key);
  };

  const submitGoal = async () => {
    if (!editGoal) return;
    setGoalError(null);
    let stored = "";
    if (editGoal === "goal_weight") {
      const minValue = Number(goalWeightMin);
      const maxValue = Number(goalWeightMax);
      if (!goalWeightMin.trim() || !goalWeightMax.trim() || !isFinite(minValue) || !isFinite(maxValue) || minValue <= 0 || maxValue <= 0) {
        setGoalError(t("settings.goals.invalid_value"));
        return;
      }
      if (minValue > maxValue) {
        setGoalError(t("settings.goals.invalid_range"));
        return;
      }
      const minKg = Number((prefs.units === "metric" ? minValue : minValue / 2.20462).toFixed(1));
      const maxKg = Number((prefs.units === "metric" ? maxValue : maxValue / 2.20462).toFixed(1));
      if (minKg <= 0 || maxKg <= 0) {
        setGoalError(t("settings.goals.invalid_value"));
        return;
      }
      stored = JSON.stringify({ min: minKg, max: maxKg });
    } else if (editGoal === "goal_sleep") {
      const hours = Number(goalSleepHours);
      const minutes = Number(goalSleepMinutes);
      const totalMinutes = hours * 60 + minutes;
      if (
        !goalSleepHours.trim() ||
        !goalSleepMinutes.trim() ||
        !Number.isInteger(hours) ||
        !Number.isInteger(minutes) ||
        hours < 0 ||
        minutes < 0 ||
        minutes >= 60 ||
        totalMinutes <= 0
      ) {
        setGoalError(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(totalMinutes);
    } else if (editGoal === "goal_distance") {
      const value = Number(goalValue);
      if (!goalValue.trim() || !isFinite(value) || value <= 0) {
        setGoalError(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(Math.round(prefs.units === "metric" ? value * 1000 : value * 1609.344));
    } else {
      const value = Number(goalValue);
      if (!goalValue.trim() || !isFinite(value) || value <= 0) {
        setGoalError(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(Math.round(value));
    }
    try {
      await save(editGoal, stored, goalFrom);
      closeModal();
    } catch {
      setGoalError(t("common.error"));
    }
  };

  const timezoneOptions = useMemo(() => (TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES]), [timezone]);

  return (
    <div className="settings-page">
      <h1>{t("settings.title")}</h1>

      <section className="settings-card">
        <h2>{t("settings.general.title")}</h2>
        <div className="settings-row">
          <label htmlFor="set-tz">{t("settings.general.timezone")}</label>
          <div>
            <select id="set-tz" value={timezone} onChange={(event) => setTimezone(event.target.value)}>
              {timezoneOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{t("settings.general.timezone_hint")}</div>
          </div>
        </div>
        <div className="settings-row">
          <label htmlFor="set-lang">{t("settings.general.language")}</label>
          <select id="set-lang" value={locale} onChange={(event) => setLocale(event.target.value)}>
            <option value="en">English (en)</option>
          </select>
        </div>
        <div className="settings-row">
          <label>{t("settings.general.units")}</label>
          <div className="settings-radio-group">
            <label><input type="radio" checked={units === "metric"} onChange={() => setUnits("metric")} /> {t("settings.general.units_metric")}</label>
            <label><input type="radio" checked={units === "imperial"} onChange={() => setUnits("imperial")} /> {t("settings.general.units_imperial")}</label>
          </div>
        </div>
        <div className="settings-row">
          <label>{t("settings.general.time_format")}</label>
          <div className="settings-radio-group">
            <label><input type="radio" checked={timeFormat === "24h"} onChange={() => setTimeFormat("24h")} /> {t("settings.general.time_24h")}</label>
            <label><input type="radio" checked={timeFormat === "12h"} onChange={() => setTimeFormat("12h")} /> {t("settings.general.time_12h")}</label>
          </div>
        </div>
        <div className="settings-actions">
          {savedFlag && <span className="muted">{t("settings.saved")}</span>}
          <button className="btn primary" onClick={saveGeneral}>{t("settings.general.save")}</button>
        </div>
      </section>

      <section className="settings-card">
        <h2>{t("settings.goals.title")}</h2>
        <table className="settings-table">
          <thead>
            <tr>
              <th>{t("settings.goals.goal")}</th>
              <th>{t("settings.goals.current_value")}</th>
              <th>{t("settings.goals.effective_from")}</th>
              <th>{t("settings.goals.action")}</th>
            </tr>
          </thead>
          <tbody>
            {GOAL_KEYS.map(({ key, icon, labelKey }) => {
              const entries = history(key);
              const active = entries[0];
              const currentDisplay =
                key === "goal_weight"
                  ? (() => {
                      const weightGoal = weightGoalOn(today);
                      return weightGoal ? formatWeightRange(weightGoal, prefs) : t("settings.goals.not_set");
                    })()
                  : formatGoalValue(key, goalOn(key, today));
              return (
                <Fragment key={key}>
                  <tr>
                    <td>{icon} {t(labelKey)}</td>
                    <td>{currentDisplay}</td>
                    <td>{active ? t("settings.goals.since_date", { date: formatDate(active.validFrom, prefs) }) : "—"}</td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button className="btn" onClick={() => openGoalEditor(key)}>{t("settings.goals.change")}</button>
                      {entries.length > 0 && (
                        <button className="btn" onClick={() => setOpenHistory((prev) => ({ ...prev, [key]: !prev[key] }))}>
                          {t("settings.goals.view_history", { count: entries.length })} ▾
                        </button>
                      )}
                    </td>
                  </tr>
                  {openHistory[key] &&
                    entries.map((entry, index) => (
                      <tr key={`${key}-${index}`} className="settings-history-row">
                        <td />
                        <td>
                          {key === "goal_weight"
                            ? (() => {
                                const weightGoal = parseWeightGoal(entry.value);
                                return weightGoal ? formatWeightRange(weightGoal, prefs) : t("settings.goals.not_set");
                              })()
                            : formatGoalValue(key, Number(entry.value))}
                        </td>
                        <td>{formatDate(entry.validFrom, prefs)} {entry.expiresAt ? `→ ${formatDate(entry.expiresAt, prefs)}` : ""}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="settings-card">
        <h2>{t("settings.gym.title")}</h2>
        <div className="settings-row">
          <label>{t("settings.gym.training_types")}</label>
          <div>
            <button className="btn" onClick={() => openModal("types")}>
              {t("settings.gym.manage_types", { count: typesApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
        <div className="settings-row">
          <label>{t("settings.gym.exercises")}</label>
          <div>
            <button className="btn" onClick={() => openModal("exercises")}>
              {t("settings.gym.manage_exercises", { count: exercisesApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
        <div className="settings-row">
          <label>{t("settings.gym.presets")}</label>
          <div>
            <button className="btn" onClick={() => openModal("presets")}>
              {t("settings.gym.manage_presets", { count: presetsApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
      </section>

      {editGoal && (
        <Modal title={t(GOAL_KEYS.find((goal) => goal.key === editGoal)!.labelKey)} onClose={closeModal}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {editGoal === "goal_sleep" ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <label>
                  {t("settings.goals.hours")}{" "}
                  <input type="number" min={0} max={24} value={goalSleepHours} onChange={(event) => setGoalSleepHours(event.target.value)} style={{ width: 70 }} />
                </label>
                <label>
                  {t("settings.goals.minutes")}{" "}
                  <input type="number" min={0} max={59} value={goalSleepMinutes} onChange={(event) => setGoalSleepMinutes(event.target.value)} style={{ width: 70 }} />
                </label>
              </div>
            ) : editGoal === "goal_weight" ? (
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <label>
                  {t("settings.goals.min_target")} ({weightUnitLabel}){" "}
                  <input type="number" step="0.1" value={goalWeightMin} onChange={(event) => setGoalWeightMin(event.target.value)} style={{ width: 90 }} />
                </label>
                <label>
                  {t("settings.goals.max_target")} ({weightUnitLabel}){" "}
                  <input type="number" step="0.1" value={goalWeightMax} onChange={(event) => setGoalWeightMax(event.target.value)} style={{ width: 90 }} />
                </label>
              </div>
            ) : (
              <label>
                {t("settings.goals.current_value")}{" "}
                <input type="number" step={editGoal === "goal_steps" ? "100" : "0.1"} value={goalValue} onChange={(event) => setGoalValue(event.target.value)} />
              </label>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span>{t("settings.goals.effective_from")}</span>
              <DatePicker mode="date" value={goalFrom} max={today} ariaLabel={t("settings.goals.effective_from")} onConfirm={setGoalFrom} />
            </div>
            {goalError && <p className="error">{goalError}</p>}
            <div className="settings-actions">
              <button className="btn" onClick={closeModal}>{t("common.cancel")}</button>
              <button className="btn primary" onClick={submitGoal}>{t("common.save")}</button>
            </div>
          </div>
        </Modal>
      )}

      {dictionaryModal === "types" && (
        <TypesDictModal items={typesApi.data?.items ?? []} onChanged={typesApi.reload} onClose={closeModal} />
      )}
      {dictionaryModal === "exercises" && (
        <ExercisesDictModal
          items={exercisesApi.data?.items ?? []}
          trainingTypes={typesApi.data?.items ?? []}
          onChanged={exercisesApi.reload}
          onClose={closeModal}
        />
      )}
      {dictionaryModal === "presets" && (
        <PresetsDictModal
          items={presetsApi.data?.items ?? []}
          trainingTypes={typesApi.data?.items ?? []}
          exercises={exercisesApi.data?.items ?? []}
          onChanged={presetsApi.reload}
          onClose={closeModal}
        />
      )}
    </div>
  );
}
