// Batch 235: pure helpers for the assessment question-bank picker. Kept free
// of Firebase imports so the chain tests can exercise the draw directly.
import type { QuizQuestion } from '../types';
export interface BankSourceQuestion {
  id: string;
  topic: string;
  text: string;
  options: { key: string; text: string }[];
  correct: string;
  explanation?: string;
  use?: string;
  examType?: string;
  // Batch 287: the bank holds essay questions too. Essay rows carry their
  // whole block in text and no options; the composer maps them through the
  // same block parser the paste flow uses.
  type?: 'mcq' | 'essay';
  // Batch 289: essay rows carry their model-answer block here (the published
  // bank row already holds it), so the composer can build the answers in.
  markingGuide?: string;
}

export interface BankQuizQuestion {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  type: 'MCQ';
}

const KEY_ORDER = ['A', 'B', 'C', 'D'];

// Map a bank document onto the composer's QuizQuestion shape (bank questions
// are objective; essays never come from the bank).
export function toQuizQuestions(picked: BankSourceQuestion[]): BankQuizQuestion[] {
  return picked.map((q) => {
    const keys = KEY_ORDER.filter((k) => q.options.some((o) => o.key === k && typeof o.text === 'string' && o.text.trim().length > 0));
    const options = keys.map((k) => String(q.options.find((o) => o.key === k)!.text));
    const correctAnswer = Math.max(0, keys.indexOf(String(q.correct || '').toUpperCase()));
    return { question: q.text || '', options, correctAnswer, explanation: q.explanation || '', type: 'MCQ' as const };
  });
}

// Distinct topics in the pool, sorted, with how many questions each holds.
export function bankTopicCounts(list: BankSourceQuestion[]): { topic: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const q of list) {
    const t = q.topic && q.topic.trim() ? q.topic.trim() : 'General';
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => a.topic.localeCompare(b.topic));
}

// Batch 904: the bank topic list follows the assessment mode. MCQ lists the
// topics holding objective questions, Essay lists the topics holding essays,
// Both lists everything, so a mode's dropdown never offers a topic that mode
// cannot draw from. Facility users never see per-topic numbers either: the
// counts stay a TOS-console privilege, untouched in the console's own library.
export function isEssayBankQuestion(q: BankSourceQuestion): boolean {
  return String(q.type || 'mcq').trim().toLowerCase() === 'essay';
}

export function bankQuestionsForMode(list: BankSourceQuestion[], mode: 'MCQ' | 'Essay' | 'Both'): BankSourceQuestion[] {
  if (mode === 'Essay') return list.filter(isEssayBankQuestion);
  if (mode === 'MCQ') return list.filter((q) => !isEssayBankQuestion(q));
  return list;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const normText = (t: string) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Auto-pick: balanced across topics. Shuffle the topic order, take one random
// question from each in round-robin until the count is met, topping up from
// whatever is left. Questions this centre's exams already use for the same
// subject only enter when the fresh pool runs dry, so re-used paper is rare.
export function autoPickFromBank(pool: BankSourceQuestion[], n: number, usedTexts: string[] = []): BankSourceQuestion[] {
  if (n <= 0 || pool.length === 0) return [];
  const wanted = Math.min(n, pool.length);
  const used = new Set(usedTexts.map(normText));
  const fresh = pool.filter((q) => !used.has(normText(q.text)));
  const leftovers = pool.filter((q) => used.has(normText(q.text)));
  const byTopic = new Map<string, BankSourceQuestion[]>();
  for (const q of fresh) {
    const t = q.topic && q.topic.trim() ? q.topic.trim() : 'General';
    if (!byTopic.has(t)) byTopic.set(t, []);
    byTopic.get(t)!.push(q);
  }
  const topics = shuffle(Array.from(byTopic.keys()));
  topics.forEach((t) => byTopic.set(t, shuffle(byTopic.get(t)!)));
  const picked: BankSourceQuestion[] = [];
  let rounds = 0;
  while (picked.length < wanted && byTopic.size > 0 && rounds < 600) {
    for (const t of topics) {
      const list = byTopic.get(t);
      if (!list || list.length === 0) continue;
      picked.push(list.shift()!);
      if (list.length === 0) byTopic.delete(t);
      if (picked.length >= wanted) break;
    }
    rounds += 1;
  }
  if (picked.length < wanted) picked.push(...shuffle(leftovers).slice(0, wanted - picked.length));
  return picked;
}

export function bankQuestionIsEssay(q: BankSourceQuestion): boolean {
  return String(q.type || 'mcq').trim().toLowerCase() === 'essay';
}

// Batch 287: the composer's bank draw can now mix objective questions and
// essays. Objective rows map exactly as before; essay rows rebuild through
// buildEssayQuestionFromBlock, the same parser the paste flow uses, and a
// block that cannot parse is skipped rather than breaking the whole draw.
export function toComposerQuestions(
  picked: BankSourceQuestion[],
  buildEssay: (blockText: string) => QuizQuestion
): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const q of picked) {
    if (!bankQuestionIsEssay(q)) {
      const mcq = toQuizQuestions([q]);
      if (mcq.length > 0) out.push(mcq[0]);
      continue;
    }
    try {
      // Batch 289: build from the marking guide when the row carries one, so
      // the composer's answer box shows the model answers; the student-facing
      // text stays the answer-free version. Stemless essays (no instruction
      // line before part a, per the batch-289 ruling) carry no question stem,
      // so the guard also accepts part-only questions.
      const essay = buildEssay(String(q.markingGuide || '').trim() || q.text);
      if (essay && (essay.question || (essay.parts && essay.parts.length > 0))) out.push(essay);
    } catch { /* a block that cannot parse is skipped */ }
  }
  return out;
}
