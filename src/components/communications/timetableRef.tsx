// Batch 932: chat reference cards for timetable classes. A facility admin
// references one of their facility's upcoming active classes from the chat
// composer's plus menu; the thread shows a compact card and tapping it opens
// the class's details as a popup inside the chat. Only the class's id
// travels: the server reads the timetable slot itself and writes the
// snapshot, checks it belongs to the poster's facility and is active, so a
// card always shows the real thing. Reads only; nothing writes.

import React from 'react';
import { CalendarDays, X } from 'lucide-react';

export interface TimetableRef {
  id: string;
  subject: string;
  day: string;
  date?: string;
  time?: string;
  tutorName?: string;
  programmeName?: string;
  room?: string;
  topic?: string;
  status?: string;
}

const dateOfRef = (t: TimetableRef): string => {
  const raw = String(t.date || '').slice(0, 10);
  const dt = Date.parse(raw);
  if (!Number.isFinite(dt)) return t.day || '';
  const dow = new Date(dt).toLocaleDateString('en-GB', { weekday: 'short' });
  return t.day && t.day !== dow ? t.day : `${dow}, ${new Date(dt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
};

// The composer builds the same snapshot the server writes so its optimistic
// pen shows the real card before the reply lands.
export function timetableSlotToRef(s: any): TimetableRef {
  return {
    id: String(s?.id || ''),
    subject: String(s?.subject || '').trim().slice(0, 80) || 'Class',
    day: String(s?.day || '').trim().slice(0, 12),
    date: String(s?.date || '').slice(0, 32),
    time: String(s?.time || '').trim().slice(0, 40),
    tutorName: String(s?.tutorName || '').trim().slice(0, 80),
    programmeName: String(s?.programmeName || '').trim().slice(0, 80),
    room: String(s?.room || '').trim().slice(0, 80),
    topic: String(s?.topic || '').trim().slice(0, 120),
    status: String(s?.status || '').trim().slice(0, 32),
  };
}

export const TimetableRefCard: React.FC<{
  item: TimetableRef;
  mine: boolean;
  pending?: boolean;
  onOpen: () => void;
  pressAttrs?: Record<string, unknown>;
}> = ({ item, mine, pending, onOpen, pressAttrs }) => (
  <button
    type="button"
    {...(pressAttrs || {})}
    onClick={onOpen}
    className={`block text-left w-[248px] rounded-xl px-3 py-2.5 border transition ${mine ? 'bg-[var(--brand,#EA580C)] border-transparent' : 'bg-white border-slate-200 shadow-sm'} ${pending ? 'opacity-70' : 'cursor-pointer'}`}
  >
    <span className="flex items-center gap-2.5">
      <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${mine ? 'bg-white/20 text-white' : 'bg-sky-50 text-sky-600 border border-sky-100'}`}>
        <CalendarDays className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[12.5px] font-bold truncate ${mine ? 'text-white' : 'text-slate-800'}`}>{item.subject || 'Class'}</span>
        <span className={`block text-[10px] font-bold uppercase tracking-wide truncate ${mine ? 'text-white/70' : 'text-slate-400'}`}>
          {[item.day, item.time].filter(Boolean).join(' · ')}
        </span>
      </span>
    </span>
    <span className={`mt-1.5 pt-1.5 border-t flex items-center justify-between ${mine ? 'border-white/20' : 'border-slate-100'}`}>
      <span className={`text-[9px] font-black uppercase tracking-wider ${mine ? 'text-white/90' : 'text-sky-600'}`}>{pending ? 'Sending…' : 'Tap to open'}</span>
      <span className={`text-[9px] font-medium truncate max-w-[110px] ${mine ? 'text-white/70' : 'text-slate-400'}`}>{item.programmeName || dateOfRef(item)}</span>
    </span>
  </button>
);

export const TimetablePickerSheet: React.FC<{
  open: boolean;
  items: any[];
  emptyNote: string;
  dark?: boolean;
  onPick: (s: any) => void;
  onClose: () => void;
}> = ({ open, items, emptyNote, dark, onPick, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl animate-in slide-in-from-bottom-4 duration-200 max-h-[80vh] flex flex-col ${dark ? 'bg-slate-950 border-white/10' : 'bg-white border-slate-200'}`}
      >
        <div className={`px-4 pt-4 pb-3 border-b ${dark ? 'border-white/10' : 'border-slate-100'}`}>
          <div className={`mx-auto mb-2.5 h-1.5 w-10 rounded-full sm:hidden ${dark ? 'bg-white/20' : 'bg-slate-200'}`} />
          <h3 className={`text-sm font-black tracking-tight ${dark ? 'text-slate-100' : 'text-slate-900'}`}>Share a timetable class</h3>
          <p className={`text-[11px] font-medium mt-0.5 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Upcoming classes from your facility's timetable. Pick one to attach.</p>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {items.length === 0 ? (
            <p className={`text-xs font-medium text-center py-8 px-6 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{emptyNote}</p>
          ) : (
            items.map((s: any) => {
              const ref = timetableSlotToRef(s);
              return (
                <button
                  key={String(ref.id || '')}
                  type="button"
                  onClick={() => onPick(s)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left border transition active:scale-[0.99] cursor-pointer ${dark ? 'bg-white/5 border-white/10 hover:border-white/25' : 'bg-slate-50 border-slate-100 hover:border-slate-200'}`}
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${dark ? 'bg-sky-400/15 text-sky-300' : 'bg-sky-50 text-sky-600'}`}>
                    <CalendarDays className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[12.5px] font-bold truncate ${dark ? 'text-slate-100' : 'text-slate-800'}`}>{ref.subject}</span>
                    <span className={`block text-[10px] font-medium truncate ${dark ? 'text-slate-400' : 'text-slate-400'}`}>
                      {[dateOfRef(ref), ref.time, ref.tutorName].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className={`p-3 border-t ${dark ? 'border-white/10' : 'border-slate-100'}`}>
          <button
            type="button"
            onClick={onClose}
            className={`w-full h-10 rounded-xl text-xs font-extrabold cursor-pointer transition ${dark ? 'bg-white/10 text-slate-200 hover:bg-white/15' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export const TimetableRefViewer: React.FC<{ item: TimetableRef; onClose: () => void }> = ({ item, onClose }) => {
  const rows: Array<[string, string]> = [
    ['Subject', item.subject || ''],
    ['Day', dateOfRef(item)],
    ['Time', item.time || ''],
    ['Tutor', item.tutorName || ''],
    ['Programme', item.programmeName || ''],
    ['Room', item.room || ''],
    ['Topic', item.topic || ''],
  ].filter(([, v]) => !!v) as Array<[string, string]>;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={onClose}>
      <div className="bg-white rounded-t-3xl w-full max-w-md p-5 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-1 pb-1">
          <p className="text-sm font-black text-slate-900">Class details</p>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
            <CalendarDays className="w-4.5 h-4.5" />
          </span>
          <div className="min-w-0">
            <h4 className="text-sm font-black text-slate-900 leading-snug">{item.subject || 'Class'}</h4>
            <p className="text-[11px] font-bold text-slate-400 mt-0.5">{[dateOfRef(item), item.time].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="rounded-2xl border border-slate-100 divide-y divide-slate-100">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-xs font-bold text-slate-400">{k}</span>
                <span className="text-sm font-bold text-slate-800 text-right min-w-0 truncate">{v}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
