// Practice summary client (Prompt P5a). One POST when a session finishes, one
// GET when the Analytics tab opens. Fire-and-forget: the results screen never
// waits for it. An unsent summary queues in localStorage and flushes the next
// time Practice or Analytics opens, then clears. The server ignores a repeat
// sessionId, so retries can never double-count.

export interface PracticeTopicSplit {
  subject: string;
  topic: string;
  answered: number;
  correct: number;
}

export interface PracticeSummaryPayload {
  sessionId: string;
  centreId: string;
  examType: string;
  subject: string;
  topic: string;
  mode: 'instant' | 'end';
  answered: number;
  correct: number;
  at: number;
  day: string;
  topics: PracticeTopicSplit[];
  /** Batch 288: essays ride practice sessions too. Objective answers keep the
   * letter map; essays carry their written parts as JSON per question id, the
   * AI marks per essay, and the flat marks each essay is graded out of. */
  essays?: number;
  essayAnswers?: Record<string, string>;
  essayMarks?: Record<string, number>;
  essayMaxMarks?: number;
  /** Batch 1040: the AI's per-part grades ride the payload too, so the
   * analytics review shows each part's explanation under its answer. */
  essayGrades?: Record<string, { got: number; max: number; leaves: Array<{ key: string; got: number; max: number; feedback: string }> }>;
  /** Batch 168: question id -> the option letter the student chose, so the
   * Analytics Review button can reopen this session's review page. */
  answers?: Record<string, string>;
  /** Batch 1042: the session's full question list in its original order, so
   * the analytics review shows every question of the session, the ones the
   * student never answered included. */
  questionIds?: string[];
}

export interface SummaryQuestionInput {
  id: string;
  subject: string;
  topic: string;
  correct: string;
  /** Batch 288: essay rows carry the stamp; they never count as wrong. */
  type?: string;
}

const PENDING_KEY = 'TOS_practice_pending_summaries';
// Set by Analytics "Practise this" (P5b), read once by Practice (P4 flow).
export const PRACTISE_NOW_KEY = 'TOS_practice_practise_now';
const MAX_PENDING = 20;

function loadPending(): PracticeSummaryPayload[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return [];
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as PracticeSummaryPayload[]) : [];
  } catch { return []; }
}

function savePending(list: PracticeSummaryPayload[]) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-MAX_PENDING))); } catch { /* ignore */ }
}

/** The student's own day (YYYY-MM-DD), for the streak and weekly strip. */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function newSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* ignore */ }
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Build the summary from the questions actually answered. Skipped questions
 * (no option chosen) never count. For a mixed session every answered question
 * is attributed to its own subject and topic. */
