import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronDown, Clock, Timer, Play, Trophy,
  CheckCircle2, XCircle, LayoutGrid, Check, AlertTriangle, Hourglass,
  BadgeCheck, CalendarX2, X, Send, Medal, BookOpen, PencilLine, UserPlus, Loader2, Coffee, Zap } from 'lucide-react';
import { api } from '../../tos/tosShared';
import { initialsAvatar } from '../../../lib/avatar';
import { subjectTileFor } from '../../../lib/subjectTile';
// Batch 316: the per-question clock's shared math (one definition, two
// readers: the phone and the server routes agree on every rule).
import { PqState, pqAdvance, pqCatchUp, PQ_BLINK_FRACTION } from '../../../lib/mockTimer';
import { programmeDotColourMap } from '../../../lib/programmeDotColours';
import { MathText, cleanOptionText } from '../../common/MathText';
import { QbTable } from '../../common/QbTable';
// Batch 978: the mock exam borrows the practice session's floating calculator
// (same component, same corner) whenever the paper's subject combination
// carries a calculation subject.
import { PracticeCalculator, isCalculationSubject } from './practiceCalculator';
import { passageKeyOf, splitPassageGroup, PASSAGE_TOPICS, passageTopicOf, readingTextRunsOf, clozeStemAtPosition, clozePassageAtOffset } from '../../../lib/qbPassages';
import { useApp } from '../../../context/AppContext';
import type { Student } from '../../../types';

/**
 * TOS student mock screens (prompt S, pieces S3-S5). One day view wired to
 * the server-side mock routes: a date strip (yesterday, today, tomorrow)
 * whose day card carries the mock for that date, the attempt and the released
 * result, plus the leaderboard (one board across all centres, usernames and
 * scores only). Every rule the server enforces shows up here as a state the
 * student can see; the phone never decides anything the server has not
 * already told it.
 */

type Json = any;

const LS_KEY = (mockId: string) => `tos_mock_answers_${mockId}`;

