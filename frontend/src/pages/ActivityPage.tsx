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
import {
  activeSeconds,
  elevationStats,
  formatHoursMinutesSeconds,
  formatMinutesSeconds,
  isStrengthTraining,
  timeOf,
  toTimedTrackPoints,
} from "../components/activity/helpers";
import { Modal } from "../components/Modal";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import {
  dayOf,
  formatAverage,
  formatDate,
  formatDistanceMm,
  formatElevationMeters,
  formatNumber,
  formatTime,
  formatTimeWithSeconds,
  todayIso,
  zonedToUtcIso,
} from "../utils/format";
import { parseHrZones } from "../utils/heartRate";

const EMPTY_TYPES: TrainingType[] = [];
const EMPTY_EXERCISES: ExerciseName[] = [];

function eventLabel(raw: string): string {
  const upper = raw.toUpperCase();
  if (upper.includes("START")) return t("activity.time.event_start");
  if (upper.includes("PAUSE")) return t("activity.time.event_pause");
  if (upper.includes("RESUME")) return t("activity.time.event_resume");
  if (upper.includes("STOP")) return t("activity.time.event_stop");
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
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [highlightedZone, setHighlightedZone] = useState<string | null>(null);
  const modalParam = searchParams.get("modal");
  const pairMode = modalParam === "pair-existing" ? "existing" : modalParam === "pair-google" ? "google" : null;
  const [pairOptions, setPairOptions] = useState<{ id: string; label: string }[]>([]);
  const [pairError, setPairError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const openPairModal = (mode: "existing" | "google") => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("modal", mode === "existing" ? "pair-existing" : "pair-google");
    setSearchParams(nextParams);
  };
  const closePairModal = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("modal");
    setSearchParams(nextParams, { replace: true });
  };

  const detailApi = useApi<ActivityDetail | null>(
    (force) =>
      isNew
        ? Promise.resolve(null)
        : getJson<ActivityDetail>(`/api/v1/activities/${encodeURIComponent(id!)}`, { refresh: force ? "true" : undefined }),
    [id, isNew],
  );
  const typesApi = useApi(() => getJson<{ items: TrainingType[] }>("/api/v1/gymDictionaries/types"), []);
  const exercisesApi = useApi(() => getJson<{ items: ExerciseName[] }>("/api/v1/gymDictionaries/exercises"), []);

  const detail = detailApi.data;
  const activityDay = detail ? dayOf(detail.startTime, prefs.timezone) : null;

  const trackPoints = useMemo(() => toTimedTrackPoints(detail?.track ?? []), [detail?.track]);
  const hasTcxHeartRate = useMemo(() => trackPoints.some((point) => point.heartRate > 0), [trackPoints]);
  const heartRatePoints = useMemo(() => {
    if (hasTcxHeartRate) return trackPoints;
    const readings = detail?.heartRate?.readings ?? [];
    if (!detail?.google || !readings.length) return [];
    return readings
      .filter((reading) => reading.average > 0)
      .map((reading) => {
        const startMs = new Date(reading.start).getTime();
        const endMs = new Date(reading.end).getTime();
        const duration = (endMs - startMs) / 1000;
        return {
          time: reading.start,
          latitude: 0,
          longitude: 0,
          altitude: 0,
          heartRate: reading.average,
          minHr: reading.min || reading.average,
          maxHr: reading.max || reading.average,
          ms: startMs,
          durationSec: isFinite(duration) && duration > 0 ? duration : 60,
        };
      });
  }, [hasTcxHeartRate, trackPoints, detail?.google, detail?.heartRate]);
  const zones = useMemo(() => parseHrZones(detail?.heartRate?.zones), [detail?.heartRate?.zones]);
  const elevationSummary = useMemo(
    () => elevationStats(trackPoints, detail?.google?.metricsSummary?.elevationGainMillimeters),
    [trackPoints, detail?.google],
  );

  if (!isNew && detailApi.loading && !detail) {
    return <p className="muted">{t("activity.loading")}</p>;
  }
  if (!isNew && detailApi.error) {
    const notFound = detailApi.error instanceof ApiError && detailApi.error.status === 404;
    return (
      <div className="activity-card">
        <h1>{t(notFound ? "activity.not_found" : "activity.load_error")}</h1>
        {notFound && <p className="muted">{t("activity.not_found_hint")}</p>}
        <div><Link className="btn" to="/trainings">← {t("activity.back_to_trainings")}</Link></div>
      </div>
    );
  }

  // New standalone training mode
  if (isNew) {
    const queryDate = searchParams.get("date");
    const initDay = queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate) && queryDate <= today ? queryDate : today;
    const initTime = initDay === today ? timeOf(new Date().toISOString(), prefs.timezone) : "23:59";
    const initGoogleId = searchParams.get("googleId");
    return (
      <div className="activity-page">
        <div className="activity-header">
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
          exercises={exercisesApi.data?.items ?? EMPTY_EXERCISES}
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

  const googleExercise = detail.google;
  const gymTraining = detail.training;
  const hasGps = !!googleExercise?.exerciseMetadata?.hasGps && trackPoints.some((point) => point.latitude !== 0 || point.longitude !== 0);
  const showTraining = !!gymTraining || addingToGoogle;
  const isVariantA = !!googleExercise && hasGps && !showTraining;
  const isVariantB = !!googleExercise && showTraining;
  const isVariantD = !googleExercise && !!gymTraining;

  const times = googleExercise ? activeSeconds(googleExercise) : null;
  const distanceMm = googleExercise?.metricsSummary?.distanceMillimeters ?? null;
  const stepsCount = googleExercise?.metricsSummary?.steps != null && googleExercise.metricsSummary.steps !== "" ? Number(googleExercise.metricsSummary.steps) : null;
  const swimLengths = googleExercise?.metricsSummary?.totalSwimLengths ?? null;
  const poolLengthMm =
    googleExercise?.exerciseMetadata?.poolLengthMillimeters != null && googleExercise.exerciseMetadata.poolLengthMillimeters !== ""
      ? Number(googleExercise.exerciseMetadata.poolLengthMillimeters)
      : null;
  const elevationGainMm = googleExercise?.metricsSummary?.elevationGainMillimeters ?? null;
  const isSwim =
    swimLengths != null ||
    (poolLengthMm != null && poolLengthMm > 0) ||
    (googleExercise?.exerciseType || "").toUpperCase().includes("SWIM");
  const paceUnitMm = isSwim
    ? prefs.units === "metric" ? 100_000 : 91_440
    : prefs.units === "metric" ? 1e6 : 1609344;
  const paceSeconds = distanceMm && distanceMm > 0 && times && times.active > 0
    ? times.active / (distanceMm / paceUnitMm)
    : null;
  const speedValue = distanceMm && distanceMm > 0 && times && times.active > 0
    ? (prefs.units === "metric" ? distanceMm / 1e6 : distanceMm / 1609344) / (times.active / 3600)
    : null;

  const paceLabelKey = isSwim
    ? prefs.units === "metric" ? "activity.distance.pace_100m" : "activity.distance.pace_100yd"
    : prefs.units === "metric" ? "activity.distance.pace_km" : "activity.distance.pace_mi";

  const metrics: { label: string; value: string }[] = [];
  if (distanceMm != null) metrics.push({ label: t("activity.distance.distance"), value: formatDistanceMm(distanceMm, prefs) });
  if (stepsCount != null && isFinite(stepsCount)) metrics.push({ label: t("activity.distance.steps_total"), value: formatNumber(stepsCount, prefs, 0) });
  if (swimLengths != null) metrics.push({ label: t("activity.distance.swim_lengths"), value: formatNumber(swimLengths, prefs, 0) });
  if (poolLengthMm != null && isFinite(poolLengthMm) && poolLengthMm > 0) {
    metrics.push({
      label: t("activity.distance.pool_length"),
      value: prefs.units === "metric" ? `${formatAverage(poolLengthMm / 1000, prefs, 2)} m` : `${formatAverage(poolLengthMm / 914.4, prefs, 2)} yd`,
    });
  }
  if (!hasGps && elevationGainMm != null) {
    metrics.push({ label: t("activity.distance.elevation_gain"), value: `+${formatElevationMeters(elevationGainMm / 1000, prefs)}` });
  }
  if (paceSeconds != null) metrics.push({ label: t(paceLabelKey), value: formatMinutesSeconds(paceSeconds) });
  if (speedValue != null) {
    metrics.push({
      label: t(prefs.units === "metric" ? "activity.distance.speed_km" : "activity.distance.speed_mi"),
      value: formatAverage(speedValue, prefs),
    });
  }

  const openPairExisting = async () => {
    if (!activityDay) return;
    setPairError(null);
    const response = await getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: activityDay, to: activityDay });
    setPairOptions(
      response.items
        .filter((item) => !item.googleActivityId)
        .map((item) => ({ id: String(item.id), label: `${item.typeName} (${formatTime(item.startedAt, prefs)})` })),
    );
    openPairModal("existing");
  };

  const openPairGoogle = async () => {
    if (!activityDay) return;
    setPairError(null);
    const [summary, linked] = await Promise.all([
      getJson<DailySummary>(`/api/v1/dailySummary/${activityDay}`),
      getJson<{ items: TrainingListItem[] }>("/api/v1/gymTrainings", { from: activityDay, to: activityDay }),
    ]);
    const usedIds = new Set(linked.items.map((item) => item.googleActivityId).filter((value): value is string => !!value));
    setPairOptions(
      (summary.exercises ?? [])
        .filter((exercise: GoogleExerciseSummary) => isStrengthTraining(exercise) && !exercise.exerciseMetadata?.hasGps && !usedIds.has(exercise.id))
        .map((exercise: GoogleExerciseSummary) => ({
          id: exercise.id,
          label: `${exercise.displayName || exercise.exerciseType} (${formatTime(exercise.interval.startTime, prefs)})`,
        })),
    );
    openPairModal("google");
  };

  const confirmPair = async (chosenId: string) => {
    setPairError(null);
    try {
      if (pairMode === "existing" && googleExercise) {
        const linkedDetail = await getJson<ActivityDetail>(`/api/v1/activities/t-${chosenId}`);
        if (!linkedDetail.training) return;
        const existingTraining = linkedDetail.training;
        await sendJson("PUT", `/api/v1/gymTrainings/${existingTraining.id}`, {
          trainingTypeId: existingTraining.trainingTypeId,
          startedAt: existingTraining.startedAt,
          googleActivityId: detail.id,
          notes: existingTraining.notes,
          exercises: existingTraining.exercises.map(({ id: _id, exerciseName: _, suggestedBefore: _sb, ...rest }) => rest),
        });
        closePairModal();
        detailApi.reload();
      } else if (pairMode === "google" && gymTraining) {
        await sendJson("PUT", `/api/v1/gymTrainings/${gymTraining.id}`, {
          trainingTypeId: gymTraining.trainingTypeId,
          startedAt: gymTraining.startedAt,
          googleActivityId: chosenId,
          notes: gymTraining.notes,
          exercises: gymTraining.exercises.map(({ id: _id, exerciseName: _, suggestedBefore: _sb, ...rest }) => rest),
        });
        closePairModal();
        navigate(`/activities/${encodeURIComponent(chosenId)}`, { replace: true });
      }
    } catch {
      setPairError(t("activity.pair.error"));
    }
  };

  const refreshAll = () => {
    detailApi.reload();
  };

  const handleExport = async (path: string, fallbackName: string) => {
    setExportError(null);
    try {
      await downloadFile(path, fallbackName);
    } catch {
      setExportError(t("common.error"));
    }
  };

  return (
    <div className="activity-page">
      <header className="activity-header">
        <div>
          <h1>{gymTraining ? "🏋️ " : hasGps ? "📍 " : "⌚ "}{detail.name}</h1>
          <div className="activity-meta">
            <span>📅 {formatDate(detail.startTime, prefs)}{isVariantD ? ` • ${formatTime(detail.startTime, prefs)}` : ""}</span>
            <span>⌚ {detail.source === "Manual entry" ? t("activity.header.manual_source") : detail.source || t("activity.header.manual_source")}</span>
          </div>
        </div>
        <div className="activity-actions">
          {googleExercise && !gymTraining && !hasGps && !addingToGoogle && (
            <>
              <button className="btn primary" onClick={() => { setAddingToGoogle(true); setEditing(true); }}>
                + {t("activity.header.add_training")}
              </button>
              <button className="btn" onClick={openPairExisting}>🔗 {t("activity.header.pair_training")}</button>
            </>
          )}
          {gymTraining && !editing && (
            <button className="btn primary" onClick={() => setEditing(true)}>✎ {t("activity.header.edit_training")}</button>
          )}
          {isVariantD && (
            <button className="btn" onClick={openPairGoogle}>🔗 {t("activity.header.pair_google")}</button>
          )}
          {googleExercise && hasGps && (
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
          {googleExercise && (
            <button className="btn" onClick={refreshAll}>↻ {t("activity.header.refresh")}</button>
          )}
        </div>
      </header>
      {exportError && <p className="error">{exportError}</p>}

      {googleExercise && (
        <div className={`activity-top-grid${!isVariantB && metrics.length === 0 ? " is-wide" : ""}`}>
          <section className="activity-card">
            <h2>{t("activity.time.title")}</h2>
            <div className="activity-metrics-grid">
              <div><div className="activity-metric-label">{t("activity.time.start")}</div><div className="activity-metric-value">{formatTimeWithSeconds(googleExercise.interval.startTime, prefs)}</div></div>
              <div><div className="activity-metric-label">{t("activity.time.stop")}</div><div className="activity-metric-value">{formatTimeWithSeconds(googleExercise.interval.endTime, prefs)}</div></div>
              <div><div className="activity-metric-label">{t("activity.time.total_duration")}</div><div className="activity-metric-value">{formatHoursMinutesSeconds(times?.total)}</div></div>
              <div><div className="activity-metric-label">{t("activity.time.active_duration")}</div><div className="activity-metric-value">{formatHoursMinutesSeconds(times?.active)}</div></div>
            </div>
            {googleExercise.exerciseEvents && googleExercise.exerciseEvents.length > 0 && (
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{t("activity.time.events")}</div>
                <div className="activity-events">
                  {[...googleExercise.exerciseEvents]
                    .sort((a, b) => a.eventTime.localeCompare(b.eventTime))
                    .map((exerciseEvent, index) => (
                      <span key={index} className="activity-event-badge">
                        {formatTime(exerciseEvent.eventTime, prefs)} {eventLabel(exerciseEvent.exerciseEventType)}
                      </span>
                    ))}
                </div>
              </div>
            )}
          </section>

          {isVariantB ? (
            <HeartRateSection
              points={heartRatePoints}
              zones={zones}
              hrMin={detail.heartRate?.min || null}
              hrMax={detail.heartRate?.max || null}
              highlightedZone={highlightedZone}
              onZoneHover={setHighlightedZone}
              hoverIndex={hasTcxHeartRate ? hoverIndex : null}
              onHover={hasTcxHeartRate ? setHoverIndex : () => {}}
              prefs={prefs}
            />
          ) : (
            metrics.length > 0 && (
              <section className="activity-card">
                <h2>{t("activity.distance.title")}</h2>
                <div className="activity-metrics-grid">
                  {metrics.map((metric) => (
                    <div key={metric.label}><div className="activity-metric-label">{metric.label}</div><div className="activity-metric-value">{metric.value}</div></div>
                  ))}
                </div>
              </section>
            )
          )}
        </div>
      )}

      {/* Variants A / B / C / D */}
      <div className={`activity-main-grid${!isVariantA ? " is-wide" : ""}`}>
        {isVariantA && (
          <div className="activity-column activity-order-left">
            <ActivityMap
              points={trackPoints}
              zones={zones}
              highlightedZone={highlightedZone}
              maxElevationIndex={elevationSummary?.maxIdx ?? null}
              hoverIndex={hoverIndex}
              onHover={setHoverIndex}
              prefs={prefs}
            />
          </div>
        )}

        {(isVariantB || isVariantD) && (
          <div className="activity-column activity-order-left">
            <GymTrainingPanel
              training={gymTraining}
              editing={editing}
              googleActivityId={googleExercise ? detail.id : null}
              defaultStartedAt={detail.startTime}
              types={typesApi.data?.items ?? EMPTY_TYPES}
              exercises={exercisesApi.data?.items ?? EMPTY_EXERCISES}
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

        {googleExercise && !isVariantB && (
          <div className="activity-column activity-order-charts">
            <HeartRateSection
              points={heartRatePoints}
              zones={zones}
              hrMin={detail.heartRate?.min || null}
              hrMax={detail.heartRate?.max || null}
              highlightedZone={highlightedZone}
              onZoneHover={setHighlightedZone}
              hoverIndex={hasTcxHeartRate ? hoverIndex : null}
              onHover={hasTcxHeartRate ? setHoverIndex : () => {}}
              prefs={prefs}
            />
            {hasGps && (
              <ElevationSection
                points={trackPoints}
                googleGainMm={googleExercise.metricsSummary?.elevationGainMillimeters}
                hoverIndex={hoverIndex}
                onHover={setHoverIndex}
                prefs={prefs}
              />
            )}
          </div>
        )}
      </div>

      {pairMode && (
        <Modal
          title={t(pairMode === "existing" ? "activity.pair.title_existing" : "activity.pair.title_google")}
          onClose={closePairModal}
        >
          {pairError && <p className="error">{pairError}</p>}
          {pairOptions.length === 0 ? (
            <p className="muted">{t(pairMode === "existing" ? "activity.pair.none_existing" : "activity.pair.none_google")}</p>
          ) : (
            <div className="activity-pair-list">
              {pairOptions.map((option) => (
                <div key={option.id} className="activity-pair-item">
                  <span>{option.label}</span>
                  <button className="btn primary" onClick={() => confirmPair(option.id)}>{t("common.save")}</button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
