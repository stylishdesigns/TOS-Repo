import React from 'react';
import { X, Wallet, Repeat, CalendarDays, Clock } from 'lucide-react';
import { useScrollLock } from '../../../hooks/useScrollLock';
import { formatDateLong } from '../../../lib/paymentDates';
import { formatPayInfo } from '../../staff/PaySetupFields';
import { computeNextPayDate, payDueStatus, overdueDays } from '../../../lib/staffPay';

interface NextPayDetailsProps {
  open: boolean;
  onClose: () => void;
  tutor: any;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Batch 105: the tutor's next-pay flash (home card and the More tab's pay
// line) opens into this details popup — next pay date, cycle, pay day, last
// paid and overdue status, read straight off the pay setup. Display-only:
// nothing here changes the pay record.
export const NextPayDetails: React.FC<NextPayDetailsProps> = ({ open, onClose, tutor }) => {
  useScrollLock(open);
  if (!open) return null;

  const t = tutor as any;
  const nextPay = computeNextPayDate(t?.payFrequency, t?.payDay, t?.lastPaidAt);
  if (!nextPay) return null;

  const status = payDueStatus(nextPay);
  const daysLate = status === 'overdue' ? overdueDays(nextPay) : 0;
  const dayNum = Number(t?.payDay);
  const freq = t?.payFrequency;
  const payDayLabel =
    freq === 'weekly' ? (WEEKDAY_NAMES[dayNum] || 'set day') :
    freq === 'monthly' ? `Day ${dayNum || '—'} of the month` :
    'Every day';
  const rate = Number(t?.ratePerPeriod);

  const statusChip =
    status === 'overdue'
      ? { text: `Overdue by ${daysLate} day${daysLate > 1 ? 's' : ''}`, cls: 'bg-rose-50 text-rose-700 border-rose-200' }
      : status === 'due'
        ? { text: 'Due today', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
        : { text: 'On track', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };

  const rows: Array<{ icon: React.ReactNode; label: string; value: string }> = [
    { icon: <Repeat className="w-4 h-4 text-orange-500" />, label: 'Pay cycle', value: formatPayInfo(t, true) },
    { icon: <CalendarDays className="w-4 h-4 text-blue-500" />, label: 'Pay day', value: payDayLabel },
    { icon: <Clock className="w-4 h-4 text-slate-400" />, label: 'Last paid', value: t?.lastPaidAt ? formatDateLong(t.lastPaidAt) : 'Not recorded yet' },
    { icon: <Wallet className="w-4 h-4 text-emerald-500" />, label: 'Per class', value: rate > 0 ? `₦${rate.toLocaleString('en-NG')}` : 'Not set' },
  ];

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between p-5 pb-3 border-b border-slate-100">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Pay Details</p>
            <h3 className="text-base font-black text-slate-900">Next Pay</h3>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 pt-4 overflow-y-auto space-y-4">
          <div className={`p-4 rounded-2xl border ${statusChip.cls}`}>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Next pay date</p>
            <p className="text-lg font-black text-slate-900 mt-0.5">{formatDateLong(nextPay)}</p>
            <span className={`inline-block mt-2 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border bg-white ${statusChip.cls}`}>
              {statusChip.text}
            </span>
          </div>
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  {row.icon}
                  <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">{row.label}</span>
                </div>
                <span className="text-xs font-bold text-slate-900 text-right truncate">{row.value}</span>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 text-center pt-1">Dates come from the pay setup your centre admin keeps for you.</p>
        </div>
      </div>
    </div>
  );
};
