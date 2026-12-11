import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, X } from 'lucide-react';

/**
 * The platform's own multi-date picker (batch 405): a closed field that reads
 * like the app's other inputs and opens a month calendar in a popup, where
 * every tap ticks or unticks a day. A mock can span several days (one exam,
 * its subjects spread across them), so the admin ticks every day the mock
 * runs. Dates in and out are YYYY-MM-DD strings, sorted ascending. The popup
 * closes on Done, Cancel, Escape or a click outside, exactly like the time
 * popup. Nothing here assumes a subject, a programme or a facility type: any
 * centre's settings can use it.
 */

const pad2 = (n: number) => String(n).padStart(2, '0');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

interface BrandMultiDatePickerProps {
  /** The chosen dates as YYYY-MM-DD strings (sorted on Done). */
  values: string[];
  onChange: (next: string[]) => void;
  /** Days before this one cannot be ticked (defaults to today). */
  minDate?: string;
  /** Classes for the closed field button, matching the surrounding form. */
  buttonClassName?: string;
  ariaLabel?: string;
}

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const monthOf = (date: string) => date.slice(0, 7);

const labelFor = (dates: string[]): string => {
  if (dates.length === 0) return 'Pick the dates';
  const short = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
  if (dates.length === 1) return short(dates[0]);
  if (dates.length <= 3) return dates.map(short).join(', ');
  return `${short(dates[0])}, ${short(dates[1])} +${dates.length - 2} more`;
};

export const BrandMultiDatePicker: React.FC<BrandMultiDatePickerProps> = ({
  values, onChange, minDate = todayStr(), buttonClassName = '', ariaLabel = 'Mock dates',
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [month, setMonth] = useState<string>(() => monthOf(values[0] || minDate));
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) { setDraft(values.slice()); setMonth(monthOf(values[0] || minDate)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const minMonth = monthOf(minDate);
  const canGoBack = month > minMonth;

  // One row per week, Monday first, for the visible month.
  const weeks = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7; // Monday = 0
    const cells: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= daysInMonth; day += 1) cells.push(`${month}-${pad2(day)}`);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [month]);

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    const next = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
    if (next >= minMonth) setMonth(next);
  };

  const toggle = (date: string) => {
    setDraft((prev) => (prev.includes(date) ? prev.filter((x) => x !== date) : [...prev, date].sort((a, b) => a.localeCompare(b))));
  };

  const cellCls = (date: string | null, chosen: boolean) => {
    if (!date) return 'w-9 h-9';
    const past = date < minDate;
    const base = 'w-9 h-9 rounded-lg inline-flex items-center justify-center text-xs font-bold transition-colors ';
    if (past) return `${base} text-slate-600 cursor-not-allowed`;
    if (chosen) return `${base} bg-orange-500 text-white`;
    return `${base} text-slate-200 hover:bg-white/10`;
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`${buttonClassName} flex items-center gap-2`}
        onClick={() => setOpen(!open)}
      >
        <CalendarDays className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />
        <span className={`truncate ${values.length ? '' : 'opacity-60'}`}>{labelFor(values)}</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-[17.5rem] max-w-[calc(100vw-2rem)] bg-slate-900 border border-white/10 rounded-xl shadow-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              disabled={!canGoBack}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-white">
              {MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((w) => (
              <span key={w} className="text-[10px] font-bold uppercase tracking-wider text-slate-500 py-1">{w}</span>
            ))}
          </div>
          <div className="space-y-0.5">
            {weeks.map((row, i) => (
              <div key={i} className="grid grid-cols-7 gap-0.5 justify-items-center">
                {row.map((date, j) => {
                  if (!date) return <span key={j} className="w-9 h-9" />;
                  const chosen = draft.includes(date);
                  const past = date < minDate;
                  return (
                    <button
                      key={date}
                      type="button"
                      disabled={past}
                      onClick={() => toggle(date)}
                      className={cellCls(date, chosen)}
                    >
                      {chosen ? <Check className="w-4 h-4" /> : Number(date.slice(8, 10))}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setDraft([])}
              className="text-[11px] font-bold text-slate-400 hover:text-white px-1"
            >
              Clear
            </button>
            <span className="text-[11px] text-slate-500">{draft.length} selected</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { onChange(draft.slice().sort((a, b) => a.localeCompare(b))); setOpen(false); }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-orange-500 text-white hover:bg-orange-400"
              >
                <Check className="w-3.5 h-3.5" /> Done
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-slate-300 border border-white/10 hover:border-white/25"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
