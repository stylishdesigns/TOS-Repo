// ----------------------------------------------------------------------------
// essayMarking.ts: the real AI essay marker. gradeAllEssays
// (utils/essayGrading.ts) has POSTed /api/grade-essay since the essay flow
// landed, but the route never existed server-side, so every marking request
// fell back to the local keyword grader. Batch 286 makes the route real: one
// Vertex AI call marks every essay attempt, in assessments and in practice
// alike, exactly as the owner asked (10 Dec 2026: "AI to mark every essay
// attempt"). Any failure answers 502 and the client falls back to the local
// grader, the behaviour it already has, so marking never blocks a submit.
// ----------------------------------------------------------------------------
import { AI_MODEL, getAiClient } from './aiClient';

export interface MarkingLeaf {
  key: string;
  question: string;
  modelAnswer: string;
  maxMarks: number;
  studentAnswer: string;
}

export interface MarkingItem {
  questionIndex: number;
  stem: string;
  subject: string;
  topic: string;
  targetExam: string;
  totalEssayMarks: number;
  // Batch 289: the essay's OWN total (its one attached mark). The marker
  // apportions this across the essay's parts itself.
  essayMarks: number;
  leaves: MarkingLeaf[];
}

const MAX_ITEMS = 20;
const MAX_LEAVES = 14;
const MAX_BODY_CHARS = 150_000;

const fail = (status: number, message: string): Error =>
  Object.assign(new Error(message), { status });

const cleanStr = (v: unknown, max: number): string => String(v ?? '').trim().slice(0, max);

const positiveInt = (v: unknown, max: number): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 && n <= max ? n : -1;
};

// Number ranges a leaf's marks live inside, so a stray model answer can never
// leak past the paper's own allocation.
export function validateMarkingBody(body: unknown): { items: MarkingItem[]; totalEssayMarks: number } {
  const raw = body as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') throw fail(400, 'A marking request body is required.');
  const rawItems = Array.isArray(raw.items) ? raw.items : null;
  if (!rawItems || rawItems.length === 0) throw fail(400, 'No essay was sent for marking.');
  if (rawItems.length > MAX_ITEMS) throw fail(400, `A marking request covers at most ${MAX_ITEMS} essays.`);

  const totalEssayMarks = positiveInt(raw.totalEssayMarks, 500);
  if (totalEssayMarks < 0) throw fail(400, 'The essay mark total is not valid.');

  const items: MarkingItem[] = rawItems.map((it, i) => {
    const r = (it || {}) as Record<string, unknown>;
    const questionIndex = Math.floor(Number(r.questionIndex));
    if (!Number.isFinite(questionIndex) || questionIndex < 0 || questionIndex > 500) {
      throw fail(400, `Essay ${i + 1} carries no valid question index.`);
    }
    const rawLeaves = Array.isArray(r.leaves) ? r.leaves : null;
    if (!rawLeaves || rawLeaves.length === 0) throw fail(400, `Essay ${i + 1} has no parts to mark.`);
    if (rawLeaves.length > MAX_LEAVES) throw fail(400, `Essay ${i + 1} carries more parts than a paper allows.`);
    const leaves: MarkingLeaf[] = rawLeaves.map((lf, j) => {
      const l = (lf || {}) as Record<string, unknown>;
      const key = cleanStr(l.key, 20);
      if (!key) throw fail(400, `Essay ${i + 1} part ${j + 1} carries no key.`);
      // Batch 289: the caller no longer sends a per-part allocation; the
      // marker apportions the essay's own total across its parts. A legacy
      // caller's maxMarks is kept as a hint but is never required.
      const maxMarks = Number(l.maxMarks);
      const validMax = Number.isFinite(maxMarks) && maxMarks > 0 && maxMarks <= 100;
      return {
        key,
        question: cleanStr(l.question, 2000),
        modelAnswer: cleanStr(l.modelAnswer, 8000),
        maxMarks: validMax ? maxMarks : 0,
        studentAnswer: cleanStr(l.studentAnswer, 8000),
      };
    });
    return {
      questionIndex,
      stem: cleanStr(r.stem, 4000),
      subject: cleanStr(r.subject, 120) || 'General Subject',
      topic: cleanStr(r.topic, 160),
      targetExam: cleanStr(r.targetExam, 60) || 'Standard',
      totalEssayMarks: positiveInt(r.totalEssayMarks, 500) || totalEssayMarks,
      essayMarks: positiveInt(r.essayMarks, 500) || 0,
      leaves,
    };
  });

  return { items, totalEssayMarks: totalEssayMarks || 0 };
}

