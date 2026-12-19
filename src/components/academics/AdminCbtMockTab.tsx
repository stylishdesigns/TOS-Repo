import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, FileText, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../tos/tosShared';
import { initialsAvatar } from '../../lib/avatar';

/**
 * Batch 913: the facility admin's window on the TOS mock. TOS sets the
 * mocks; a facility cannot create or edit them (their only creation surface
 * is assessments), so this section sits below Tutors Assessment and carries
 * two modes: "Mock", the day's frozen paper narrowed to the subjects the
 * facility runs, and "Leaderboard", the day's board ranked on the full
 * board. The server decides the scoping on every call; nothing here starts,
 * saves, submits or edits an attempt.
 * Batch 322: the section mirrors the student tab. The exam programmes the
 * facility signed up for are toggleable chips, the day strip carries
 * previous/next arrows and a branded calendar picker, the Mock |
 * Leaderboard toggle sits centred and larger, and the page carries no
 * read-only copy: the release line states fixed release times as a time of
 * day and unfixed programmes as released immediately.
 */

type MockDay = {
  id: string; date: string; title: string; examType: string; status: string;
  durationMinutes: number; questionCount: number; subjects: string[];
  // Batch 925: the day's own exam time, as the admin timed it (24-hour hour
  // and minute, Africa/Lagos). Absent on legacy mocks and untimed days.
  startAt?: { hour: number; minute: number } | null;
  resultsMode: string;
  releaseAt: string | null;
  cycle: { dayIndex: number; dayCount: number } | null;
  paperAvailable: boolean;
};

type AdminPaper = {
  mockId: string; date: string; title: string; examType: string;
  durationMinutes: number; questionCount: number;
  subjectCounts: Array<{ subject: string; count: number }>;
  questions: Array<{ id: string; subject: string; topic: string; year?: number | null; text: string; options: string[] }>;
};

type AdminBoard = {
  date: string; released: boolean; mockTitle: string; examType: string;
  resultsMode?: string;
  releaseAt?: string | null; totalAttempts: number;
  cycle: { dayIndex: number; dayCount: number } | null;
  // Batch 922: window boards carry their band so the caption reads it.
  start?: string; end?: string; window?: string;
  entries: Array<{ rank: number; username: string; score: number; avatar?: string | null }>;
};