export function buildSummaryPayload(args: {
  centreId: string;
  examType: string;
  subject: string;
  topic: string;
  mode: 'instant' | 'end';
  questions: SummaryQuestionInput[];
  answers: Record<string, string>;
  /** Batch 288: essays written in this session, as JSON per question id,
   * with the AI marks once marking lands and the flat marks cap. */
  essayAnswers?: Record<string, string>;
  essayMarks?: Record<string, number>;
  essayMaxMarks?: number;
  essayGrades?: Record<string, { got: number; max: number; leaves: Array<{ key: string; got: number; max: number; feedback: string }> }>;
}): PracticeSummaryPayload | null {
  const centreId = String(args.centreId || '').trim();
  if (!centreId) return null;
  let answered = 0;
  let correct = 0;
  const perTopic = new Map<string, PracticeTopicSplit>();
  for (const q of args.questions || []) {
    // Batch 1040: essays now count in the summary, the history rows and the
    // Last 7 days charts. A written essay answers; one the AI scored at
    // least half of its 10 marks counts as correct for the accuracy and
    // streak lines. The full per-part grades ride the payload too, so the
    // analytics review can show each part's explanation under its answer.
    const isEssay = String(q.type || '').trim().toLowerCase() === 'essay';
    if (isEssay) {
      let parts: Record<string, unknown> = {};
      const raw = args.essayAnswers?.[q.id];
      if (raw) {
        try {
          const parsed = JSON.parse(String(raw));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) parts = parsed as Record<string, unknown>;
        } catch { /* an unparsable stored answer still counts when raw text exists */ }
      }
      const wrote = Object.values(parts).some((t) => String(t || '').trim().length > 0)
        || String(raw || '').trim().length > 0;
      if (!wrote) continue;
      answered += 1;
      const marks = Number(args.essayMarks?.[q.id]) || 0;
      const ok = marks >= 5;
      if (ok) correct += 1;
      const sName = args.subject === 'all' ? (q.subject || 'Unknown subject') : args.subject;
      const tName = args.topic === 'all' ? (q.topic || 'All topics') : args.topic;
      const key = `${sName}||${tName}`;
      const e = perTopic.get(key) || { subject: sName, topic: tName, answered: 0, correct: 0 };
      e.answered += 1;
      if (ok) e.correct += 1;
      perTopic.set(key, e);
      continue;
    }
    const given = args.answers?.[q.id];
    if (!given) continue;
    const ok = given === q.correct;
    answered += 1;
    if (ok) correct += 1;
    const sName = args.subject === 'all' ? (q.subject || 'Unknown subject') : args.subject;
    const tName = args.topic === 'all' ? (q.topic || 'All topics') : args.topic;
    const key = `${sName}||${tName}`;
    const e = perTopic.get(key) || { subject: sName, topic: tName, answered: 0, correct: 0 };
    e.answered += 1;
    if (ok) e.correct += 1;
    perTopic.set(key, e);
  }
  const payload: PracticeSummaryPayload = {
    sessionId: newSessionId(),
    centreId,
    examType: args.examType || 'jamb',
    subject: args.subject === 'all' ? 'All subjects' : args.subject,
    topic: args.topic === 'all' ? 'All topics' : args.topic,
    mode: args.mode === 'end' ? 'end' : 'instant',
    answered,
    correct,
    at: Date.now(),
    day: localDay(),
    topics: [...perTopic.values()],
  };
  // Batch 168: only questions the student actually answered travel, keyed by
  // question id with a single option letter, same shape the server validates.
  const answers: Record<string, string> = {};
  for (const q of args.questions || []) {
    const given = args.answers?.[q.id];
    const id = String(q.id || '').trim().slice(0, 120);
    const v = String(given || '').trim().toUpperCase().slice(0, 1);
    if (id && /^[A-E]$/.test(v)) answers[id] = v;
  }
  if (Object.keys(answers).length > 0) payload.answers = answers;
  // Batch 1042: the session's full question list rides with the summary, so
  // the analytics review can show every question, the ones the student never
  // answered included.
  const qIds = (args.questions || [])
    .map((q) => String(q.id || '').trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 500);
  if (qIds.length > 0) payload.questionIds = qIds;
  // Batch 288: the essays the student actually wrote, capped so a runaway
  // answer cannot bloat the stored session. Marks ride separately because
  // marking finishes after the summary would otherwise have left.
  const essayOut: Record<string, string> = {};
  for (const [qid, v] of Object.entries(args.essayAnswers || {})) {
    const id = String(qid || '').trim().slice(0, 120);
    const text = String(v || '').trim().slice(0, 8000);
    if (id && text) essayOut[id] = text;
    if (Object.keys(essayOut).length >= 60) break;
  }
  if (Object.keys(essayOut).length > 0) {
    payload.essays = Object.keys(essayOut).length;
    payload.essayAnswers = essayOut;
    const marksOut: Record<string, number> = {};
    for (const [qid, n] of Object.entries(args.essayMarks || {})) {
      const id = String(qid || '').trim().slice(0, 120);
      const num = Number(n);
      if (id && Number.isFinite(num) && num >= 0) marksOut[id] = Math.round(num * 2) / 2;
    }
    if (Object.keys(marksOut).length > 0) payload.essayMarks = marksOut;
    const max = Number(args.essayMaxMarks);
    if (Number.isFinite(max) && max > 0) payload.essayMaxMarks = max;
  // Batch 1040: the per-part grades ride with the marks.
  if (args.essayGrades && Object.keys(args.essayGrades).length > 0) payload.essayGrades = args.essayGrades;
  }
  return payload;
}

export type SummarySendResult = 'sent' | 'offline' | 'rejected';

async function postSummary(payload: PracticeSummaryPayload, token: string): Promise<SummarySendResult> {
  try {
    const res = await fetch('/api/student/practice/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    return res.ok ? 'sent' : 'rejected';
  } catch {
    return 'offline';
  }
}

export function queuePendingSummary(payload: PracticeSummaryPayload) {
  const list = loadPending();
  list.push(payload);
  savePending(list);
}

/** Tries every queued summary once. Offline ones stay queued; anything the
 * server rejected is dropped (this is private analytics, never practice). */
export async function flushPendingPracticeSummaries(getToken: () => Promise<string>): Promise<void> {
  const pending = loadPending();
  if (pending.length === 0) return;
  const keep: PracticeSummaryPayload[] = [];
  for (const p of pending) {
    try {
      const token = await getToken();
      const r = await postSummary(p, token);
      if (r === 'offline') keep.push(p);
    } catch { keep.push(p); }
  }
  savePending(keep);
}

export async function sendPracticeSummary(payload: PracticeSummaryPayload, getToken: () => Promise<string>): Promise<void> {
  try {
    const token = await getToken();
    const r = await postSummary(payload, token);
    if (r === 'offline') queuePendingSummary(payload);
  } catch {
    queuePendingSummary(payload);
  }
}