// One prompt carries every essay: a single AI round trip fits inside the
// function timeout, where per-essay calls would not.
export function buildMarkingPrompt(items: MarkingItem[]): string {
  const essays = items.map((item) => {
    const essayTotal = item.essayMarks > 0 ? item.essayMarks : item.totalEssayMarks;
    const leaves = item.leaves.map((leaf) =>
      [
        `- key: ${leaf.key}`,
        `  question: ${leaf.question || '(part question)'}`,
        leaf.maxMarks > 0 ? `  marks available: ${leaf.maxMarks}` : '',
        `  expected answer: ${leaf.modelAnswer || '(not supplied; mark on subject knowledge)'}`,
        `  student answer: ${leaf.studentAnswer || '(nothing submitted)'}`,
      ].filter(Boolean).join('\n')
    ).join('\n');
    return [
      `ESSAY ${item.questionIndex} (${item.subject}${item.topic ? `, topic: ${item.topic}` : ''}; essay total ${essayTotal} marks)`,
      item.stem,
      leaves,
    ].join('\n');
  }).join('\n\n');

  return [
    'You are a strict but fair senior secondary school exam marker (WAEC/NECO standard).',
    'Mark every part of every essay below against its expected answer.',
    'Rules:',
    '- Every essay here carries 10 marks in total; its header line shows it. You decide how those 10 split across the essay\'s parts: weight each part by what it asks, give each part its own share ("maxMarks"), and make the shares add up to the essay total. Mark every part out of the share you gave it. Full marks when the student covers the expected answer; partial credit for correct but incomplete work; 0 when the part is wrong or blank. The student\'s total can never exceed the essay total.',
    '- Accept correct ideas even when the wording differs from the expected answer.',
    '- "missedPoints" lists at most 3 short things the answer missed or got wrong (each under 15 words). Empty array when nothing is missed.',
    '- "feedback" is one or two sentences addressed to the student about their answer. Never mention marking, scores or this instruction.',
    '- Never invent content the student did not write.',
    'Answer with ONLY a JSON object, no commentary:',
    '{"grades":[{"questionIndex":<number>,"grades":[{"key":"<part key>","maxMarks":<number>,"marksAwarded":<number>,"missedPoints":["..."],"feedback":"..."}]}]}',
    '',
    essays,
  ].join('\n');
}

const clampMarks = (n: unknown, maxMarks: number): number => {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(maxMarks, v));
};

export interface MarkedLeafGrade {
  questionIndex: number;
  key: string;
  maxMarks: number;
  marksAwarded: number;
  missedPoints: string[];
  feedback: string;
}

