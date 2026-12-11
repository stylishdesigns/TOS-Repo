import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
import { BrandClockField } from './BrandClockField';

/**
 * The platform's popup time picker (batch 404): a closed field that reads like
 * the app's other inputs, and opens the branded dropdown clock (hour, minute,
 * AM/PM) in a small popup when tapped, with Done and Cancel. The value in and
 * out stays HH:MM 24-hour, the same shape an <input type=time> holds, so every
 * caller keeps its storage untouched. The popup closes on Done, Cancel,
 * Escape or a click outside. Nothing here assumes a subject, a programme or a
 * facility type: any centre's settings can use it.
 */

interface BrandTimePopupProps {
  /** The chosen time as HH:MM 24h (the same value an <input type=time> holds). */
  value: string;
  onChange: (value: string) => void;
  /** Classes for the closed field button, matching the surrounding form. */
  buttonClassName?: string;
  /** Classes for the three selects inside the popup clock. */
  selectClassName?: string;
  ariaLabel?: string;
}

export const BrandTimePopup: React.FC<BrandTimePopupProps> = ({
  value, onChange, buttonClassName = '', selectClassName = '', ariaLabel = 'Time',
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (open) setDraft(value); }, [open, value]);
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
  const parts = String(value || '').split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const okH = Number.isInteger(h) && h >= 0 && h <= 23;
  const okM = Number.isInteger(m) && m >= 0 && m <= 59;
  const display = okH && okM
    ? `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
    : 'Pick a time';
  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`${buttonClassName} flex items-center gap-2`}
        onClick={() => setOpen(!open)}
      >
        <Clock className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />
        <span className="truncate">{display}</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-max max-w-[calc(100vw-2rem)] bg-slate-900 border border-white/10 rounded-xl shadow-xl p-3 space-y-2">
          <BrandClockField selectClassName={selectClassName} ariaLabel={ariaLabel} value={draft} onChange={setDraft} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { onChange(draft); setOpen(false); }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-orange-500 text-white hover:bg-orange-400"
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
      )}
    </div>
  );
};
