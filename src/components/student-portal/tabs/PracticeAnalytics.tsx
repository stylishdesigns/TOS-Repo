import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { useFirebase } from '../../../context/FirebaseContext';
import { CheckCircle, ChevronDown, Sparkles, TrendingUp } from 'lucide-react';
import type { Student } from '../../../types';
import type { PracticeReviewRequest } from './practiceReview';
import { flushPendingPracticeSummaries, localDay, PRACTISE_NOW_KEY } from '../practiceSummaryClient';

// Practice Analytics (Prompt P5b). Shows the student their OWN practice
// numbers only: what they answered, how well, and when. Nothing here feeds
// Performance, scores, leaderboards or tutor views, and nothing about the
// question bank itself (no bank counts, no class comparisons).

interface TopicStats {
  name: string;
  answered: number;
  correct: number;
}

interface SubjectStats {
  name: string;
  answered: number;
  correct: number;
  topics?: Record<string, TopicStats>;
}

interface Summary {
  updatedAt: string | null;
  totals: { answered: number; correct: number; sessions: number };
  days: Record<string, boolean>;
  subjects: Record<string, SubjectStats>;
  // Batch 168: per-subject per-day counts (server keeps a 60-day window),
  // keyed by the server's normalised subject key.
  dailySubjects?: Record<string, Record<string, { answered: number; correct: number }>>;
  recent: Array<{
    at: string;
    sessionId?: string;
    examType?: string;
    subject?: string;
    topic?: string;
    mode?: string;
    answered?: number;
    correct?: number;
  }>;
}

const CACHE_KEY = 'TOS_practice_last_summary';

function pct(correct: number, answered: number): number {
  if (!answered || answered <= 0) return 0;
  return Math.round((correct / answered) * 100);
}

/** Batch 168: client copy of the server's field-path-safe subject key, so
 * the weekly per-subject map can be matched back to a registered subject. */
function normKeyClient(raw: string): string {
  const key = encodeURIComponent(raw)
    .replace(/%/g, '_p')
    .replace(/\./g, '_d')
    .replace(/~/g, '_t')
    .replace(/\*/g, '_s')
    .replace(/!/g, '_x')
    .replace(/'/g, '_q')
    .replace(/\(/g, '_o')
    .replace(/\)/g, '_c');
  return (key || 'unknown').slice(0, 100);
}

function dayKeyFor(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function readCache(): Summary | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || !v.totals || typeof v.totals.answered !== 'number') return null;
    return v as Summary;
  } catch {
    return null;
  }
}

function writeCache(s: Summary | null) {
  try {
    if (s) localStorage.setItem(CACHE_KEY, JSON.stringify(s));
    else localStorage.removeItem(CACHE_KEY);
  } catch { /* ignore */ }
}

interface Row {
  subject: string;
  topic: string;
  answered: number;
  correct: number;
}

function collectTopics(s: Summary): Row[] {
  const rows: Row[] = [];
  for (const sk of Object.keys(s.subjects || {})) {
    const sub = s.subjects[sk];
    const subjectName = sub?.name || sk;
    for (const tk of Object.keys(sub?.topics || {})) {
      const t = sub.topics![tk];
      if (!t || typeof t.answered !== 'number' || t.answered <= 0) continue;
      rows.push({ subject: subjectName, topic: t?.name || tk, answered: t.answered, correct: t.correct || 0 });
    }
  }
  return rows;
}

interface SubjectRow {
  key: string;
  name: string;
  answered: number;
  correct: number;
  topics: Array<{ key: string; name: string; answered: number; correct: number }>;
}

function collectSubjects(s: Summary): SubjectRow[] {
  const rows: SubjectRow[] = [];
  for (const sk of Object.keys(s.subjects || {})) {
    const sub = s.subjects[sk];
    if (!sub || !sub.answered || sub.answered <= 0) continue;
    const topics = Object.keys(sub?.topics || {})
      .map((tk) => ({ key: tk, name: sub.topics![tk]?.name || tk, answered: sub.topics![tk]?.answered || 0, correct: sub.topics![tk]?.correct || 0 }))
      .filter((t) => t.answered > 0)
      .sort((a, b) => b.answered - a.answered);
    rows.push({ key: sk, name: sub.name || sk, answered: sub.answered, correct: sub.correct || 0, topics });
  }
  return rows.sort((a, b) => b.answered - a.answered);
}

