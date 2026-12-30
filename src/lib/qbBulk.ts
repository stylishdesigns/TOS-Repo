// Batch 164: the pure half of the fo-db-proxy bulk question insert. Fo
// authors the questions and ships them as drafts; the console review screen
// still owns the publish. Validation mirrors the console's own question
// validator (same caps, easy|hard difficulty, exactly four options, one
// correct key), the payload dedupes itself, and the per-subject plan skips
// subjects that already carry questions. Firestore access stays in the op;
// this file is pure so the test chain can load it directly.
//
// Batch 408: the bulk insert now serves the mock bank too. kind 'practice'
// keeps every rule as shipped; kind 'mock' drops the year and difficulty
// requirements (mock questions carry neither) and accepts essay items, which
// carry a marking guide and one total mark instead of options and a correct
// key. The plan skips mock subjects on their mock counts so seeding fills the
// gaps the practice bank's counters would hide.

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
export const BULK_KINDS = ['practice', 'mock'] as const;
export type BulkKind = (typeof BULK_KINDS)[number];
export const BULK_QTYPES = ['mcq', 'essay'] as const;
export type BulkQType = (typeof BULK_QTYPES)[number];
export const BULK_MARKS_MAX = 100;
export const BULK_STEM_GROUP_MAX = 80;

// Batch 340: the same table rules the console validator applies (batch 339):
// 2 to 6 headings, at most 14 rows, every row the heading's width, cells and
// the title within their caps. Absent or null stays absent.
export const validateBulkQbTable = (raw: unknown): BulkQbTable | null => {
  if (raw == null) return null;
  if (typeof raw !== 'object') throw new Error('Table must be an object with title, head and rows.');
  const t = raw as Record<string, unknown>;
  const title = String(t.title ?? '').trim().slice(0, 160);
  if (!title) throw new Error('A table needs a title.');
  const head = (Array.isArray(t.head) ? t.head : []).map((h) => String(h ?? '').trim().slice(0, 60));
  if (head.length < 2 || head.length > 6) throw new Error('A table needs 2 to 6 headings.');
  if (head.some((h) => !h)) throw new Error('Every table heading needs text.');
  const rows = (Array.isArray(t.rows) ? t.rows : []).map((r) =>
    (Array.isArray(r) ? r : []).map((c) => String(c ?? '').trim()),
  );
  if (rows.length === 0) throw new Error('A table needs at least one row.');
  if (rows.length > 14) throw new Error('A table carries at most 14 rows.');
  if (rows.some((r) => r.length !== head.length)) throw new Error('Every table row must match the heading width.');
  if (rows.some((r) => r.some((c) => c.length > 60))) throw new Error('A table cell is too long (max 60 characters).');
  return { title, head, rows };
};

export interface BulkQuestionItem {
  examType: string;
  subject: string;
  topic: string;
  text: string;
  klass: string;
  type: BulkQType;
  difficulty: BulkDifficulty | null;
  year: number | null;
  options: { key: BulkOptionKey; text: string }[];
  correct: BulkOptionKey | '';
  explanation: string;
  imageLink: string;
  markingGuide: string;
  marks: number | null;
  // Batch 340: an optional data table (a ledger extract, a cash book, a
  // T-account) and the shared stem id for combined stems ride the item.
  table: BulkQbTable | null;
  stemGroup: string;
}

export interface BulkQbTable {
  title: string;
  head: string[];
  rows: string[][];
}

export interface BulkItemError { index: number; message: string; }