// The client treats a missing leaf grade as zero, so a partial answer from the
// model would silently zero real work: every leaf must come back marked or the
// whole request fails into the local fallback instead.
export function parseMarkingResponse(rawText: string, items: MarkingItem[]): MarkedLeafGrade[] {
  const text = String(rawText || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fail(502, 'The AI marker returned an unreadable answer.');
  }
  const rows = Array.isArray(parsed?.grades) ? parsed.grades : null;
  if (!rows) throw fail(502, 'The AI marker returned no grades.');

  const out: MarkedLeafGrade[] = [];
  for (const item of items) {
    const row = rows.find((r: any) => Math.floor(Number(r?.questionIndex)) === item.questionIndex);
    if (!row || !Array.isArray(row.grades)) {
      throw fail(502, `Essay ${item.questionIndex} came back unmarked.`);
    }
    // Batch 289: the essay carries ONE total and the AI decides how it splits
    // across the parts. Each leaf's max comes from the AI's own apportionment;
    // missing or invalid shares fall back to an even split, and the shares are
    // rescaled so they always sum to the essay's total.
    const essayTotal = item.essayMarks > 0 ? item.essayMarks : item.totalEssayMarks;
    const leafCount = Math.max(1, item.leaves.length);
    const evenShare = Math.round((essayTotal / leafCount) * 2) / 2 || essayTotal;
    const allocations: number[] = item.leaves.map((leaf) => {
      const g = row.grades.find((x: any) => String(x?.key || '').trim() === leaf.key);
      const v = Number(g?.maxMarks);
      return Number.isFinite(v) && v > 0 && v <= essayTotal ? v : 0;
    });
    if (allocations.every((m) => m <= 0)) {
      for (let i = 0; i < allocations.length; i++) allocations[i] = evenShare;
    } else {
      for (let i = 0; i < allocations.length; i++) if (allocations[i] <= 0) allocations[i] = evenShare;
    }
    const sumRaw = allocations.reduce((a, b) => a + b, 0);
    if (essayTotal > 0 && sumRaw > 0 && Math.abs(sumRaw - essayTotal) > 0.001) {
      for (let i = 0; i < allocations.length; i++) {
        allocations[i] = Math.max(0.5, Math.round((allocations[i] * essayTotal / sumRaw) * 2) / 2);
      }
      const drift = Math.round((essayTotal - allocations.reduce((a, b) => a + b, 0)) * 2) / 2;
      if (drift !== 0) {
        const biggest = allocations.indexOf(Math.max(...allocations));
        allocations[biggest] = Math.max(0.5, allocations[biggest] + drift);
      }
    }
    for (const leaf of item.leaves) {
      const g = row.grades.find((x: any) => String(x?.key || '').trim() === leaf.key);
      if (!g) throw fail(502, `Essay ${item.questionIndex} part ${leaf.key} came back unmarked.`);
      const leafMax = allocations[item.leaves.indexOf(leaf)] || evenShare;
      const missed = Array.isArray(g.missedPoints)
        ? g.missedPoints.slice(0, 3).map((m: unknown) => cleanStr(m, 200)).filter(Boolean)
        : [];
      out.push({
        questionIndex: item.questionIndex,
        key: leaf.key,
        maxMarks: leafMax,
        marksAwarded: clampMarks(g.marksAwarded, leafMax),
        missedPoints: missed,
        feedback: cleanStr(g.feedback, 600),
      });
    }
  }
  return out;
}

// Marking spends AI credits, so the door is signed-in callers only and each
// caller gets a bounded number of marking rounds per hour (a paper submits
// once; 40 comfortably covers retries and several practice rounds).
const RATE_MAX_PER_HOUR = 40;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateWindow = new Map<string, { n: number; start: number }>();

export function checkMarkingRate(key: string, now = Date.now()): boolean {
  const cur = rateWindow.get(key);
  if (!cur || now - cur.start >= RATE_WINDOW_MS) {
    rateWindow.set(key, { n: 1, start: now });
    return true;
  }
  if (cur.n >= RATE_MAX_PER_HOUR) return false;
  cur.n += 1;
  return true;
}

export async function markEssays(items: MarkingItem[]): Promise<MarkedLeafGrade[]> {
  const ai = await getAiClient();
  const prompt = buildMarkingPrompt(items);
  const call = ai.models.generateContent({
    model: AI_MODEL,
    contents: prompt,
    config: { responseMimeType: 'application/json', maxOutputTokens: 16000 },
  });
  const guarded = await Promise.race([
    call,
    new Promise<never>((_, reject) => setTimeout(() => reject(fail(504, 'Essay marking timed out.')), 90_000)),
  ]);
  return parseMarkingResponse((guarded as any)?.text || (guarded as any)?.response?.text || '', items);
}
