import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { addDays, diffDays, formatDate, todayIso } from "../utils/format";
import { useSummariesData } from "../hooks/useSummariesData";
import { TileGrid } from "../components/grid/TileGrid";
import { LayoutActions } from "../components/grid/LayoutActions";
import { useGridLayout } from "../components/grid/useGridLayout";
import { DEFAULT_SUMMARIES_LAYOUT } from "../components/grid/layout";
import { DatePicker } from "../components/DatePicker";
import type { DateRange } from "../tiles/types";
import "../components/grid/grid.css";

type Preset = "7d" | "30d" | "week" | "month" | "custom";
const PRESETS: Preset[] = ["7d", "30d", "week", "month", "custom"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const isValidDate = (s: string | null): s is string => !!s && ISO.test(s) && !isNaN(new Date(s + "T00:00:00Z").getTime());

const monday = (iso: string) => addDays(iso, -((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7));
const monthStart = (yearMonth: string) => yearMonth + "-01";
const monthEnd = (yearMonth: string) => addDays(addMonths(yearMonth, 1) + "-01", -1);
function addMonths(yearMonth: string, n: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

interface Resolved {
  preset: Preset;
  range: DateRange;
  prevRange: DateRange;
  /** canonical URL params for this state */
  canonical: Record<string, string>;
  /** anchor: end date (7d/30d), monday (week), YYYY-MM (month) */
  anchor: string;
  lengthDays: number;
}

function resolve(searchParams: URLSearchParams, today: string): Resolved {
  const presetParam = searchParams.get("preset");
  const preset: Preset = PRESETS.includes(presetParam as Preset) ? (presetParam as Preset) : "7d";
  const clampDay = (s: string | null) => (isValidDate(s) ? (s <= today ? s : today) : today);

  if (preset === "7d" || preset === "30d") {
    const n = preset === "7d" ? 7 : 30;
    const end = clampDay(searchParams.get("date"));
    const from = addDays(end, -(n - 1));
    return {
      preset, anchor: end, lengthDays: n,
      range: { from, to: end },
      prevRange: { from: addDays(from, -n), to: addDays(from, -1) },
      canonical: end === today ? { preset } : { preset, date: end },
    };
  }
  if (preset === "week") {
    const d = searchParams.get("date");
    const mondayDate = monday(isValidDate(d) ? clampDay(d) : today);
    const to = addDays(mondayDate, 6) > today ? today : addDays(mondayDate, 6);
    return {
      preset, anchor: mondayDate, lengthDays: 7,
      range: { from: mondayDate, to },
      prevRange: { from: addDays(mondayDate, -7), to: addDays(mondayDate, -1) },
      canonical: { preset, date: mondayDate },
    };
  }
  if (preset === "month") {
    const d = searchParams.get("date");
    const currentMonth = today.slice(0, 7);
    let yearMonth = d && MONTH.test(d) ? d : isValidDate(d) ? d.slice(0, 7) : currentMonth;
    if (isNaN(new Date(monthStart(yearMonth) + "T00:00:00Z").getTime())) yearMonth = currentMonth;
    if (yearMonth > currentMonth) yearMonth = currentMonth;
    const prevMonth = addMonths(yearMonth, -1);
    const end = monthEnd(yearMonth);
    return {
      preset, anchor: yearMonth, lengthDays: 0,
      range: { from: monthStart(yearMonth), to: end > today ? today : end },
      prevRange: { from: monthStart(prevMonth), to: monthEnd(prevMonth) },
      canonical: { preset, date: yearMonth },
    };
  }
  // custom
  let to = isValidDate(searchParams.get("to")) ? clampDay(searchParams.get("to")) : today;
  let from = isValidDate(searchParams.get("from")) ? clampDay(searchParams.get("from")) : addDays(to, -6);
  if (from > to) [from, to] = [to, from];
  if (diffDays(from, to) + 1 > 365) from = addDays(to, -364);
  if (from === to) from = addDays(to, -1);
  const n = diffDays(from, to) + 1;
  return {
    preset, anchor: to, lengthDays: n,
    range: { from, to },
    prevRange: { from: addDays(from, -n), to: addDays(from, -1) },
    canonical: { preset, from, to },
  };
}

export default function SummariesPage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const [params, setParams] = useSearchParams();
  const resolved = useMemo(() => resolve(params, today), [params, today]);

  // auto-correct invalid / future / too long URLs (keep ?detail=)
  const canonicalQuery = new URLSearchParams(resolved.canonical).toString();
  useEffect(() => {
    const cur = new URLSearchParams(params);
    const detail = cur.get("detail");
    cur.delete("detail");
    const want = new URLSearchParams(resolved.canonical);
    // omitting `date` for "today" is canonical too
    const same = [...want.keys()].every((k) => cur.get(k) === want.get(k)) && [...cur.keys()].every((k) => want.has(k));
    if (!same) {
      if (detail) want.set("detail", detail);
      setParams(want, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalQuery, params.toString()]);

  const go = (canonical: Record<string, string>) => setParams(new URLSearchParams(canonical));

  const setPreset = (p: Preset) => {
    if (p === resolved.preset) return;
    const end = resolved.range.to;
    if (p === "7d" || p === "30d") go(end === today ? { preset: p } : { preset: p, date: end });
    else if (p === "week") go({ preset: p, date: monday(end) });
    else if (p === "month") go({ preset: p, date: end.slice(0, 7) });
    else go({ preset: p, from: resolved.range.from, to: resolved.range.to });
  };

  const step = (dir: -1 | 1) => {
    if (resolved.preset === "7d" || resolved.preset === "30d" || resolved.preset === "custom") {
      let end = addDays(resolved.anchor, dir * resolved.lengthDays);
      if (end > today) end = today;
      if (resolved.preset === "custom") go({ preset: "custom", from: addDays(end, -(resolved.lengthDays - 1)), to: end });
      else go(end === today ? { preset: resolved.preset } : { preset: resolved.preset, date: end });
    } else if (resolved.preset === "week") go({ preset: "week", date: addDays(resolved.anchor, dir * 7) });
    else go({ preset: "month", date: addMonths(resolved.anchor, dir) });
  };
  const nextDisabled =
    resolved.preset === "week"
      ? addDays(resolved.anchor, 7) > today
      : resolved.preset === "month"
        ? resolved.anchor >= today.slice(0, 7)
        : resolved.anchor >= today;

  // custom range draft
  const [draft, setDraft] = useState({ from: resolved.range.from, to: resolved.range.to });
  useEffect(() => setDraft({ from: resolved.range.from, to: resolved.range.to }), [resolved.range.from, resolved.range.to]);
  const draftLengthDays = isValidDate(draft.from) && isValidDate(draft.to) ? diffDays(draft.from, draft.to) + 1 : 0;
  const isDraftValid = draftLengthDays >= 2 && draftLengthDays <= 365 && draft.to <= today;
  const fromMax = addDays(today, -1);
  const toMax = isValidDate(draft.from) ? (addDays(draft.from, 364) < today ? addDays(draft.from, 364) : today) : today;
  const toMin = isValidDate(draft.from) ? addDays(draft.from, 1) : undefined;

  const label =
    resolved.preset === "month"
      ? formatDate(monthStart(resolved.anchor), prefs, { year: "numeric", month: "long", day: undefined })
      : `${formatDate(resolved.range.from, prefs)} – ${formatDate(resolved.range.to, prefs)}`;

  const grid = useGridLayout("dashboard_layout_summaries", DEFAULT_SUMMARIES_LAYOUT);
  const { data, loading, error, reload } = useSummariesData(resolved.range, resolved.prevRange);

  return (
    <>
      <div className="page-bar">
        <div className="preset-switch" role="tablist">
          {PRESETS.map((p) => (
            <button key={p} role="tab" aria-selected={p === resolved.preset} className={p === resolved.preset ? "active" : ""} onClick={() => setPreset(p)}>
              {t(`summaries.presets.${p}`)}
            </button>
          ))}
        </div>
        <div className="date-nav">
          <button className="btn" onClick={() => step(-1)} aria-label={t("summaries.prev_aria")}>
            ◀
          </button>
          {resolved.preset === "month" ? (
            <DatePicker
              mode="month"
              value={resolved.anchor}
              max={today.slice(0, 7)}
              label={label}
              ariaLabel={label}
              onConfirm={(yearMonth) => MONTH.test(yearMonth) && go({ preset: "month", date: yearMonth })}
            />
          ) : resolved.preset === "week" ? (
            <DatePicker
              mode="date"
              value={resolved.range.from}
              max={today}
              label={label}
              ariaLabel={label}
              onConfirm={(d) => isValidDate(d) && go({ preset: "week", date: monday(d) })}
            />
          ) : resolved.preset === "custom" ? (
            <span className="range-label">{label}</span>
          ) : (
            <DatePicker
              mode="date"
              value={resolved.anchor}
              max={today}
              label={label}
              ariaLabel={label}
              onConfirm={(d) => isValidDate(d) && go(d >= today ? { preset: resolved.preset } : { preset: resolved.preset, date: d })}
            />
          )}
          <button className="btn" disabled={nextDisabled} onClick={() => step(1)} aria-label={t("summaries.next_aria")}>
            ▶
          </button>
        </div>
        <span className="spacer" />
        <LayoutActions grid={grid} onRefresh={reload} refreshing={loading} />
      </div>
      {resolved.preset === "custom" && (
        <div className="custom-range">
          <div className="custom-range-field">
            <span className="muted">{t("summaries.date_range.from")}</span>
            <DatePicker
              mode="date"
              value={draft.from}
              max={fromMax}
              ariaLabel={t("summaries.date_range.from")}
              onConfirm={(f) => {
                setDraft((d) => {
                  if (!isValidDate(f)) return { ...d, from: f };
                  const minT = addDays(f, 1);
                  const maxT = addDays(f, 364) < today ? addDays(f, 364) : today;
                  let to = d.to;
                  if (!isValidDate(to) || to < minT) to = minT;
                  if (to > maxT) to = maxT;
                  return { from: f, to };
                });
              }}
            />
          </div>
          <div className="custom-range-field">
            <span className="muted">{t("summaries.date_range.to")}</span>
            <DatePicker
              mode="date"
              value={draft.to}
              min={toMin}
              max={toMax}
              ariaLabel={t("summaries.date_range.to")}
              onConfirm={(to) => setDraft((d) => ({ ...d, to }))}
            />
          </div>
          <button className="btn primary" disabled={!isDraftValid} onClick={() => go({ preset: "custom", from: draft.from, to: draft.to })}>
            {t("summaries.date_range.apply")}
          </button>
          <span className="muted">{t("summaries.date_range.max_range_hint")}</span>
        </div>
      )}
      {error && <p className="error page-error">{t("summaries.load_error")}</p>}
      <TileGrid grid={grid} data={data} />
    </>
  );
}