export const validateBulkItems = (raw: unknown, kind: BulkKind = 'practice'): { valid: BulkQuestionItem[]; errors: BulkItemError[] } => {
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
      const typeRaw = String(body.type ?? 'mcq').trim().toLowerCase();
      if (!(BULK_QTYPES as readonly string[]).includes(typeRaw)) throw new Error('Question type is MCQ or essay only.');
      let difficulty: BulkDifficulty | null = null;
      let year: number | null = null;
      let options: { key: BulkOptionKey; text: string }[] = [];
      let correct: BulkOptionKey | '' = '';
      let markingGuide = '';
      let marks: number | null = null;
      if (typeRaw === 'essay') {
        if (kind === 'practice') {
          const difficultyRaw = String(body.difficulty ?? 'easy').trim().toLowerCase();
          if (!(BULK_DIFFICULTIES as readonly string[]).includes(difficultyRaw)) throw new Error('Difficulty is easy or hard only.');
          difficulty = difficultyRaw as BulkDifficulty;
        }
        markingGuide = String(body.markingGuide ?? '').trim();
        if (!markingGuide) throw new Error('Essay questions need a marking guide: what a complete answer covers.');
        if (markingGuide.length > BULK_TEXT_MAX) throw new Error(`Marking guide is too long (max ${BULK_TEXT_MAX} characters).`);
        const m = Number(body.marks);
        if (!Number.isInteger(m) || m < 1 || m > BULK_MARKS_MAX) throw new Error(`Marks must be a whole number between 1 and ${BULK_MARKS_MAX}.`);
        marks = m;
      } else {
        if (kind === 'practice') {
          const difficultyRaw = String(body.difficulty ?? 'easy').trim().toLowerCase();
          if (!(BULK_DIFFICULTIES as readonly string[]).includes(difficultyRaw)) throw new Error('Difficulty is easy or hard only.');
          difficulty = difficultyRaw as BulkDifficulty;
          const y = Number(body.year ?? BULK_DEFAULT_YEAR);
          if (!Number.isInteger(y) || y < BULK_EARLIEST_YEAR || y > 2099) {
            throw new Error(`Year must be a whole number between ${BULK_EARLIEST_YEAR} and 2099.`);
          }
          year = y;
        }
        const rawOptions: unknown[] = Array.isArray(body.options) ? body.options : [];
        if (rawOptions.length !== 4) throw new Error('Exactly four options (A to D) are required.');
        options = BULK_OPTION_KEYS.map((key, i) => {
          const t = String((rawOptions[i] as Record<string, unknown>)?.text ?? '').trim();
          if (!t) throw new Error(`Option ${key} must not be empty.`);
          if (t.length > BULK_OPTION_TEXT_MAX) throw new Error(`Option ${key} is too long (max ${BULK_OPTION_TEXT_MAX} characters).`);
          return { key, text: t };
        });
        const c = String(body.correct ?? '').trim().toUpperCase();
        if (!(BULK_OPTION_KEYS as readonly string[]).includes(c)) throw new Error('The correct answer must be one of A, B, C or D.');
        correct = c as BulkOptionKey;
      }
      const explanation = String(body.explanation ?? '').trim();
      if (explanation.length > BULK_TEXT_MAX) throw new Error(`Explanation is too long (max ${BULK_TEXT_MAX} characters).`);
      const klass = String(body.klass ?? '').trim();
      if (klass.length > 120) throw new Error('Class is too long (max 120 characters).');
      const imageLink = String(body.imageLink ?? '').trim();
      if (imageLink && !/^https:\/\//i.test(imageLink)) throw new Error('Image link must be an https:// URL.');
      if (imageLink.length > 2048) throw new Error('Image link is too long.');
      const table = validateBulkQbTable(body.table);
      const stemGroup = String(body.stemGroup ?? '').trim().slice(0, BULK_STEM_GROUP_MAX);
      valid.push({
        examType, subject, topic, text, klass, type: typeRaw as BulkQType,
        difficulty, year, options,
        correct, explanation, imageLink, markingGuide, marks, table, stemGroup,
      });
    } catch (err) {
      errors.push({ index, message: String((err as Error)?.message || 'Invalid question.') });
    }
  });
  return { valid, errors };
};

export const bulkItemKey = (item: { examType: string; subject: string; topic: string; text: string; type?: string }): string =>
  `${item.type || 'mcq'}||${item.examType}||${item.subject}||${item.topic}||${item.text}`.toLowerCase();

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

export type BulkSkipMode = 'practice' | 'any' | 'none';

export interface BulkPairPlan {
  key: string;
  examType: string;
  subject: string;
  existingPractice: number;
  existingAny: number;
  existingMock: number;
  wouldInsert: number;
  skipped: boolean;
  skipReason: string;
}

