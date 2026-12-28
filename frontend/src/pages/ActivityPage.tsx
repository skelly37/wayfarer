import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, downloadFile, getJson, sendJson } from "../api/client";
import type {
  ActivityDetail,
  DailySummary,
  ExerciseName,
  GoogleExerciseSummary,
  TrainingListItem,
  TrainingType,
} from "../api/types";
import { ElevationSection, HeartRateSection } from "../components/activity/ActivityCharts";
import { ActivityMap } from "../components/activity/ActivityMap";
import { GymTrainingPanel } from "../components/activity/GymTrainingPanel";
import "../components/activity/activity.css";
import { activeSeconds, elevStats, fmtHms, fmtMinSec, isStrengthTraining, timeOf, toPts } from "../components/activity/helpers";
import { Modal } from "../components/Modal";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { dayOf, fmtAvg, fmtDate, fmtDistanceMm, fmtElevationM, fmtNumber, fmtTime, fmtTimeSec, todayIso, zonedToUtcIso } from "../utils/format";
import { parseHrZones } from "../utils/heartRate";

const EMPTY_TYPES: TrainingType[] = [];
const EMPTY_EXS: ExerciseName[] = [];

function eventLabel(raw: string): string {
  const u = raw.toUpperCase();
  if (u.includes("START")) return t("activity.time.event_start");
  if (u.includes("PAUSE")) return t("activity.time.event_pause");
  if (u.includes("RESUME")) return t("activity.time.event_resume");
  if (u.includes("STOP")) return t("activity.time.event_stop");
  return raw;
}

