import React from 'react';
import { Clock } from 'lucide-react';

/**
 * The platform's own clock field, used instead of the browser's time picker
 * (batch 402, the settings sweep): three branded dropdowns - hour, minute and
 * AM/PM - that read like the app's other fields and match the surrounding form
 * through their select classes. The value in and out is HH:MM 24-hour, the
 * same shape an <input type=time> holds, so every setting that stores 24-hour
 * times keeps its storage untouched. Nothing here assumes a subject, a
 * programme or a facility type: any centre's settings can use it.
 */

interface BrandClockFieldProps {
  /** The chosen time as HH:MM 24h (the same value an <input type=time> holds). */
  value: string;
  onChange: (value: string) => void;
  /** Classes for the three selects, matching the surrounding form's fields. */
  selectClassName?: string;
  ariaLabel?: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export const BrandClockField: React.FC<BrandClockFieldProps> = ({
  value, onChange, selectClassName = '', ariaLabel = 'Time',
}) => {
  // Batch 405: without a caller-provided style the three dropdowns still
  // match the app's fields, never the browser's bare default look.
  const sel = selectClassName || 'bg-slate-800 border border-white/10 rounded-lg px-2 py-1.5 text-white text-sm font-bold';
  const parts = String(value || '').split(':');
  const h24 = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const okH = Number.isInteger(h24) && h24 >= 0 && h24 <= 23;
  const okM = Number.isInteger(m) && m >= 0 && m <= 59;
  const h12 = okH ? h24 % 12 || 12 : null;
  const ampm = okH ? (h24 >= 12 ? 'PM' : 'AM') : null;
  const pick = (hour12: number, minute: number, period: 'AM' | 'PM') => {
    const h = period === 'AM' ? hour12 % 12 : (hour12 % 12) + 12;
    onChange(`${pad2(h)}:${pad2(minute)}`);
  };
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={ariaLabel}>
      <Clock className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />
      <select
        aria-label={`${ariaLabel} hour`}
        className={`${sel} min-w-0`}
        value={h12 == null ? '' : String(h12)}
        onChange={(e) => { if (okM && ampm) pick(Number(e.target.value), m, ampm); }}
      >
        {h12 == null && <option value="" disabled>Hour</option>}
        {Array.from({ length: 12 }, (_, i) => i + 1).map((x) => (
          <option key={x} value={x}>{x}</option>
        ))}
      </select>
      <select
        aria-label={`${ariaLabel} minute`}
        className={`${sel} min-w-0`}
        value={okM ? String(m).padStart(2, '0') : ''}
        onChange={(e) => { if (h12 != null && ampm) pick(h12, Number(e.target.value), ampm); }}
      >
        {!okM && <option value="" disabled>Min</option>}
        {Array.from({ length: 60 }, (_, i) => i).map((x) => (
          <option key={x} value={x}>{pad2(x)}</option>
        ))}
      </select>
      <select
        aria-label={`${ariaLabel} AM or PM`}
        className={`${sel} min-w-0`}
        value={ampm || ''}
        onChange={(e) => { if (h12 != null && okM) pick(h12, m, e.target.value as 'AM' | 'PM'); }}
      >
        {!ampm && <option value="" disabled>AM</option>}
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
};
