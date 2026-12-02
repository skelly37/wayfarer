import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { fmtDate } from "../utils/format";
import "./DatePicker.css";

interface Props {
  mode: "date" | "month";
  value: string;
  min?: string;
  max: string;
  onConfirm: (val: string) => void;
  label?: string;
  ariaLabel?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

function parseYm(s: string, fallback: string): { y: number; m: number } {
  const src = /^\d{4}-\d{2}/.test(s) ? s : fallback;
  const y = Number(src.slice(0, 4));
  const m = Number(src.slice(5, 7)) - 1;
  return { y: isFinite(y) ? y : 2026, m: isFinite(m) && m >= 0 && m <= 11 ? m : 0 };
}

/**
 * Stabilized popover calendar/month picker:
 * - No native <input type="date"> / <input type="month"> (scrolling never mutates the active day).
 * - Selection stays in local draft state until the user clicks OK.
 * - Strictly blocks unavailable months, years, and days (never wraps silently to the previous year).
 */
export function DatePicker({ mode, value, min, max, onConfirm, label, ariaLabel }: Props) {
  const { prefs } = useSettings();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [view, setView] = useState(() => parseYm(value, max));
  const wrapRef = useRef<HTMLDivElement>(null);

  const maxYm = max.slice(0, 7);
  const maxYear = Number(maxYm.slice(0, 4));
  const maxMonth = Number(maxYm.slice(5, 7)) - 1;

  const minYm = min ? min.slice(0, 7) : undefined;
  const minYear = minYm ? Number(minYm.slice(0, 4)) : 2015;
  const minMonth = minYm ? Number(minYm.slice(5, 7)) - 1 : 0;

  const startYear = Math.min(minYear, Number(value.slice(0, 4)) || maxYear, maxYear);
  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = startYear; y <= maxYear; y++) out.push(y);
    return out;
  }, [startYear, maxYear]);

  const monthNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(prefs.locale, { month: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2024, m, 1))));
  }, [prefs.locale]);

  const shortMonthNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(prefs.locale, { month: "short", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2024, m, 1))));
  }, [prefs.locale]);

  const dowLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(prefs.locale, { weekday: "narrow", timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i))));
  }, [prefs.locale]);

  const openPicker = () => {
    setDraft(value);
    setView(parseYm(value, max));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const clampYm = (y: number, m: number): { y: number; m: number } => {
    const clampedY = Math.max(startYear, Math.min(maxYear, y));
    let clampedM = m;
    if (clampedY === maxYear && clampedM > maxMonth) clampedM = maxMonth;
    if (minYm && clampedY === minYear && clampedM < minMonth) clampedM = minMonth;
    return { y: clampedY, m: clampedM };
  };

  const viewYm = `${view.y}-${pad(view.m + 1)}`;
  const prevMonthDisabled = minYm ? viewYm <= minYm : view.y <= startYear && view.m <= 0;
  const nextMonthDisabled = viewYm >= maxYm;

  const shiftMonth = (dir: -1 | 1) => {
    const d = new Date(Date.UTC(view.y, view.m + dir, 1));
    const ny = d.getUTCFullYear();
    const nm = d.getUTCMonth();
    const nYm = `${ny}-${pad(nm + 1)}`;
    if (nYm > maxYm || (minYm && nYm < minYm) || ny < startYear) return;
    setView({ y: ny, m: nm });
  };

  const prevYearDisabled = view.y <= startYear;
  const nextYearDisabled = view.y >= maxYear;
  const shiftYear = (dir: -1 | 1) => {
    const ny = view.y + dir;
    if (ny < startYear || ny > maxYear) return;
    setView(clampYm(ny, view.m));
  };

  const isMonthDisabled = (y: number, m: number) => {
    const ym = `${y}-${pad(m + 1)}`;
    if (ym > maxYm) return true;
    if (minYm && ym < minYm) return true;
    return false;
  };

  const isDraftValid =
    mode === "month"
      ? /^\d{4}-\d{2}$/.test(draft) && draft <= maxYm && (!minYm || draft >= minYm)
      : /^\d{4}-\d{2}-\d{2}$/.test(draft) && draft <= max && (!min || draft >= min);

  const displayLabel =
    label ??
    (mode === "month"
      ? fmtDate(value + "-01", prefs, { year: "numeric", month: "long", day: undefined })
      : fmtDate(value, prefs));

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();

  return (
    <div className="dp-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn dp-trigger"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-expanded={open}
        aria-label={ariaLabel ?? displayLabel}
      >
        <span>{displayLabel}</span>
        <span className="dp-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="dp-popover" role="dialog" aria-label={ariaLabel ?? displayLabel}>
          {mode === "date" ? (
            <>
              <div className="dp-head">
                <button type="button" className="btn dp-nav" disabled={prevMonthDisabled} onClick={() => shiftMonth(-1)} aria-label={t("summaries.prev_aria")}>
                  ◀
                </button>
                <div className="dp-selects">
                  <select
                    value={view.m}
                    aria-label="Month"
                    onChange={(e) => {
                      const nm = Number(e.target.value);
                      if (!isMonthDisabled(view.y, nm)) setView({ y: view.y, m: nm });
                    }}
                  >
                    {monthNames.map((name, m) => (
                      <option key={m} value={m} disabled={isMonthDisabled(view.y, m)}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={view.y}
                    aria-label="Year"
                    onChange={(e) => setView(clampYm(Number(e.target.value), view.m))}
                  >
                    {years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="button" className="btn dp-nav" disabled={nextMonthDisabled} onClick={() => shiftMonth(1)} aria-label={t("summaries.next_aria")}>
                  ▶
                </button>
              </div>
              <div className="dp-grid">
                {dowLabels.map((d, i) => (
                  <span key={i} className="dp-dow">{d}</span>
                ))}
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`e-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const iso = `${view.y}-${pad(view.m + 1)}-${pad(i + 1)}`;
                  const disabled = iso > max || (!!min && iso < min);
                  const selected = draft === iso;
                  const current = value === iso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={disabled}
                      className={`dp-day${selected ? " sel" : ""}${current && !selected ? " cur" : ""}`}
                      onClick={() => !disabled && setDraft(iso)}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="dp-head">
                <button type="button" className="btn dp-nav" disabled={prevYearDisabled} onClick={() => shiftYear(-1)} aria-label={t("summaries.prev_aria")}>
                  ◀
                </button>
                <div className="dp-selects">
                  <select
                    value={view.y}
                    aria-label="Year"
                    onChange={(e) => setView(clampYm(Number(e.target.value), view.m))}
                  >
                    {years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="button" className="btn dp-nav" disabled={nextYearDisabled} onClick={() => shiftYear(1)} aria-label={t("summaries.next_aria")}>
                  ▶
                </button>
              </div>
              <div className="dp-months">
                {shortMonthNames.map((name, m) => {
                  const ym = `${view.y}-${pad(m + 1)}`;
                  const disabled = isMonthDisabled(view.y, m);
                  const selected = draft === ym;
                  const current = value === ym;
                  return (
                    <button
                      key={ym}
                      type="button"
                      disabled={disabled}
                      className={`dp-month${selected ? " sel" : ""}${current && !selected ? " cur" : ""}`}
                      onClick={() => !disabled && setDraft(ym)}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="dp-foot">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!isDraftValid}
              onClick={() => {
                if (!isDraftValid) return;
                onConfirm(draft);
                setOpen(false);
              }}
            >
              {t("common.ok")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
