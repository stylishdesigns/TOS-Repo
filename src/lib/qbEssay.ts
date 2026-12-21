// Batch 281: pure helpers for the essay-seed doors. The staff essay-seed
// route and the fo-db-proxy qb-essay-seed door share one write path
// (seedEssaysForTopic in questionBankRoutes.ts); this module carries the
// pieces the test chain can exercise without Firestore or AI.

export const ESSAY_SEED_EXAM = 'waec_neco';

export interface EssayTopicDocLike {
  kind?: unknown;
  examType?: unknown;
  status?: unknown;
  type?: unknown;
  subject?: unknown;
  topic?: unknown;
}

export interface EssayTopicPair {
  subject: string;
  topic: string;
  essays: number;
  mcqs: number;
}

/**
 * Group practice-bank documents into subject/topic pairs with essay and MCQ
 * counts: kind practice only, the shared WAEC/NECO exam key only, removed
 * docs dropped, display casing kept from the first document seen, results
 * sorted by subject then topic.
 */
export const planEssayTopics = (docs: EssayTopicDocLike[]): EssayTopicPair[] => {
  const pairs = new Map<string, EssayTopicPair>();
  for (const d of docs) {
    if (String(d.examType ?? '').trim().toLowerCase() !== ESSAY_SEED_EXAM) continue;
    if (String(d.kind || 'practice') !== 'practice') continue;
    if (String(d.status || '') === 'removed') continue;
    const subject = String(d.subject ?? '').trim();
    const topic = String(d.topic ?? '').trim();
    if (!subject || !topic) continue;
    const key = `${subject.toLowerCase()}||${topic.toLowerCase()}`;
    const isEssay = String(d.type || 'mcq') === 'essay';
    const entry = pairs.get(key);
    if (entry) {
      if (isEssay) entry.essays += 1; else entry.mcqs += 1;
    } else {
      pairs.set(key, { subject, topic, essays: isEssay ? 1 : 0, mcqs: isEssay ? 0 : 1 });
    }
  }
  return Array.from(pairs.values()).sort(
    (a, b) => a.subject.localeCompare(b.subject) || a.topic.localeCompare(b.topic),
  );
};
