import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  placeholder?: string;
  allowClear?: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymKey = (y: number, m: number) => `${y}-${pad(m + 1)}`;

function parseYm(s: string, fallback: string): { y: number; m: number } {
  const src = /^\d{4}-\d{2}/.test(s) ? s : fallback;
  const fallbackYear = new Date().getUTCFullYear();
  const y = Number(src.slice(0, 4));
  const m = Number(src.slice(5, 7)) - 1;
  return { y: isFinite(y) && y > 0 ? y : fallbackYear, m: isFinite(m) && m >= 0 && m <= 11 ? m : 0 };
}

/**
 * Stabilized popover calendar/month picker:
 * - No native <input type="date"> / <input type="month"> (scrolling never mutates the active day).
 * - Selection stays in local draft state until the user clicks OK.
 * - Strictly blocks unavailable months, years, and days (never wraps silently to the previous year).
 */
export function DatePicker({ mode, value, min, max, onConfirm, label, ariaLabel, placeholder, allowClear }: Props) {
  const { prefs } = useSettings();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [view, setView] = useState(() => parseYm(value, max));
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const curYear = new Date().getUTCFullYear();
  const maxYm = /^\d{4}-\d{2}/.test(max) ? max.slice(0, 7) : `${curYear}-12`;
  const maxYear = Number(maxYm.slice(0, 4));
  const maxMonth = Number(maxYm.slice(5, 7)) - 1;

  const minYm = min && /^\d{4}-\d{2}/.test(min) ? min.slice(0, 7) : undefined;
  const minYear = minYm ? Number(minYm.slice(0, 4)) : 1970;
  const minMonth = minYm ? Number(minYm.slice(5, 7)) - 1 : 0;
  const loYm = minYm ?? `${minYear}-01`;

  const valYear = /^\d{4}/.test(value) ? Number(value.slice(0, 4)) : maxYear;
  const startYear = minYm ? Math.min(minYear, maxYear) : Math.min(2015, view.y, valYear, maxYear);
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

  const clampYm = (y: number, m: number): { y: number; m: number } => {
    const clampedY = Math.max(minYear, Math.min(maxYear, y));
    let clampedM = m;
    if (clampedY === maxYear && clampedM > maxMonth) clampedM = maxMonth;
    if (clampedY === minYear && clampedM < minMonth) clampedM = minMonth;
    return { y: clampedY, m: clampedM };
  };

  const openPicker = () => {
    const parsed = parseYm(value, max);
    setDraft(value);
    setView(clampYm(parsed.y, parsed.m));
    setOpen(true);
  };

  const updatePos = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig) return;
    const rect = trig.getBoundingClientRect();
    const pop = popoverRef.current;
    const popW = pop?.offsetWidth || 290;
    const popH = pop?.offsetHeight || 300;
    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - 12 && rect.top - 6 - popH >= 12) {
      top = rect.top - 6 - popH;
    }
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popW - 12));
    setPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, view.y, view.m, updatePos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const isMonthDisabled = (y: number, m: number) => {
    const ym = ymKey(y, m);
    return ym > maxYm || ym < loYm;
  };

  const viewYm = ymKey(view.y, view.m);
  const prevMonthDisabled = viewYm <= loYm;
  const nextMonthDisabled = viewYm >= maxYm;

  const shiftMonth = (dir: -1 | 1) => {
    const d = new Date(Date.UTC(view.y, view.m + dir, 1));
    const ny = d.getUTCFullYear();
    const nm = d.getUTCMonth();
    if (isMonthDisabled(ny, nm)) return;
    setView({ y: ny, m: nm });
  };

  const prevYearDisabled = view.y <= minYear;
  const nextYearDisabled = view.y >= maxYear;
  const shiftYear = (dir: -1 | 1) => {
    const ny = view.y + dir;
    if (ny < minYear || ny > maxYear) return;
    setView(clampYm(ny, view.m));
  };

  const isDraftValid =
    mode === "month"
      ? /^\d{4}-\d{2}$/.test(draft) && draft <= maxYm && (!minYm || draft >= minYm)
      : /^\d{4}-\d{2}-\d{2}$/.test(draft) && draft <= max && (!min || draft >= min);

  const hasValidValue =
    mode === "month"
      ? /^\d{4}-\d{2}$/.test(value) && !isNaN(Date.parse(`${value}-01T00:00:00Z`))
      : /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(`${value}T00:00:00Z`));
  const displayLabel =
    label ??
    (hasValidValue
      ? mode === "month"
        ? fmtDate(value + "-01", prefs, { year: "numeric", month: "long", day: undefined })
        : fmtDate(value, prefs)
      : placeholder ?? t("common.date_picker.placeholder"));

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();

  return (
    <div className="dp-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn dp-trigger"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-expanded={open}
        aria-label={ariaLabel ?? displayLabel}
      >
        <span>{displayLabel}</span>
        <span className="dp-caret" aria-hidden="true">▾</span>
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="dp-popover"
            role="dialog"
            aria-label={ariaLabel ?? displayLabel}
            style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
          >
            {mode === "date" ? (
              <>
                <div className="dp-head">
                  <button
                    type="button"
                    className="btn dp-nav"
                    disabled={prevMonthDisabled}
                    onClick={() => shiftMonth(-1)}
                    aria-label={t("common.date_picker.prev")}
                  >
                    ◀
                  </button>
                  <div className="dp-selects">
                    <select
                      value={view.m}
                      aria-label={t("common.date_picker.month")}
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
                      aria-label={t("common.date_picker.year")}
                      onChange={(e) => setView(clampYm(Number(e.target.value), view.m))}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn dp-nav"
                    disabled={nextMonthDisabled}
                    onClick={() => shiftMonth(1)}
                    aria-label={t("common.date_picker.next")}
                  >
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
                  <button
                    type="button"
                    className="btn dp-nav"
                    disabled={prevYearDisabled}
                    onClick={() => shiftYear(-1)}
                    aria-label={t("common.date_picker.prev")}
                  >
                    ◀
                  </button>
                  <div className="dp-selects">
                    <select
                      value={view.y}
                      aria-label={t("common.date_picker.year")}
                      onChange={(e) => setView(clampYm(Number(e.target.value), view.m))}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn dp-nav"
                    disabled={nextYearDisabled}
                    onClick={() => shiftYear(1)}
                    aria-label={t("common.date_picker.next")}
                  >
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
              {allowClear && (value || draft) && (
                <button
                  type="button"
                  className="btn dp-clear"
                  onClick={() => {
                    onConfirm("");
                    setOpen(false);
                  }}
                >
                  {t("common.date_picker.clear")}
                </button>
              )}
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
          </div>,
          document.body,
        )}
    </div>
  );
}
