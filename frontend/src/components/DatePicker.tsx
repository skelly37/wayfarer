import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useSettings } from "../settings/SettingsContext";
import { formatDate } from "../utils/format";
import "./DatePicker.css";

interface Props {
  mode: "date" | "month";
  value: string;
  min?: string;
  max: string;
  onConfirm: (nextValue: string) => void;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  allowClear?: boolean;
}

const padTwoDigits = (value: number) => String(value).padStart(2, "0");
const yearMonthKey = (year: number, month: number) => `${year}-${padTwoDigits(month + 1)}`;

function parseYearMonth(raw: string, fallback: string): { year: number; month: number } {
  const source = /^\d{4}-\d{2}/.test(raw) ? raw : fallback;
  const fallbackYear = new Date().getUTCFullYear();
  const year = Number(source.slice(0, 4));
  const month = Number(source.slice(5, 7)) - 1;
  return {
    year: isFinite(year) && year > 0 ? year : fallbackYear,
    month: isFinite(month) && month >= 0 && month <= 11 ? month : 0,
  };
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
  const [view, setView] = useState(() => parseYearMonth(value, max));
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const currentYear = new Date().getUTCFullYear();
  const maxYearMonth = /^\d{4}-\d{2}/.test(max) ? max.slice(0, 7) : `${currentYear}-12`;
  const maxYear = Number(maxYearMonth.slice(0, 4));
  const maxMonth = Number(maxYearMonth.slice(5, 7)) - 1;

  const minYearMonth = min && /^\d{4}-\d{2}/.test(min) ? min.slice(0, 7) : undefined;
  const minYear = minYearMonth ? Number(minYearMonth.slice(0, 4)) : 1970;
  const minMonth = minYearMonth ? Number(minYearMonth.slice(5, 7)) - 1 : 0;
  const lowerYearMonth = minYearMonth ?? `${minYear}-01`;

  const valueYear = /^\d{4}/.test(value) ? Number(value.slice(0, 4)) : maxYear;
  const startYear = minYearMonth ? Math.min(minYear, maxYear) : Math.min(2015, view.year, valueYear, maxYear);
  const years = useMemo(() => {
    const out: number[] = [];
    for (let year = startYear; year <= maxYear; year++) out.push(year);
    return out;
  }, [startYear, maxYear]);

  const monthNames = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(prefs.locale, { month: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, month) => formatter.format(new Date(Date.UTC(2024, month, 1))));
  }, [prefs.locale]);

  const shortMonthNames = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(prefs.locale, { month: "short", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, month) => formatter.format(new Date(Date.UTC(2024, month, 1))));
  }, [prefs.locale]);

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(prefs.locale, { weekday: "narrow", timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(Date.UTC(2024, 0, 1 + index))));
  }, [prefs.locale]);

  const clampYearMonth = (year: number, month: number): { year: number; month: number } => {
    const clampedYear = Math.max(minYear, Math.min(maxYear, year));
    let clampedMonth = month;
    if (clampedYear === maxYear && clampedMonth > maxMonth) clampedMonth = maxMonth;
    if (clampedYear === minYear && clampedMonth < minMonth) clampedMonth = minMonth;
    return { year: clampedYear, month: clampedMonth };
  };

  const openPicker = () => {
    const parsed = parseYearMonth(value, max);
    setDraft(value);
    setView(clampYearMonth(parsed.year, parsed.month));
    setOpen(true);
  };

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popover = popoverRef.current;
    const popoverWidth = popover?.offsetWidth || 290;
    const popoverHeight = popover?.offsetHeight || 300;
    let top = rect.bottom + 6;
    if (top + popoverHeight > window.innerHeight - 12 && rect.top - 6 - popoverHeight >= 12) {
      top = rect.top - 6 - popoverHeight;
    }
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popoverWidth - 12));
    setPosition((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, view.year, view.month, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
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

  const isMonthDisabled = (year: number, month: number) => {
    const key = yearMonthKey(year, month);
    return key > maxYearMonth || key < lowerYearMonth;
  };

  const viewYearMonth = yearMonthKey(view.year, view.month);
  const prevMonthDisabled = viewYearMonth <= lowerYearMonth;
  const nextMonthDisabled = viewYearMonth >= maxYearMonth;

  const shiftMonth = (direction: -1 | 1) => {
    const nextDate = new Date(Date.UTC(view.year, view.month + direction, 1));
    const nextYear = nextDate.getUTCFullYear();
    const nextMonth = nextDate.getUTCMonth();
    if (isMonthDisabled(nextYear, nextMonth)) return;
    setView({ year: nextYear, month: nextMonth });
  };

  const prevYearDisabled = view.year <= minYear;
  const nextYearDisabled = view.year >= maxYear;
  const shiftYear = (direction: -1 | 1) => {
    const nextYear = view.year + direction;
    if (nextYear < minYear || nextYear > maxYear) return;
    setView(clampYearMonth(nextYear, view.month));
  };

  const isDraftValid =
    mode === "month"
      ? /^\d{4}-\d{2}$/.test(draft) && draft <= maxYearMonth && (!minYearMonth || draft >= minYearMonth)
      : /^\d{4}-\d{2}-\d{2}$/.test(draft) && draft <= max && (!min || draft >= min);

  const hasValidValue =
    mode === "month"
      ? /^\d{4}-\d{2}$/.test(value) && !isNaN(Date.parse(`${value}-01T00:00:00Z`))
      : /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(`${value}T00:00:00Z`));
  const displayLabel =
    label ??
    (hasValidValue
      ? mode === "month"
        ? formatDate(value + "-01", prefs, { year: "numeric", month: "long", day: undefined })
        : formatDate(value, prefs)
      : placeholder ?? t("common.date_picker.placeholder"));

  const firstDay = new Date(Date.UTC(view.year, view.month, 1));
  const offset = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();

  return (
    <div className="date-picker" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn date-picker-trigger"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-expanded={open}
        aria-label={ariaLabel ?? displayLabel}
      >
        <span>{displayLabel}</span>
        <span className="date-picker-caret" aria-hidden="true">▾</span>
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="date-picker-popover"
            role="dialog"
            aria-label={ariaLabel ?? displayLabel}
            style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: "hidden" }}
          >
            {mode === "date" ? (
              <>
                <div className="date-picker-header">
                  <button
                    type="button"
                    className="btn date-picker-nav"
                    disabled={prevMonthDisabled}
                    onClick={() => shiftMonth(-1)}
                    aria-label={t("common.date_picker.prev")}
                  >
                    ◀
                  </button>
                  <div className="date-picker-selects">
                    <select
                      value={view.month}
                      aria-label={t("common.date_picker.month")}
                      onChange={(event) => {
                        const nextMonth = Number(event.target.value);
                        if (!isMonthDisabled(view.year, nextMonth)) setView({ year: view.year, month: nextMonth });
                      }}
                    >
                      {monthNames.map((name, month) => (
                        <option key={month} value={month} disabled={isMonthDisabled(view.year, month)}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={view.year}
                      aria-label={t("common.date_picker.year")}
                      onChange={(event) => setView(clampYearMonth(Number(event.target.value), view.month))}
                    >
                      {years.map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn date-picker-nav"
                    disabled={nextMonthDisabled}
                    onClick={() => shiftMonth(1)}
                    aria-label={t("common.date_picker.next")}
                  >
                    ▶
                  </button>
                </div>
                <div className="date-picker-grid">
                  {weekdayLabels.map((weekday, index) => (
                    <span key={index} className="date-picker-weekday">{weekday}</span>
                  ))}
                  {Array.from({ length: offset }, (_, index) => (
                    <span key={`e-${index}`} />
                  ))}
                  {Array.from({ length: daysInMonth }, (_, index) => {
                    const iso = `${view.year}-${padTwoDigits(view.month + 1)}-${padTwoDigits(index + 1)}`;
                    const disabled = iso > max || (!!min && iso < min);
                    const selected = draft === iso;
                    const current = value === iso;
                    return (
                      <button
                        key={iso}
                        type="button"
                        disabled={disabled}
                        className={`date-picker-day${selected ? " is-selected" : ""}${current && !selected ? " is-current" : ""}`}
                        onClick={() => !disabled && setDraft(iso)}
                      >
                        {index + 1}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="date-picker-header">
                  <button
                    type="button"
                    className="btn date-picker-nav"
                    disabled={prevYearDisabled}
                    onClick={() => shiftYear(-1)}
                    aria-label={t("common.date_picker.prev")}
                  >
                    ◀
                  </button>
                  <div className="date-picker-selects">
                    <select
                      value={view.year}
                      aria-label={t("common.date_picker.year")}
                      onChange={(event) => setView(clampYearMonth(Number(event.target.value), view.month))}
                    >
                      {years.map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn date-picker-nav"
                    disabled={nextYearDisabled}
                    onClick={() => shiftYear(1)}
                    aria-label={t("common.date_picker.next")}
                  >
                    ▶
                  </button>
                </div>
                <div className="date-picker-months">
                  {shortMonthNames.map((name, month) => {
                    const key = `${view.year}-${padTwoDigits(month + 1)}`;
                    const disabled = isMonthDisabled(view.year, month);
                    const selected = draft === key;
                    const current = value === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={disabled}
                        className={`date-picker-month${selected ? " is-selected" : ""}${current && !selected ? " is-current" : ""}`}
                        onClick={() => !disabled && setDraft(key)}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <div className="date-picker-footer">
              {allowClear && (value || draft) && (
                <button
                  type="button"
                  className="btn date-picker-clear"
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
