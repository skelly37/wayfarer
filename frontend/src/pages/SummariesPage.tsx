import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { addDays, diffDays, fmtDate, todayIso } from "../utils/format";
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
const okDate = (s: string | null): s is string => !!s && ISO.test(s) && !isNaN(new Date(s + "T00:00:00Z").getTime());

const monday = (iso: string) => addDays(iso, -((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7));
const monthStart = (ym: string) => ym + "-01";
const monthEnd = (ym: string) => addDays(addMonths(ym, 1) + "-01", -1);
function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

interface Resolved {
  preset: Preset;
  range: DateRange;
  prevRange: DateRange;
  /** canonical URL params for this state */
  canon: Record<string, string>;
  /** anchor: end date (7d/30d), monday (week), YYYY-MM (month) */
  anchor: string;
  len: number;
}

function resolve(sp: URLSearchParams, today: string): Resolved {
  const p = sp.get("preset");
  const preset: Preset = PRESETS.includes(p as Preset) ? (p as Preset) : "7d";
  const clampDay = (s: string | null) => (okDate(s) ? (s <= today ? s : today) : today);

  if (preset === "7d" || preset === "30d") {
    const n = preset === "7d" ? 7 : 30;
    const end = clampDay(sp.get("date"));
    const from = addDays(end, -(n - 1));
    return {
      preset, anchor: end, len: n,
      range: { from, to: end },
      prevRange: { from: addDays(from, -n), to: addDays(from, -1) },
      canon: end === today ? { preset } : { preset, date: end },
    };
  }
  if (preset === "week") {
    const d = sp.get("date");
    const mon = monday(okDate(d) ? clampDay(d) : today);
    const to = addDays(mon, 6) > today ? today : addDays(mon, 6);
    return {
      preset, anchor: mon, len: 7,
      range: { from: mon, to },
      prevRange: { from: addDays(mon, -7), to: addDays(mon, -1) },
      canon: { preset, date: mon },
    };
  }
  if (preset === "month") {
    const d = sp.get("date");
    const curYm = today.slice(0, 7);
    let ym = d && MONTH.test(d) ? d : okDate(d) ? d.slice(0, 7) : curYm;
    if (isNaN(new Date(monthStart(ym) + "T00:00:00Z").getTime())) ym = curYm;
    if (ym > curYm) ym = curYm;
    const pm = addMonths(ym, -1);
    const end = monthEnd(ym);
    return {
      preset, anchor: ym, len: 0,
      range: { from: monthStart(ym), to: end > today ? today : end },
      prevRange: { from: monthStart(pm), to: monthEnd(pm) },
      canon: { preset, date: ym },
    };
  }
  // custom
  let to = okDate(sp.get("to")) ? clampDay(sp.get("to")) : today;
  let from = okDate(sp.get("from")) ? clampDay(sp.get("from")) : addDays(to, -6);
  if (from > to) [from, to] = [to, from];
  if (diffDays(from, to) + 1 > 365) from = addDays(to, -364);
  if (from === to) from = addDays(to, -1);
  const n = diffDays(from, to) + 1;
  return {
    preset, anchor: to, len: n,
    range: { from, to },
    prevRange: { from: addDays(from, -n), to: addDays(from, -1) },
    canon: { preset, from, to },
  };
}

export default function SummariesPage() {
  const { prefs } = useSettings();
  const today = todayIso(prefs.timezone);
  const [params, setParams] = useSearchParams();
  const r = useMemo(() => resolve(params, today), [params, today]);

  // auto-correct invalid / future / too long URLs (keep ?detail=)
  const canonStr = new URLSearchParams(r.canon).toString();
  useEffect(() => {
    const cur = new URLSearchParams(params);
    const detail = cur.get("detail");
    cur.delete("detail");
    const want = new URLSearchParams(r.canon);
    // omitting `date` for "today" is canonical too
    const same = [...want.keys()].every((k) => cur.get(k) === want.get(k)) && [...cur.keys()].every((k) => want.has(k));
    if (!same) {
      if (detail) want.set("detail", detail);
      setParams(want, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonStr, params.toString()]);

  const go = (canon: Record<string, string>) => setParams(new URLSearchParams(canon));

  const setPreset = (p: Preset) => {
    if (p === r.preset) return;
    const end = r.range.to;
    if (p === "7d" || p === "30d") go(end === today ? { preset: p } : { preset: p, date: end });
    else if (p === "week") go({ preset: p, date: monday(end) });
    else if (p === "month") go({ preset: p, date: end.slice(0, 7) });
    else go({ preset: p, from: r.range.from, to: r.range.to });
  };

  const step = (dir: -1 | 1) => {
    if (r.preset === "7d" || r.preset === "30d" || r.preset === "custom") {
      let end = addDays(r.anchor, dir * r.len);
      if (end > today) end = today;
      if (r.preset === "custom") go({ preset: "custom", from: addDays(end, -(r.len - 1)), to: end });
      else go(end === today ? { preset: r.preset } : { preset: r.preset, date: end });
    } else if (r.preset === "week") go({ preset: "week", date: addDays(r.anchor, dir * 7) });
    else go({ preset: "month", date: addMonths(r.anchor, dir) });
  };
  const nextDisabled =
    r.preset === "week" ? addDays(r.anchor, 7) > today : r.preset === "month" ? r.anchor >= today.slice(0, 7) : r.anchor >= today;

  // custom range draft
  const [draft, setDraft] = useState({ from: r.range.from, to: r.range.to });
  useEffect(() => setDraft({ from: r.range.from, to: r.range.to }), [r.range.from, r.range.to]);
  const draftLen = okDate(draft.from) && okDate(draft.to) ? diffDays(draft.from, draft.to) + 1 : 0;
  const draftOk = draftLen >= 2 && draftLen <= 365 && draft.to <= today;
  const fromMax = addDays(today, -1);
  const toMax = okDate(draft.from) ? (addDays(draft.from, 364) < today ? addDays(draft.from, 364) : today) : today;
  const toMin = okDate(draft.from) ? addDays(draft.from, 1) : undefined;

  const label =
    r.preset === "month"
      ? fmtDate(monthStart(r.anchor), prefs, { year: "numeric", month: "long", day: undefined })
      : `${fmtDate(r.range.from, prefs)} – ${fmtDate(r.range.to, prefs)}`;

  const grid = useGridLayout("dashboard_layout_summaries", DEFAULT_SUMMARIES_LAYOUT);
  const { data, loading, error, reload } = useSummariesData(r.range, r.prevRange);

  return (
    <>
      <div className="page-bar">
        <div className="preset-switch" role="tablist">
          {PRESETS.map((p) => (
            <button key={p} role="tab" aria-selected={p === r.preset} className={p === r.preset ? "active" : ""} onClick={() => setPreset(p)}>
              {t(`summaries.presets.${p}`)}
            </button>
          ))}
        </div>
        <div className="date-nav">
          <button className="btn" onClick={() => step(-1)} aria-label={t("summaries.prev_aria")}>
            ◀
          </button>
          {r.preset === "month" ? (
            <DatePicker
              mode="month"
              value={r.anchor}
              max={today.slice(0, 7)}
              label={label}
              ariaLabel={label}
              onConfirm={(ym) => MONTH.test(ym) && go({ preset: "month", date: ym })}
            />
          ) : r.preset === "week" ? (
            <DatePicker
              mode="date"
              value={r.range.from}
              max={today}
              label={label}
              ariaLabel={label}
              onConfirm={(d) => okDate(d) && go({ preset: "week", date: monday(d) })}
            />
          ) : r.preset === "custom" ? (
            <span className="range-label">{label}</span>
          ) : (
            <DatePicker
              mode="date"
              value={r.anchor}
              max={today}
              label={label}
              ariaLabel={label}
              onConfirm={(d) => okDate(d) && go(d >= today ? { preset: r.preset } : { preset: r.preset, date: d })}
            />
          )}
          <button className="btn" disabled={nextDisabled} onClick={() => step(1)} aria-label={t("summaries.next_aria")}>
            ▶
          </button>
        </div>
        <span className="spacer" />
        <LayoutActions grid={grid} onRefresh={reload} refreshing={loading} />
      </div>
      {r.preset === "custom" && (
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
                  if (!okDate(f)) return { ...d, from: f };
                  const minT = addDays(f, 1);
                  const maxT = addDays(f, 364) < today ? addDays(f, 364) : today;
                  let to = d.to;
                  if (!okDate(to) || to < minT) to = minT;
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
          <button className="btn primary" disabled={!draftOk} onClick={() => go({ preset: "custom", from: draft.from, to: draft.to })}>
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