/** Deterministic rng so a resumed attempt shows the same question order. */
function mulberry(seed: number): () => number {
  let s = Number(seed) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Batch 916: the subjects never mix. Every question sits inside its own
 * subject's block, and the seeded shuffle runs inside each block only, so
 * the paper stays unpredictable without scrambling subjects together.
 * Batch 978: the Use of English block keeps the sectional order the paper
 * was written in (comprehension first, then cloze passages, then the
 * reading text, then every other topic in served order) instead of a flat
 * shuffle, so a passage never loses the questions that sit around it. */
function groupedOrder(questions: Json[], seed: number): number[] {
  const bySubject = new Map<string, number[]>();
  questions.forEach((q: Json, i: number) => {
    const s = String(q?.subject || 'General');
    if (!bySubject.has(s)) bySubject.set(s, []);
    bySubject.get(s)!.push(i);
  });
  const out: number[] = [];
  let block = 0;
  for (const [subject, list] of bySubject) {
    if (/use of english/i.test(subject)) {
      // Sectional order only; the served order inside each section stands,
      // which keeps every passage's questions sitting together.
      const buckets: number[][] = [[], [], []];
      const rest: number[] = [];
      list.forEach((qi: number) => {
        const q: any = questions[qi] || {};
        const hay = `${q.topic || ''} ${q.section || ''}`;
        if (/cloze/i.test(hay)) buckets[1].push(qi);
        else if (/reading text|the life changer|wounds to wings|approved text/i.test(hay)) buckets[2].push(qi);
        else if (/comprehension/i.test(hay)) buckets[0].push(qi);
        else rest.push(qi);
      });
      out.push(...buckets[0], ...buckets[1], ...buckets[2], ...rest);
      block += 1;
      continue;
    }
    const chunk = list.slice();
    const rand = mulberry(((Number(seed) >>> 0) + Math.imul(block + 1, 0x9e3779b9)) >>> 0);
    for (let i = chunk.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [chunk[i], chunk[j]] = [chunk[j], chunk[i]];
    }
    out.push(...chunk);
    block += 1;
  }
  return out;
}

const fmtDay = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const fmtClock = (iso: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' }) : '');

const mmss = (msLeft: number) => {
  const total = Math.max(0, Math.floor(msLeft / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
};

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

// ---------------------------------------------------------------------------
// Username gate: the leaderboard shows names, so every student picks a board
// name before their first mock. 4-16 letters, numbers or underscores; the
// server owns every rule, the phone only shows its answers.
// ---------------------------------------------------------------------------
// CH1 Step 1: Profile is the only screen that creates a username, so the
// leaderboard no longer asks for one. When it is missing, this card sends the
// student to Profile; chat's welcome screen will do the same (Step 3).
const UsernameGate: React.FC<{ onGoToProfile: () => void }> = ({ onGoToProfile }) => {
  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Medal className="w-5 h-5 text-orange-600" />
        <h3 className="text-base font-black text-slate-900">One thing before your first mock</h3>
      </div>
      <p className="text-sm text-slate-500 leading-relaxed">
        The leaderboard shows names, never real ones. Your leaderboard name is set once in your profile, and chat uses the same name.
      </p>
      <button
        type="button"
        onClick={onGoToProfile}
        className="w-full min-h-[48px] rounded-2xl bg-orange-600 text-white text-sm font-black tracking-wide"
      >
        Go to Profile to set it
      </button>
    </div>
  );
};
// ---------------------------------------------------------------------------
// The exam itself: full screen, one question at a time, server deadline on
// the clock. Answers save in batches (5 changes, 10 idle seconds or a
// subject switch) and mirror to the phone's own storage, so a dropped
// network never costs work.
// ---------------------------------------------------------------------------
const MockExam: React.FC<{
  data: Json;
  onDone: () => void;
  onExit: () => void;
  // Batch 317: the programme's real release rule, so the confirm states
  // the truth instead of a hardcoded time.
  release?: { mode: string; at: string | null };
}> = ({ data, onDone, onExit, release }) => {
  const { paper, attempt } = data;
  const { bgTheme } = useApp();
  const dark = bgTheme === 'dark';
  // Batch 936: a paper that arrived with no questions (a release glitch or
  // an empty bank slice) used to crash this screen. It answers instead.
  const paperOk = Array.isArray(paper?.questions) && paper.questions.length > 0;
  if (!paperOk) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${dark ? 'bg-slate-900' : 'bg-slate-100'}`}>
        <div className={`${dark ? 'bg-slate-800' : 'bg-white'} rounded-3xl border ${dark ? 'border-slate-700' : 'border-slate-200'} p-6 text-center space-y-3 max-w-sm`}>
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <p className="text-base font-black text-slate-900">The paper did not load</p>
          <p className="text-sm text-slate-500">Go back and try starting again. If it keeps happening, tell your centre.</p>
          <button onClick={onExit} className="min-h-[48px] px-6 rounded-2xl bg-orange-600 text-white font-black text-sm">
            Go back
          </button>
        </div>
      </div>
    );
  }
  const skew = useRef(Date.parse(data.serverNow) - Date.now()).current;
  // Batch 916: subjects sit in their own blocks; the seeded shuffle runs
  // inside each subject only, never across subjects.
  const order = useMemo(() => groupedOrder(paper.questions, attempt.shuffleSeed), [paper.questions, attempt.shuffleSeed]);
  // The subject blocks of the exam order: one chip per subject.
  const blocks = useMemo(() => {
    const list: { subject: string; start: number; end: number }[] = [];
    order.forEach((qi: number, pos: number) => {
      const s = String(paper.questions[qi]?.subject || 'General');
      const last = list[list.length - 1];
      if (last && last.subject === s) last.end = pos;
      else list.push({ subject: s, start: pos, end: pos });
    });
    return list;
  }, [order, paper.questions]);
  // Batch 316: the per-question clock. TOS may set seconds per question;
  // Sprint (batch 1027) then runs that clock. Its state
  // rides the attempt, so a reload resumes the same pointer, and the
  // catch-up below advances it if time kept running while the app was
  // closed.
  const pqSeconds = Number(attempt.pqSeconds || 0);
  const pqOn = pqSeconds > 0 && Boolean(attempt.pqMode);
  // Batch 1027: Flexible is gone; every per-question attempt runs Sprint.
  const lastIdx = paper.questions.length - 1;
  const initialPq: PqState | null = pqOn ? {
    index: Math.min(Math.max(0, Number(attempt.pqIndex ?? 0) || 0), lastIdx),
    deadlineMs: Date.parse(attempt.pqDeadline || '') || 0,
    bankMs: Number(attempt.pqBankMs || 0) || pqSeconds * 1000,
    bankTotalMs: Number(attempt.pqBankTotalMs || 0) || pqSeconds * 1000,
  } : null;
  const [answers, setAnswers] = useState<Record<string, Json>>(() => ({ ...(attempt.savedAnswers || {}) }));
  // Batch 916: in a per-question mode the clock's pointer decides the
  // opening question (the catch-up below advances it when time kept running
  // while the app was closed); in Classic the resume opens on the question
  // the student was on. The server holds that last saved position, and this
  // phone's own copy can be fresher and corrects it in the merge below.
  const [idx, setIdx] = useState(() => {
    if (initialPq) return initialPq.index;
    const n = Number(attempt.currentIndex);
    const max = Math.max(0, paper.questions.length - 1);
    return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), max) : 0;
  });
  const [nowMs, setNowMs] = useState(() => Date.now() + skew);
  const [grid, setGrid] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Batch 1027: the Sprint reward toast. Moving on before the clock takes a
  // question banks its remaining seconds; the toast drops from the top and
  // says how much was banked, warmer the bigger the save, and only when the
  // question was actually answered. A question the clock takes never toasts:
  // the toast rewards saving time, never losing it.
  const [sprintToast, setSprintToast] = useState<{ id: number; gained: number } | null>(null);
  const sprintToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sprintToastLine = (gained: number): string => {
    const half = Math.max(1, Math.ceil(pqSeconds / 2));
    const quarter = Math.max(1, Math.ceil(pqSeconds / 4));
    if (gained >= half) return `Sprint star! You banked ${gained}s`;
    if (gained >= quarter) return `+${gained}s banked. Keep the pace`;
    return `+${gained}s saved. Take the next one faster`;
  };
  // Batch 980: the question-number sheet lists only the subject on screen,
  // never the whole paper: the block holding the current question. These
  // read idx, so they sit below the state declarations (the pre-980 spot
  // crashed every resume with a cannot-access-before-initialization error).
  const gridBlock = blocks.find((b) => idx >= b.start && idx <= b.end);
  const gridSubject = gridBlock ? String(paper.questions[order[gridBlock.start]]?.subject || 'Questions') : 'Questions';
  const gridRange: number[] = gridBlock ? Array.from({ length: gridBlock.end - gridBlock.start + 1 }, (_, k) => gridBlock.start + k) : [];
  // Batch 978: the paper carries a calculator only when its combination
  // includes a calculation subject, the same gate the practice session uses.
  const mockCalc = paper.questions.some((q: any) => isCalculationSubject(q?.subject));
  // Batch 981: the Use of English block reads like practice: a comprehension
  // or cloze passage pins above its questions with its name and its question
  // range, and a reading-text stretch carries its title and its range. The
  // panels build over the exam's walking order, so the ranges count the way
  // the student walks them, and a passage's questions sit together in that
  // order since batch 978 kept the block sectional.
  const englishPanels = useMemo(() => {
    const ordered: any[] = order.map((i: number) => paper.questions[i]);
    const pMap = new Map<string, { topicLabel: string; year: unknown; passage: string; stems: Record<string, string>; first: number; last: number }>();
    const byKey = new Map<string, number[]>();
    ordered.forEach((row: any, i: number) => {
      const key = passageKeyOf(row);
      if (!key) return;
      const list = byKey.get(key) || [];
      list.push(i);
      byKey.set(key, list);
    });
    byKey.forEach((idxs, key) => {
      if (idxs.length < 2) return;
      const members = idxs.map((i) => ordered[i]);
      const split = splitPassageGroup(members);
      if (!split) return;
      const head: any = members[0];
      // Batch 984: a cloze passage's gaps renumber to the paper's own
      // question numbers, so a passage sitting on questions 11 to 20 reads
      // gaps 11 to 20, never the bank's 1 to 10.
      const isCloze = passageTopicOf(head?.topic) === 'cloze passage';
      const stems: Record<string, string> = { ...split.stems };
      if (isCloze) {
        members.forEach((m: any, k: number) => {
          const stem = stems[String(m?.id ?? '')];
          if (stem) stems[String(m?.id ?? '')] = clozeStemAtPosition(stem, idxs[k] + 1);
        });
      }
      pMap.set(key, {
        topicLabel: PASSAGE_TOPICS[passageTopicOf(head?.topic)] || String(head?.topic || ''),
        year: head?.year,
        passage: isCloze ? clozePassageAtOffset(split.passage, idxs[0], idxs.length) : split.passage,
        stems,
        first: idxs[0] + 1,
        last: idxs[idxs.length - 1] + 1,
      });
    });
    return { pMap, runs: readingTextRunsOf(ordered) };
  }, [order, paper.questions]);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [pq, setPq] = useState<PqState | null>(initialPq);
  const pqRef = useRef<PqState | null>(initialPq);
  pqRef.current = pq;
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const pqDirtyRef = useRef(false);
  const pendingRef = useRef<Map<string, Json>>(new Map());
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const submittedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Batch 916: the freshest question position, so every save and this
  // phone's mirror carries where the student is.
  const posRef = useRef(idx);

  const deadline = Date.parse(attempt.deadline);
  const remaining = deadline - nowMs;

  const q = paper.questions[order[idx]];
  // Batch 981: this question's English panel, when it rides one.
  const englishKey = passageKeyOf(q);
  const englishPanel = englishKey ? englishPanels.pMap.get(englishKey) || null : null;
  const englishReading = englishPanels.runs.get(q.id) || null;
  const answeredCount = Object.values(answers).filter((a: Json) => a && (a.choice || (a as any).text)).length;
  // Batch 316: the per-question countdown and its blink yardstick.
  const pqLeftMs = pq ? Math.max(0, pq.deadlineMs - nowMs) : 0;
  const pqWarn = Boolean(pq) && pqLeftMs <= PQ_BLINK_FRACTION * pq!.bankTotalMs;

  const mirror = useCallback((next: Record<string, Json>) => {
    try { localStorage.setItem(LS_KEY(paper.mockId), JSON.stringify({ answers: next, at: Date.now() + skew, idx: posRef.current })); } catch { /* storage off */ }
  }, [paper.mockId, skew]);

  // Batch 916: the one way to move. Updates the state, the fresh-position
  // ref and this phone's mirror together, so a leave-and-resume lands on
  // the question the student was on. When the per-question auto-next timer
  // mode arrives it advances through here too, so a resume lands on the
  // question the auto-advance has reached.
  // Batch 916: the position ref follows the question wherever it moves, so
  // the clock's own advances keep the saved position honest too.
  useEffect(() => { posRef.current = idx; }, [idx]);

  const flush = useCallback(async (force = false) => {
    if (submittedRef.current) return;
    const batch = Array.from(pendingRef.current.entries());
    // Batch 316: the per-question pointer rides with the batch whenever it
    // moved, so a crash never leaves the clock behind.
    const pqNow = pqRef.current;
    const sendPq = pqDirtyRef.current && Boolean(pqNow);
    if (batch.length === 0 && !sendPq) { if (force) setSaving('saved'); return; }
    pendingRef.current = new Map();
    pqDirtyRef.current = false;
    setSaving('saving');
    try {
      await api('/api/student/mock/save', {
        method: 'POST',
        body: {
          changes: batch.map(([qid, a]) => ({ qid, choice: a.choice || '', ...(a.text !== undefined ? { text: a.text || '' } : {}), flag: Boolean(a.flag), ts: a.ts })),
          ...(sendPq ? { pq: { index: pqNow!.index, bankMs: Math.round(pqNow!.bankMs), bankTotalMs: Math.round(pqNow!.bankTotalMs) } } : {}),
          // Batch 916: the position rides along with every save, so the
          // server can hand a Classic resume the right question.
          currentIndex: posRef.current,
          // Batch 982: the attempt is named, so a retake's saves land on its
          // own document.
          ...(attempt?.id ? { attemptId: String(attempt.id) } : {}),
        },
      });
      setSaving('saved');
    } catch {
      // Put the changes back so the next flush tries again; the phone copy
      // already has them.
      batch.forEach(([qid, a]) => pendingRef.current.set(qid, a));
      if (sendPq) pqDirtyRef.current = true;
      setSaving('offline');
    }
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    flushTimerRef.current = setTimeout(() => { void flush(); }, 10_000);
  }, [flush]);

  const record = useCallback((qid: string, patch: Json) => {
    const prev = answersRef.current[qid] || { choice: '', flag: false, ts: 0 };
    const next = { ...prev, ...patch, ts: Date.now() + skew };
    const updated = { ...answersRef.current, [qid]: next };
    answersRef.current = updated;
    setAnswers(updated);
    pendingRef.current.set(qid, next);
    mirror(updated);
    if (pendingRef.current.size >= 5) void flush(); else scheduleFlush();
  }, [mirror, flush, scheduleFlush, skew]);
  // Batch 319: essays answer with text, not choices. The draft lives on the
  // phone while the student types and rides the next save batch on a short
  // debounce, so typing never floods the server with a batch per keystroke.
  const qIsEssay = Boolean(q && String((q as any).type || 'mcq') === 'essay');
  const hasEssays = paper.questions.some((x: Json) => String((x as any).type || 'mcq') === 'essay');
  const essayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const essayDraftRef = useRef<{ qid: string; text: string } | null>(null);
  const [essayDraftQid, setEssayDraftQid] = useState<string | null>(null);
  const [essayDraft, setEssayDraft] = useState('');
  const essayValue = essayDraftQid === q?.id ? essayDraft : String((answers[q?.id || ''] as any)?.text || '');
  const flushEssayDraft = useCallback(() => {
    if (essayTimerRef.current) { clearTimeout(essayTimerRef.current); essayTimerRef.current = null; }
    const d = essayDraftRef.current;
    if (d) {
      essayDraftRef.current = null;
      setEssayDraftQid(null);
      setEssayDraft('');
      record(d.qid, { text: d.text });
    }
  }, [record]);
  const onEssayChange = useCallback((qid: string, text: string) => {
    setEssayDraftQid(qid);
    setEssayDraft(text);
    essayDraftRef.current = { qid, text };
    if (essayTimerRef.current) clearTimeout(essayTimerRef.current);
    essayTimerRef.current = setTimeout(() => { essayTimerRef.current = null; flushEssayDraft(); }, 900);
  }, [flushEssayDraft]);
  const go = useCallback((i: number) => {
    // Batch 319: leaving a question lands its typed draft in the save batch.
    if (essayDraftRef.current) flushEssayDraft();
    const max = Math.max(0, paper.questions.length - 1);
    const c = Math.max(0, Math.min(i, max));
    posRef.current = c;
    setIdx(c);
    mirror(answersRef.current);
  }, [paper.questions.length, mirror, flushEssayDraft]);


  // One-time merge: answers saved on this phone but never synced (offline).
  useEffect(() => {
    if (attempt.created !== false) return undefined;
    let local: Json = null;
    try { local = JSON.parse(localStorage.getItem(LS_KEY(paper.mockId)) || 'null'); } catch { local = null; }
    const server = attempt.savedAnswers || {};
    const changes: Json[] = [];
    if (local?.answers) {
      Object.entries(local.answers as Record<string, Json>).forEach(([qid, a]) => {
        const s = server[qid];
        if (a?.ts && (!s || Number(a.ts) > Number(s.ts || 0))) changes.push({ qid, choice: a.choice || '', ...(a.text !== undefined ? { text: a.text || '' } : {}), flag: Boolean(a.flag), ts: a.ts });
      });
    }
    if (changes.length > 0) {
      pendingRef.current = new Map(changes.map((c) => [c.qid, c]));
      void flush();
    }
    // Batch 916: this phone's own copy holds the freshest position, so a
    // Classic resume opens on the question the student was on. In the
    // per-question modes the clock's own pointer wins.
    if (Number.isFinite(Number(local?.idx)) && Number(local.idx) >= 0 && !pqOn) {
      const max = Math.max(0, paper.questions.length - 1);
      const c = Math.min(Math.floor(Number(local.idx)), max);
      posRef.current = c;
      setIdx(c);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The clock: the server's time, not the phone's.
  useEffect(() => {
    timerRef.current = setInterval(() => setNowMs(Date.now() + skew), 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [skew]);

  const doSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    // Batch 319: whatever is typed rides the submit's last batch.
    if (essayDraftRef.current) flushEssayDraft();
    await flush(true);
    try {
      await api('/api/student/mock/submit', { method: 'POST', body: attempt?.id ? { attemptId: String(attempt.id) } : {} });
    } catch (e: any) {
      submittedRef.current = false;
      setSubmitting(false);
      setConfirming(false);
      window.alert(e.message || 'Could not submit. Try again.');
      return;
    }
    try { localStorage.removeItem(LS_KEY(paper.mockId)); } catch { /* storage off */ }
    onDone();
  }, [flush, flushEssayDraft, onDone, paper.mockId, attempt]);

  // Time up: hand the submit to the server, which marks it auto-submitted.
  useEffect(() => {
    if (remaining <= 0 && !submitting && !submittedRef.current) void doSubmit();
  }, [remaining, submitting, doSubmit]);

  // Batch 316: move the per-question pointer. The question the clock was
  // on is taken as-is (its saved answer, or blank) and the next one opens
  // with its own seconds plus whatever was left; the last question's zero
  // submits the whole exam. pushView=false keeps the student's page when
  // they were reviewing another question.
  const advancePq = useCallback((leftoverMs: number, pushView = true) => {
    const cur = pqRef.current;
    if (!cur || submittedRef.current) return;
    if (cur.index >= lastIdx) { void doSubmit(); return; }
    const next = pqAdvance(cur, pqSeconds * 1000, Date.now() + skew, leftoverMs);
    pqRef.current = next;
    pqDirtyRef.current = true;
    setPq(next);
    if (pushView) setIdx(next.index);
    // Batch 1027: an early, answered move-on earned its toast; the clock
    // taking a question carries zero and stays silent.
    const gained = Math.round(leftoverMs / 1000);
    const movedQid = String(paper.questions[order[cur.index]]?.id ?? '');
    const movedAnswer: any = answersRef.current[movedQid];
    if (gained > 0 && pushView && Boolean(movedAnswer && (movedAnswer.choice || movedAnswer.text))) {
      if (sprintToastTimer.current) clearTimeout(sprintToastTimer.current);
      setSprintToast({ id: Date.now(), gained });
      sprintToastTimer.current = setTimeout(() => setSprintToast(null), 2600);
    }
    void flush(true);
  }, [lastIdx, pqSeconds, skew, doSubmit, flush, order, paper.questions]);

  // The per-question clock: expiry moves the runner forward, and the view
  // always rides the pointer (Sprint).
  useEffect(() => {
    if (!pq || submitting || submittedRef.current) return;
    if (pq.deadlineMs <= nowMs) advancePq(0, idxRef.current === pqRef.current!.index);
  }, [pq, nowMs, submitting, advancePq]);

  // Catch-up after a reload: the clock kept running while the app was
  // closed. Expired questions are taken with fresh banks until the paper
  // runs out; the pointer lands on the question the clock is on.
  useEffect(() => {
    const cur = pqRef.current;
    if (!cur) return;
    const { state, expired } = pqCatchUp(Date.now() + skew, cur, lastIdx, pqSeconds * 1000);
    if (expired) { void doSubmit(); return; }
    if (state.index !== cur.index || state.deadlineMs !== cur.deadlineMs) {
      pqRef.current = state;
      pqDirtyRef.current = true;
      setPq(state);
      setIdx(state.index);
      void flush(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (letter: string) => record(q.id, { choice: answers[q.id]?.choice === letter ? '' : letter });

  return (
    <div className={`min-h-screen ${dark ? 'bg-transparent' : 'bg-slate-50'} flex flex-col`}>
      <style>{'@keyframes tosPqBlink{0%,100%{opacity:1}50%{opacity:.35}}.tos-pq-blink{animation:tosPqBlink 1s ease-in-out infinite}'}</style>
      {/* Batch 1027: the Sprint clock sits at the left edge, mid-screen, so
          it reads beside the question being worked instead of competing with
          the paper countdown at the top. Plain text: never tappable, never
          selectable. */}
      {pq && (
        <div className={`fixed left-0 top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 rounded-r-2xl px-2.5 py-2 font-black text-base text-white shadow-lg pointer-events-none select-none ${pqWarn ? 'bg-rose-600 tos-pq-blink' : 'bg-slate-900/85'}`}>
          <Timer className="w-4 h-4" />
          {mmss(pqLeftMs)}
        </div>
      )}
      {sprintToast && (
        <div key={sprintToast.id} className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none select-none animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-2 rounded-2xl bg-slate-900/90 text-white px-4 py-2.5 shadow-xl">
            <Zap className="w-4 h-4 text-amber-300" />
            <span className="text-[13px] font-black">{sprintToastLine(sprintToast.gained)}</span>
          </div>
        </div>
      )}
      {/* Header: back, timer, save state */}
      <div className="sticky top-0 z-20 bg-orange-600 text-white px-4 pt-3 pb-4 rounded-b-3xl">
        <div className="flex items-center justify-between">
          <button onClick={onExit} className="w-11 h-11 rounded-xl bg-black/10 flex items-center justify-center active:scale-95" aria-label="Leave the mock">
            <ChevronLeft className="w-6 h-6" />
          </button>
          <div className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-black text-lg ${remaining < 60_000 ? 'bg-rose-600' : 'bg-black/10'}`}>
            <Clock className="w-5 h-5" />
            {mmss(remaining)}
          </div>
          <div className="w-11 h-11 flex items-center justify-center" aria-hidden>
            {saving === 'saving' && <Clock className="w-5 h-5 text-white/70 animate-pulse" />}
            {saving === 'saved' && <Check className="w-5 h-5 text-emerald-300" />}
            {saving === 'offline' && <AlertTriangle className="w-5 h-5 text-amber-300" />}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          {pq && idx !== pq.index ? (
            <button onClick={() => { void flush(); setIdx(pq.index); }} className="flex items-center gap-1.5 min-h-[32px] px-3 rounded-xl bg-black/20 active:scale-95">
              <span className="text-[13px] font-bold text-white/90">Now on Q{pq.index + 1}{paper.questions[order[pq.index]] ? ` · ${paper.questions[order[pq.index]].subject}` : ''}</span>
              <ChevronRight className="w-4 h-4 text-white/80" />
            </button>
          ) : (
            <p className="text-[13px] font-bold text-white/90">Question {idx + 1} of {paper.questions.length}</p>
          )}
          <p className="text-[13px] font-bold text-white/90">{answeredCount} answered</p>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-black/10 overflow-hidden">
          <div className="h-full bg-white rounded-full transition-all" style={{ width: `${(answeredCount / Math.max(1, paper.questions.length)) * 100}%` }} />
        </div>
        {/* Batch 916: one toggle per subject the student is writing. The
            questions of a subject sit together, so the chips walk the paper
            subject by subject; one subject shows its one chip. The clock's
            rules still hold: a chip ahead of it waits, and the taken
            questions are gone. */}
        <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
          {blocks.map((b) => {
            const on = q?.subject === b.subject;
            const locked = Boolean(pq);
            return (
              <button
                key={b.subject}
                type="button"
                disabled={locked}
                title={locked ? 'Gone with the clock' : undefined}
                onClick={() => {
                  const cur = pqRef.current;
                  if (cur) go(Math.min(b.start, cur.index)); else go(b.start);
                }}
                className={`shrink-0 min-h-[36px] px-3 rounded-xl text-[11px] font-black uppercase tracking-wide ${on ? 'bg-white text-orange-600' : locked ? 'bg-black/10 text-white/40' : 'bg-black/10 text-white/80'}`}
              >
                {b.subject}
              </button>
            );
          })}
        </div>
      </div>

      {/* Question */}
      <div className="flex-1 px-4 py-5 space-y-4">
        {/* Batch 1031: the question carries its own number beside its
            subject, so a student always knows which one they are on. */}
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-black">Q {idx + 1}</span>
          <span className="px-3 py-1.5 rounded-lg bg-orange-100 text-orange-600 text-xs font-black uppercase tracking-wide">{q.subject}</span>
        </div>
        {/* Batch 981: a Use of English passage reads like practice: its name
            and its question range pin above the questions and the passage
            stays on screen while they run; a reading-text stretch carries its
            title and range the same way. */}
        {englishPanel ? (
          <div className="sticky top-2 z-20">
            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wide">{englishPanel.topicLabel}</span>
                {englishPanel.year ? <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold">Year {String(englishPanel.year)}</span> : null}
              </div>
              <p className="text-[11px] font-semibold text-slate-400 leading-snug">
                Answer questions {englishPanel.first} to {englishPanel.last} from this passage. It stays on screen while you work through them.
              </p>
              <div className="max-h-[38vh] overflow-y-auto rounded-2xl bg-slate-50 border border-slate-100 p-3">
                <MathText text={englishPanel.passage} className="text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap" />
              </div>
            </div>
          </div>
        ) : englishReading ? (
          <div className="sticky top-2 z-20">
            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wide">Reading text</span>
                <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 text-[10px] font-extrabold">{englishReading.title}</span>
              </div>
              <p className="text-[11px] font-semibold text-slate-400 leading-snug">
                {englishReading.first === englishReading.last
                  ? `Question ${englishReading.first} comes from this text.`
                  : `Answer questions ${englishReading.first} to ${englishReading.last} from this text. It stays on screen while you work through them.`}
              </p>
            </div>
          </div>
        ) : null}
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          {/* Batch 1065: the diagram rides above the question text, same as practice. */}
          {(q as any).imageLink ? <img src={(q as any).imageLink} alt="Question diagram" loading="lazy" className="mb-2 w-full max-w-[360px] rounded-xl border border-slate-200" /> : null}
          <MathText text={englishPanel ? (englishPanel.stems[q.id] || q.text) : q.text} className="text-[17px] font-black text-slate-900 leading-relaxed" />
          {/* Batch 339: an accounting stem's table renders with the question,
              a real table never a text paste. */}
          {(q as any).table ? <QbTable table={(q as any).table} /> : null}
        </div>
        {qIsEssay ? (
          <div className="bg-white rounded-3xl border-2 border-slate-200 focus-within:border-orange-600 p-4">
            <textarea
              value={essayValue}
              maxLength={8000}
              onChange={(e) => onEssayChange(q.id, e.target.value)}
              onBlur={flushEssayDraft}
              placeholder="Type your answer here..."
              className="w-full min-h-[220px] text-[15px] font-medium text-slate-900 leading-relaxed outline-none resize-y bg-transparent placeholder:text-slate-400"
            />
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-[11px] font-black uppercase tracking-wide text-orange-600">{Number((q as any).marks) > 0 ? `${(q as any).marks} marks` : 'Essay'}</span>
              <span className="text-[11px] font-bold text-slate-400">{essayValue.length}/8000</span>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {(q.options || []).map((opt: string, i: number) => {
              const letter = LETTERS[i];
              const chosen = answers[q.id]?.choice === letter;
              return (
                <button
                  key={letter}
                  onClick={() => pick(letter)}
                  className={`w-full min-h-[56px] px-4 py-3 rounded-2xl border-2 text-left flex items-center gap-3 transition-all ${chosen ? 'border-orange-600 bg-orange-50' : 'border-slate-200 bg-white'}`}
                >
                  <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center font-black text-sm ${chosen ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{letter}</span>
                  <MathText text={cleanOptionText(opt)} className="flex-1 text-[15px] font-bold text-slate-900" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer nav */}
      <div className="sticky bottom-0 bg-white border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3">
          <button
            onClick={() => { void flush(); go(idx - 1); }}
            disabled={idx === 0 || Boolean(pq)}
            className="min-h-[48px] px-4 rounded-2xl bg-slate-100 text-slate-600 font-black text-sm disabled:opacity-40 flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" /> Prev
          </button>
          <button onClick={() => setGrid(true)} className="min-h-[48px] w-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center" aria-label="All questions">
            <LayoutGrid className="w-5 h-5" />
          </button>
          {idx < paper.questions.length - 1 ? (
            <button
              onClick={() => {
                void flush();
                const cur = pqRef.current;
                if (cur && idx === cur.index) {
                  // On the clock's question: moving on banks the seconds left.
                  advancePq(Math.max(0, cur.deadlineMs - (Date.now() + skew)));
                  return;
                }
                go(Math.min(cur ? cur.index : paper.questions.length - 1, idx + 1));
              }}
              className="flex-1 min-h-[48px] rounded-2xl bg-orange-600 text-white font-black text-sm flex items-center justify-center gap-1"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button onClick={() => setConfirming(true)} className="flex-1 min-h-[48px] rounded-2xl bg-orange-600 text-white font-black text-sm flex items-center justify-center gap-2">
              <Send className="w-4 h-4" /> Submit
            </button>
          )}
        </div>
      </div>

      {/* Question grid */}
      {grid && (
        <div className="fixed inset-0 z-30 bg-black/40 flex items-end" onClick={() => setGrid(false)}>
          <div className="w-full bg-white rounded-t-3xl p-5 max-h-[70vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-black text-slate-900">{gridSubject}</h3>
              <button onClick={() => setGrid(false)} className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {gridRange.map((i: number) => {
                const qid = paper.questions[order[i]].id;
                const a = answers[qid];
                // Batch 316: the clock's future is locked out of the grid;
                // the taken questions are gone too.
                const locked = pq ? i !== pq.index : false;
                const done = Boolean(a?.choice || (a as any)?.text);
                // Batch 1031: answered keeps its green tag even when the
                // clock has taken the question, so the grid always tells
                // answered from unanswered.
                return (
                  <button
                    key={i}
                    disabled={locked}
                    title={locked ? (i > pq!.index ? 'Opens when the clock reaches it' : 'Gone with the clock') : undefined}
                    onClick={() => { if (!locked) { go(i); setGrid(false); } }}
                    className={`min-h-[44px] rounded-xl font-black text-sm ${i === idx ? 'bg-orange-600 text-white' : done ? 'bg-emerald-100 text-emerald-700' : locked ? 'bg-slate-100 text-slate-300' : 'bg-slate-100 text-slate-500'}`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Submit confirm */}
      {confirming && (
        <div className="fixed inset-0 z-30 bg-black/50 flex items-center justify-center p-6">
          <div className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4">
            <h3 className="text-lg font-black text-slate-900">Submit your mock?</h3>
            <p className="text-sm text-slate-500 leading-relaxed">
              You answered {answeredCount} of {paper.questions.length}. {release?.mode === 'unfixed' ? (hasEssays ? 'Your objective score appears as soon as you submit; the essay part lands when marking finishes.' : 'Your result appears as soon as you submit.') : release?.at ? `Results are released at ${fmtClock(release.at)}.` : 'Results are released at the time your facility set.'}
            </p>
            <button onClick={doSubmit} disabled={submitting} className="w-full min-h-[52px] rounded-2xl bg-orange-600 text-white font-black text-sm uppercase tracking-widest">
              {submitting ? 'Submitting...' : 'Yes, submit now'}
            </button>
            <button onClick={() => setConfirming(false)} className="w-full min-h-[52px] rounded-2xl bg-slate-100 text-slate-600 font-black text-sm uppercase tracking-widest">
              No, keep working
            </button>
          </div>
        </div>
      )}
      {/* Batch 978: the practice calculator, same corner, for combinations
          that carry a calculation subject. */}
      {mockCalc ? <PracticeCalculator bottomClass="bottom-24" /> : null}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Result review: your attempt, question by question, with the why. Only
// exists after release; the server refuses earlier.
// ---------------------------------------------------------------------------
const ReviewScreen: React.FC<{ mockId: string; attemptNo?: number; onBack: () => void }> = ({ mockId, attemptNo = 1, onBack }) => {
  const { bgTheme } = useApp();
  const dark = bgTheme === 'dark';
  const [data, setData] = useState<Json | null>(null);
  const [error, setError] = useState('');
  // Batch 320: the subject toggles sit at the top of the result page, so
  // a JAMB paper's four subjects review one at a time instead of stacking
  // every subject's questions in one page.
  // Batch 322: a multi-subject paper opens on its first subject and the
  // student walks the rest chip by chip. The old all/wrong split is gone -
  // the page shows every question of the subject in view, right or wrong.
  const [subjectPick, setSubjectPick] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await api(`/api/student/mock/result?mockId=${encodeURIComponent(mockId)}${attemptNo > 1 ? `&attempt=${attemptNo}` : ''}`);
      setData(r);
      setError('');
    } catch (e: any) { setError(e.message || 'Could not load your result.'); }
  }, [mockId, attemptNo]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api(`/api/student/mock/result?mockId=${encodeURIComponent(mockId)}${attemptNo > 1 ? `&attempt=${attemptNo}` : ''}`);
        if (alive) setData(r);
      } catch (e: any) { if (alive) setError(e.message || 'Could not load your result.'); }
    })();
    return () => { alive = false; };
  }, [mockId, attemptNo]);

  if (error) {
    return (
      <div className={`min-h-screen ${dark ? 'bg-transparent' : 'bg-slate-50'} p-4`}>
        <button onClick={onBack} className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center mb-4"><ChevronLeft className="w-5 h-5 text-slate-600" /></button>
        <div className="bg-white rounded-3xl border border-slate-200 p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-600">{error}</p>
        </div>
      </div>
    );
  }
  if (!data) {
    // Batch 976: the result loads behind a shaped skeleton, not a blank block:
    // the orange header, the chip row and three question cards shimmer in place.
    return (
      <div className={`min-h-screen ${dark ? 'bg-transparent' : 'bg-slate-50'} pb-10 animate-pulse`}>
        <div className="bg-orange-600 text-white px-4 pt-3 pb-6 rounded-b-3xl">
          <div className="w-11 h-11 rounded-xl bg-white/25 mb-3" />
          <div className="h-3 w-44 rounded bg-white/30" />
          <div className="mt-3 h-10 w-24 rounded bg-white/30" />
          <div className="mt-3 h-3 w-56 rounded bg-white/25" />
        </div>
        <div className="px-4 py-4 space-y-4">
          <div className="flex gap-2">
            {[0, 1, 2].map((i) => <div key={i} className="h-9 w-24 rounded-full bg-slate-200/70" />)}
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div className="h-4 w-32 rounded bg-slate-200/80" />
              <div className="h-4 w-20 rounded bg-slate-200/70" />
              <div className="space-y-2">
                <div className="h-4 w-full rounded bg-slate-200/70" />
                <div className="h-4 w-5/6 rounded bg-slate-200/70" />
                <div className="h-4 w-2/3 rounded bg-slate-200/70" />
              </div>
              <div className="h-12 rounded-2xl bg-slate-200/60" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Batch 319: an essay sits in the to-learn group only once its marks are in and fall
  // short of full marks; an unmarked essay is neither right nor wrong yet.
  // Batch 320: the paper's subjects, in the order they were sat.
  const subjectList: string[] = (() => {
    const seen: string[] = [];
    for (const r of data.review as Json[]) {
      const sub = String(r.subject || '');
      if (sub && !seen.includes(sub)) seen.push(sub);
    }
    return seen;
  })();
  // Batch 322: the first subject of the paper is the default view; the
  // chips walk the rest.
  const subject = subjectPick && subjectList.includes(subjectPick) ? subjectPick : subjectList.length > 1 ? subjectList[0] : null;
  const rows = data.review.filter((r: Json) => (subject ? String(r.subject || '') === subject : true));
  // Batch 976: a passage shows once per family. Every comprehension or cloze
  // stem carries its passage inside the text, so the review shows the passage
  // only on the family's first question; the rest show their own question and
  // point back up to the passage.
  const passageStems: Map<string, { firstN: number; stems: Record<string, string>; cloze: boolean; count: number }> = (() => {
    const groups = new Map<string, Json[]>();
    for (const r of data.review as Json[]) {
      const key = passageKeyOf(r as { subject?: unknown; topic?: unknown; year?: unknown });
      if (!key) continue;
      const list = groups.get(key) || [];
      list.push(r);
      groups.set(key, list);
    }
    const out = new Map<string, { firstN: number; stems: Record<string, string>; cloze: boolean; count: number }>();
    for (const [key, members] of groups) {
      if (members.length < 2) continue;
      const sorted = members.slice().sort((a, b) => Number(a.n) - Number(b.n));
      const split = splitPassageGroup(sorted as { id?: unknown; text?: unknown }[]);
      if (!split) continue;
      // Batch 984: cloze gaps renumber to the review list's question numbers.
      const cloze = passageTopicOf((sorted[0] as any)?.topic) === 'cloze passage';
      const stems: Record<string, string> = { ...split.stems };
      if (cloze) {
        sorted.forEach((m: any, k: number) => {
          const stem = stems[String(m?.id ?? '')];
          if (stem) stems[String(m?.id ?? '')] = clozeStemAtPosition(stem, Number(m?.n) || k + 1);
        });
      }
      out.set(key, { firstN: Number(sorted[0].n), stems, cloze, count: sorted.length });
    }
    return out;
  })();
  const pct = data.score.scale === 100;
  return (
    <div className={`min-h-screen ${dark ? 'bg-transparent' : 'bg-slate-50'} pb-10`}>
      <div className="bg-orange-600 text-white px-4 pt-3 pb-6 rounded-b-3xl">
        <button onClick={onBack} className="w-11 h-11 rounded-xl bg-black/10 flex items-center justify-center mb-3" aria-label="Back"><ChevronLeft className="w-6 h-6" /></button>
        <p className="text-xs font-black uppercase tracking-widest text-white/80">
          {data.title} · {fmtDay(data.date)}{Number(data.attemptNo || 1) > 1 ? ` · Retake ${Number(data.attemptNo)}` : ''}{data.cycle ? ` · Day ${data.cycle.dayIndex} of ${data.cycle.dayCount}` : ''}
        </p>
        <div className="mt-2 flex items-end gap-2">
          <span className="text-5xl font-black leading-none">{data.score.scaled ?? data.score.correct}</span>
          <span className="text-lg font-bold text-white/80 mb-1">{pct ? '%' : `/ ${data.score.scale || '?'}`}</span>
        </div>
        <p className="mt-2 text-sm font-bold text-white/90">
          {data.score.correct} of {data.score.questionCount} correct · Rank {data.rank}
          {data.autoSubmitted ? ' · auto-submitted at time-up' : ''}
        </p>
        {/* Batch 912: a cycle's result accumulates day by day until it completes. */}
        {data.cycle && (
          <p className="mt-1 text-xs font-bold text-white/80">
            {data.cycle.complete
              ? `Final result across ${data.cycle.daysDone} day${data.cycle.daysDone === 1 ? '' : 's'} of this mock.`
              : `Running total after ${data.cycle.daysDone} of ${data.cycle.dayCount} days. The next day adds to this.`}
          </p>
        )}
      </div>

      {/* Batch 319: the essay part marks in the background. A static notice,
          never a timer: reopening the result (or one tap here) brings the
          marks in. */}
      {data.essay?.pending && (
        <div className="mx-4 mb-3 rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3">
          <PencilLine className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-black text-amber-900">Essay part being marked</p>
            <p className="text-xs font-bold text-amber-800/80 mt-0.5 leading-relaxed">
              Your objective score shows now. The essay marks land here when marking finishes.
            </p>
            <button onClick={() => void load()} className="mt-2 min-h-[36px] px-4 rounded-xl bg-amber-600 text-white text-xs font-black uppercase tracking-wide active:scale-95">
              Check again
            </button>
          </div>
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {subjectList.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {subjectList.map((sub) => {
              const on = subject === sub;
              const n = (data.review as Json[]).filter((r: Json) => String(r.subject || '') === sub).length;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setSubjectPick(sub)}
                  className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-black border-2 transition-colors cursor-pointer ${on ? 'bg-orange-600 border-orange-600 text-white' : dark ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {sub} · {n}
                </button>
              );
            })}
          </div>
        )}
        {rows.length === 0 && (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
            <p className="text-base font-black text-slate-900">No questions here</p>
            <p className="text-sm text-slate-500 mt-1">Nothing to show for this view yet.</p>
          </div>
        )}

        {rows.map((r: Json) => (
          <div key={r.id} className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-black text-slate-900">Question {r.n} of {data.review.length}</p>
              {r.type === 'essay' ? (
                <span className={`px-3 py-1 rounded-full text-xs font-black ${r.marksAwarded != null ? (r.marksAwarded >= r.marks ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700') : 'bg-amber-100 text-amber-700'}`}>
                  {r.marksAwarded != null ? `${r.marksAwarded} / ${r.marks} marks` : 'Being marked'}
                </span>
              ) : (
                <span className={`px-3 py-1 rounded-full text-xs font-black ${r.isCorrect ? 'bg-emerald-100 text-emerald-700' : r.yourChoice ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                  {r.isCorrect ? '✓ Correct' : r.yourChoice ? '✗ Wrong' : 'Not answered'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-600 text-[11px] font-black uppercase">{r.subject}</span>
              {r.topic && <span className="text-[11px] font-bold text-slate-400 uppercase">{r.topic}</span>}
            </div>
            {/* Batch 1065: the review draws the diagram above the question too. */}
            {(r as any).imageLink ? <img src={(r as any).imageLink} alt="Question diagram" loading="lazy" className="mb-2 w-full max-w-[360px] rounded-xl border border-slate-200" /> : null}
            {(() => {
              const pk = passageKeyOf(r as { subject?: unknown; topic?: unknown; year?: unknown });
              const fam = pk ? passageStems.get(pk) : undefined;
              let stem = fam && fam.firstN !== Number(r.n) ? (fam.stems[String(r.id)] || null) : null;
              // Batch 984: the family's first question shows the passage with
              // its gaps renumbered to the review list's question numbers, and
              // every cloze stem reads its own question number.
              let body: string = stem || String(r.text || '');
              if (fam && fam.cloze && fam.firstN === Number(r.n)) body = clozePassageAtOffset(r.text, fam.firstN - 1, fam.count);
              else if (stem && fam && fam.cloze) stem = clozeStemAtPosition(stem, Number(r.n));
              return (
                <>
                  {stem && fam && (
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-black ${dark ? 'bg-slate-700 text-slate-300' : 'bg-slate-100 text-slate-500'}`}>
                        Passage on Question {fam.firstN} · scroll up to re-read it
                      </span>
                    </div>
                  )}
                  <MathText text={body} className="text-[16px] font-black text-slate-900 leading-relaxed" />
                </>
              );
            })()}
            {/* Batch 339: the review keeps the stem's table with the question. */}
            {(r as any).table ? <QbTable table={(r as any).table} /> : null}

            {r.type === 'essay' ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
                  <p className="text-[11px] font-black uppercase text-slate-400 mb-1">Your answer</p>
                  <p className="text-[15px] text-slate-700 leading-relaxed whitespace-pre-wrap">{r.yourAnswer || 'Nothing was submitted.'}</p>
                </div>
                {r.marksAwarded != null ? (
                  <>
                    {r.feedback && (
                      <div className="rounded-2xl bg-orange-50 border border-orange-100 p-4">
                        <p className="text-[15px] text-slate-700 leading-relaxed"><span className="font-black text-slate-900">Marker's note: </span>{r.feedback}</p>
                      </div>
                    )}
                    {(r.missedPoints || []).length > 0 && (
                      <div className="rounded-2xl bg-rose-50 border border-rose-100 p-4">
                        <p className="text-[11px] font-black uppercase text-rose-500 mb-1">What to add next time</p>
                        <ul className="list-disc list-inside space-y-0.5">
                          {r.missedPoints.map((m: string, i: number) => <li key={i} className="text-[14px] text-slate-700 font-medium">{m}</li>)}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-center gap-2">
                    <PencilLine className="w-4 h-4 text-amber-600 shrink-0" />
                    <p className="text-sm font-bold text-amber-900">This essay is being marked. Its marks land here when they are in.</p>
                  </div>
                )}
              </div>
            ) : (
            <div className="space-y-2">
              {(r.options || []).map((opt: string, i: number) => {
                const letter = LETTERS[i];
                const yours = r.yourChoice === letter;
                const right = r.correctChoice === letter;
                return (
                  <div
                    key={letter}
                    className={`min-h-[52px] px-4 py-3 rounded-2xl border-2 flex items-center gap-3 ${right ? 'border-emerald-300 bg-emerald-50' : yours ? 'border-rose-300 bg-rose-50' : 'border-slate-200'}`}
                  >
                    <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-black text-sm ${right ? 'bg-emerald-600 text-white' : yours ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{letter}</span>
                    <MathText text={cleanOptionText(opt)} className="flex-1 text-[15px] font-bold text-slate-900" />
                    {right && <span className="text-emerald-700 font-black text-sm">✓ Correct</span>}
                    {yours && !right && <span className="text-rose-700 font-black text-sm">Your answer</span>}
                  </div>
                );
              })}
            </div>
            )}
            {r.explanation && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
                <p className="text-[15px] text-slate-700 leading-relaxed"><span className="font-black text-slate-900">Why: </span>{r.explanation}</p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Batch 320: the date determiner's calendar. The day strip and the
// The shared month-grid helpers: month names, the one-letter weekday row,
// a y-m-d key builder and a month-of-date helper. They feed the calendar
// sheets below, the batch 927 mock timetable calendar included. Same family
// as the platform's branded date picker (no native controls, brand colour),
// its own shape: a bottom sheet with a month grid.
// ---------------------------------------------------------------------------

const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const calKey = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const calMonthOf = (ymd: string): { y: number; m: number } => {
  const p = String(ymd || '').split('-').map(Number);
  return { y: p[0] || new Date().getUTCFullYear(), m: (p[1] || 1) - 1 };
};

// ---------------------------------------------------------------------------
// The tab itself.
// ---------------------------------------------------------------------------
const ttClock = (hour: number, minute: number) => {
  const h = Math.max(0, Math.min(23, Math.trunc(Number(hour) || 0)));
  const m = Math.max(0, Math.min(59, Math.trunc(Number(minute) || 0)));
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Batch 957: a past day the student sat reads the result the day earned,
// in the calendar sheet's day card and the full-month listing alike.

// Batch 1056: a released result no longer reads as a plain line of text.
// The row carries a living pill instead: a soft emerald glow breathes
// around it and a light sweeps across it, so a mock whose day has passed
// and whose result is out reads at a glance as done and marked.
const ReleasedPill = ({ mine, dark }: { mine: { correct: number; total: number }; dark?: boolean }) => (
  <span
    className={`relative inline-flex items-center gap-1.5 mt-1.5 px-3 py-1.5 rounded-full text-xs font-black overflow-hidden w-fit ${dark ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}
    style={{ animation: 'resGlow 1.9s ease-in-out infinite' }}
  >
    <span
      aria-hidden
      className="absolute inset-y-0 w-1/3 pointer-events-none"
      style={{ background: 'linear-gradient(100deg, transparent, rgba(255,255,255,0.45), transparent)', animation: 'resShimmer 1.7s ease-in-out infinite' }}
    />
    <BadgeCheck className="w-3.5 h-3.5 shrink-0 relative" />
    <span className="relative">Result released · {mine.correct}/{mine.total}</span>
  </span>
);

const calResultLine = (r: CalDayRow, clock: { hour: number; minute: number } | null): string | null => {
  if (!r.mine) return null;
  if (r.mine.released) return `Result released · ${r.mine.correct}/${r.mine.total}`;
  return clock ? `Result drops ${ttClock(clock.hour, clock.minute)}` : 'Result coming';
};

// ---------------------------------------------------------------------------
// Batch 927: the exam timetable calendar. The day strip's calendar opens
// this taller bottom-sheet splash: a month grid with a small dot under
// every date that holds a mock, one dot per exam programme the student
// is registered in. Tapping a marked day selects it and a card under the
// grid lists that day's mocks, one row per programme with its closing
// time and the student's own registered subjects; tapping a row jumps to
// that day and programme, an unmarked day jumps plain. A month with no
// mocks opens on a quiet note. The floating button is gone.
// ---------------------------------------------------------------------------

interface CalDayRow { examType: string; label: string; closes: { hour: number; minute: number }; subjects: string[]; yours?: string[]; mine?: { correct: number; total: number; released: boolean } | null }

// Batch 953: one automation cycle window, exactly as the TOS admin's
// automation timetable reads: the anchor Monday the cycle starts on, its
// last day (start + 13), and the two Sundays inside it that rest.
export interface CalCycle { cycleIndex: number; startMonday: string; lastDay: string; restDates: string[] }

// Batch 975: both calendar surfaces (the sheet on the date strip and the
// full timetable) read one shared month cache. A month already read renders
// from it instantly; a fresh read only revalidates behind what is on screen
// once the cached copy is older than five minutes.
type CalMonthCache = Map<string, { days: Record<string, CalDayRow[]>; cycles: CalCycle[]; clock?: { hour: number; minute: number } | null; at?: number }>;
const CAL_FRESH_MS = 5 * 60 * 1000;


const MockTimetableCalendar: React.FC<{
  value: string;
  today: string;
  month: { y: number; m: number };
  days: Record<string, CalDayRow[]>;
  programmes: string[];
  cycles?: CalCycle[];
  loading: boolean;
  dark: boolean;
  onMonth: (y: number, m: number) => void;
  onJump: (d: string, prog: string) => void;
  onPickDay: (d: string) => void;
  onFull: () => void;
  onClose: () => void;
  releaseClock?: { hour: number; minute: number } | null;
}> = ({ value, today, month, days, programmes, cycles, loading, dark, onMonth, onJump, onPickDay, onFull, onClose, releaseClock = null }) => {
  const [picked, setPicked] = useState<string>(() => value || today || '');
  useEffect(() => setPicked(value || today || ''), [value, today]);
  const cells: Array<string | null> = useMemo(() => {
    const lead = new Date(Date.UTC(month.y, month.m, 1)).getUTCDay();
    const total = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
    const out: Array<string | null> = [];
    for (let i = 0; i < lead; i += 1) out.push(null);
    for (let d = 1; d <= total; d += 1) out.push(calKey(month.y, month.m, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [month]);
  // Batch 1051: every exam programme carries its own dot colour keyed on
  // the programme name itself (JAMB blue, WAEC violet, NECO amber, IJMB
  // pink, anything else a stable picked colour). The map is built over the
  // legend programmes and every day's row labels together, so a dot never
  // falls back to one shared grey and two programmes never share a colour.
  const colourMap = useMemo(() => programmeDotColourMap(Array.from(new Set<string>([
    ...(programmes || []),
    ...(Object.values(days || {}) as CalDayRow[][]).flat().map((r) => r.label),
  ]))), [programmes, days]);
  const dotColour = (label: string) => colourMap[label] || '#94A3B8';
  const moveMonth = (delta: number) => {
    const t = new Date(Date.UTC(month.y, month.m + delta, 1));
    onMonth(t.getUTCFullYear(), t.getUTCMonth());
  };
  const rows: CalDayRow[] = (picked && days[picked]) || [];
  const anyDots = Object.keys(days || {}).some((k) => (days[k] || []).length > 0);
  // Batch 953: the cycle windows overlapping the displayed month, phrased
  // the way the TOS admin's automation panel reads them, so the calendar
  // shows a bounded cycle (this one and when the next begins) instead of
  // an open run of dots.
  const restSet = useMemo(() => new Set((cycles || []).flatMap((c) => c.restDates || [])), [cycles]);
  const cycleLines = useMemo(() => {
    const dayShort = (ymd: string) => {
      const dt = new Date(`${ymd}T12:00:00Z`);
      return `${dt.toLocaleDateString('en-GB', { weekday: 'short' })} ${Number(ymd.slice(8))} ${CAL_MONTHS[Number(ymd.slice(5, 7)) - 1] || ''}`;
    };
    const monthStart = calKey(month.y, month.m, 1);
    const monthEnd = calKey(month.y, month.m, new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate());
    // Batch 975 user ruling: the next cycle's date line is gone. The
    // calendar speaks only of the cycle in progress (and cycles already
    // past); nothing announces when the next one begins.
    return (cycles || [])
      .filter((c) => c.lastDay >= monthStart && c.startMonday <= monthEnd && c.startMonday <= today)
      .sort((a, b) => a.startMonday.localeCompare(b.startMonday))
      .map((c) => {
        if (c.startMonday <= today && c.lastDay >= today) return `This cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
        return `Cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
      });
  }, [cycles, month, today]);
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center sm:p-4" onClick={onClose}>
      <style>{'@keyframes tosCalUp{from{transform:translateY(56px);opacity:0}to{transform:translateY(0);opacity:1}}'}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${dark ? 'bg-slate-900 border border-slate-700' : 'bg-white'} rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-7 shadow-2xl max-h-[88vh] overflow-y-auto`}
        style={{ animation: 'tosCalUp 0.26s ease-out' }}
      >
        <div className="flex items-center justify-between mb-3">
          <button type="button" onClick={() => moveMonth(-1)} aria-label="Earlier month" className={`w-10 h-10 rounded-xl ${dark ? 'bg-slate-800' : 'bg-slate-100'} flex items-center justify-center cursor-pointer`}>
            <ChevronLeft className="w-5 h-5 text-slate-500" />
          </button>
          <div className="text-center min-w-0">
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Mock timetable</p>
            <p className={`text-sm font-black truncate ${dark ? 'text-slate-100' : 'text-slate-900'}`}>{CAL_MONTHS[month.m] || ''} {month.y}</p>
          </div>
          <button type="button" onClick={() => moveMonth(1)} aria-label="Later month" className={`w-10 h-10 rounded-xl ${dark ? 'bg-slate-800' : 'bg-slate-100'} flex items-center justify-center cursor-pointer`}>
            <ChevronRight className="w-5 h-5 text-slate-500" />
          </button>
        </div>
        {programmes.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 mb-2.5">
            {programmes.map((p) => (
              <span key={p} className="flex items-center gap-1 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colourMap[p] || '#94A3B8' }} />
                <span className={`text-[10px] font-bold truncate ${dark ? 'text-slate-300' : 'text-slate-500'}`}>{p}</span>
              </span>
            ))}
          </div>
        )}
        {cycleLines.length > 0 && (
          <div className="mb-2.5 space-y-0.5">
            {cycleLines.map((t) => (
              <p key={t} className={`text-[11px] font-bold ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{t}</p>
            ))}
          </div>
        )}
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
              onClick={() => ((days[d] || []).length > 0 ? setPicked(d) : onPickDay(d))}
              className={`h-11 rounded-xl text-sm font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer ${d === picked ? 'text-white' : dark ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-700 hover:bg-orange-50'} ${d === today && d !== picked ? 'ring-1 ring-orange-400' : ''}`}
              style={d === picked ? { background: 'var(--brand, #EA580C)' } : undefined}
            >
              <span>{Number(d.slice(8))}</span>
              <span className="flex items-center gap-0.5 h-1.5">
                {(days[d] || []).slice(0, 4).map((r, ri) => (
                  <span key={`${r.label}${ri}`} className="w-1.5 h-1.5 rounded-full" style={{ background: d === picked ? 'rgba(255,255,255,0.85)' : dotColour(r.label) }} />
                ))}
                {(days[d] || []).length === 0 && restSet.has(d) && (
                  <span className={`block w-2 h-0.5 rounded-full ${d === picked ? 'bg-white/85' : dark ? 'bg-slate-600' : 'bg-slate-300'}`} />
                )}
              </span>
            </button>
          ))}
        </div>
        {loading && Object.keys(days || {}).length === 0 && (
          <p className="text-center text-xs font-bold text-slate-400 py-4">Loading the calendar…</p>
        )}
        {!anyDots && !loading && (
          <p className="text-center text-xs font-bold text-slate-400 py-5">No mocks on the calendar yet.</p>
        )}
        {rows.length > 0 && (
          <div className={`mt-4 rounded-2xl border p-4 ${dark ? 'border-slate-700 bg-slate-800/60' : 'border-[#E2E8F0] bg-slate-50'}`}>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{fmtDay(picked)}</p>
            <div className="mt-2 space-y-2">
              {rows.map((r, i) => (
                <button
                  key={`${r.examType}${i}`}
                  type="button"
                  onClick={() => onJump(picked, r.label)}
                  className={`w-full text-left rounded-xl border px-3 py-2.5 cursor-pointer ${dark ? 'border-slate-600 bg-slate-900/60 active:bg-slate-800' : 'border-[#E2E8F0] bg-white active:bg-orange-50'}`}
                >
                  <p className={`text-sm font-black ${dark ? 'text-slate-100' : 'text-slate-900'}`}>
                    {r.label} <span className="text-slate-400 font-bold">•</span> <span className={`font-bold ${dark ? 'text-slate-300' : 'text-slate-600'}`}>closes {ttClock(r.closes.hour, r.closes.minute)}</span>
                  </p>
                  {/* Batch 1014: the day's subjects, numbered in vertical order
                      with each subject's icon, on scheduled days too. */}
                  <div className="mt-1.5 space-y-1">
                    {(r.yours || r.subjects || []).length > 0 ? (r.yours || r.subjects).map((s: string, si: number) => (
                      <div key={`${s}${si}`} className="flex items-center gap-2">
                        <span className={`w-4 h-4 rounded text-[9px] font-black flex items-center justify-center shrink-0 ${dark ? 'bg-slate-700 text-slate-200' : 'bg-slate-900 text-white'}`}>{si + 1}</span>
                        <img src={subjectTileFor(s)} alt="" className="w-5 h-5 rounded-md shrink-0 bg-white" />
                        <span className={`text-xs font-bold min-w-0 truncate ${dark ? 'text-slate-300' : 'text-slate-600'}`}>{s}</span>
                      </div>
                    )) : (
                      <p className={`text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>None of your subjects that day</p>
                    )}
                  </div>
                  {picked <= today && (() => {
                    const line = calResultLine(r, releaseClock);
                    if (!line) return null;
                    // Batch 1056: the released result rides the animated pill.
                    return r.mine && r.mine.released ? (
                      <ReleasedPill mine={r.mine} dark={dark} />
                    ) : (
                      <p className={`text-xs font-black mt-1 ${dark ? 'text-amber-300' : 'text-amber-700'}`}>{line}</p>
                    );
                  })()}
                </button>
              ))}
            </div>
          </div>
        )}
        {rows.length === 0 && picked && restSet.has(picked) && (
          <p className={`text-center text-xs font-bold mt-4 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Rest day · no mock scheduled.</p>
        )}
        <button
          type="button"
          onClick={onFull}
          className={`mt-3 w-full min-h-[46px] rounded-2xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 ${dark ? 'bg-slate-800 text-slate-100 active:bg-slate-700' : 'bg-orange-600 text-white active:scale-[0.99]'}`}
        >
          View full timetable
        </button>
      </div>
    </div>
  );
};

// Batch 936 user ruling: "View full timetable" opens the whole timetable
// at once: one card per day, the student's own registered subjects shown.
// Batch 957 user ruling: the full timetable is the WHOLE MONTH now. It
// opens straight on today, and every earlier day of the month sits one
// scroll away, carrying the subjects that wrote that day and, for the days
// the student sat, the result that day earned.
const FortnightTimetable: React.FC<{ today: string; dark: boolean; onClose: () => void; cache?: CalMonthCache | null }> = ({ today, dark, onClose, cache = null }) => {
  const [days, setDays] = useState<Record<string, CalDayRow[]> | null>(null);
  const [cycles, setCycles] = useState<CalCycle[]>([]);
  const [clock, setClock] = useState<{ hour: number; minute: number } | null>(null);
  const [err, setErr] = useState('');
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const todayRef = useRef<HTMLDivElement | null>(null);
  const monthOf = useMemo(() => {
    const p = String(today || '').split('-').map(Number);
    const mNum = Number(p[1]);
    return { y: Number(p[0]) || 2026, m: Number.isFinite(mNum) && p[1] !== undefined ? mNum - 1 : 0 };
  }, [today]);
  useEffect(() => {
    let dead = false;
    const key = `${monthOf.y}-${monthOf.m}`;
    // Batch 975: a month the calendar already read paints at once from the
    // shared cache; the network only revalidates behind the list, and a
    // fresh cached copy skips the read entirely.
    const cached = cache?.get(key) || null;
    if (cached) {
      setDays(cached.days);
      setCycles(cached.cycles || []);
      setClock(cached.clock || null);
      setErr('');
    }
    const stillFresh = Boolean(cached?.at && Date.now() - cached.at < CAL_FRESH_MS);
    if (stillFresh) return () => { dead = true; };
    const mm = String(monthOf.m + 1).padStart(2, '0');
    const last = new Date(Date.UTC(monthOf.y, monthOf.m + 1, 0)).getUTCDate();
    const start = `${monthOf.y}-${mm}-01`;
    const end = `${monthOf.y}-${mm}-${String(last).padStart(2, '0')}`;
    api(`/api/student/mock/calendar-days?start=${start}&end=${end}`)
      .then((r: any) => {
        if (dead) return;
        const dayRows = (r?.days || {}) as Record<string, CalDayRow[]>;
        const cyc = (Array.isArray(r?.cycles) ? r.cycles : []) as CalCycle[];
        const clk = r?.releaseClock ? { hour: Number(r.releaseClock.hour), minute: Number(r.releaseClock.minute) } : null;
        if (cache) cache.set(key, { days: dayRows, cycles: cyc, clock: clk, at: Date.now() });
        setDays(dayRows);
        setCycles(cyc);
        setClock(clk);
      })
      .catch((e: any) => { if (!dead && !cached) setErr(e.message || 'Could not load the timetable.'); });
    return () => { dead = true; };
  }, [monthOf]);
  const monthDays: string[] = useMemo(() => {
    const last = new Date(Date.UTC(monthOf.y, monthOf.m + 1, 0)).getUTCDate();
    const out: string[] = [];
    for (let d = 1; d <= last; d += 1) out.push(calKey(monthOf.y, monthOf.m, d));
    return out;
  }, [monthOf]);
  const restSet = useMemo(() => new Set((cycles || []).flatMap((c) => c.restDates || [])), [cycles]);
  const cycleLines = useMemo(() => {
    const dayShort = (ymd: string) => {
      const dt = new Date(`${ymd}T12:00:00Z`);
      return `${dt.toLocaleDateString('en-GB', { weekday: 'short' })} ${Number(ymd.slice(8))} ${CAL_MONTHS[Number(ymd.slice(5, 7)) - 1] || ''}`;
    };
    const first = monthDays[0] || today;
    // Batch 975 user ruling: the next cycle's date line is gone here too;
    // only the cycle in progress (and cycles already past) are named.
    return (cycles || [])
      .filter((c) => c.lastDay >= first && c.startMonday <= today)
      .sort((a, b) => a.startMonday.localeCompare(b.startMonday))
      .map((c) => {
        if (c.startMonday <= today && c.lastDay >= today) return `This cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
        return `Cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
      });
  }, [cycles, monthDays, today]);
  // The listing opens on today; every earlier day of the month is one
  // scroll up.
  useEffect(() => {
    const sc = scrollerRef.current;
    const el = todayRef.current;
    if (!days || !sc || !el) return;
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 8;
    sc.scrollTop = Math.max(0, top);
  }, [days]);
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 flex items-end justify-center sm:p-4" onClick={onClose}>
      <style>{'@keyframes tosTTUp{from{transform:translateY(56px);opacity:0}to{transform:translateY(0);opacity:1}}'}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${dark ? 'bg-slate-900 border border-slate-700' : 'bg-white'} rounded-t-3xl sm:rounded-3xl max-w-md w-full shadow-2xl h-[92vh] flex flex-col`}
        style={{ animation: 'tosTTUp 0.26s ease-out' }}
      >
        <div className={`shrink-0 flex items-center gap-3 px-4 pt-4 pb-3 border-b ${dark ? 'border-slate-700' : 'border-slate-100'}`}>
          <button type="button" onClick={onClose} aria-label="Back"
            className={`w-10 h-10 rounded-xl ${dark ? 'bg-slate-800' : 'bg-slate-100'} flex items-center justify-center shrink-0`}
          >
            <ChevronLeft className="w-5 h-5 text-slate-500" />
          </button>
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Mock timetable</p>
            <p className={`text-sm font-black ${dark ? 'text-slate-100' : 'text-slate-900'}`}>Full month · your subjects</p>
          </div>
        </div>
        <div ref={scrollerRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {cycleLines.length > 0 && (
            <div className="space-y-0.5">
              {cycleLines.map((t) => (
                <p key={t} className={`text-[11px] font-bold ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{t}</p>
              ))}
            </div>
          )}
          <p className={`text-xs font-semibold ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Only the subjects you registered for show here.</p>
          {err && <p className="text-sm font-bold text-rose-600">{err}</p>}
          {!err && days === null && <p className="text-center text-xs font-bold text-slate-400 py-6">Loading the timetable…</p>}
          {monthDays.map((d) => {
            const rows = (days && days[d]) || [];
            const dt = new Date(`${d}T12:00:00Z`);
            const past = d <= today;
            return (
              <div key={d} ref={d === today ? todayRef : undefined} className={`rounded-2xl border p-3.5 scroll-mt-2 ${rows.length ? (dark ? 'border-slate-600 bg-slate-800/60' : 'border-[#E2E8F0] bg-slate-50') : (dark ? 'border-slate-800' : 'border-slate-100')}`}>
                <div className="flex items-baseline justify-between">
                  <p className={`text-sm font-black ${rows.length ? (dark ? 'text-slate-100' : 'text-slate-900') : (dark ? 'text-slate-500' : 'text-slate-400')}`}>
                    {dt.toLocaleDateString('en-GB', { weekday: 'short' })} {Number(d.slice(8))} {CAL_MONTHS[Number(d.slice(5, 7)) - 1] || ''}
                  </p>
                  {d === today && <span className="px-2 py-0.5 rounded-full bg-orange-600 text-white text-[10px] font-black uppercase tracking-wide">Today</span>}
                </div>
                {rows.length === 0 ? (
                  <p className={`text-xs mt-1 ${dark ? 'text-slate-500' : 'text-slate-400'}`}>{restSet.has(d) ? 'Rest day · no mock scheduled.' : 'No mock'}</p>
                ) : (
                  <div className="mt-1.5 space-y-1.5">
                    {rows.map((r, i) => {
                      const line = past ? calResultLine(r, clock) : null;
                      return (
                        <div key={`${r.examType}${i}`} className={`rounded-xl border px-3 py-2 ${dark ? 'border-slate-600 bg-slate-900/60' : 'border-[#E2E8F0] bg-white'}`}>
                          <p className={`text-sm font-black ${dark ? 'text-slate-100' : 'text-slate-900'}`}>
                            {r.label} <span className="text-slate-400 font-bold">•</span> <span className={`font-bold ${dark ? 'text-slate-300' : 'text-slate-600'}`}>closes {ttClock(r.closes.hour, r.closes.minute)}</span>
                          </p>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {(r.yours || []).length ? (r.yours || []).map((sub) => (
                              <span
                                key={sub}
                                className={`inline-flex items-center px-2 py-1 rounded-lg text-xs font-bold ${dark ? 'text-slate-300 bg-slate-800' : 'text-slate-600 bg-slate-100'}`}
                              >
                                {sub}
                              </span>
                            )) : (
                              <p className={`text-xs font-semibold ${dark ? 'text-slate-400' : 'text-slate-500'}`}>None of your subjects that day</p>
                            )}
                          </div>
                          {line && (
                            r.mine && r.mine.released ? (
                              <ReleasedPill mine={r.mine} dark={dark} />
                            ) : (
                              <p className={`text-xs font-black mt-1.5 ${dark ? 'text-amber-300' : 'text-amber-700'}`}>{line}</p>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const StudentMockTab: React.FC<{
  initialTab?: 'today' | 'past' | 'board';
  onHideBottomNav?: (hide: boolean) => void;
  onGoToProfile?: () => void;
  // Batch 916: while the exam screen is up the CBT tab's Mock | Leaderboard
  // toggle stands down, the same guard the practice tab already has.
  onSessionActiveChange?: (active: boolean) => void;
  // Batch 1056: the mock result page alone. While it is open the portal
  // hides the facility name in the header, so the student reads their
  // outcome on a clean rail; writing a paper changes nothing.
  onReviewActiveChange?: (active: boolean) => void;
  // Batch 117: the student record drives the per-programme subject gate.
  student?: Student | null;
}> = ({ initialTab, onHideBottomNav, onGoToProfile, onSessionActiveChange, onReviewActiveChange, student }) => {
  const { bgTheme } = useApp();
  const dark = bgTheme === 'dark';
  const [tab, setTab] = useState<'day' | 'board'>(initialTab === 'board' ? 'board' : 'day');
  const [status, setStatus] = useState<Json | null>(null);
  // Batch 320: the exam-programme pick. A student sitting more than one
  // exam programme picks the programme first; the fetch scopes the whole
  // payload (today's mock, the week strip, the subjects, the cap) to it,
  // so each programme's mocks are sat and read separately.
  const [progName, setProgName] = useState('');
  // The programme in effect: an explicit pick wins, else the programme
  // today's unscoped mock actually matched (the server names it), so the
  // chip shows active and the day strip scopes without a second fetch.
  const activeProg = progName || (typeof status?.programmeMatched === 'string' ? status.programmeMatched : '');
  const [statusErr, setStatusErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [dayOffset, setDayOffset] = useState(0);
  const [dayInfo, setDayInfo] = useState<Json | null>(null);
  const [dayErr, setDayErr] = useState('');
  const [board, setBoard] = useState<Json | null>(null);
  // Batch 922: the leaderboard window pick. Daily, Weekly, Monthly replace
  // the date strip; the active pill is white on the soft track.
  const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [exam, setExam] = useState<Json | null>(null);
  // Batch 982: the review names the attempt it opens, so a retake reviews
  // its own answers.
  const [reviewId, setReviewId] = useState<{ mockId: string; attemptNo: number } | null>(null);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  // Batch 320: the mock day's calendar sheet. The leaderboard needs none:
  // Batch 922 replaced its date strip with the window pills.
  const [dayCalOpen, setDayCalOpen] = useState(false);
  const [timOpen, setTimOpen] = useState(false);
  // Batch 927: the day strip's calendar is the exam timetable (dots per
  // registered programme, closing times, the student's own subjects). The
  // floating button is gone. Each month loads once and stays cached.
  const [calDays, setCalDays] = useState<Record<string, CalDayRow[]>>({});
  const [calCycles, setCalCycles] = useState<CalCycle[]>([]);
  const [calClock, setCalClock] = useState<{ hour: number; minute: number } | null>(null);
  const [calLoading, setCalLoading] = useState(false);
  const [calMonth, setCalMonth] = useState<{ y: number; m: number } | null>(null);
  const calCacheRef = useRef<CalMonthCache>(new Map());
  // Batch 975: one in-flight guard under the cache, so the tab-open prefetch
  // and the sheet's own load land on a single request per month.
  const calInflightRef = useRef<Map<string, Promise<{ days: Record<string, CalDayRow[]>; cycles: CalCycle[]; clock: { hour: number; minute: number } | null } | null>>>(new Map());
  // Batch 911: the subjects this student picked for the attempt. The server
  // owns the visible list (the registered combination) and the cap; the
  // card only asks when there is a real choice to make.
  const skewRef = useRef(0);
  // Batch 121: mocks are always open for every registered programme. There
  // is no subject-completeness check and no lock; a student practises and
  // sits mocks on whatever subjects they have picked, one or ten.
  const loadStatus = useCallback(async () => {
    setLoading(true); setStatusErr('');
    try {
      // Batch 320: the picked programme rides the fetch.
      const r = await api(`/api/student/mock/status${progName ? `?programme=${encodeURIComponent(progName)}` : ''}`);
      skewRef.current = Date.parse(r.serverNow) - Date.now();
      setStatus(r);
      // Batch 923: with more than one exam programme the first one sits on
      // by default, so the mock and the leaderboard show without a click.
      // The programme today's unscoped mock matched still wins when the
      // server names one (the chip is already active then, no refetch);
      // any other chip stays one tap away.
      const progs = (Array.isArray(r?.programmes) ? r.programmes : [])
        .map((p: any) => String(p?.name || p || '').trim())
        .filter(Boolean);
      const matched = typeof r?.programmeMatched === 'string' ? r.programmeMatched : '';
      // Batch 981: with two or more programmes the FIRST chip sits on by
      // default, never the programme today's mock matched. The unscoped
      // fetch already shows the first programme's day when it matched it,
      // so that one case skips the refetch.
      if (!progName && progs.length > 1 && progs[0] !== matched) setProgName(progs[0]);
    } catch (e: any) { setStatusErr(e.message || 'Could not load your mock status.'); }
    finally { setLoading(false); }
  }, [progName]);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  // Batch 916: the toggle guard reads through a ref so the callback stays
  // stable across renders.
  const sessionActiveRef = useRef(onSessionActiveChange);
  sessionActiveRef.current = onSessionActiveChange;
  // Batch 1056: the header's facility-name guard, ref-held the same way.
  const reviewActiveRef = useRef(onReviewActiveChange);
  reviewActiveRef.current = onReviewActiveChange;
  useEffect(() => {
    onHideBottomNav?.(Boolean(exam || reviewId));
    // Batch 320: the result page stands the toggle down too - while the
    // student reads their outcome, the Mock | Leaderboard toggle goes.
    sessionActiveRef.current?.(Boolean(exam || reviewId));
    // Batch 1056: the facility name steps aside on the result page only.
    reviewActiveRef.current?.(Boolean(reviewId));
    return () => {
      onHideBottomNav?.(false);
      sessionActiveRef.current?.(false);
      reviewActiveRef.current?.(false);
    };
  }, [exam, reviewId, onHideBottomNav]);

  // Batch 922: the board fetch carries the window and the programme. Daily
  // lands on the newest released day for that programme; Weekly covers the
  // last 7 days, Monthly the last 30.
  // Batch 972: the board remembers which window+programme it was fetched
  // for. The effect below only refetched while board was null, so tapping
  // Weekly or Monthly (or the programme arriving from status) left the
  // first Daily board on screen and every filter read empty.
  const boardFetchedKey = useRef<string>('');
  const boardFetchSeq = useRef<number>(0);
  const loadBoard = useCallback(async () => {
    // Batch 973: the list no longer vanishes between filters. The board
    // already on screen stays while the next window loads, and a slow
    // older answer can never overwrite a newer one.
    const seq = ++boardFetchSeq.current;
    const q = new URLSearchParams();
    if (boardWindow !== 'daily') q.set('window', boardWindow);
    if (activeProg) q.set('programme', activeProg);
    const fetchedKey = `${boardWindow}|${activeProg}`;
    try {
      const r = await api(`/api/student/mock/leaderboard?${q.toString()}`);
      if (seq !== boardFetchSeq.current) return;
      boardFetchedKey.current = fetchedKey; setBoard(r);
    } catch {
      if (seq !== boardFetchSeq.current) return;
      boardFetchedKey.current = fetchedKey;
      setBoard((cur) => cur || { ok: true, window: boardWindow, released: false, entries: [], me: null });
    }
  }, [boardWindow, activeProg]);

  // Batch 920: the card behind a tapped leaderboard name. The board hands
  // over the student's uid (and their picture); older entries carry the
  // username alone and the route resolves it the same way the friend-request
  // route does. Nothing here decides who a friend is: the server answers.
  const [card, setCard] = useState<{ entry: Json; data?: Json; loading?: boolean; err?: string; sending?: boolean; note?: string } | null>(null);
  const openCard = useCallback(async (entry: Json) => {
    setCard({ entry, loading: true });
    try {
      const q = entry.uid ? `uid=${encodeURIComponent(String(entry.uid))}` : `username=${encodeURIComponent(String(entry.username || ''))}`;
      const r = await api(`/api/student/mock/leaderboard/student?${q}`);
      setCard({ entry, data: r });
    } catch (e: any) {
      setCard({ entry, err: String(e?.message || 'Could not open that student.') });
    }
  }, []);
  const sendFriend = useCallback(async () => {
    if (!card || card.sending) return;
    setCard({ ...card, sending: true, note: '' });
    try {
      await api('/api/student/chat/friends/request', { method: 'POST', body: { username: String(card.entry.username || '') } });
      setCard((c) => (c ? { ...c, sending: false, data: { ...(c.data || {}), friendship: 'request_sent' } } : c));
    } catch (e: any) {
      setCard((c) => (c ? { ...c, sending: false, note: String(e?.message || 'The request did not go through.') } : c));
    }
  }, [card]);
  const acceptFriend = useCallback(async () => {
    if (!card || card.sending || !card.data?.requestId) return;
    setCard({ ...card, sending: true, note: '' });
    try {
      await api('/api/student/chat/friends/respond', { method: 'POST', body: { requestId: String(card.data.requestId), action: 'accept' } });
      setCard((c) => (c ? { ...c, sending: false, data: { ...(c.data || {}), friendship: 'friends' } } : c));
    } catch (e: any) {
      setCard((c) => (c ? { ...c, sending: false, note: String(e?.message || 'The accept did not go through.') } : c));
    }
  }, [card]);

  // Batch 972: the board refetches when its window or programme changes,
  // not only on the first open.
  const boardKey = `${boardWindow}|${activeProg}`;
  useEffect(() => {
    if (tab !== 'board') { boardFetchedKey.current = ''; return; }
    if (board === null) { loadBoard(); return; }
    if (boardFetchedKey.current && boardFetchedKey.current !== boardKey) loadBoard();
  }, [tab, board, boardKey, loadBoard]);

  // Batch 935: no picking anywhere. The card lists the registered subjects
  // read-only; the server takes every subject open to this student.
  const selectables: Array<{ subject: string; questions: number; mcq?: number; essay?: number }> = Array.isArray(status?.mock?.selectableSubjects)
    ? status.mock.selectableSubjects
    : [];
  // Batch 316: the mock style. TOS may set seconds per question; the
  // student then picks Classic (the single countdown) or Sprint before
  // they start, with Classic preselected so nobody is pushed into the
  // new clock.
  const pqSeconds = Number(status?.mock?.perQuestionSeconds || 0);
  const [mockMode, setMockMode] = useState<'classic' | 'one_chance' | ''>('');
  useEffect(() => {
    setMockMode((cur) => (pqSeconds > 0 ? (cur || 'classic') : ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pqSeconds]);

  // Batch 317: the rules sheet states the programme's real release rule
  // instead of a hardcoded time, and never calls results hidden.
  const releaseRule = status?.resultsMode === 'unfixed'
    ? 'Your result appears as soon as you submit.'
    : status?.releaseAt
      ? `Results come out at ${fmtClock(String(status.releaseAt))}.`
      : 'Results come out at the time your facility set.';
  // The selected day: today needs no extra fetch (status carries it); any
  // other day asks the server for that date's mock, attempt and result.
  const selectedDate = useMemo(() => (status?.today ? shiftDate(status.today, dayOffset) : ''), [status?.today, dayOffset]);
  useEffect(() => {
    if (tab !== 'day' || dayOffset === 0 || !selectedDate) { setDayInfo(null); setDayErr(''); return undefined; }
    let dead = false;
    setDayInfo(null); setDayErr('');
    api(`/api/student/mock/status?date=${selectedDate}${activeProg ? `&programme=${encodeURIComponent(activeProg)}` : ''}`)
      .then((r) => { if (!dead) setDayInfo(r); })
      .catch((e: any) => { if (!dead) setDayErr(e.message || 'Could not load that day.'); });
    return () => { dead = true; };
  }, [tab, dayOffset, selectedDate, activeProg]);

  // Batch 982: the third ask is a retake. The server decides whether the
  // programme's attempts-per-day still allows one.
  const start = async (picked?: string[], mode?: string, retake = false) => {
    setStarting(true); setNotice('');
    try {
      // Batch 935: no selection rides along. The server takes every subject
      // open to this student. The mock style rides when the programme set
      // seconds per question (Classic needs none).
      const body: Json = {};
      if (mode) body.mode = mode;
      if (retake) body.retake = true;
      const r = await api('/api/student/mock/start', { method: 'POST', body });
      // Start returns a short-lived paper link, not the paper. Fetch it at
      // once; on a slow phone the 10-minute link can expire, so starting
      // again (which mints a fresh link) and retrying once is built in.
      const fetchPaper = async (link: string) => (await api(link))?.paper || null;
      let meta: Json = r?.paper || null;
      let paper: Json = null;
      try {
        paper = await fetchPaper(String(meta?.url || ''));
      } catch {
        const r2 = await api('/api/student/mock/start', { method: 'POST', body });
        meta = r2?.paper || null;
        paper = await fetchPaper(String(meta?.url || ''));
      }
      if (!paper) throw new Error('The paper did not load. Tap Start again.');
      setExam({ ...r, paper: { ...(meta || {}), ...paper } });
    } catch (e: any) { setNotice(e.message || 'Could not start the mock.'); }
    finally { setStarting(false); }
  };

  const examDone = () => { setExam(null); loadStatus(); };
  const examExit = () => {
    // Leaving mid-mock is safe: the server holds the attempt and the deadline
    // keeps running. Resume puts the student back exactly where they were.
    setExam(null); loadStatus();
  };

  const openReview = (mockId: string, attemptNo = 1) => setReviewId({ mockId, attemptNo });

  // Batch 963: these two calendar hooks sit ABOVE the early returns. When they
  // sat below, any re-render that opened the results screen or started an exam
  // skipped two hooks and React threw minified error 300 ("Rendered fewer hooks
  // than expected"), which the error boundary showed as "Something went wrong".
  // Batch 975: one fetch sits under both calendar surfaces. It fills the
  // tab's month cache and hands the rows back; the in-flight guard keeps the
  // same month from being read twice at once.
  const fetchCalMonth = useCallback((y: number, m: number): Promise<{ days: Record<string, CalDayRow[]>; cycles: CalCycle[]; clock: { hour: number; minute: number } | null } | null> => {
    const key = `${y}-${m}`;
    const existing = calInflightRef.current.get(key);
    if (existing) return existing;
    const run = (async (): Promise<{ days: Record<string, CalDayRow[]>; cycles: CalCycle[]; clock: { hour: number; minute: number } | null } | null> => {
      try {
        const mm = String(m + 1).padStart(2, '0');
        const start = `${y}-${mm}-01`;
        const end = `${y}-${mm}-${String(new Date(Date.UTC(y, m + 1, 0)).getUTCDate()).padStart(2, '0')}`;
        const r = await api(`/api/student/mock/calendar-days?start=${start}&end=${end}`);
        const days = (r?.days || {}) as Record<string, CalDayRow[]>;
        // Batch 953: the cycle windows ride the same cached month so the
        // calendar's cycle lines always match the days it shows.
        const cycles = (Array.isArray(r?.cycles) ? r.cycles : []) as CalCycle[];
        // Batch 957: the result clock rides the same cached month, so the
        // calendar's result lines can say when the score drops.
        const clock = r?.releaseClock ? { hour: Number(r.releaseClock.hour), minute: Number(r.releaseClock.minute) } : null;
        calCacheRef.current.set(key, { days, cycles, clock, at: Date.now() });
        return { days, cycles, clock };
      } catch {
        return null;
      }
    })();
    calInflightRef.current.set(key, run);
    void run.finally(() => { calInflightRef.current.delete(key); });
    return run;
  }, []);

  // Batch 975: the months beside the one on screen read silently into the
  // cache (never further than one month from the day view's own month), so
  // flipping months never waits on the network either.
  const prefetchCalMonth = useCallback((y: number, m: number) => {
    const yy = y + Math.floor(m / 12);
    const mm = ((m % 12) + 12) % 12;
    const t = String(status?.today || '').split('-').map(Number);
    if (t.length !== 3 || !t[0]) return;
    const tKey = Number(t[0]) * 12 + ((Number(t[1]) || 1) - 1);
    if (Math.abs(yy * 12 + mm - tKey) > 1) return;
    if (!calCacheRef.current.has(`${yy}-${mm}`)) void fetchCalMonth(yy, mm);
  }, [status, fetchCalMonth]);
  const loadCalMonth = useCallback(async (y: number, m: number) => {
    const key = `${y}-${m}`;
    const cached = calCacheRef.current.get(key);
    setCalMonth({ y, m });
    if (cached) {
      // Batch 975: a cached month paints at once; the network only
      // revalidates behind the sheet once the copy is older than five
      // minutes, so repeat opens never flash a loader or double-read.
      setCalDays(cached.days);
      setCalCycles(cached.cycles || []);
      setCalClock(cached.clock || null);
      if (!cached.at || Date.now() - cached.at > CAL_FRESH_MS) {
        const fresh = await fetchCalMonth(y, m);
        if (fresh) { setCalDays(fresh.days); setCalCycles(fresh.cycles); setCalClock(fresh.clock); }
      }
    } else {
      setCalLoading(true);
      const fresh = await fetchCalMonth(y, m);
      if (fresh) { setCalDays(fresh.days); setCalCycles(fresh.cycles); setCalClock(fresh.clock); }
      else { setCalDays({}); setCalCycles([]); setCalClock(null); }
      setCalLoading(false);
    }
    prefetchCalMonth(y, m - 1);
    prefetchCalMonth(y, m + 1);
  }, [fetchCalMonth, prefetchCalMonth]);
  // Opening the strip's calendar loads the month the day view sits in.
  const openCalMonth = useCallback(() => {
    const p = String(selectedDate || '').split('-').map(Number);
    if (p.length === 3 && p[0]) loadCalMonth(p[0], (p[1] || 1) - 1);
  }, [selectedDate, loadCalMonth]);
  // Batch 975: the day view's own month reads into the calendar cache the
  // moment the tab opens, so tapping the date renders the board instantly
  // instead of waiting on the network while the sheet is up.
  const calPrefetchRef = useRef('');
  useEffect(() => {
    const t = String(status?.today || '');
    if (!t || calPrefetchRef.current === t) return;
    calPrefetchRef.current = t;
    const p = t.split('-').map(Number);
    if (p.length === 3 && p[0]) loadCalMonth(Number(p[0]), (Number(p[1]) || 1) - 1);
  }, [status, loadCalMonth]);

  if (reviewId) return <ReviewScreen mockId={reviewId.mockId} attemptNo={reviewId.attemptNo} onBack={() => { setReviewId(null); loadStatus(); }} />;
  // Batch 317: the exam screen states the programme's real release rule.
  if (exam) return <MockExam data={exam} onDone={examDone} onExit={examExit} release={status ? { mode: String(status.resultsMode || 'fixed'), at: status.releaseAt || null } : undefined} />;

  const today = status?.today || '';
  const unseen = status?.unseen || null;
  // Batch 320: the picker's rows: the student's registered exam programmes.
  const progOptions: Array<{ name: string }> = Array.isArray(status?.programmes) ? status.programmes : [];


  return (
    <div className={`relative min-h-screen ${dark ? 'bg-transparent' : 'bg-slate-50'}`}>
      {/* MB2: the date strip is the one control. Every day (past, today,
          upcoming) renders the same day card, so there is no Today/Past
          toggle to wonder about; the leaderboard keeps its own switch on the
          CBT tab above this screen. */}
      {tab === 'day' && status && (
        <div className="px-4 pt-3 max-w-lg mx-auto">
          <div className={`${dark ? 'bg-slate-800/90 border border-slate-700' : 'bg-white border border-[#E2E8F0]'} rounded-[14px] shadow-2xs px-2 py-2 flex items-center gap-2`}>
            <button
              onClick={() => setDayOffset((n) => Math.max(-62, n - 1))}
              disabled={dayOffset <= -62}
              aria-label="Previous day"
              className={`w-11 h-11 shrink-0 rounded-xl ${dark ? 'bg-slate-800' : 'bg-slate-100'} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
            >
              <ChevronLeft className="w-5 h-5 text-slate-600" />
            </button>
            {/* Batch 320: the date itself opens the branded calendar, so a
                student can jump weeks instead of tapping through the days. */}
            <button
              type="button"
              onClick={() => { setDayCalOpen(true); openCalMonth(); }}
              aria-label="Pick a date"
              className="flex-1 text-center min-w-0 cursor-pointer"
            >
              <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                {dayOffset === 0 ? 'Today' : dayOffset > 0 ? 'Coming up' : 'Past'}
              </p>
              {/* Batch 925: the date reads as tappable - dotted underline and
                  a chevron, so every user sees the calendar is one tap away. */}
              <p className="text-sm font-black text-slate-900 truncate inline-flex items-center justify-center gap-1 w-full">
                <span className="underline decoration-slate-300 decoration-dotted underline-offset-4">{selectedDate ? fmtDay(selectedDate) : '...'}</span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              </p>
            </button>
            <button
              onClick={() => setDayOffset((n) => Math.min(62, n + 1))}
              disabled={dayOffset >= 62}
              aria-label="Next day"
              className={`w-11 h-11 shrink-0 rounded-xl ${dark ? 'bg-slate-800' : 'bg-slate-100'} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
            >
              <ChevronRight className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        </div>
      )}

      {/* Batch 320: the exam programmes come first. A student sitting more
          than one exam programme picks the programme before any subject,
          and everything below is that programme's own paper. Batch 322: the
          picker lives on present and future days only - past days answer
          with what happened on them, no pick asked. */}
      {tab === 'day' && status && progOptions.length > 1 && dayOffset >= 0 && (
        <div className="px-4 pt-3 max-w-lg mx-auto">
          <div className={`${dark ? 'bg-slate-800/90 border border-slate-700' : 'bg-white border border-[#E2E8F0]'} rounded-[14px] shadow-2xs px-4 py-3`}>
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Your exam programmes</p>
            <div className="flex gap-2 flex-wrap mt-2">
              {progOptions.map((p) => {
                const on = Boolean(p.name) && activeProg === p.name;
                return (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => setProgName(p.name)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-black border-2 transition-colors cursor-pointer ${on ? 'bg-orange-600 border-orange-600 text-white' : dark ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-600'}`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500 mt-2">Pick the exam programme whose mock you want. Each programme's mocks are sat and marked separately.</p>
          </div>
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {loading && (
          // Batch 976: the day view loads behind its own shape, not a blank block.
          <div className="space-y-4 animate-pulse">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-3">
              <div className="h-4 w-40 rounded bg-slate-200/80" />
              <div className="h-3 w-56 rounded bg-slate-200/60" />
              <div className="h-14 w-full rounded-2xl bg-slate-200/70" />
            </div>
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div className="h-4 w-32 rounded bg-slate-200/80" />
              {[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-2xl bg-slate-200/60" />)}
            </div>
          </div>
        )}

        {!loading && statusErr && (
          <div className="bg-white rounded-3xl border border-slate-200 p-6 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
            <p className="text-sm font-bold text-slate-600">{statusErr}</p>
            <button onClick={loadStatus} className="min-h-[44px] px-6 rounded-2xl bg-orange-600 text-white font-black text-sm">Try again</button>
          </div>
        )}

        {/* ------------------------------------------------ TODAY ---------- */}
        {!loading && !statusErr && tab === 'day' && dayOffset === 0 && status && (
          <>
            {unseen && (
              <button onClick={() => openReview(unseen.mockId)} className="w-full bg-emerald-600 text-white rounded-3xl p-5 text-left flex items-center justify-between active:scale-[0.99] transition">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-emerald-100">Results ready</p>
                  <p className="text-base font-black mt-1">{unseen.title || 'Your latest mock'}</p>
                  <p className="text-sm font-bold text-emerald-100 mt-0.5">Tap to see your score and the answers</p>
                </div>
                <ChevronRight className="w-6 h-6 shrink-0" />
              </button>
            )}

            <div className="bg-white rounded-3xl border border-slate-200 p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">Today · {fmtDay(today)}</p>
              </div>

              {status.state === 'no_mock' && (
                (() => {
                  // Batch 1015: a Sunday today answers as a rest day too.
                  const parts = String(status.today || '').split('-').map(Number);
                  const restDay = parts.length === 3 && new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay() === 0;
                  return restDay ? (
                    <div className="mt-4 text-center py-6">
                      <Coffee className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                      <p className="text-base font-black text-slate-900">Rest day</p>
                      <p className="text-sm text-slate-500 mt-1 leading-relaxed px-4">Sundays are rest days on the mock calendar. No paper writes today, and nothing is scheduled.</p>
                    </div>
                  ) : (
                    <div className="mt-4 text-center py-6">
                      <CalendarX2 className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                      <p className="text-base font-black text-slate-900">No mock today</p>
                      {status.nextMockDate && <p className="text-sm text-slate-500 mt-1">Next one: {fmtDay(status.nextMockDate)}</p>}
                    </div>
                  );
                })()
              )}

              {status.state === 'open' && (
                <>
                  {!status.username ? (
                    <div className="mt-4">
                      <UsernameGate onGoToProfile={() => { if (onGoToProfile) onGoToProfile(); }} />
                    </div>
                  ) : (
                    status.mock && (status.mock?.selectableSubjects || []).length === 0 ? (
                    <div className="mt-4 rounded-2xl border-2 border-slate-100 bg-slate-50/70 p-4 space-y-2.5">
                      <CalendarX2 className="w-8 h-8 text-slate-300" />
                      <p className="text-base font-black text-slate-900">Your subject is not part of today's subject combination</p>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        The subjects writing today are not the ones you registered for, so there is nothing for you to sit today.
                        Check the calendar to see the other subjects writing today and when your next paper comes up.
                      </p>
                      <button
                        type="button"
                        onClick={() => setTimOpen(true)}
                        className="w-full min-h-[48px] rounded-2xl bg-orange-600 text-white font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2"
                      >
                        <CalendarX2 className="w-4 h-4" /> Check the calendar
                      </button>
                    </div>
                    ) : (
                    <div className="mt-4 space-y-4">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-lg font-black text-slate-900">{status.mock?.title || 'TOS Mock'}</h3>
                          {/* Batch 912: a multi-day mock sits one day of a cycle. */}
                          {status.mock?.cycle && (
                            <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 text-[11px] font-black uppercase tracking-wide shrink-0">
                              Day {status.mock.cycle.dayIndex} of {status.mock.cycle.dayCount}
                            </span>
                          )}
                        </div>
                        {/* Batch 1014: the day's papers, numbered in vertical order,
                            each with its subject icon and question count.
                            Batch 1048: a subject's MCQ and essay counts are spelled
                            out separately instead of one merged total. */}
                        <div className="mt-2 rounded-2xl border-2 border-slate-100 bg-slate-50/70 divide-y divide-slate-100">
                          {((selectables.length ? selectables : (status.mock?.subjects || []).map((s: string) => ({ subject: s, questions: 0 }))) as Array<{ subject: string; questions: number; mcq?: number; essay?: number }>).map((s, i) => (
                            <div key={`${s.subject}${i}`} className="flex items-center gap-3 px-3 py-2.5">
                              <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                              <img src={subjectTileFor(s.subject)} alt="" className="w-8 h-8 rounded-xl shrink-0 border border-slate-100 bg-white" />
                              <span className="text-sm font-black text-slate-900 flex-1 min-w-0 leading-tight">{s.subject}</span>
                              {s.questions > 0 && (
                                <span className="text-[11px] font-black text-slate-500 shrink-0 uppercase tracking-wide">
                                  {typeof s.mcq === 'number'
                                    ? (s.essay ? `${s.mcq} MCQ · ${s.essay} essay${s.essay === 1 ? '' : 's'}` : `${s.mcq} MCQ`)
                                    : `${s.questions} questions`}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                        <p className="text-xs font-bold text-slate-400 mt-1.5">
                          {status.mock?.durationMinutes || '?'} min · {(selectables.length ? selectables : (status.mock?.subjects || []).map((s: string) => ({ subject: s, questions: 0 }))).length} subject{(selectables.length ? selectables : (status.mock?.subjects || []).map((s: string) => ({ subject: s, questions: 0 }))).length === 1 ? '' : 's'}
                        </p>
                      </div>
                      {status.opensAt && new Date(status.opensAt).getTime() > Date.now() ? (
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-500">
                          <Clock className="w-4 h-4" />
                          Opens at {fmtClock(status.opensAt)}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-500">
                          <Clock className="w-4 h-4" />
                          You can start until {fmtClock(status.cutoffAt)}
                        </div>
                      )}
                      {pqSeconds > 0 && (
                        <div className="rounded-2xl border-2 border-slate-100 bg-slate-50/70 p-4 space-y-2">
                          <p className="text-sm font-black text-slate-900">Pick your mock style</p>
                          {([
                            { key: 'classic', name: 'Classic', desc: 'One countdown for the whole paper. Move around freely and answer in any order.' },
                            { key: 'one_chance', name: 'Sprint', desc: `A clock on every question (${pqSeconds}s each). Once the clock takes a question, it is gone. Decide fast.` },
                          ] as const).map((o) => {
                            const on = mockMode === o.key;
                            return (
                              <button key={o.key} type="button"
                                onClick={() => setMockMode(o.key)}
                                className={`w-full flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left border-2 transition-colors ${on ? 'border-orange-500 bg-orange-50' : 'border-slate-200 bg-white'}`}>
                                <span className="min-w-0">
                                  <span className="block text-sm font-black text-slate-900">{o.name}</span>
                                  <span className="block text-xs text-slate-500 leading-relaxed mt-0.5">{o.desc}</span>
                                </span>
                                <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${on ? 'border-orange-600' : 'border-slate-300 bg-white'}`}>
                                  {on && <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {notice && <p className="text-sm font-bold text-rose-600">{notice}</p>}
                      <button
                        onClick={() => setRulesOpen(true)}
                        disabled={starting || (pqSeconds > 0 && !mockMode)}
                        className={`w-full min-h-[56px] rounded-2xl font-black text-base uppercase tracking-widest flex items-center justify-center gap-2 ${starting ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white active:scale-[0.99]'}`}
                      >
                        {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />} {starting ? 'Opening...' : 'Start the mock'}
                      </button>
                    </div>
                    ))}
                </>
              )}

              {status.state === 'in_progress' && (
                <div className="mt-4 space-y-4">
                  <h3 className="text-lg font-black text-slate-900">Your mock is waiting</h3>
                  <p className="text-sm text-slate-500">Time keeps running until {fmtClock(status.attempt?.deadline)}. Go back in and finish.</p>
                  {notice && <p className="text-sm font-bold text-rose-600">{notice}</p>}
                  <button onClick={() => start()} disabled={starting} className={`w-full min-h-[56px] rounded-2xl font-black text-base uppercase tracking-widest flex items-center justify-center gap-2 ${starting ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white active:scale-[0.99]'}`}>
                    {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />} {starting ? 'Opening...' : 'Resume the mock'}
                  </button>
                </div>
              )}

              {/* Batch 917: the result lives on the today card too, the
                  moment it is out. Before that, the waiting copy stays. */}
              {status.state === 'submitted' && (
                <div className="mt-4 text-center py-6">
                  {status.released && status.result ? (
                    <div className="space-y-3">
                      <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                      <div className="flex items-baseline justify-center gap-2">
                        <span className="text-4xl font-black text-slate-900">{status.result.scoreScaled ?? '-'}</span>
                        <span className="text-sm font-bold text-slate-400">{status.result.scoreScale === 100 ? '%' : `/ ${status.result.scoreScale || ''}`}</span>
                      </div>
                      <p className="text-sm text-slate-500 font-medium">
                        {status.result.scoreCorrect} of {status.result.questionCount} correct{status.result.rank ? `, rank ${status.result.rank}` : ''}
                      </p>
                      {status.cycleTotal && (
                        <p className="text-xs font-bold text-slate-400">
                          Cycle total so far: {status.cycleTotal.correct} of {status.cycleTotal.questionCount} correct after {status.cycleTotal.daysDone} day{status.cycleTotal.daysDone === 1 ? '' : 's'}
                        </p>
                      )}
                      <button onClick={() => openReview(String(status.mock?.id || ''), Number(status.attempt?.attemptNo || 1))} className="w-full min-h-[52px] rounded-2xl bg-orange-600 text-white font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2">
                        <Check className="w-5 h-5" /> See your answers
                      </button>
                    </div>
                  ) : (
                    <>
                      <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
                      <p className="text-base font-black text-slate-900">Done for today</p>
                      <p className="text-sm text-slate-500 mt-1">
                        {status.resultsMode === 'unfixed'
                          ? `Your result appears the moment your paper is marked${status.attempt?.autoSubmitted ? ' (you were auto-submitted at time-up)' : ''}.`
                          : `Your score is already marked${status.attempt?.autoSubmitted ? ' (you were auto-submitted at time-up)' : ''}.`}
                      </p>
                      {status.resultsMode !== 'unfixed' && status.releaseAt ? (
                        <p className="text-sm font-bold text-orange-600 mt-2">Results are released at {fmtClock(String(status.releaseAt))}</p>
                      ) : null}
                    </>
                  )}
                  {/* Batch 982: the programme's attempts-per-day setting allows
                      another go; the server still checks the window and the
                      count when it opens. */}
                  {status.attempts?.canRetake && (
                    <button
                      onClick={() => start(undefined, mockMode || undefined, true)}
                      disabled={starting}
                      className="mt-5 w-full min-h-[52px] rounded-2xl bg-white border-2 border-orange-600 text-orange-600 font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60"
                    >
                      {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />}
                      {`Retake (attempt ${Number(status.attempts?.used || 1) + 1} of ${Number(status.attempts?.allowed || 1)})`}
                    </button>
                  )}
                </div>
              )}

              {status.state === 'closed' && (
                <div className="mt-4 text-center py-6">
                  <Hourglass className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-base font-black text-slate-900">Too late to start today</p>
                  <p className="text-sm text-slate-500 mt-1">The window closes at {fmtClock(status.windowEndsAt)}, so starting closed at {fmtClock(status.cutoffAt)}.</p>
                  {status.nextMockDate && <p className="text-sm font-bold text-orange-600 mt-2">Next one: {fmtDay(status.nextMockDate)}</p>}
                </div>
              )}

              {status.state === 'missed' && (
                <div className="mt-4 text-center py-6">
                  <XCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-base font-black text-slate-900">This one got away</p>
                  <p className="text-sm text-slate-500 mt-1">Missed mocks cannot be retaken. {status.nextMockDate ? `Next one: ${fmtDay(status.nextMockDate)}` : ''}</p>
                </div>
              )}
            </div>
          </>
        )}

        {/* ------------------------------------------------ ANY OTHER DAY -- */}
        {!loading && !statusErr && tab === 'day' && dayOffset !== 0 && (
          <>
            {dayInfo === null && !dayErr && (
              <div className="space-y-4 animate-pulse">
                <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-3">
                  <div className="h-4 w-40 rounded bg-slate-200/80" />
                  <div className="h-14 w-full rounded-2xl bg-slate-200/70" />
                </div>
                <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                  {[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-2xl bg-slate-200/60" />)}
                </div>
              </div>
            )}
            {dayErr && (
              <div className="bg-white rounded-3xl border border-slate-200 p-6 text-center space-y-3">
                <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
                <p className="text-sm font-bold text-slate-600">{dayErr}</p>
                <button onClick={() => setDayOffset(dayOffset)} className="min-h-[44px] px-6 rounded-2xl bg-orange-600 text-white font-black text-sm">Try again</button>
              </div>
            )}
            {dayInfo !== null && !dayErr && (
              <div className="bg-white rounded-3xl border border-slate-200 p-5">
                {/* Batch 925: a past day lists every result taken that day,
                    separated and labelled by exam programme - the past day
                    carries no programme chips, so nothing asks for a pick.
                    Present and future days keep their chip. */}
                {Array.isArray((dayInfo as any).pastResults) && (dayInfo as any).pastResults.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400 text-center">Results from that day</p>
                    {(dayInfo as any).pastResults.map((r: any, i: number) => (
                      <div key={String(r.mockId || i)} className="rounded-2xl border border-slate-200 p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wide bg-orange-600 text-white">{String(r.programme || r.examType || 'Mock')}</span>
                          <span className="text-xs font-bold text-slate-400">{r.released ? 'Released' : 'Waiting on release'}</span>
                        </div>
                        <h4 className="text-sm font-black text-slate-900">{String(r.title || 'TOS Mock')}</h4>
                        {r.released && r.result ? (
                          <>
                            <div className="flex items-baseline justify-center gap-2">
                              <span className="text-3xl font-black text-slate-900">{r.result.scoreScaled ?? '-'}</span>
                              <span className="text-sm font-bold text-slate-400">{r.result.scoreScale === 100 ? '%' : `/ ${r.result.scoreScale || ''}`}</span>
                            </div>
                            <p className="text-xs text-slate-500 font-medium text-center">
                              {r.result.scoreCorrect} of {r.result.questionCount} correct{r.result.rank ? `, rank ${r.result.rank}` : ''}
                            </p>
                            <button
                              onClick={() => openReview(String(r.mockId || ''), Number((r as any).attemptNo || 1))}
                              className="w-full min-h-[48px] rounded-2xl bg-orange-600 text-white font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2"
                            >
                              <Check className="w-4 h-4" /> See your answers
                            </button>
                          </>
                        ) : (
                          <p className="text-xs text-slate-500 font-medium text-center">Marked, waiting on release</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'no_mock' && (
                  (() => {
                    // Batch 1015: a Sunday answers as a rest day, never as a
                    // missing mock - the calendar calls the day a rest day, so
                    // the day card says the same thing.
                    const parts = String((dayInfo as any).date || '').split('-').map(Number);
                    const restDay = parts.length === 3 && new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay() === 0;
                    return restDay ? (
                      <div className="text-center py-6">
                        <Coffee className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                        <p className="text-base font-black text-slate-900">Rest day</p>
                        <p className="text-sm text-slate-500 mt-1 leading-relaxed px-4">Sundays are rest days on the mock calendar. No paper writes that day, and nothing is scheduled.</p>
                      </div>
                    ) : (
                      <div className="text-center py-6">
                        <CalendarX2 className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                        <p className="text-base font-black text-slate-900">No mock this day</p>
                      </div>
                    );
                  })()
                )}
                {(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'upcoming' && dayInfo.mock && (
                  <div className="text-center py-2 space-y-3">
                    <p className="text-xs font-black uppercase tracking-widest text-orange-600">Scheduled</p>
                    <h3 className="text-lg font-black text-slate-900">{dayInfo.mock.title || 'TOS Mock'}</h3>
                    {/* Batch 1015: an upcoming day reads the same numbered,
                        vertical paper list as the current day - each subject
                        with its icon and question count - not a joined text
                        line. The rows are the student's own registered
                        subjects for the picked programme. */}
                    <div className="rounded-2xl border-2 border-slate-100 bg-slate-50/70 divide-y divide-slate-100 text-left">
                      {(((Array.isArray((dayInfo as any).yours) && (dayInfo as any).yours.length) ? (dayInfo as any).yours.map((s: string, i: number) => ({ subject: s, questions: Number(((dayInfo as any).yoursQuestions || [])[i]) || 0 })) : []) as Array<{ subject: string; questions: number }>).map((s, i) => (
                        <div key={`${s.subject}${i}`} className="flex items-center gap-3 px-3 py-2.5">
                          <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                          <img src={subjectTileFor(s.subject)} alt="" className="w-8 h-8 rounded-xl shrink-0 border border-slate-100 bg-white" />
                          <span className="text-sm font-black text-slate-900 flex-1 min-w-0 leading-tight">{s.subject}</span>
                          {s.questions > 0 && (
                            <span className="text-[11px] font-black text-slate-500 shrink-0 uppercase tracking-wide">{s.questions} questions</span>
                          )}
                        </div>
                      ))}
                      {!(Array.isArray((dayInfo as any).yours) && (dayInfo as any).yours.length) && (
                        <div className="px-3 py-2.5 text-center">
                          <p className="text-sm text-slate-500 font-bold">None of your subjects that day</p>
                        </div>
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-400">{dayInfo.mock.durationMinutes || '?'} min</p>
                    
                  </div>
                )}
                {(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'submitted' && dayInfo.released && dayInfo.result && (
                  <div className="text-center py-4 space-y-3">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">{fmtDay(dayInfo.date)}</p>
                    <div className="flex items-baseline justify-center gap-2">
                      <span className="text-4xl font-black text-slate-900">{dayInfo.result.scoreScaled ?? '-'}</span>
                      <span className="text-sm font-bold text-slate-400">{dayInfo.result.scoreScale === 100 ? '%' : `/ ${dayInfo.result.scoreScale || ''}`}</span>
                    </div>
                    <p className="text-sm text-slate-500 font-medium">
                      {dayInfo.result.scoreCorrect} of {dayInfo.result.questionCount} correct{dayInfo.result.rank ? `, rank ${dayInfo.result.rank}` : ''}
                    </p>
                    {dayInfo.cycleTotal && (
                      <p className="text-xs font-bold text-slate-400">
                        Cycle total so far: {dayInfo.cycleTotal.correct} of {dayInfo.cycleTotal.questionCount} correct after {dayInfo.cycleTotal.daysDone} day{dayInfo.cycleTotal.daysDone === 1 ? '' : 's'}
                      </p>
                    )}
                    <button
                      onClick={() => openReview(String(dayInfo.mock?.id || ''))}
                      className="w-full min-h-[52px] rounded-2xl bg-orange-600 text-white font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2"
                    >
                      <Check className="w-5 h-5" /> See your answers
                    </button>
                  </div>
                )}
                {(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'submitted' && (!dayInfo.released || !dayInfo.result) && (
                  <div className="text-center py-6">
                    <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
                    <p className="text-base font-black text-slate-900">Marked, waiting on release</p>
                    <p className="text-sm text-slate-500 mt-1">{dayInfo.resultsMode === 'unfixed' ? 'Results appear as soon as each student submits.' : `Results are released at ${fmtClock(String(dayInfo.releaseAt || ''))}.`}</p>
                  </div>
                )}
                {(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'missed' && (
                  <div className="text-center py-6">
                    <XCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <p className="text-base font-black text-slate-900">You didn&apos;t take this mock</p>
                    {dayInfo.mock && (
                      <p className="text-sm text-slate-500 mt-1">{dayInfo.mock.title || 'A mock'} was scheduled that day. Missed mocks cannot be retaken.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ------------------------------------------------ LEADERBOARD ---- */}
        {!loading && !statusErr && tab === 'board' && (
          <>
            {/* Batch 922: the window pills replace the date strip. The exam
                chips sit above only when this student sits more than one
                programme, the same gate the mock section's chips use, and
                the active pill is white on the soft track. */}
            {progOptions.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {progOptions.map((p) => {
                  const on = Boolean(p.name) && activeProg === p.name;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setProgName(p.name)}
                      className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-black border-2 transition-colors cursor-pointer ${on ? 'bg-orange-600 border-orange-600 text-white' : dark ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            )}
            <div className={`flex p-1.5 rounded-2xl ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}>
              {(['daily', 'weekly', 'monthly'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setBoardWindow(w)}
                  className={`flex-1 min-w-[96px] py-2.5 text-sm font-black rounded-xl transition-all cursor-pointer ${boardWindow === w ? 'bg-white text-slate-900 shadow-sm' : dark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  {w === 'daily' ? 'Daily' : w === 'weekly' ? 'Weekly' : 'Monthly'}
                </button>
              ))}
            </div>
            {board && typeof board.date === 'string' && (
              <p className="text-center text-xs font-bold text-slate-400">
                {boardWindow === 'daily'
                  ? (board.date === status?.today ? `Today · ${fmtDay(board.date)}` : fmtDay(board.date))
                  : `${boardWindow === 'weekly' ? 'Last 7 days' : 'Last 30 days'} · ${fmtDay(String(board.start || ''))} – ${fmtDay(String(board.end || ''))}`}
              </p>
            )}
            {board === null && (
              // Batch 976: the board loads behind rows shaped like its entries.
              <div className="space-y-3 animate-pulse">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-slate-200/80" />
                    <div className="w-10 h-10 rounded-full bg-slate-200/70" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-1/2 rounded bg-slate-200/80" />
                      <div className="h-3 w-1/3 rounded bg-slate-200/60" />
                    </div>
                    <div className="h-5 w-10 rounded bg-slate-200/80" />
                  </div>
                ))}
              </div>
            )}
            {board !== null && !board.released && (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
                <Trophy className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                {boardWindow === 'daily' ? (
                  <>
                    <p className="text-base font-black text-slate-900">Nothing released for this day</p>
                    <p className="text-sm text-slate-500 mt-1">Results and the leaderboard drop at 6:00 am the morning after a mock.</p>
                  </>
                ) : (
                  <>
                    <p className="text-base font-black text-slate-900">Nothing released yet</p>
                    <p className="text-sm text-slate-500 mt-1">Boards appear here as each mock passes its release time.</p>
                  </>
                )}
              </div>
            )}
            {board !== null && board.released && (
              <div className="space-y-3">
                {board.entries.length === 0 && (
                  <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
                    <p className="text-base font-black text-slate-900">Nothing on this board yet</p>
                  </div>
                )}
                {board.entries.map((e: Json, i: number) => {
                  const mine = board.me && board.me.username === e.username && board.me.rank === e.rank;
                  return (
                    <div key={`${e.username}-${i}`} className={`rounded-2xl border-2 px-4 py-3 flex items-center gap-3 ${mine ? 'border-orange-600 bg-orange-50' : 'border-slate-200 bg-white'}`}>
                      <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center font-black text-sm ${e.rank === 1 ? 'bg-amber-300 text-amber-900' : e.rank === 2 ? 'bg-slate-200 text-slate-700' : e.rank === 3 ? 'bg-orange-200 text-orange-900' : 'bg-slate-100 text-slate-500'}`}>
                        {e.rank}
                      </span>
                      {/* Batch 920: the face rides the board, and the name opens the student's card. */}
                      <button type="button" onClick={() => openCard(e)} className="w-10 h-10 shrink-0 rounded-full overflow-hidden border border-slate-200 bg-white" aria-label={`Open ${e.username}`}>
                        <img src={e.avatar || initialsAvatar(String(e.username || ''))} alt="" className="w-full h-full object-cover" />
                      </button>
                      <button type="button" onClick={() => openCard(e)} className="flex-1 min-w-0 text-left text-[15px] font-black text-slate-900 truncate">
                        {e.username}
                      </button>
                      <span className="text-lg font-black text-slate-900">{e.score}</span>
                    </div>
                  );
                })}
                {board.me && board.me.rank > 100 && (
                  <div className="rounded-2xl border-2 border-orange-600 bg-orange-50 px-4 py-3 flex items-center gap-3">
                    <span className="text-sm font-black text-orange-600">#{board.me.rank}</span>
                    <button type="button" onClick={() => openCard({ username: board.me.username })} className="w-10 h-10 shrink-0 rounded-full overflow-hidden border border-orange-200 bg-white" aria-label="Open your card">
                      <img src={(board.me as any)?.avatar || initialsAvatar(String(board.me.username || ''))} alt="" className="w-full h-full object-cover" />
                    </button>
                    <button type="button" onClick={() => openCard({ username: board.me.username })} className="flex-1 min-w-0 text-left text-[15px] font-black text-slate-900 truncate">
                      {board.me.username} (you)
                    </button>
                    <span className="text-lg font-black text-slate-900">{board.me.score}</span>
                  </div>
                )}
                <p className="text-center text-xs font-bold text-slate-400 pt-1">
                  {boardWindow === 'daily' ? 'Top 100 shown. Ranks update daily at 6:00 am.' : 'Top 100 shown.'}
                </p>
              </div>
            )}
          </>
        )}
        {/* Batch 920: the student card behind a tapped leaderboard name. Same
            facility means no friend request shows at all; the friend button
            and its states are the server's answer, never the phone's guess. */}
        {card && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center p-0 sm:p-4" onClick={() => setCard(null)}>
            <style>{'@keyframes tosSheetUp{from{transform:translateY(56px);opacity:0}to{transform:translateY(0);opacity:1}}'}</style>
            <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 pb-8 space-y-4 shadow-2xl" style={{ animation: 'tosSheetUp 0.22s ease-out' }} onClick={(ev) => ev.stopPropagation()}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <img src={card.data?.student?.avatar || card.entry.avatar || initialsAvatar(String(card.entry.username || ''))} alt="" className="w-14 h-14 rounded-full object-cover border border-slate-200 bg-white" />
                  <div className="min-w-0">
                    <h3 className="text-lg font-black text-slate-900 truncate">{card.entry.username}{card.data?.friendship === 'self' ? ' (you)' : ''}</h3>
                    <p className="text-xs font-bold text-slate-500 mt-0.5">Mock leaderboard</p>
                  </div>
                </div>
                <button onClick={() => setCard(null)} className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0" aria-label="Close">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {card.loading && (
                <div className="space-y-2">
                  {[0, 1].map((i) => <div key={i} className="h-14 rounded-2xl bg-slate-100 animate-pulse" />)}
                </div>
              )}
              {card.err && <p className="text-sm font-bold text-rose-600">{card.err}</p>}
              {!card.loading && card.data && (
                <div className="space-y-2">
                  <div className="rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-500">Mocks taken</span>
                    <span className="text-lg font-black text-slate-900">{Number(card.data.mocksTaken ?? 0)}</span>
                  </div>
                  <div className="rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-500">Highest rated performance</span>
                    <span className="text-lg font-black text-slate-900">{card.data.bestScore != null ? Number(card.data.bestScore) : '—'}</span>
                  </div>
                  {card.data.friendship !== 'self' && !card.data.sameCentre && (
                    <div className="pt-1">
                      {card.data.friendship === 'friends' && (
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-black text-emerald-700 flex items-center gap-2">
                          <Check className="w-4 h-4" /> You are friends
                        </div>
                      )}
                      {card.data.friendship === 'request_sent' && (
                        <div className="rounded-2xl bg-slate-100 border border-slate-200 px-4 py-3 text-sm font-black text-slate-500">Friend request sent</div>
                      )}
                      {card.data.friendship === 'request_received' && (
                        <button onClick={acceptFriend} disabled={card.sending} className="w-full min-h-[52px] rounded-2xl font-black text-base uppercase tracking-widest bg-orange-600 text-white active:scale-[0.99] disabled:bg-slate-100 disabled:text-slate-400">
                          {card.sending ? 'Accepting...' : 'Accept their request'}
                        </button>
                      )}
                      {card.data.friendship === 'none' && (
                        <button onClick={sendFriend} disabled={card.sending} className="w-full min-h-[56px] rounded-2xl font-black text-base uppercase tracking-widest flex items-center justify-center gap-2 bg-orange-600 text-white active:scale-[0.99] disabled:bg-slate-100 disabled:text-slate-400">
                          <UserPlus className="w-5 h-5" /> {card.sending ? 'Sending...' : 'Send friend request'}
                        </button>
                      )}
                      {card.note && <p className="text-xs font-bold text-rose-600 mt-2">{card.note}</p>}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {rulesOpen && !exam && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center p-0 sm:p-4">
            <style>{'@keyframes tosSheetUp{from{transform:translateY(56px);opacity:0}to{transform:translateY(0);opacity:1}}'}</style>
            <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 pb-8 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto" style={{ animation: 'tosSheetUp 0.22s ease-out' }}>
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-xl font-black text-slate-900 tracking-tight">Before you start</h3>
                  <p className="text-xs font-bold text-slate-500 mt-1">Three simple rules for every CBT mock.</p>
                </div>
                <button onClick={() => setRulesOpen(false)} className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center" aria-label="Close">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-3">
                {[
                  'One mock each day. A missed mock stays missed.',
                  'The clock runs on its own: once you start, time keeps running even if you close the app.',
                  `Finish before the cutoff time shown on your mock. ${releaseRule}`,
                ].map((rule, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-orange-100 text-orange-600 text-xs font-black flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                    <span className="text-sm text-slate-600 font-medium leading-relaxed">{rule}</span>
                  </li>
                ))}
              </ol>
              <button
                onClick={() => start(undefined, mockMode || undefined)}
                disabled={starting || (pqSeconds > 0 && !mockMode)}
                className={`w-full min-h-[56px] rounded-2xl font-black text-base uppercase tracking-widest flex items-center justify-center gap-2 ${starting ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white active:scale-[0.99]'}`}
              >
                {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />} {starting ? 'Opening...' : "I've read the rules, start"}
              </button>
            </div>
          </div>
        )}

        {/* Batch 320: the date determiners' calendar sheets. The day strip
            jumps inside the server's 62-day range; the leaderboard reaches
            a year back and never offers a future day, because a board has
            no scores yet. */}
        {dayCalOpen && status && (
          <MockTimetableCalendar
            value={selectedDate}
            today={String(status.today || '')}
            month={calMonth || calMonthOf(selectedDate)}
            days={calDays}
            cycles={calCycles}
            releaseClock={calClock}
            programmes={progOptions.map((p) => p.name)}
            loading={calLoading}
            dark={dark}
            onMonth={loadCalMonth}
            onJump={(d, prog) => {
              setDayCalOpen(false);
              setDayOffset(Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${String(status.today)}T12:00:00Z`)) / 86400000));
              if (prog && prog !== activeProg) setProgName(prog);
            }}
            onPickDay={(d) => {
              setDayCalOpen(false);
              setDayOffset(Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${String(status.today)}T12:00:00Z`)) / 86400000));
            }}
            onFull={() => setTimOpen(true)}
            onClose={() => setDayCalOpen(false)}
          />
        )}
        {timOpen && status && (
          <FortnightTimetable
            today={String(status.today || '')}
            dark={dark}
            cache={calCacheRef.current}
            onClose={() => setTimOpen(false)}
          />
        )}

      </div>
    </div>
  );
};

function shiftDate(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
