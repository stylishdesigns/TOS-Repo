// Batch 932: chat reference cards for assessments. A staff member (a tutor or
// a facility admin) references one of their facility's active assessments
// from the chat composer's plus menu; the thread shows a compact card and
// tapping it opens the assessment's details as a popup inside the chat, the
// way a study material opens. Only the assessment's id travels: the server
// reads the assessment itself and writes the snapshot, checks it belongs to
// the poster's facility and is not a draft, so a card always shows the real
// thing and nobody can smuggle a payload in. Reads only; nothing writes.

import React from 'react';
import { ClipboardList, X } from 'lucide-react';

export interface AssessmentRef {
  id: string;
  title: string;
  subjects: string[];
  questionCount?: number;
  durationMinutes?: number;
  mode?: string;
  status?: string;
  startTime?: string;
  endTime?: string;
  tutorName?: string;
  createdAt?: string;
}

const modeLabel = (m?: string): string => {
  const v = String(m || '').toLowerCase();
  if (v === 'mcq') return 'Objective';
  if (v === 'essay') return 'Essay';
  if (v === 'both') return 'Objective + Essay';
  return '';
};

const dateOfRef = (m: AssessmentRef): string => {
  const t = Date.parse(m.startTime || m.createdAt || '');
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const longDate = (v?: string): string => {
  const t = Date.parse(String(v || ''));
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// The composer builds the same snapshot the server writes so its optimistic
// pen shows the real card before the reply lands.
export function cbtExamToRef(e: any): AssessmentRef {
  return {
    id: String(e?.id || ''),
    title: String(e?.title || '').trim().slice(0, 200) || 'Assessment',
    subjects: Array.isArray(e?.subjects) ? e.subjects.slice(0, 8).map((s: any) => String(s || '').trim().slice(0, 80)).filter(Boolean) : [],
    questionCount: Number.isFinite(Number(e?.questionCount)) ? Math.max(0, Math.round(Number(e.questionCount))) : undefined,
    durationMinutes: Number.isFinite(Number(e?.durationMinutes)) ? Math.max(0, Math.round(Number(e.durationMinutes))) : undefined,
    mode: String(e?.mode || '').trim().slice(0, 20),
    status: String(e?.status || '').trim().slice(0, 20),
    startTime: String(e?.startTime || '').slice(0, 64),
    endTime: String(e?.endTime || '').slice(0, 64),
    tutorName: String(e?.tutorName || '').trim().slice(0, 80),
    createdAt: String(e?.createdAt || '').slice(0, 64),
  };
}

// A shared card: the sender's side wears the facility brand with white text,
// the receiver's side a white card with dark text, so both read clearly.
export const AssessmentRefCard: React.FC<{
  item: AssessmentRef;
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
      <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${mine ? 'bg-white/20 text-white' : 'bg-amber-50 text-amber-600 border border-amber-100'}`}>
        <ClipboardList className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[12.5px] font-bold truncate ${mine ? 'text-white' : 'text-slate-800'}`}>{item.title || 'Assessment'}</span>
        <span className={`block text-[10px] font-bold uppercase tracking-wide truncate ${mine ? 'text-white/70' : 'text-slate-400'}`}>
          {[item.subjects[0] || 'General', modeLabel(item.mode)].filter(Boolean).join(' · ')}
        </span>
      </span>
    </span>
    <span className={`mt-1.5 pt-1.5 border-t flex items-center justify-between ${mine ? 'border-white/20' : 'border-slate-100'}`}>
      <span className={`text-[9px] font-black uppercase tracking-wider ${mine ? 'text-white/90' : 'text-amber-600'}`}>{pending ? 'Sending…' : 'Tap to open'}</span>
      <span className={`text-[9px] font-medium ${mine ? 'text-white/70' : 'text-slate-400'}`}>{dateOfRef(item)}</span>
    </span>
  </button>
);

// The picker a staff member opens from the plus menu: the facility's active
// assessments, newest first, capped so the sheet never runs long. dark gives
// it the console's dark look.
export const AssessmentPickerSheet: React.FC<{
  open: boolean;
  items: any[];
  emptyNote: string;
  dark?: boolean;
  onPick: (e: any) => void;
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
          <h3 className={`text-sm font-black tracking-tight ${dark ? 'text-slate-100' : 'text-slate-900'}`}>Share an assessment</h3>
          <p className={`text-[11px] font-medium mt-0.5 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Your facility's active assessments, newest first. Pick one to attach.</p>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {items.length === 0 ? (
            <p className={`text-xs font-medium text-center py-8 px-6 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{emptyNote}</p>
          ) : (
            items.map((e: any) => {
              const ref = cbtExamToRef(e);
              return (
                <button
                  key={String(ref.id || '')}
                  type="button"
                  onClick={() => onPick(e)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left border transition active:scale-[0.99] cursor-pointer ${dark ? 'bg-white/5 border-white/10 hover:border-white/25' : 'bg-slate-50 border-slate-100 hover:border-slate-200'}`}
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${dark ? 'bg-amber-400/15 text-amber-300' : 'bg-amber-50 text-amber-600'}`}>
                    <ClipboardList className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[12.5px] font-bold truncate ${dark ? 'text-slate-100' : 'text-slate-800'}`}>{ref.title}</span>
                    <span className={`block text-[10px] font-medium truncate ${dark ? 'text-slate-400' : 'text-slate-400'}`}>
                      {[ref.subjects[0] || 'General', modeLabel(ref.mode), dateOfRef(ref)].filter(Boolean).join(' · ')}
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

// Tapping the card opens the assessment's details as a popup inside the
// chat, the way a shared material opens its viewer.
export const AssessmentRefViewer: React.FC<{ item: AssessmentRef; onClose: () => void }> = ({ item, onClose }) => {
  const rows: Array<[string, string]> = [
    ['Subject', item.subjects.join(', ') || 'General'],
    ['Questions', item.questionCount !== undefined ? String(item.questionCount) : ''],
    ['Duration', item.durationMinutes ? `${item.durationMinutes} min` : ''],
    ['Type', modeLabel(item.mode)],
    ['Opens', longDate(item.startTime)],
    ['Closes', longDate(item.endTime)],
    ['Shared by', item.tutorName || ''],
  ].filter(([, v]) => !!v) as Array<[string, string]>;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={onClose}>
      <div className="bg-white rounded-t-3xl w-full max-w-md p-5 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-1 pb-1">
          <p className="text-sm font-black text-slate-900">Assessment details</p>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <ClipboardList className="w-4.5 h-4.5" />
          </span>
          <div className="min-w-0">
            <h4 className="text-sm font-black text-slate-900 leading-snug">{item.title || 'Assessment'}</h4>
            <p className="text-[11px] font-bold text-slate-400 mt-0.5">{item.subjects.join(', ') || 'General'}</p>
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
        {item.status && (
          <div className="flex justify-center">
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${item.status === 'Live' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
              {item.status}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