export default function ActivityPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === "new";
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);

  const [editing, setEditing] = useState(isNew);
  const [addingToGoogle, setAddingToGoogle] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hlZone, setHlZone] = useState<string | null>(null);
  const modalParam = searchParams.get("modal");
  const pairMode = modalParam === "pair-existing" ? "existing" : modalParam === "pair-google" ? "google" : null;
  const [pairOptions, setPairOptions] = useState<{ id: string; label: string }[]>([]);
  const [pairErr, setPairErr] = useState<string | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const openPairModal = (mode: "existing" | "google") => {
    const p = new URLSearchParams(searchParams);
    p.set("modal", mode === "existing" ? "pair-existing" : "pair-google");
    setSearchParams(p);
  };
  const closePairModal = () => {
    const p = new URLSearchParams(searchParams);
    p.delete("modal");
    setSearchParams(p, { replace: true });
  };

  const detailApi = useApi<ActivityDetail | null>(
    (force) =>
      isNew
        ? Promise.resolve(null)
        : getJson<ActivityDetail>(`/api/v1/activities/${encodeURIComponent(id!)}`, { refresh: force ? "true" : undefined }),
    [id, isNew],
  );
  const typesApi = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exsApi = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);

  const detail = detailApi.data;
  const actDay = detail ? dayOf(detail.startTime, prefs.timezone) : null;

  const pts = useMemo(() => toPts(detail?.track ?? []), [detail?.track]);
  const hrIsTcx = useMemo(() => pts.some((p) => p.hr > 0), [pts]);
  const hrPts = useMemo(() => {
    if (hrIsTcx) return pts;
    const readings = detail?.heartRate?.readings ?? [];
    if (!detail?.google || !readings.length) return [];
    return readings
      .filter((r) => r.average > 0)
      .map((r) => {
        const sMs = new Date(r.start).getTime();
        const eMs = new Date(r.end).getTime();
        const dur = (eMs - sMs) / 1000;
        return {
          time: r.start,
          latitude: 0,
          longitude: 0,
          altitude: 0,
          hr: r.average,
          minHr: r.min || r.average,
          maxHr: r.max || r.average,
          ms: sMs,
          durSec: isFinite(dur) && dur > 0 ? dur : 60,
        };
      });
  }, [hrIsTcx, pts, detail?.google, detail?.heartRate]);
  const zones = useMemo(() => parseHrZones(detail?.heartRate?.zones), [detail?.heartRate?.zones]);
  const elStats = useMemo(() => elevStats(pts, detail?.google?.metricsSummary?.elevationGainMillimeters), [pts, detail?.google]);

  if (!isNew && detailApi.loading && !detail) {
    return <p className="muted">{t("activity.loading")}</p>;
  }
  if (!isNew && detailApi.error) {
    const notFound = detailApi.error instanceof ApiError && detailApi.error.status === 404;
    return (
      <div className="act-card">
        <h1>{t(notFound ? "activity.not_found" : "activity.load_error")}</h1>
        {notFound && <p className="muted">{t("activity.not_found_hint")}</p>}
        <div><Link className="btn" to="/trainings">← {t("activity.back_to_trainings")}</Link></div>
      </div>
    );
  }

  // New standalone training mode
  if (isNew) {
    const qDate = searchParams.get("date");
    const initDay = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) && qDate <= today ? qDate : today;
    const initTime = initDay === today ? timeOf(new Date().toISOString(), prefs.timezone) : "23:59";
    const initGoogleId = searchParams.get("googleId");
    return (
      <div className="act-page">
        <div className="act-header">
          <h1>🏋️ {t("activity.new_title")}</h1>
        </div>
        <GymTrainingPanel
          training={null}
          editing
          isNew
          allowGoogleLink={!initGoogleId}
          googleActivityId={initGoogleId}
          defaultStartedAt={zonedToUtcIso(initDay, initTime, prefs.timezone)}
          types={typesApi.data?.items ?? EMPTY_TYPES}
          exercises={exsApi.data?.items ?? EMPTY_EXS}
          prefs={prefs}
          onTypesChanged={typesApi.reload}
          onSaved={(saved) => navigate(`/activities/${encodeURIComponent(saved.googleActivityId ?? `t-${saved.id}`)}`, { replace: true })}
          onCancel={() => (window.history.length > 1 ? navigate(-1) : navigate("/trainings"))}
          onDeleted={() => navigate("/trainings")}
        />
      </div>
    );
  }

  if (!detail) return null;

  const g = detail.google;
  const tr = detail.training;
  const hasGps = !!g?.exerciseMetadata?.hasGps && pts.some((p) => p.latitude !== 0 || p.longitude !== 0);
  const showTraining = !!tr || addingToGoogle;
  const isVariantA = !!g && hasGps && !showTraining;
  const isVariantB = !!g && showTraining;
  const isVariantD = !g && !!tr;

  const times = g ? activeSeconds(g) : null;
  const distMm = g?.metricsSummary?.distanceMillimeters ?? null;
  const stepsVal = g?.metricsSummary?.steps != null && g.metricsSummary.steps !== "" ? Number(g.metricsSummary.steps) : null;
  const swimLengths = g?.metricsSummary?.totalSwimLengths ?? null;
  const poolLenMm = g?.exerciseMetadata?.poolLengthMillimeters != null && g.exerciseMetadata.poolLengthMillimeters !== "" ? Number(g.exerciseMetadata.poolLengthMillimeters) : null;
  const elevGainMm = g?.metricsSummary?.elevationGainMillimeters ?? null;
  const isSwim =
    swimLengths != null ||
    (poolLenMm != null && poolLenMm > 0) ||
    (g?.exerciseType || "").toUpperCase().includes("SWIM");
  const paceUnitMm = isSwim
    ? prefs.units === "metric" ? 100_000 : 91_440
    : prefs.units === "metric" ? 1e6 : 1609344;
  const paceSec = distMm && distMm > 0 && times && times.active > 0
    ? times.active / (distMm / paceUnitMm)
    : null;
  const speedVal = distMm && distMm > 0 && times && times.active > 0
    ? (prefs.units === "metric" ? distMm / 1e6 : distMm / 1609344) / (times.active / 3600)
    : null;

  const paceLabelKey = isSwim
    ? prefs.units === "metric" ? "activity.distance.pace_100m" : "activity.distance.pace_100yd"
    : prefs.units === "metric" ? "activity.distance.pace_km" : "activity.distance.pace_mi";

  const metrics: { label: string; value: string }[] = [];
  if (distMm != null) metrics.push({ label: t("activity.distance.distance"), value: fmtDistanceMm(distMm, prefs) });
  if (stepsVal != null && isFinite(stepsVal)) metrics.push({ label: t("activity.distance.steps_total"), value: fmtNumber(stepsVal, prefs, 0) });
  if (swimLengths != null) metrics.push({ label: t("activity.distance.swim_lengths"), value: fmtNumber(swimLengths, prefs, 0) });
  if (poolLenMm != null && isFinite(poolLenMm) && poolLenMm > 0) {
    metrics.push({
      label: t("activity.distance.pool_length"),
      value: prefs.units === "metric" ? `${fmtAvg(poolLenMm / 1000, prefs, 2)} m` : `${fmtAvg(poolLenMm / 914.4, prefs, 2)} yd`,
    });
  }
  if (!hasGps && elevGainMm != null) metrics.push({ label: t("activity.distance.elevation_gain"), value: `+${fmtElevationM(elevGainMm / 1000, prefs)}` });
  if (paceSec != null) metrics.push({ label: t(paceLabelKey), value: fmtMinSec(paceSec) });
  if (speedVal != null) metrics.push({ label: t(prefs.units === "metric" ? "activity.distance.speed_km" : "activity.distance.speed_mi"), value: fmtAvg(speedVal, prefs) });

  const openPairExisting = async () => {
    if (!actDay) return;
    setPairErr(null);
    const res = await getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: actDay, to: actDay });
    setPairOptions(
      res.items
        .filter((it) => !it.googleActivityId)
        .map((it) => ({ id: String(it.id), label: `${it.typeName} (${fmtTime(it.startedAt, prefs)})` })),
    );
    openPairModal("existing");
  };

  const openPairGoogle = async () => {
    if (!actDay) return;
    setPairErr(null);
    const [sum, linked] = await Promise.all([
      getJson<DailySummary>(`/api/v1/dailySummary/${actDay}`),
      getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: actDay, to: actDay }),
    ]);
    const usedIds = new Set(linked.items.map((it) => it.googleActivityId).filter((v): v is string => !!v));
    setPairOptions(
      (sum.exercises ?? [])
        .filter((ex: GoogleExerciseSummary) => isStrengthTraining(ex) && !ex.exerciseMetadata?.hasGps && !usedIds.has(ex.id))
        .map((ex: GoogleExerciseSummary) => ({
          id: ex.id,
          label: `${ex.displayName || ex.exerciseType} (${fmtTime(ex.interval.startTime, prefs)})`,
        })),
    );
    openPairModal("google");
  };

  const confirmPair = async (chosenId: string) => {
    setPairErr(null);
    try {
      if (pairMode === "existing" && g) {
        const det = await getJson<ActivityDetail>(`/api/v1/activities/t-${chosenId}`);
        if (!det.training) return;
        const t0 = det.training;
        await sendJson("PUT", `/api/v1/gymTrainings/${t0.id}`, {
          trainingTypeId: t0.trainingTypeId,
          startedAt: t0.startedAt,
          googleActivityId: detail.id,
          notes: t0.notes,
          exercises: t0.exercises.map(({ id: _id, exerciseName: _, suggestedBefore: _sb, ...rest }) => rest),
        });
        closePairModal();
        detailApi.reload();
      } else if (pairMode === "google" && tr) {
        await sendJson("PUT", `/api/v1/gymTrainings/${tr.id}`, {
          trainingTypeId: tr.trainingTypeId,
          startedAt: tr.startedAt,
          googleActivityId: chosenId,
          notes: tr.notes,
          exercises: tr.exercises.map(({ id: _id, exerciseName: _, suggestedBefore: _sb, ...rest }) => rest),
        });
        closePairModal();
        navigate(`/activities/${encodeURIComponent(chosenId)}`, { replace: true });
      }
    } catch {
      setPairErr(t("activity.pair.error"));
    }
  };

  const refreshAll = () => {
    detailApi.reload();
  };

  const handleExport = async (path: string, fallbackName: string) => {
    setExportErr(null);
    try {
      await downloadFile(path, fallbackName);
    } catch {
      setExportErr(t("common.error"));
    }
  };

  return (
    <div className="act-page">
      <header className="act-header">
        <div>
          <h1>{tr ? "🏋️ " : hasGps ? "📍 " : "⌚ "}{detail.name}</h1>
          <div className="act-meta">
            <span>📅 {fmtDate(detail.startTime, prefs)}{isVariantD ? ` • ${fmtTime(detail.startTime, prefs)}` : ""}</span>
            <span>⌚ {detail.source === "Manual entry" ? t("activity.header.manual_source") : detail.source || t("activity.header.manual_source")}</span>
          </div>
        </div>
        <div className="act-actions">
          {g && !tr && !hasGps && !addingToGoogle && (
            <>
              <button className="btn primary" onClick={() => { setAddingToGoogle(true); setEditing(true); }}>
                + {t("activity.header.add_training")}
              </button>
              <button className="btn" onClick={openPairExisting}>🔗 {t("activity.header.pair_training")}</button>
            </>
          )}
          {tr && !editing && (
            <button className="btn primary" onClick={() => setEditing(true)}>✎ {t("activity.header.edit_training")}</button>
          )}
          {isVariantD && (
            <button className="btn" onClick={openPairGoogle}>🔗 {t("activity.header.pair_google")}</button>
          )}
          {g && hasGps && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => handleExport(`/api/v1/activities/${encodeURIComponent(detail.id)}/tcx?download=true`, `activity-${detail.id}.tcx`)}
              >
                ⬇ {t("activity.header.export_tcx")}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => handleExport(`/api/v1/activities/${encodeURIComponent(detail.id)}/track?download=true`, `activity-${detail.id}.json`)}
              >
                ⬇ {t("activity.header.export_json")}
              </button>
            </>
          )}
          {g && (
            <button className="btn" onClick={refreshAll}>↻ {t("activity.header.refresh")}</button>
          )}
        </div>
      </header>
      {exportErr && <p className="error">{exportErr}</p>}

      {g && (
        <div className={`act-top${!isVariantB && metrics.length === 0 ? " wide" : ""}`}>
          <section className="act-card">
            <h2>{t("activity.time.title")}</h2>
            <div className="act-kv">
              <div><div className="k">{t("activity.time.start")}</div><div className="v">{fmtTimeSec(g.interval.startTime, prefs)}</div></div>
              <div><div className="k">{t("activity.time.stop")}</div><div className="v">{fmtTimeSec(g.interval.endTime, prefs)}</div></div>
              <div><div className="k">{t("activity.time.total_duration")}</div><div className="v">{fmtHms(times?.total)}</div></div>
              <div><div className="k">{t("activity.time.active_duration")}</div><div className="v">{fmtHms(times?.active)}</div></div>
            </div>
            {g.exerciseEvents && g.exerciseEvents.length > 0 && (
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{t("activity.time.events")}</div>
                <div className="act-events">
                  {[...g.exerciseEvents]
                    .sort((a, b) => a.eventTime.localeCompare(b.eventTime))
                    .map((ev, i) => (
                      <span key={i} className="act-ev">
                        {fmtTime(ev.eventTime, prefs)} {eventLabel(ev.exerciseEventType)}
                      </span>
                    ))}
                </div>
              </div>
            )}
          </section>

          {isVariantB ? (
            <HeartRateSection
              pts={hrPts}
              zones={zones}
              hrMin={detail.heartRate?.min || null}
              hrMax={detail.heartRate?.max || null}
              hlZone={hlZone}
              onZoneHover={setHlZone}
              hoverIdx={hrIsTcx ? hoverIdx : null}
              onHover={hrIsTcx ? setHoverIdx : () => {}}
              prefs={prefs}
            />
          ) : (
            metrics.length > 0 && (
              <section className="act-card">
                <h2>{t("activity.distance.title")}</h2>
                <div className="act-kv">
                  {metrics.map((m) => (
                    <div key={m.label}><div className="k">{m.label}</div><div className="v">{m.value}</div></div>
                  ))}
                </div>
              </section>
            )
          )}
        </div>
      )}

      {/* Variants A / B / C / D */}
      <div className={`act-main${!isVariantA ? " wide" : ""}`}>
        {isVariantA && (
          <div className="act-col act-order-left">
            <ActivityMap pts={pts} zones={zones} hlZone={hlZone} maxElevIdx={elStats?.maxIdx ?? null} hoverIdx={hoverIdx} onHover={setHoverIdx} prefs={prefs} />
          </div>
        )}

        {(isVariantB || isVariantD) && (
          <div className="act-col act-order-left">
            <GymTrainingPanel
              training={tr}
              editing={editing}
              googleActivityId={g ? detail.id : null}
              defaultStartedAt={detail.startTime}
              types={typesApi.data?.items ?? EMPTY_TYPES}
              exercises={exsApi.data?.items ?? EMPTY_EXS}
              prefs={prefs}
              onTypesChanged={typesApi.reload}
              onSaved={() => {
                setEditing(false);
                setAddingToGoogle(false);
                detailApi.reload();
              }}
              onCancel={() => {
                setEditing(false);
                setAddingToGoogle(false);
              }}
              onDeleted={() => navigate("/trainings")}
            />
          </div>
        )}

        {g && !isVariantB && (
          <div className="act-col act-order-charts">
            <HeartRateSection
              pts={hrPts}
              zones={zones}
              hrMin={detail.heartRate?.min || null}
              hrMax={detail.heartRate?.max || null}
              hlZone={hlZone}
              onZoneHover={setHlZone}
              hoverIdx={hrIsTcx ? hoverIdx : null}
              onHover={hrIsTcx ? setHoverIdx : () => {}}
              prefs={prefs}
            />
            {hasGps && <ElevationSection pts={pts} googleGainMm={g.metricsSummary?.elevationGainMillimeters} hoverIdx={hoverIdx} onHover={setHoverIdx} prefs={prefs} />}
          </div>
        )}
      </div>

      {pairMode && (
        <Modal
          title={t(pairMode === "existing" ? "activity.pair.title_existing" : "activity.pair.title_google")}
          onClose={closePairModal}
        >
          {pairErr && <p className="error">{pairErr}</p>}
          {pairOptions.length === 0 ? (
            <p className="muted">{t(pairMode === "existing" ? "activity.pair.none_existing" : "activity.pair.none_google")}</p>
          ) : (
            <div className="act-pair-list">
              {pairOptions.map((o) => (
                <div key={o.id} className="act-pair-item">
                  <span>{o.label}</span>
                  <button className="btn primary" onClick={() => confirmPair(o.id)}>{t("common.save")}</button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
