// Batch 164: the pure half of the fo-db-proxy bulk question insert. Fo
// authors the questions and ships them as drafts; the console review screen
// still owns the publish. Validation mirrors the console's own question
// validator (same caps, easy|hard difficulty, exactly four options, one
// correct key), the payload dedupes itself, and the per-subject plan skips
// subjects that already carry questions. Firestore access stays in the op;
// this file is pure so the test chain can load it directly.

export const BULK_MAX_ITEMS = 3000;
export const BULK_TEXT_MAX = 4000;
export const BULK_OPTION_TEXT_MAX = 800;
export const BULK_TOPIC_MAX = 160;
export const BULK_SUBJECT_MAX = 120;
export const BULK_EARLIEST_YEAR = 1978;
export const BULK_DEFAULT_YEAR = 2026;
export const BULK_DIFFICULTIES = ['easy', 'hard'] as const;
export const BULK_OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;
export type BulkOptionKey = (typeof BULK_OPTION_KEYS)[number];
export type BulkDifficulty = (typeof BULK_DIFFICULTIES)[number];

export interface BulkQuestionItem {
  examType: string;
  subject: string;
  topic: string;
  text: string;
  klass: string;
  difficulty: BulkDifficulty;
  year: number;
  options: { key: BulkOptionKey; text: string }[];
  correct: BulkOptionKey;
  explanation: string;
  imageLink: string;
}

export interface BulkItemError { index: number; message: string; }

export const validateBulkItems = (raw: unknown): { valid: BulkQuestionItem[]; errors: BulkItemError[] } => {
  const items = Array.isArray(raw) ? raw : [];
  const valid: BulkQuestionItem[] = [];
  const errors: BulkItemError[] = [];
  items.forEach((item, index) => {
    try {
      const body = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const examType = String(body.examType ?? '').trim().toLowerCase().slice(0, 40);
      if (!/^[a-z0-9_]{1,40}$/.test(examType)) throw new Error('examType key is required.');
      const subject = String(body.subject ?? '').trim();
      if (!subject) throw new Error('Subject is required.');
      if (subject.length > BULK_SUBJECT_MAX) throw new Error(`Subject is too long (max ${BULK_SUBJECT_MAX} characters).`);
      const topic = String(body.topic ?? '').trim();
      if (!topic) throw new Error('Topic is required.');
      if (topic.length > BULK_TOPIC_MAX) throw new Error(`Topic is too long (max ${BULK_TOPIC_MAX} characters).`);
      const text = String(body.text ?? '').trim();
      if (!text) throw new Error('Question text is required.');
      if (text.length > BULK_TEXT_MAX) throw new Error(`Question text is too long (max ${BULK_TEXT_MAX} characters).`);
      const difficultyRaw = String(body.difficulty ?? 'easy').trim().toLowerCase();
      if (!(BULK_DIFFICULTIES as readonly string[]).includes(difficultyRaw)) throw new Error('Difficulty is easy or hard only.');
      const year = Number(body.year ?? BULK_DEFAULT_YEAR);
      if (!Number.isInteger(year) || year < BULK_EARLIEST_YEAR || year > 2099) {
        throw new Error(`Year must be a whole number between ${BULK_EARLIEST_YEAR} and 2099.`);
      }
      const rawOptions: unknown[] = Array.isArray(body.options) ? body.options : [];
      if (rawOptions.length !== 4) throw new Error('Exactly four options (A to D) are required.');
      const options = BULK_OPTION_KEYS.map((key, i) => {
        const t = String((rawOptions[i] as Record<string, unknown>)?.text ?? '').trim();
        if (!t) throw new Error(`Option ${key} must not be empty.`);
        if (t.length > BULK_OPTION_TEXT_MAX) throw new Error(`Option ${key} is too long (max ${BULK_OPTION_TEXT_MAX} characters).`);
        return { key, text: t };
      });
      const correct = String(body.correct ?? '').trim().toUpperCase();
      if (!(BULK_OPTION_KEYS as readonly string[]).includes(correct)) throw new Error('The correct answer must be one of A, B, C or D.');
      const explanation = String(body.explanation ?? '').trim();
      if (explanation.length > BULK_TEXT_MAX) throw new Error(`Explanation is too long (max ${BULK_TEXT_MAX} characters).`);
      const klass = String(body.klass ?? '').trim();
      if (klass.length > 120) throw new Error('Class is too long (max 120 characters).');
      const imageLink = String(body.imageLink ?? '').trim();
      if (imageLink && !/^https:\/\//i.test(imageLink)) throw new Error('Image link must be an https:// URL.');
      if (imageLink.length > 2048) throw new Error('Image link is too long.');
      valid.push({
        examType, subject, topic, text, klass,
        difficulty: difficultyRaw as BulkDifficulty, year, options,
        correct: correct as BulkOptionKey, explanation, imageLink,
      });
    } catch (err) {
      errors.push({ index, message: String((err as Error)?.message || 'Invalid question.') });
    }
  });
  return { valid, errors };
};

export const bulkItemKey = (item: { examType: string; subject: string; topic: string; text: string }): string =>
  `${item.examType}||${item.subject}||${item.topic}||${item.text}`.toLowerCase();

export const dedupeBulkItems = (items: BulkQuestionItem[]): { unique: BulkQuestionItem[]; duplicates: number } => {
  const seen = new Set<string>();
  const unique: BulkQuestionItem[] = [];
  for (const item of items) {
    const key = bulkItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return { unique, duplicates: items.length - unique.length };
};

export const bulkPairKey = (examType: string, subject: string): string =>
  `${examType}||${subject.trim().toLowerCase()}`;

export type BulkSkipMode = 'practice' | 'any';

export interface BulkPairPlan {
  key: string;
  examType: string;
  subject: string;
  existingPractice: number;
  existingAny: number;
  wouldInsert: number;
  skipped: boolean;
  skipReason: string;
}

export const planBulkPairs = (
  items: BulkQuestionItem[],
  existing: Record<string, { practice: number; any: number }>,
  skipMode: BulkSkipMode = 'practice',
): { pairs: BulkPairPlan[]; wouldInsert: number; skippedPairs: number } => {
  const order: string[] = [];
  const grouped = new Map<string, BulkPairPlan>();
  for (const item of items) {
    const key = bulkPairKey(item.examType, item.subject);
    if (!grouped.has(key)) {
      const counts = existing[key] || { practice: 0, any: 0 };
      const blocked = skipMode === 'any' ? counts.any > 0 : counts.practice > 0;
      grouped.set(key, {
        key,
        examType: item.examType,
        subject: item.subject,
        existingPractice: counts.practice,
        existingAny: counts.any,
        wouldInsert: 0,
        skipped: blocked,
        skipReason: blocked
          ? counts.practice > 0
            ? `already has ${counts.practice} practice question(s)`
            : `already has ${counts.any} question(s)`
          : '',
      });
      order.push(key);
    }
    const plan = grouped.get(key)!;
    if (!plan.skipped) plan.wouldInsert += 1;
  }
  const pairs = order.map((k) => grouped.get(k)!);
  return {
    pairs,
    wouldInsert: pairs.reduce((n, p) => n + p.wouldInsert, 0),
    skippedPairs: pairs.filter((p) => p.skipped).length,
  };
};