type AdminSection = {
  today: string;
  days: MockDay[];
  programmes: string[];
  programme: string;
  range: { min: string; max: string } | null;
};

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function shiftDate(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function fmtDay(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function clockOf(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
}

// Batch 925: a 24-hour hour:minute reads as 9:00 AM.
function clock12Of(hour?: number, minute?: number): string {
  const h = Math.trunc(Number(hour));
  if (!Number.isInteger(h) || h < 0 || h > 23) return '';
  const m = Math.max(0, Math.min(59, Math.trunc(Number(minute) || 0)));
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

function statusPill(status: string): { label: string; cls: string } {
  const s = String(status || '');
  if (s === 'live') return { label: 'Live', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (s === 'released') return { label: 'Released', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  if (s === 'missed') return { label: 'Missed', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
  return { label: s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
}

/** Batch 322: the frozen paper, grouped by subject, options listed, answers
 * never shown. */
const PaperView: React.FC<{ paper: AdminPaper }> = ({ paper }) => {
  const groups = useMemo(() => {
    const map = new Map<string, AdminPaper['questions']>();
    for (const q of paper.questions) {
      const key = String(q.subject || 'General');
      const list = map.get(key) || [];
      list.push(q);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [paper]);

  // Batch 984: the subjects are toggles, the way the student portal reads a
  // paper: the rows stay listed with their counts and a tap opens that
  // subject's questions. A fresh paper opens on its first subject.
  const [openSubject, setOpenSubject] = useState<string | null>(null);
  const active = openSubject ?? (groups.length > 0 ? groups[0][0] : null);
  const shown = groups.find(([sub]) => sub === active)?.[1] || [];

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-2">
        {groups.map(([subject, qs]) => {
          const on = subject === active;
          return (
            <button
              key={subject}
              onClick={() => setOpenSubject(on ? null : subject)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black border-2 flex items-center gap-2 transition-all ${on ? 'text-white border-transparent' : 'bg-white text-slate-700 border-slate-200'}`}
              style={on ? { background: 'var(--brand, #0f172a)' } : undefined}
            >
              {subject}
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${on ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{qs.length}</span>
            </button>
          );
        })}
      </div>
      <div className="space-y-2">
        {shown.map((q, i) => (
          <div key={q.id || i} className="rounded-2xl border border-slate-200 p-3.5">
            <p className="text-sm font-semibold text-slate-800 leading-relaxed">{i + 1}. {q.text}</p>
            {(q.options || []).length > 0 && (
              <ul className="mt-2 space-y-1">
                {(q.options || []).map((opt, j) => (
                  <li key={j} className="text-xs text-slate-600">{LETTERS[j] || j + 1}. {opt}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

/** Batch 322: the branded day picker, the same sheet the student strip
 * opens, in the facility's own colour. */
const AdminCalSheet: React.FC<{
  value: string;
  today: string;
  minDate: string;
  maxDate: string;
  onPick: (d: string) => void;
  onClose: () => void;
}> = ({ value, today, minDate, maxDate, onPick, onClose }) => {
  const [ym, setYm] = useState(() => {
    const parts = String(value || today).split('-').map(Number);
    return { y: parts[0] || new Date().getFullYear(), m: (parts[1] || 1) - 1 };
  });
  const cells: Array<string | null> = useMemo(() => {
    const lead = new Date(Date.UTC(ym.y, ym.m, 1)).getUTCDay();
    const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
    const out: Array<string | null> = [];
    for (let i = 0; i < lead; i++) out.push(null);
    for (let d = 1; d <= days; d++) out.push(`${ym.y}-${String(ym.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [ym]);
  const blocked = (d: string) => (minDate && d < minDate) || (maxDate && d > maxDate);
  const moveMonth = (delta: number) => setYm(({ y, m }) => {
    const t = new Date(Date.UTC(y, m + delta, 1));
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() };
  });
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center sm:p-4" onClick={onClose}>
      <style>{'@keyframes tosAdminCalUp{from{transform:translateY(56px);opacity:0}to{transform:translateY(0);opacity:1}}'}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-7 shadow-2xl"
        style={{ animation: 'tosAdminCalUp 0.22s ease-out' }}
      >
        <div className="flex items-center justify-between mb-3">
          <button type="button" onClick={() => moveMonth(-1)} aria-label="Earlier month" className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer">
            <ChevronLeft className="w-5 h-5 text-slate-500" />
          </button>
          <div className="text-center">
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Pick a day</p>
            <p className="text-sm font-black text-slate-900">{CAL_MONTHS[ym.m] || ''} {ym.y}</p>
          </div>
          <button type="button" onClick={() => moveMonth(1)} aria-label="Later month" className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer">
            <ChevronRight className="w-5 h-5 text-slate-500" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 mb-1">
          {CAL_WEEKDAYS.map((w, i) => (
            <span key={i} className="text-center text-[10px] font-black uppercase text-slate-400">{w}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => d === null ? (
            <span key={`x${i}`} />
          ) : (
            <button
              key={d}
              type="button"
              disabled={Boolean(blocked(d))}
              onClick={() => { onPick(d); onClose(); }}
              className={`h-10 rounded-xl text-sm font-bold flex items-center justify-center cursor-pointer ${d === value ? 'text-white' : blocked(d) ? 'text-slate-300' : 'text-slate-700 hover:bg-slate-100'}`}
              style={d === value ? { background: 'var(--brand, #0f172a)' } : undefined}
            >
              <span className={d === today && d !== value ? 'rounded-full ring-1 ring-slate-400' : ''}>{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AdminCbtMockTab: React.FC = () => {
  const { activeCentreId, addToast } = useApp();
  const [mode, setMode] = useState<'mock' | 'leaderboard'>('mock');
  const [section, setSection] = useState<AdminSection | null>(null);
  const [progName, setProgName] = useState('');
  const [selected, setSelected] = useState('');
  const [calOpen, setCalOpen] = useState(false);
  const [paperMap, setPaperMap] = useState<Record<string, AdminPaper | 'none'>>({});
  const [paperBusy, setPaperBusy] = useState(false);
  const [boardMap, setBoardMap] = useState<Record<string, AdminBoard>>({});
  const [boardBusy, setBoardBusy] = useState(false);
  // Batch 922: the leaderboard's window pick, Daily | Weekly | Monthly,
  // the active pill white on the soft track like the student board's.
  const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [showPaper, setShowPaper] = useState(false);
  // Batch 925: a skeleton stands in while the section fetch runs, so a chip
  // tap never reads as a dead end.
  const [sectionBusy, setSectionBusy] = useState(false);

  const loadSection = useCallback(async (pick: string) => {
    if (!activeCentreId) return;
    setSectionBusy(true);
    try {
      const q = new URLSearchParams({ centreId: activeCentreId });
      if (pick) q.set('programme', pick);
      const out: any = await api(`/api/admin/mock/section?${q.toString()}`);
      setSection({
        today: String(out?.today || ''),
        days: Array.isArray(out?.days) ? out.days : [],
        programmes: Array.isArray(out?.programmes) ? out.programmes.map((p: any) => String(p || '')).filter(Boolean) : [],
        programme: out?.programme ? String(out.programme) : '',
        range: out?.range && out.range.min && out.range.max ? { min: String(out.range.min), max: String(out.range.max) } : null,
      });
    } catch (e: any) {
      addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the mock section.' });
    } finally {
      setSectionBusy(false);
    }
  }, [activeCentreId, addToast]);

  useEffect(() => {
    if (!activeCentreId) return undefined;
    void loadSection(progName);
    return () => {};
  }, [activeCentreId]); // the pick refetches through the chip, not this effect

  // The section settles its own defaults: the day under the user lands on today
  // so the strip arrows work and the day card binds before any calendar pick,
  // and when the facility runs more than one exam programme the first one sits
  // ON with its information showing.
  useEffect(() => {
    if (!section) return;
    if (!selected && section.today) setSelected(section.today);
    if (!progName && section.programmes.length > 1) {
      setProgName(section.programmes[0]);
      void loadSection(section.programmes[0]);
    }
    return () => {};
  }, [section, progName, selected, loadSection]);

  const today = section?.today || '';
  const minDate = section?.range?.min || (today ? shiftDate(today, -62) : '');
  const maxDate = section?.range?.max || (today ? shiftDate(today, 62) : '');
  const day = useMemo(() => (section?.days || []).find((d) => d.date === selected) || null, [section, selected]);
  const off = today && selected ? Math.round((Date.parse(`${selected}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000) : 0;

  // Batch 983: one date can carry a mock per exam programme, so the paper
  // fetch names the programme (the chip pick, else the day card's own exam
  // type) and the cache keys on date + programme together. Without it the
  // server handed back the day's first programme's paper and a JAMB card
  // opened the NECO paper.
  const loadPaper = useCallback(async (date: string, prog: string) => {
    const pKey = `${date}|${prog || ''}`;
    if (!activeCentreId || !date || paperMap[pKey] || paperBusy) return;
    setPaperBusy(true);
    try {
      const pq = new URLSearchParams({ centreId: activeCentreId, date });
      if (prog) pq.set('programme', prog);
      const out: any = await api(`/api/admin/mock/paper?${pq.toString()}`);
      setPaperMap((m) => ({ ...m, [pKey]: out?.paper ? (out.paper as AdminPaper) : 'none' }));
    } catch (e: any) {
      setPaperMap((m) => ({ ...m, [date]: 'none' }));
      addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the paper.' });
    } finally {
      setPaperBusy(false);
    }
  }, [activeCentreId, paperMap, paperBusy]);

  // Batch 922: the board loads per window and programme, not per date: the
  // date strip belongs to the mock view alone now. Daily lands on the
  // newest released day for the programme; Weekly and Monthly rebuild the
  // window and rank the facility's own students among themselves.
  const boardKey = `${boardWindow}|${progName || ''}`;
  const loadBoard = useCallback(async () => {
    if (!activeCentreId || boardMap[boardKey] || boardBusy) return;
    setBoardBusy(true);
    try {
      const q = new URLSearchParams({ centreId: activeCentreId });
      if (boardWindow !== 'daily') q.set('window', boardWindow);
      if (progName) q.set('programme', progName);
      const out: any = await api(`/api/admin/mock/leaderboard?${q.toString()}`);
      if (out?.ok) setBoardMap((m) => ({ ...m, [boardKey]: out as AdminBoard }));
    } catch (e: any) {
      addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the leaderboard.' });
    } finally {
      setBoardBusy(false);
    }
  }, [activeCentreId, boardWindow, progName, boardKey, boardMap, boardBusy]);

  useEffect(() => {
    if (mode === 'leaderboard') loadBoard();
  }, [mode, boardKey, loadBoard]);

  if (!activeCentreId) return null;

  const pill = statusPill(day?.status || '');
  // Batch 983: the paper state rides the day's programme too.
  const paperProg = day ? (progName || String(day.examType || '')) : '';
  const paper = day ? paperMap[`${day.date}|${paperProg}`] : undefined;
  const board = mode === 'leaderboard' ? boardMap[boardKey] : undefined;
  const programmes = section?.programmes || [];

  return (
    <div className="space-y-4 pb-16">
      {/* Section header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0" style={{ background: 'var(--brand, #0f172a)' }}>
            <Award className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-black text-slate-900">CBT mock</h2>
        </div>
      </div>

      {/* Batch 322: the Mock | Leaderboard toggle sits centred on the page and
          larger, its own row like the student tab's. */}
      <div className="flex justify-center">
        <div className="inline-flex p-1.5 bg-slate-100 rounded-2xl">
          <button
            type="button"
            onClick={() => setMode('mock')}
            className={`px-10 py-3 text-base font-black rounded-xl transition-all cursor-pointer ${mode === 'mock' ? 'text-white shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            style={mode === 'mock' ? { background: 'var(--brand, #0f172a)' } : undefined}
          >
            Mock
          </button>
          <button
            type="button"
            onClick={() => setMode('leaderboard')}
            className={`px-10 py-3 text-base font-black rounded-xl transition-all cursor-pointer ${mode === 'leaderboard' ? 'text-white shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            style={mode === 'leaderboard' ? { background: 'var(--brand, #0f172a)' } : undefined}
          >
            Leaderboard
          </button>
        </div>
      </div>

      {/* Batch 322: the day strip mirrors the student's - previous and next
          day arrows around a date block that opens the branded calendar.
          Batch 922: the mock view's strip alone; the leaderboard reads
          windows now. */}
      {mode === 'mock' && (
      <div className="bg-white rounded-3xl border border-slate-200 p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setSelected(shiftDate(selected, -1)); setShowPaper(false); }}
            disabled={!selected || Boolean(minDate && selected <= minDate)}
            aria-label="Previous day"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5 text-slate-600" />
          </button>
          <button type="button" onClick={() => setCalOpen(true)} className="flex-1 text-center min-w-0 cursor-pointer">
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">
              {off === 0 ? 'Today' : off > 0 ? 'Coming up' : 'Past'}
            </p>
            {/* Batch 925: the date reads as tappable - dotted underline and
                a chevron, like the student strip's. */}
            <p className="text-sm font-black text-slate-900 truncate inline-flex items-center justify-center gap-1 w-full">
              <span className="underline decoration-slate-300 decoration-dotted underline-offset-4">{selected ? fmtDay(selected) : '...'}</span>
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            </p>
          </button>
          <button
            type="button"
            onClick={() => { setSelected(shiftDate(selected, 1)); setShowPaper(false); }}
            disabled={!selected || Boolean(maxDate && selected >= maxDate)}
            aria-label="Next day"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5 text-slate-600" />
          </button>
        </div>
      </div>
      )}

      {/* Batch 322: the exam programmes the facility signed up for, one chip
          each like the student's picker. Tapping the active chip clears the
          pick so every programme's days show again.
          Batch 983: the mock view's strip alone; the leaderboard has its own
          programme pills and no longer carries this row above them. */}
      {mode === 'mock' && programmes.length > 1 && (
        <div className="bg-white rounded-3xl border border-slate-200 px-4 py-3">
          <p className="text-xs font-black uppercase tracking-widest text-slate-400">Your exam programmes</p>
          <div className="flex gap-2 flex-wrap mt-2">
            {programmes.map((p) => {
              const on = Boolean(p) && progName === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    const next = on ? '' : p;
                    setProgName(next);
                    setShowPaper(false);
                    void loadSection(next);
                  }}
                  className={`min-h-[36px] px-3.5 rounded-full text-xs font-black border-2 transition-colors cursor-pointer ${on ? 'text-white border-transparent' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                  style={on ? { background: 'var(--brand, #0f172a)' } : undefined}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Batch 925: the skeleton stand-in while a section fetch runs. */}
      {mode === 'mock' && sectionBusy && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3" aria-busy="true">
          <div className="h-6 w-1/3 rounded-lg bg-slate-200/60 animate-pulse" />
          <div className="h-4 w-2/3 rounded-lg bg-slate-200/60 animate-pulse" />
          <div className="h-16 rounded-2xl bg-slate-200/60 animate-pulse" />
          <div className="h-10 w-40 rounded-xl bg-slate-200/60 animate-pulse" />
        </div>
      )}

      {/* No mock on the picked day */}
      {!day && mode === 'mock' && !sectionBusy && (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
          <CalendarDays className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-bold text-slate-700">No mock on this day</p>
          <p className="mt-1 text-xs text-slate-500">Step with the arrows or pick another day on the calendar.</p>
        </div>
      )}

      {/* The day's mock */}
      {day && mode === 'mock' && !sectionBusy && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-black text-slate-900">{day.title}</h3>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide border ${pill.cls}`}>{pill.label}</span>
            {day.cycle && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-900 text-white">
                Day {day.cycle.dayIndex} of {day.cycle.dayCount}
              </span>
            )}
            {!day.paperAvailable && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">Upcoming</span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            {day.examType && <span className="font-bold text-slate-600">{day.examType}</span>}
            {/* Batch 925: the day's own exam start, when the admin timed it. */}
            {day.startAt && clock12Of(day.startAt.hour, day.startAt.minute) && (
              <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Exam starts {clock12Of(day.startAt.hour, day.startAt.minute)}</span>
            )}
            {day.durationMinutes > 0 && (
              <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {day.durationMinutes} min</span>
            )}
            {day.questionCount > 0 && <span>{day.questionCount} questions</span>}
            <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {day.resultsMode === 'unfixed' ? 'Results are released immediately' : `Results drop at ${clockOf(String(day.releaseAt || ''))}`}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(paper && paper !== 'none'
              ? paper.subjectCounts.map((s) => `${s.subject} · ${s.count}`)
              : day.subjects.filter(Boolean)
            ).map((s) => (
              <span key={s} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">{s}</span>
            ))}
          </div>
          {day.paperAvailable && (
            paper === undefined ? (
              <button
                type="button"
                onClick={() => loadPaper(day.date, paperProg)}
                disabled={paperBusy}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black text-white disabled:opacity-60 cursor-pointer"
                style={{ background: 'var(--brand, #0f172a)' }}
              >
                {paperBusy ? 'Opening…' : <><FileText className="w-4 h-4" /> View paper</>}
              </button>
            ) : paper === 'none' ? (
              <p className="mt-4 text-xs text-slate-500">The paper for that day is not available.</p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowPaper((v) => !v)}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black text-white cursor-pointer"
                  style={{ background: 'var(--brand, #0f172a)' }}
                >
                  <FileText className="w-4 h-4" /> {showPaper ? 'Hide paper' : 'View paper'}
                </button>
                {showPaper && <PaperView paper={paper} />}
              </>
            )
          )}
        </div>
      )}

      {/* The day's board */}
      {mode === 'leaderboard' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          {/* Batch 922: the window pills replace the leaderboard's date
              strip; the facility's exam programmes sit above them, and the
              active pill is white on the soft track like the student's. */}
          {programmes.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1 mb-2">
              {programmes.map((p) => {
                const on = progName === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => { setProgName(p); void loadSection(p); }}
                    className={`shrink-0 min-h-[32px] px-3 rounded-full text-xs font-black border-2 transition-colors cursor-pointer ${on ? 'text-white border-transparent' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                    style={on ? { background: 'var(--brand, #0f172a)' } : undefined}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex p-1.5 bg-slate-100 rounded-2xl">
            {(['daily', 'weekly', 'monthly'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setBoardWindow(w)}
                className={`flex-1 min-w-[96px] py-2.5 text-sm font-black rounded-xl transition-all cursor-pointer ${boardWindow === w ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {w === 'daily' ? 'Daily' : w === 'weekly' ? 'Weekly' : 'Monthly'}
              </button>
            ))}
          </div>
          {board && (
            <p className="text-center text-xs font-bold text-slate-400 mt-1">
              {boardWindow === 'daily'
                ? (board.date === today ? `Today · ${fmtDay(board.date)}` : fmtDay(board.date))
                : `${boardWindow === 'weekly' ? 'Last 7 days' : 'Last 30 days'} · ${fmtDay(String(board.start || ''))} – ${fmtDay(String(board.end || ''))}`}
            </p>
          )}
          {/* Batch 925: the board's rows load as skeleton bars. */}
          {!board ? (
            boardBusy ? (
              <div className="space-y-2" aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded-2xl bg-slate-200/60 animate-pulse" />
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">Pick a day to see the board.</p>
            )
          ) : !board.released ? (
            <div className="text-center py-6">
              <Clock className="w-7 h-7 text-slate-300 mx-auto" />
              {boardWindow === 'daily' ? (
                <>
                  <p className="mt-2 text-sm font-bold text-slate-700">Results are not out yet</p>
                  {board.resultsMode === 'unfixed'
                    ? <p className="mt-1 text-xs text-slate-500">They are released immediately.</p>
                    : (board.releaseAt && <p className="mt-1 text-xs text-slate-500">They drop at {clockOf(board.releaseAt)}.</p>)}
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm font-bold text-slate-700">Nothing released yet</p>
                  <p className="mt-1 text-xs text-slate-500">Boards appear here as each mock passes its release time.</p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black text-slate-900">Leaderboard</h3>
                {board.cycle && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-900 text-white">
                    Day {board.cycle.dayIndex} of {board.cycle.dayCount}
                  </span>
                )}
                {board.mockTitle && <span className="text-xs text-slate-500">{board.mockTitle}</span>}
              </div>
              {board.entries.length === 0 ? (
                <div className="py-6 text-center">
                  <Users className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="mt-2 text-sm font-bold text-slate-700">No results on this board yet</p>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {board.entries.map((e, i) => (
                    <div key={`${e.username}-${i}`} className="flex items-center gap-3 rounded-2xl border border-slate-200 px-3.5 py-2.5">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${e.rank <= 3 ? 'text-white' : 'bg-slate-100 text-slate-600'}`}
                        style={e.rank <= 3 ? { background: 'var(--brand, #0f172a)' } : undefined}
                      >
                        {e.rank}
                      </span>
                      <img
                        src={e.avatar || initialsAvatar(String(e.username || ''))}
                        alt=""
                        className="w-8 h-8 rounded-full object-cover border border-slate-200 bg-white shrink-0"
                      />
                      <span className="flex-1 min-w-0 text-sm font-bold text-slate-800 truncate">{e.username}</span>
                      <span className="text-sm font-black text-slate-900">{e.score}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {calOpen && (
        <AdminCalSheet
          value={selected}
          today={today}
          minDate={minDate}
          maxDate={maxDate}
          onPick={(d) => { setSelected(d); setShowPaper(false); }}
          onClose={() => setCalOpen(false)}
        />
      )}
    </div>
  );
};
