import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, CalendarDays, Clock, FileText, Lock, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../tos/tosShared';

/**
 * Batch 913: the facility admin's read-only window on the TOS mock.
 * TOS sets the mocks; a facility cannot create or edit them (their only
 * creation surface is assessments), so this section is view-only, placed
 * below Tutors Assessment. It carries two toggles: "CBT mock", the day
 * strip plus the day's frozen paper narrowed to the subjects the facility
 * runs, and "Leaderboard", the day's board holding only the facility's own
 * students, ranked on the full board. The server decides the scoping on
 * every call; nothing here starts, saves, submits or edits an attempt.
 */

type MockDay = {
  id: string; date: string; title: string; examType: string; status: string;
  durationMinutes: number; questionCount: number; subjects: string[];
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
  entries: Array<{ rank: number; username: string; score: number }>;
};

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function dayChipLabel(ymd: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const d = new Date(`${ymd}T12:00:00Z`);
  const t = new Date(`${today || ymd}T12:00:00Z`);
  const diff = Math.round((t.getTime() - d.getTime()) / 86400000);
  const wd = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const label = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (diff === 0) return `Today · ${wd}`;
  if (diff === 1) return `Yesterday · ${wd}`;
  return `${wd} · ${label}`;
}

function clockOf(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
}

function statusPill(status: string): { label: string; cls: string } {
  const s = String(status || '');
  if (s === 'live') return { label: 'Live', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (s === 'released') return { label: 'Released', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  if (s === 'missed') return { label: 'Missed', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
  return { label: s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
}

/** The frozen paper in read-only: grouped by subject, options listed, no
 * interaction of any kind. */
const ReadOnlyPaper: React.FC<{ paper: AdminPaper }> = ({ paper }) => {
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

  return (
    <div className="mt-4 space-y-5">
      <div className="flex items-center gap-2 text-[11px] text-slate-500">
        <Lock className="w-3.5 h-3.5" />
        <span>Read-only. Students attempt this paper; admins can view it.</span>
      </div>
      {groups.map(([subject, qs]) => (
        <div key={subject}>
          <div className="flex items-center gap-2 mb-2">
            <span className="text-sm font-black text-slate-900">{subject}</span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">{qs.length} question{qs.length === 1 ? '' : 's'}</span>
          </div>
          <div className="space-y-2">
            {qs.map((q, i) => (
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
      ))}
    </div>
  );
};

export const AdminCbtMockTab: React.FC = () => {
  const { activeCentreId, addToast } = useApp();
  const [mode, setMode] = useState<'mock' | 'leaderboard'>('mock');
  const [days, setDays] = useState<MockDay[]>([]);
  const [today, setToday] = useState('');
  const [selected, setSelected] = useState('');
  const [paperMap, setPaperMap] = useState<Record<string, AdminPaper | 'none'>>({});
  const [paperBusy, setPaperBusy] = useState(false);
  const [boardMap, setBoardMap] = useState<Record<string, AdminBoard>>({});
  const [boardBusy, setBoardBusy] = useState(false);
  const [showPaper, setShowPaper] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!activeCentreId) return undefined;
    (async () => {
      try {
        const out: any = await api(`/api/admin/mock/section?centreId=${encodeURIComponent(activeCentreId)}`);
        if (!alive) return;
        const list: MockDay[] = Array.isArray(out?.days) ? out.days : [];
        setDays(list);
        setToday(String(out?.today || ''));
        setSelected(list.find((d) => d.date === out?.today)?.date || list[list.length - 1]?.date || '');
      } catch (e: any) {
        if (alive) addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the mock section.' });
      }
    })();
    return () => { alive = false; };
  }, [activeCentreId]);

  const day = useMemo(() => days.find((d) => d.date === selected) || null, [days, selected]);

  const loadPaper = useCallback(async (date: string) => {
    if (!activeCentreId || !date || paperMap[date] || paperBusy) return;
    setPaperBusy(true);
    try {
      const out: any = await api(`/api/admin/mock/paper?centreId=${encodeURIComponent(activeCentreId)}&date=${encodeURIComponent(date)}`);
      setPaperMap((m) => ({ ...m, [date]: out?.paper ? (out.paper as AdminPaper) : 'none' }));
    } catch (e: any) {
      setPaperMap((m) => ({ ...m, [date]: 'none' }));
      addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the paper.' });
    } finally {
      setPaperBusy(false);
    }
  }, [activeCentreId, paperMap, paperBusy]);

  const loadBoard = useCallback(async (date: string) => {
    if (!activeCentreId || !date || boardMap[date] || boardBusy) return;
    setBoardBusy(true);
    try {
      const out: any = await api(`/api/admin/mock/leaderboard?centreId=${encodeURIComponent(activeCentreId)}&date=${encodeURIComponent(date)}`);
      if (out?.ok) setBoardMap((m) => ({ ...m, [date]: out as AdminBoard }));
    } catch (e: any) {
      addToast({ type: 'error', title: 'CBT mock', description: e?.message || 'Could not load the leaderboard.' });
    } finally {
      setBoardBusy(false);
    }
  }, [activeCentreId, boardMap, boardBusy]);

  useEffect(() => {
    if (mode === 'leaderboard' && selected) loadBoard(selected);
  }, [mode, selected, loadBoard]);

  if (!activeCentreId) return null;

  const pill = statusPill(day?.status || '');
  const paper = selected ? paperMap[selected] : undefined;
  const board = selected ? boardMap[selected] : undefined;

  return (
    <div className="space-y-4 pb-16">
      {/* Section header with the two toggles */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0" style={{ background: 'var(--brand, #0f172a)' }}>
            <Award className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-black text-slate-900">CBT mock</h2>
            <p className="text-xs text-slate-500">Set by TOS for your exam programmes · view only</p>
          </div>
        </div>
        <div className="mt-4 inline-flex p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setMode('mock')}
            className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${mode === 'mock' ? 'text-white shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            style={mode === 'mock' ? { background: 'var(--brand, #0f172a)' } : undefined}
          >
            CBT mock
          </button>
          <button
            type="button"
            onClick={() => setMode('leaderboard')}
            className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${mode === 'leaderboard' ? 'text-white shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            style={mode === 'leaderboard' ? { background: 'var(--brand, #0f172a)' } : undefined}
          >
            Leaderboard
          </button>
        </div>
      </div>

      {/* Day strip, newest to oldest like the students' view */}
      {days.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 text-center">
          <CalendarDays className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-bold text-slate-700">No mock days in the last 30 days</p>
          <p className="mt-1 text-xs text-slate-500">Mocks are set by TOS. Days with a mock for your exam programmes appear here.</p>
        </div>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {days.map((d) => {
            const active = d.date === selected;
            return (
              <button
                key={d.id || d.date}
                type="button"
                onClick={() => { setSelected(d.date); setShowPaper(false); }}
                className={`px-3.5 py-2 rounded-xl border text-[11px] font-bold whitespace-nowrap transition-all ${active ? 'text-white border-transparent shadow-md' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'}`}
                style={active ? { background: 'var(--brand, #0f172a)' } : undefined}
              >
                {dayChipLabel(d.date, today)}
              </button>
            );
          })}
        </div>
      )}

      {/* Mock detail */}
      {day && mode === 'mock' && (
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
            {day.durationMinutes > 0 && (
              <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {day.durationMinutes} min</span>
            )}
            {day.questionCount > 0 && <span>{day.questionCount} questions</span>}
            <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {day.resultsMode === 'unfixed' ? 'Results appear as soon as students submit' : `Results drop ${clockOf(String(day.releaseAt || ''))}`}</span>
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
                onClick={() => loadPaper(day.date)}
                disabled={paperBusy}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black text-white disabled:opacity-60"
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
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black text-white"
                  style={{ background: 'var(--brand, #0f172a)' }}
                >
                  <FileText className="w-4 h-4" /> {showPaper ? 'Hide paper' : 'View paper'}
                </button>
                {showPaper && <ReadOnlyPaper paper={paper} />}
              </>
            )
          )}
        </div>
      )}

      {/* Leaderboard, own students only, ranked on the full board */}
      {day && mode === 'leaderboard' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          {!board ? (
            <p className="text-sm text-slate-500">{boardBusy ? 'Loading…' : 'Pick a day to see the board.'}</p>
          ) : !board.released ? (
            <div className="text-center py-6">
              <Clock className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-bold text-slate-700">Results are not out yet</p>
              {board.resultsMode === 'unfixed'
                ? <p className="mt-1 text-xs text-slate-500">They appear as soon as students submit.</p>
                : (board.releaseAt && <p className="mt-1 text-xs text-slate-500">They drop at {clockOf(board.releaseAt)}.</p>)}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black text-slate-900">Your facility's students</h3>
                {board.cycle && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-900 text-white">
                    Day {board.cycle.dayIndex} of {board.cycle.dayCount}
                  </span>
                )}
                {board.mockTitle && <span className="text-xs text-slate-500">{board.mockTitle}</span>}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {board.totalAttempts > 0
                  ? `Ranked on the full board of ${board.totalAttempts} participants — only your students are listed.`
                  : 'Only your students are listed.'}
              </p>
              {board.entries.length === 0 ? (
                <div className="py-6 text-center">
                  <Users className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="mt-2 text-sm font-bold text-slate-700">No student from your facility has taken this mock yet</p>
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
    </div>
  );
};
