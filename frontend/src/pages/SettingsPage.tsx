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
import { fmtDate, fmtDuration, fmtNumber, fmtWeightRange, todayIso } from "../utils/format";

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

  const [tz, setTz] = useState(prefs.timezone);
  const [locale, setLocale] = useState(prefs.locale);
  const [units, setUnits] = useState<"metric" | "imperial">(prefs.units);
  const [timeFmt, setTimeFmt] = useState<"24h" | "12h">(prefs.hour12 ? "12h" : "24h");
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setTz(get("user_timezone") || prefs.timezone);
    setLocale(get("user_locale") || prefs.locale);
    setUnits(get("unit_system") === "imperial" ? "imperial" : "metric");
    setTimeFmt(get("time_format") === "12h" ? "12h" : "24h");
  }, [get, prefs.timezone, prefs.locale]);

  const [params, setParams] = useSearchParams();
  const modalParam = params.get("modal");
  const editGoal = GOAL_KEYS.some((g) => g.key === modalParam) ? (modalParam as GoalKey) : null;
  const dictModal = modalParam === "types" || modalParam === "exercises" || modalParam === "presets" ? modalParam : null;
  const openModal = (m: string) => {
    const p = new URLSearchParams(params);
    p.set("modal", m);
    setParams(p);
  };
  const closeModal = () => {
    const p = new URLSearchParams(params);
    p.delete("modal");
    setParams(p, { replace: true });
  };

  const [openHist, setOpenHist] = useState<Record<string, boolean>>({});
  const [goalVal, setGoalVal] = useState("");
  const [goalWeightMin, setGoalWeightMin] = useState("");
  const [goalWeightMax, setGoalWeightMax] = useState("");
  const [goalSleepH, setGoalSleepH] = useState("8");
  const [goalSleepM, setGoalSleepM] = useState("0");
  const [goalFrom, setGoalFrom] = useState(today);
  const [goalErr, setGoalErr] = useState<string | null>(null);

  const typesApi = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exsApi = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);
  const presetsApi = useApi(() => getJson<{ items: TrainingPreset[] }>("/api/v1/gymDictionaries/presets"), []);

  const saveGeneral = async () => {
    await save("user_timezone", tz);
    await save("user_locale", locale);
    await save("unit_system", units);
    await save("time_format", timeFmt);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 2000);
  };

  const unitWLabel = prefs.units === "metric" ? "kg" : "lb";

  const fmtGoalVal = (key: NumericGoalKey, raw: number | null) => {
    if (raw == null) return t("settings.goals.not_set");
    if (key === "goal_steps") return `${fmtNumber(raw, prefs, 0)} ${t("tiles.steps.title").toLowerCase()}`;
    if (key === "goal_distance") {
      return prefs.units === "metric" ? `${fmtNumber(raw / 1000, prefs, 1)} km` : `${fmtNumber(raw / 1609.344, prefs, 1)} mi`;
    }
    return fmtDuration(raw * 60);
  };

  useEffect(() => {
    if (!editGoal) return;
    setGoalErr(null);
    setGoalFrom(today);
    if (editGoal === "goal_weight") {
      const cur = weightGoalOn(today);
      setGoalWeightMin(cur ? String(Number((prefs.units === "metric" ? cur.min : cur.min * 2.20462).toFixed(1))) : "");
      setGoalWeightMax(cur ? String(Number((prefs.units === "metric" ? cur.max : cur.max * 2.20462).toFixed(1))) : "");
    } else if (editGoal === "goal_sleep") {
      const cur = goalOn(editGoal, today);
      const m = cur ?? 480;
      setGoalSleepH(String(Math.floor(m / 60)));
      setGoalSleepM(String(m % 60));
    } else if (editGoal === "goal_distance") {
      const cur = goalOn(editGoal, today);
      const m = cur ?? 8000;
      setGoalVal(prefs.units === "metric" ? String((m / 1000).toFixed(1)) : String((m / 1609.344).toFixed(1)));
    } else {
      const cur = goalOn(editGoal, today);
      setGoalVal(cur != null ? String(cur) : "10000");
    }
  }, [editGoal, today, prefs.units, goalOn, weightGoalOn]);

  const openGoalEditor = (key: GoalKey) => {
    openModal(key);
  };

  const submitGoal = async () => {
    if (!editGoal) return;
    setGoalErr(null);
    let stored = "";
    if (editGoal === "goal_weight") {
      const minV = Number(goalWeightMin);
      const maxV = Number(goalWeightMax);
      if (!goalWeightMin.trim() || !goalWeightMax.trim() || !isFinite(minV) || !isFinite(maxV) || minV <= 0 || maxV <= 0) {
        setGoalErr(t("settings.goals.invalid_value"));
        return;
      }
      if (minV > maxV) {
        setGoalErr(t("settings.goals.invalid_range"));
        return;
      }
      const minKg = Number((prefs.units === "metric" ? minV : minV / 2.20462).toFixed(1));
      const maxKg = Number((prefs.units === "metric" ? maxV : maxV / 2.20462).toFixed(1));
      if (minKg <= 0 || maxKg <= 0) {
        setGoalErr(t("settings.goals.invalid_value"));
        return;
      }
      stored = JSON.stringify({ min: minKg, max: maxKg });
    } else if (editGoal === "goal_sleep") {
      const h = Number(goalSleepH);
      const m = Number(goalSleepM);
      const mins = h * 60 + m;
      if (!goalSleepH.trim() || !goalSleepM.trim() || !Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m >= 60 || mins <= 0) {
        setGoalErr(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(mins);
    } else if (editGoal === "goal_distance") {
      const v = Number(goalVal);
      if (!goalVal.trim() || !isFinite(v) || v <= 0) {
        setGoalErr(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(Math.round(prefs.units === "metric" ? v * 1000 : v * 1609.344));
    } else {
      const v = Number(goalVal);
      if (!goalVal.trim() || !isFinite(v) || v <= 0) {
        setGoalErr(t("settings.goals.invalid_value"));
        return;
      }
      stored = String(Math.round(v));
    }
    try {
      await save(editGoal, stored, goalFrom);
      closeModal();
    } catch {
      setGoalErr(t("common.error"));
    }
  };

  const tzOptions = useMemo(() => (TIMEZONES.includes(tz) ? TIMEZONES : [tz, ...TIMEZONES]), [tz]);

  return (
    <div className="set-page">
      <h1>{t("settings.title")}</h1>

      <section className="set-card">
        <h2>{t("settings.general.title")}</h2>
        <div className="set-row">
          <label htmlFor="set-tz">{t("settings.general.timezone")}</label>
          <div>
            <select id="set-tz" value={tz} onChange={(e) => setTz(e.target.value)}>
              {tzOptions.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{t("settings.general.timezone_hint")}</div>
          </div>
        </div>
        <div className="set-row">
          <label htmlFor="set-lang">{t("settings.general.language")}</label>
          <select id="set-lang" value={locale} onChange={(e) => setLocale(e.target.value)}>
            <option value="en">English (en)</option>
          </select>
        </div>
        <div className="set-row">
          <label>{t("settings.general.units")}</label>
          <div className="set-radios">
            <label><input type="radio" checked={units === "metric"} onChange={() => setUnits("metric")} /> {t("settings.general.units_metric")}</label>
            <label><input type="radio" checked={units === "imperial"} onChange={() => setUnits("imperial")} /> {t("settings.general.units_imperial")}</label>
          </div>
        </div>
        <div className="set-row">
          <label>{t("settings.general.time_format")}</label>
          <div className="set-radios">
            <label><input type="radio" checked={timeFmt === "24h"} onChange={() => setTimeFmt("24h")} /> {t("settings.general.time_24h")}</label>
            <label><input type="radio" checked={timeFmt === "12h"} onChange={() => setTimeFmt("12h")} /> {t("settings.general.time_12h")}</label>
          </div>
        </div>
        <div className="set-actions">
          {savedFlag && <span className="muted">{t("settings.saved")}</span>}
          <button className="btn primary" onClick={saveGeneral}>{t("settings.general.save")}</button>
        </div>
      </section>

      <section className="set-card">
        <h2>{t("settings.goals.title")}</h2>
        <table className="set-table">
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
              const hist = history(key);
              const active = hist[0];
              const curDisplay =
                key === "goal_weight"
                  ? (() => {
                      const w = weightGoalOn(today);
                      return w ? fmtWeightRange(w, prefs) : t("settings.goals.not_set");
                    })()
                  : fmtGoalVal(key, goalOn(key, today));
              return (
                <Fragment key={key}>
                  <tr>
                    <td>{icon} {t(labelKey)}</td>
                    <td>{curDisplay}</td>
                    <td>{active ? t("settings.goals.since_date", { date: fmtDate(active.validFrom, prefs) }) : "—"}</td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button className="btn" onClick={() => openGoalEditor(key)}>{t("settings.goals.change")}</button>
                      {hist.length > 0 && (
                        <button className="btn" onClick={() => setOpenHist((o) => ({ ...o, [key]: !o[key] }))}>
                          {t("settings.goals.view_history", { count: hist.length })} ▾
                        </button>
                      )}
                    </td>
                  </tr>
                  {openHist[key] &&
                    hist.map((h, i) => (
                      <tr key={`${key}-${i}`} className="set-hist">
                        <td />
                        <td>
                          {key === "goal_weight"
                            ? (() => {
                                const w = parseWeightGoal(h.value);
                                return w ? fmtWeightRange(w, prefs) : t("settings.goals.not_set");
                              })()
                            : fmtGoalVal(key, Number(h.value))}
                        </td>
                        <td>{fmtDate(h.validFrom, prefs)} {h.expiresAt ? `→ ${fmtDate(h.expiresAt, prefs)}` : ""}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="set-card">
        <h2>{t("settings.gym.title")}</h2>
        <div className="set-row">
          <label>{t("settings.gym.training_types")}</label>
          <div>
            <button className="btn" onClick={() => openModal("types")}>
              {t("settings.gym.manage_types", { count: typesApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
        <div className="set-row">
          <label>{t("settings.gym.exercises")}</label>
          <div>
            <button className="btn" onClick={() => openModal("exercises")}>
              {t("settings.gym.manage_exercises", { count: exsApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
        <div className="set-row">
          <label>{t("settings.gym.presets")}</label>
          <div>
            <button className="btn" onClick={() => openModal("presets")}>
              {t("settings.gym.manage_presets", { count: presetsApi.data?.items.length ?? 0 })}
            </button>
          </div>
        </div>
      </section>

      {editGoal && (
        <Modal title={t(GOAL_KEYS.find((g) => g.key === editGoal)!.labelKey)} onClose={closeModal}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {editGoal === "goal_sleep" ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <label>{t("settings.goals.hours")} <input type="number" min={0} max={24} value={goalSleepH} onChange={(e) => setGoalSleepH(e.target.value)} style={{ width: 70 }} /></label>
                <label>{t("settings.goals.minutes")} <input type="number" min={0} max={59} value={goalSleepM} onChange={(e) => setGoalSleepM(e.target.value)} style={{ width: 70 }} /></label>
              </div>
            ) : editGoal === "goal_weight" ? (
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <label>
                  {t("settings.goals.min_target")} ({unitWLabel}){" "}
                  <input type="number" step="0.1" value={goalWeightMin} onChange={(e) => setGoalWeightMin(e.target.value)} style={{ width: 90 }} />
                </label>
                <label>
                  {t("settings.goals.max_target")} ({unitWLabel}){" "}
                  <input type="number" step="0.1" value={goalWeightMax} onChange={(e) => setGoalWeightMax(e.target.value)} style={{ width: 90 }} />
                </label>
              </div>
            ) : (
              <label>
                {t("settings.goals.current_value")}{" "}
                <input type="number" step={editGoal === "goal_steps" ? "100" : "0.1"} value={goalVal} onChange={(e) => setGoalVal(e.target.value)} />
              </label>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span>{t("settings.goals.effective_from")}</span>
              <DatePicker mode="date" value={goalFrom} max={today} ariaLabel={t("settings.goals.effective_from")} onConfirm={setGoalFrom} />
            </div>
            {goalErr && <p className="error">{goalErr}</p>}
            <div className="set-actions">
              <button className="btn" onClick={closeModal}>{t("common.cancel")}</button>
              <button className="btn primary" onClick={submitGoal}>{t("common.save")}</button>
            </div>
          </div>
        </Modal>
      )}

      {dictModal === "types" && (
        <TypesDictModal items={typesApi.data?.items ?? []} onChanged={typesApi.reload} onClose={closeModal} />
      )}
      {dictModal === "exercises" && (
        <ExercisesDictModal
          items={exsApi.data?.items ?? []}
          trainingTypes={typesApi.data?.items ?? []}
          onChanged={exsApi.reload}
          onClose={closeModal}
        />
      )}
      {dictModal === "presets" && (
        <PresetsDictModal
          items={presetsApi.data?.items ?? []}
          trainingTypes={typesApi.data?.items ?? []}
          exercises={exsApi.data?.items ?? []}
          onChanged={presetsApi.reload}
          onClose={closeModal}
        />
      )}
    </div>
  );
}