export const planBulkPairs = (
  items: BulkQuestionItem[],
  existing: Record<string, { practice: number; any: number; mock?: number }>,
  skipMode: BulkSkipMode = 'practice',
  kind: BulkKind = 'practice',
): { pairs: BulkPairPlan[]; wouldInsert: number; skippedPairs: number } => {
  const order: string[] = [];
  const grouped = new Map<string, BulkPairPlan>();
  for (const item of items) {
    const key = bulkPairKey(item.examType, item.subject);
    if (!grouped.has(key)) {
      const counts = existing[key] || { practice: 0, any: 0 };
      const mock = Number((counts as { mock?: number }).mock) || 0;
      // Batch 408: the mock shelf skips on its own mock counts, so subjects
      // holding only practice questions stay open for mock seeding.
      // batch 409: skipMode "none" opts into appending into subjects that
      // already hold questions; the other modes keep the seeded-subject guard.
      const blocked = kind === 'mock' ? mock > 0 : skipMode === 'none' ? false : skipMode === 'any' ? counts.any > 0 : counts.practice > 0;
      grouped.set(key, {
        key,
        examType: item.examType,
        subject: item.subject,
        existingPractice: counts.practice,
        existingAny: counts.any,
        existingMock: mock,
        wouldInsert: 0,
        skipped: blocked,
        skipReason: blocked
          ? kind === 'mock'
            ? `already has ${mock} mock question(s)`
            : counts.practice > 0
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

// Batch 1075: the counter shelf as a cheap substitute for the insert's
// per-exam whole-bank scan. Each bulk insert used to page up to 20 x 500
// documents per exam just to count the rows each (exam, subject) pair
// already holds; the shelf (qbCounts) already carries exactly those counts,
// active rows only, per kind. Reading two subject documents per payload
// subject replaces the scan. Firestore access stays in the op; this half is
// pure so the test chain can load it directly.
export interface BulkCounterSubjectDoc {
  kind: 'practice' | 'mock';
  subjectKey: string;
  byExamType: Record<string, { total?: unknown } | undefined>;
}

// The shelf answers the insert only when both kind summaries say they were
// recounted. A shelf that was never built (or half of one) sends the insert
// back to the bank scan instead of deciding on zeros.
export const bulkShelfReady = (
  practiceSummary: { setup?: { recounted?: unknown } } | null | undefined,
  mockSummary: { setup?: { recounted?: unknown } } | null | undefined,
): boolean =>
  Boolean(practiceSummary?.setup?.recounted) && Boolean(mockSummary?.setup?.recounted);

// Builds the insert's existing map straight from shelf documents. A subject
// with no shelf document of a kind holds zero rows of that kind, which is
// what the bank scan would have counted too. Rows are keyed by the payload's
// own subject string (trimmed, lowercased), the same key planBulkPairs
// looks up, so the two paths stay interchangeable.
export const existingFromCounterShelf = (
  wantedExams: string[],
  subjects: Array<{ subject: string; subjectKey: string }>,
  shelfDocs: BulkCounterSubjectDoc[],
): { existing: Record<string, { practice: number; any: number; mock: number }>; covered: Set<string> } => {
  const perSubject = new Map<string, { practice: Map<string, number>; mock: Map<string, number> }>();
  for (const doc of shelfDocs) {
    const slot = perSubject.get(doc.subjectKey) || { practice: new Map<string, number>(), mock: new Map<string, number>() };
    const target = doc.kind === 'mock' ? slot.mock : slot.practice;
    for (const [exam, value] of Object.entries(doc.byExamType || {})) {
      const n = Number((value as { total?: unknown } | undefined)?.total) || 0;
      if (n > 0) target.set(exam, (target.get(exam) || 0) + n);
    }
    perSubject.set(doc.subjectKey, slot);
  }
  const existing: Record<string, { practice: number; any: number; mock: number }> = {};
  const covered = new Set<string>();
  for (const { subject, subjectKey } of subjects) {
    const slot = perSubject.get(subjectKey);
    for (const exam of wantedExams) {
      const practice = slot?.practice.get(exam) || 0;
      const mock = slot?.mock.get(exam) || 0;
      const key = bulkPairKey(exam, subject);
      existing[key] = { practice, any: practice + mock, mock };
      covered.add(key);
    }
  }
  return { existing, covered };
};