// Batch 967: a short when-label for a stored attempt.
function whenLabel(at: string | number): string {
  try {
    const d = new Date(at);
    if (Number.isNaN(d.getTime())) return '';
    const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const now = new Date();
    if (day(d) === day(now)) return `Today ${time}`;
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    if (day(d) === day(yest)) return `Yesterday ${time}`;
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface PracticeAnalyticsProps {
  onStartPractice: () => void;
  // Batch 168: the student's registered subjects feed the Last 7 days graph;
  // the review callback hands a stored session to the practice screen.
  student?: Student | null;
  onReviewPractice?: (record: PracticeReviewRequest) => void;
  // Batch 170: true while the student is actually looking at this screen, so
  // the summary refetches on every visit instead of only on first mount.
  active?: boolean;
}

export const PracticeAnalytics: React.FC<PracticeAnalyticsProps> = ({ onStartPractice, student, onReviewPractice, active }) => {
  const { activeCentre } = useApp();
  const { user } = useFirebase();
  const centreId = activeCentre?.id || '';

  const [cached] = useState<Summary | null>(() => readCache());
  const [live, setLive] = useState<Summary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const summary = live ?? cached;

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      if (user) await flushPendingPracticeSummaries(async () => user.getIdToken());
    } catch { /* a failed flush never blocks the summary read */ }
    try {
      if (!user || !centreId) {
        setStatus('error');
        return;
      }
      const token = await user.getIdToken();
      const res = await fetch(`/api/student/practice/summary?centreId=${encodeURIComponent(centreId)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = await res.json();
      const next = data && data.found ? (data.summary as Summary) : null;
      setLive(next);
      writeCache(next);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [user, centreId]);

  // Batch 170: batch 169 keeps this screen mounted while the student
  // practises, so a load that only ran on mount never saw the practices
  // finished afterwards. Refetch every time the student actually opens
  // Analytics; load() flushes any pending session summary first, so a
  // just-finished practice lands in the same read.
  useEffect(() => {
    if (active === undefined || active) void load();
  }, [active, load, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Batch 168: which "Worth another look" row has its actions open.
  const [openRow, setOpenRow] = useState<string>('');

  // Latest stored session for a subject+topic that actually carries the
  // student's answers (sessions saved before batch 168 carry none).
  const reviewFor = useCallback((subject: string, topic: string, sessionId?: string): PracticeReviewRequest | null => {
    const list = (summary?.recent || []) as any[];
    // Batch 1040: essay sessions carry their written parts in essayAnswers
    // (the option map stays empty), so a written essay is reviewable too.
    const hasAnswers = (r: any) => r && ((r.answers && typeof r.answers === 'object' && Object.keys(r.answers).length > 0)
      || (r.essayAnswers && typeof r.essayAnswers === 'object' && Object.keys(r.essayAnswers).length > 0));
    // Batch 967: a history row names its own attempt, so the stored session
    // with that exact id wins; the subject+topic scan stays as the fallback.
    let hit: any;
    if (sessionId) hit = list.find((r) => String(r.sessionId || '') === sessionId && hasAnswers(r));
    if (!hit) {
      const s = String(subject || '').trim().toLowerCase();
      const tp = String(topic || '').trim().toLowerCase();
      hit = list.find((r) => r
        && String(r.subject || '').trim().toLowerCase() === s
        && String(r.topic || '').trim().toLowerCase() === tp
        && hasAnswers(r));
    }
    if (!hit) return null;
    return {
      sessionId: String(hit.sessionId || ''),
      subject: String(hit.subject || subject),
      topic: String(hit.topic || topic),
      examType: hit.examType,
      mode: hit.mode,
      answered: typeof hit.answered === 'number' ? hit.answered : undefined,
      correct: typeof hit.correct === 'number' ? hit.correct : undefined,
      at: typeof hit.at === 'number' ? hit.at : undefined,
      answers: hit.answers as Record<string, string>,
      // Batch 1042: the full question list rides along, so the review shows
      // the whole session, the unanswered questions included.
      questionIds: Array.isArray(hit.questionIds)
        ? hit.questionIds.map((v: unknown) => String(v || '').trim().slice(0, 120)).filter(Boolean)
        : undefined,
      essayAnswers: hit.essayAnswers && typeof hit.essayAnswers === 'object' ? (hit.essayAnswers as Record<string, string>) : undefined,
      essayMarks: hit.essayMarks && typeof hit.essayMarks === 'object' ? (hit.essayMarks as Record<string, number>) : undefined,
      essayMaxMarks: typeof hit.essayMaxMarks === 'number' ? hit.essayMaxMarks : undefined,
      essayGrades: hit.essayGrades && typeof hit.essayGrades === 'object' ? (hit.essayGrades as any) : undefined,
    };
  }, [summary]);

  // Batch 168: one bar per registered subject (the union of the programme
  // picks, falling back to the subject list), with this week's activity.
  const graphRows = useMemo(() => {
    if (!summary) return [];
    const picks: string[] = [];
    const push = (v: unknown) => {
      const t = String(v ?? '').trim();
      if (t && !picks.some((n) => n.toLowerCase() === t.toLowerCase())) picks.push(t);
    };
    (((student as any)?.programmes || []) as Array<{ subjects?: string[] }>).forEach((p) => (p?.subjects || []).forEach(push));
    (((student as any)?.subjects || []) as string[]).forEach(push);
    if (picks.length === 0) return [];
    const daily = summary.dailySubjects && typeof summary.dailySubjects === 'object' ? summary.dailySubjects : {};
    const nameByKey: Record<string, string> = {};
    const subjectEntries = Object.entries((summary.subjects || {}) as Record<string, SubjectStats>);
    subjectEntries.forEach(([k, v]) => {
      if (v && typeof v === 'object' && v.name) nameByKey[String(v.name).trim().toLowerCase()] = k;
    });
    const weekKeys = new Set(Array.from({ length: 7 }, (_, i) => dayKeyFor(-i)));
    return picks.map((name) => {
      const direct = normKeyClient(name);
      const key = Object.keys(daily).some((day) => daily[day]?.[direct])
        ? direct
        : (nameByKey[name.toLowerCase()] || direct);
      let answered = 0;
      let correct = 0;
      Object.keys(daily).forEach((day) => {
        if (!weekKeys.has(day)) return;
        const cell = daily[day]?.[key];
        if (cell) { answered += Number(cell.answered) || 0; correct += Number(cell.correct) || 0; }
      });
      return { name, answered, correct, accuracy: pct(correct, answered) };
    });
  }, [summary, student]);

  const startTopic = useCallback((subject: string, topic: string) => {
    try {
      localStorage.setItem(PRACTISE_NOW_KEY, JSON.stringify({ subject, topic }));
    } catch { /* ignore */ }
    onStartPractice();
  }, [onStartPractice]);

  const toggleSubject = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Derived views. The streak counts consecutive days with at least one
  // session, counting back from today (or yesterday if today has none yet,
  // since the day is not over). One missed day resets it.
  const view = useMemo(() => {
    if (!summary) return null;
    const totals = summary.totals || { answered: 0, correct: 0, sessions: 0 };
    const hasData = totals.answered > 0 || (summary.recent?.length || 0) > 0;
    const today = localDay();
    const week = Array.from({ length: 7 }, (_, i) => dayKeyFor(-i));
    const weekPractised = week.filter((d) => summary.days?.[d]).length;
    let streak = 0;
    if (summary.days?.[today]) streak += 1;
    for (let i = 1; i <= 60; i += 1) {
      if (summary.days?.[dayKeyFor(-i)]) streak += 1;
      else break;
    }
    const topics = collectTopics(summary);
    const scored = topics.map((r) => ({ ...r, accuracy: pct(r.correct, r.answered) }));
    // Batch 967: the weak-topics list is gone. The Worth another look card
    // is the attempt history (view.recent), every attempt whatever the score.
    const doingWell = scored
      .filter((r) => r.answered >= 5)
      .sort((a, b) => b.accuracy - a.accuracy || b.answered - a.answered)
      .slice(0, 3);
    const subjectRows = collectSubjects(summary);
    const weekStrip = week.map((day) => ({
      day,
      practised: Boolean(summary.days?.[day]),
      letter: WEEKDAY_LETTER[new Date(day + 'T12:00:00').getDay()],
    })).reverse();
    return {
      hasData,
      totals,
      accuracy: pct(totals.correct, totals.answered),
      weekPractised,
      streak,
      doingWell,
      subjectRows,
      weekStrip,
      recent: (summary.recent || []).slice(0, 5),
    };
  }, [summary]);

  if (status === 'loading' && !summary) {
    return (
      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4" data-testid="practice-analytics-loading">
        <div className="h-16 rounded-2xl bg-slate-100 animate-pulse" />
        <div className="h-4 w-3/4 rounded bg-slate-100 animate-pulse" />
        <div className="h-4 w-1/2 rounded bg-slate-100 animate-pulse" />
        <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (status === 'error' && !summary) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4" data-testid="practice-analytics-error">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <TrendingUp className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-black text-slate-900 tracking-tight">Practice Analytics</h3>
        <p className="text-sm text-slate-500 leading-relaxed font-medium">
          Couldn't load your progress. Try again.
        </p>
        <button
          type="button"
          onClick={retry}
          className="h-11 px-5 rounded-full bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-sm font-extrabold shadow-sm active:scale-[0.98] transition-transform cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!view || !view.hasData) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4" data-testid="practice-analytics-empty">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <TrendingUp className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs mx-auto">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-100/60 text-orange-700 text-[10px] font-extrabold uppercase tracking-wider mb-1">
            <Sparkles className="w-3 h-3" />
            <span>Progress Insights</span>
          </div>
          <h3 className="text-lg font-black text-slate-900 tracking-tight">Practice Analytics</h3>
          <p className="text-sm text-slate-500 leading-relaxed font-medium">
            Do your first practice and your progress shows up here.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartPractice}
          className="h-11 px-6 rounded-full bg-orange-600 text-white text-sm font-extrabold shadow-sm active:scale-[0.98] transition-transform cursor-pointer"
        >
          Start practising
        </button>
      </div>
    );
  }

  const { totals, accuracy, weekPractised, streak } = view;

  return (
    <div className="space-y-3" data-testid="practice-analytics">
      {/* Summary line */}
      <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-2">
        <p className="text-sm font-extrabold text-slate-900 leading-relaxed" data-testid="practice-summary-line">
          {totals.answered} question{totals.answered === 1 ? '' : 's'} answered · {accuracy}% correct · {weekPractised}{' '}
          {weekPractised === 1 ? 'day' : 'days'} practised this week
        </p>
        {streak > 0 && (
          <p className="text-xs text-slate-500 font-medium">
            {streak === 1 ? "You're on a streak. Keep it going." : `You're on a ${streak}-day streak. Keep it going.`}
          </p>
        )}
        {status === 'error' && (
          <p className="text-xs text-slate-400 font-medium">
            Showing your last saved progress.{' '}
            <button type="button" onClick={retry} className="font-bold text-orange-700 cursor-pointer">
              Try again
            </button>
          </p>
        )}
      </div>

      {/* Batch 1040 (user ruled): the Last 7 days day strip and the
          per-subject graph moved up, directly under the summary line, so the
          week's picture sits beside the streak report instead of at the
          bottom. */}
      {/* Last 7 days: the day strip and the streak line (batch 170). */}
      <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3" data-testid="practice-week">
        <h4 className="text-sm font-extrabold text-slate-900">Last 7 days</h4>
        <div className="flex items-center gap-1.5">
          {view.weekStrip.map((d) => (
            <div
              key={d.day}
              className={`flex-1 flex flex-col items-center gap-1 rounded-xl py-2 ${
                d.practised ? 'bg-orange-600/10 text-orange-700' : 'bg-slate-50 text-slate-300'
              }`}
              title={d.day}
            >
              <span className="text-[10px] font-extrabold">{d.letter}</span>
              <span className={`w-2 h-2 rounded-full ${d.practised ? 'bg-orange-600' : 'bg-slate-200'}`} />
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500 font-medium">
          {streak > 0
            ? `${streak} day${streak === 1 ? '' : 's'} in a row.`
            : 'Practise today to start a streak.'}
        </p>
      </div>

      {/* Batch 170: the per-subject graph sits below the day strip; batch
          1040 moved both up under the summary line. A subject practised this
          week carries the facility colour with a heat depth by accuracy; one
          not practised stays grey. */}
      {graphRows.length > 0 ? (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3" data-testid="practice-subject-graph">
          <h4 className="text-sm font-extrabold text-slate-900">Last 7 days by subject</h4>
          <div className="flex items-end gap-1.5">
            {(() => {
              const maxAnswered = Math.max(1, ...graphRows.map((sub) => sub.answered));
              return graphRows.map((sub) => (
                <div
                  key={sub.name}
                  className="flex-1 min-w-0 flex flex-col items-center gap-1"
                  title={sub.answered > 0
                    ? `${sub.name}: ${sub.correct} of ${sub.answered} correct this week`
                    : `${sub.name}: not practised this week`}
                >
                  <span className="text-[10px] font-extrabold text-slate-500">{sub.answered > 0 ? sub.answered : ''}</span>
                  <div
                    className={`w-full max-w-[26px] rounded-t-md ${sub.answered > 0 ? 'bg-[var(--brand,#0F172A)]' : 'bg-slate-200'}`}
                    style={{
                      height: `${sub.answered > 0 ? Math.max(12, Math.round((sub.answered / maxAnswered) * 88)) : 7}px`,
                      opacity: sub.answered > 0 ? 0.45 + 0.55 * (sub.accuracy / 100) : 1,
                    }}
                  />
                  <span className="text-[9px] font-bold text-slate-500 truncate max-w-full">{sub.name}</span>
                </div>
              ));
            })()}
          </div>
          <p className="text-xs text-slate-500 font-medium">
            Grey means that subject has not been practised this week.
          </p>
        </div>
      ) : null}


      {/* Batch 967: the card is the attempt history. Every stored practice
          attempt shows, whatever the score; the card rides the five most
          recent (the server keeps the last 20). */}
      {view.recent.length > 0 && (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3" data-testid="practice-history">
          <h4 className="text-sm font-extrabold text-slate-900">Worth another look</h4>
          <div className="space-y-2">
            {view.recent.map((r) => {
              const rowKey = `${r.sessionId || r.at}__${r.subject}__${r.topic}`;
              const open = openRow === rowKey;
              const rec = reviewFor(r.subject || '', r.topic || '', r.sessionId);
              const when = whenLabel(r.at);
              return (
                <div key={rowKey} className="bg-slate-50 rounded-2xl px-3 py-2.5 space-y-2">
                  <div className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{r.topic || 'Practice'}</p>
                      <p className="text-xs text-slate-500 font-medium truncate">
                        {r.subject || 'Practice'} · {r.correct || 0} of {r.answered || 0} correct{when ? ` · ${when}` : ''}
                      </p>
                    </div>
                    {/* Batch 171: while the row's dropdown is open the
                        dropdown already carries Practise this, so the
                        always-visible one steps aside and returns on close. */}
                    {!open ? (
                      <button
                        type="button"
                        onClick={() => startTopic(r.subject || '', r.topic || '')}
                        className="shrink-0 h-11 px-3.5 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold active:scale-[0.98] transition-transform cursor-pointer"
                      >
                        Practise this
                      </button>
                    ) : null}
                    {/* Batch 168: the per-topic dropdown. Open it and Review
                        and Practise this appear under the topic, so review
                        data only loads when a student actually asks. */}
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={open ? 'Hide actions' : 'Show review and practice actions'}
                      onClick={() => setOpenRow(open ? '' : rowKey)}
                      className="shrink-0 w-9 h-11 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center cursor-pointer hover:border-[#CBD5E1]"
                    >
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {open ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!rec}
                        title={rec ? 'Review what you did in this practice' : 'Reviews start from your next practice'}
                        onClick={() => { if (rec) onReviewPractice?.(rec); }}
                        className="flex-1 h-10 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Review
                      </button>
                      <button
                        type="button"
                        onClick={() => startTopic(r.subject || '', r.topic || '')}
                        className="flex-1 h-10 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold cursor-pointer hover:border-[#CBD5E1]"
                      >
                        Practise this
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Doing well: highest-accuracy topics with enough answers */}
      {view.doingWell.length > 0 && (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3" data-testid="practice-doing-well">
          <h4 className="text-sm font-extrabold text-slate-900">Doing well</h4>
          <div className="space-y-2">
            {view.doingWell.map((r) => (
              <div key={`${r.subject}__${r.topic}`} className="flex items-center gap-3 bg-orange-50/60 rounded-2xl px-3 py-2.5">
                <CheckCircle className="w-4 h-4 shrink-0 text-orange-700" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{r.topic}</p>
                  <p className="text-xs text-slate-500 font-medium truncate">{r.subject}</p>
                </div>
                <p className="shrink-0 text-xs font-extrabold text-orange-700">{r.accuracy}%</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* By subject: expandable rows */}
      {view.subjectRows.length > 0 && (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-2" data-testid="practice-by-subject">
          <h4 className="text-sm font-extrabold text-slate-900">By subject</h4>
          <div className="space-y-2">
            {view.subjectRows.map((s) => {
              const open = expanded.has(s.key);
              return (
                <div key={s.key} className="border border-slate-100 rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSubject(s.key)}
                    className="w-full flex items-center gap-3 px-3 py-3 text-left cursor-pointer active:bg-slate-50"
                    aria-expanded={open}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{s.name}</p>
                      <p className="text-xs text-slate-500 font-medium">{pct(s.correct, s.answered)}% correct · {s.answered} answered</p>
                    </div>
                    <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && s.topics.length > 0 && (
                    <div className="px-3 pb-3 space-y-1.5">
                      {s.topics.map((t) => (
                        <div key={t.key} className="flex items-center gap-3 bg-slate-50 rounded-xl px-3 py-2">
                          <p className="flex-1 min-w-0 text-xs font-bold text-slate-800 truncate">{t.name}</p>
                          <p className="shrink-0 text-xs text-slate-500 font-medium">
                            {pct(t.correct, t.answered)}% · {t.answered} answered
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
};
