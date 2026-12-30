import express from 'express';
import { adminDb } from './firebaseAdmin';
import { readCacheDrop } from './readCache';
import { postAutoTos } from './chatAutoPosts';
import type { Query, QueryDocumentSnapshot, DocumentSnapshot, DocumentData, WriteBatch } from 'firebase-admin/firestore';
import { Caller, httpError } from './tenantService';
import { enrichFields, counterOpsForBatch, counterOpsForBatchMany, appendPublishCounterOps, mapKey, registerQuestionBankLibraryRoutes } from './questionBankLibrary';
import { AI_MODEL, getAiClient, splitEssayBlocks, validateEssayBlock } from './aiClient';
import { assignMcqTags, mcqTextKey, parseMcqBlock, splitMcqBlocks, validateMcq, type ParsedMcq } from '../lib/qbMcq';
import { randomUUID } from 'crypto';
import { MOCKS, MOCK_PAPERS } from './mockRoutes';

/**
 * Platform Question Bank (Prompt G follow-on, publish pipeline).
 *
 * TOS staff author questions here; nothing leaves the platform until a
 * publish runs. Publish builds ONE versioned JSON file, uploads it to
 * Cloudinary through the unsigned `tos_publish` preset (folder `tos`,
 * resource_type raw) and never overwrites an existing versioned filename:
 * each publish lands on questionbank_v<N>.json with N = previous version + 1,
 * verified by fetching the file back before any Firestore record is written.
 *
 * Student practice later reads that file straight off the CDN, so practicing
 * stays free of Firestore reads; a version check against the published file
 * URL is all that tells a browser its cache is stale.
 *
 * Every route requires the `tos` claim (the /api/tos guard ran already);
 * validation lives here, never only in the UI. All writes happen because a
 * staff member clicked a confirm button in the console after seeing a
 * preview; nothing here writes on a GET.
 */

const QB_QUESTIONS = 'qbQuestions';
const QB_PUBLISHES = 'qbPublishes';
const QB_META = 'qbMeta'; // doc id 'current'
const QB_IMPORTS = 'qbImports'; // one record per bulk import, powers the Imports tab and Undo

// Same windowed-read ceiling the directory views use: a scan stops here
// rather than growing without bound.
const QB_SCAN_CAP = 2000;
// The publish review shows at most this many change rows; the counts stay
// exact, only the rendered list is capped.
const CHANGES_LIST_CAP = 300;

const DIFFICULTIES = ['easy', 'hard'] as const; // Prompt L2: easy and hard only
type Difficulty = (typeof DIFFICULTIES)[number];
const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;
type OptionKey = (typeof OPTION_KEYS)[number];
// The bank is split into two independent streams, each with its own version
// history and its own published file: practice (global, browser-cached until
// the next publish) and mock (daily CBT mock; built after practice ships).
const KINDS = ['practice', 'mock'] as const;
type Kind = (typeof KINDS)[number];
// Batch 235: where a question may serve. Absent on older docs reads as both.
const USE_KINDS = ['practice', 'assessment', 'both'] as const;
type UseKind = (typeof USE_KINDS)[number];
// Batch 275: the question type. Legacy docs carry no field and read as MCQ.
const QUESTION_TYPES = ['mcq', 'essay'] as const;
type QuestionType = (typeof QUESTION_TYPES)[number];
// Two exam pipelines. Both carry objective (MCQ) questions; essay authoring
// rides with the mock piece.
const EXAM_TYPES = ['jamb', 'waec_neco'] as const;
type ExamType = (typeof EXAM_TYPES)[number];

// Batch 60: every question belongs to one registered exam, keyed on the
// normalised exam name. The legacy jamb and waec_neco pipeline keys keep
// working when the registry has no match yet, so nothing old breaks.
interface RegistryExam { key: string; questionType: string; }
async function registryExam(raw: unknown): Promise<RegistryExam> {
  const pick = mapKey(raw);
  if (!pick) throw httpError(400, 'Exam pipeline is required.');
  const snap = await adminDb.collection('examTypes').get();
  const hit = snap.docs.find((d) => mapKey((d.data() as any)?.name || d.id) === pick);
  if (hit) {
    const qt = String((hit.data() as any)?.questionType || 'mcq').trim().toLowerCase();
    return { key: mapKey((hit.data() as any)?.name || hit.id), questionType: ['mcq', 'theory', 'both'].includes(qt) ? qt : 'mcq' };
  }
  if ((EXAM_TYPES as readonly string[]).includes(pick)) return { key: pick, questionType: 'both' };
  throw httpError(400, 'That exam is not registered. Register it under Exams first.');
}
const EARLIEST_YEAR = 1978;
const IMPORT_MAX = 400;

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

function requireTos(req: express.Request): Caller {
  const caller = getCaller(req);
  if (!caller.tos) throw httpError(403, 'TOS staff only.');
  return caller;
}

function audit(entry: Record<string, any>): Promise<unknown> {
  return adminDb
    .collection('auditLogs')
    .add({ ...entry, at: entry.at || new Date().toISOString() })
    .catch((err) => console.error('[questionBank] audit write failed:', err?.message || err));
}

// ---------------------------------------------------------------------------
// Validation. Fields outside this whitelist are dropped, never stored.
// ---------------------------------------------------------------------------
const TEXT_MAX = 4000;
const OPTION_TEXT_MAX = 800;

// Batch 339: a question may carry one small table as data, the shape the
// approved Principles of Accounts model drew: ledger extracts, T-accounts,
// schedules and statements all render from one matrix. The bank stores only
// what is safe and well-formed; rendering is the reader's job. A combined
// stem's questions share a stemGroup id so a session can keep them together.
interface QbTableData { title: string; head: string[]; rows: string[][] }

function normalizeQbTable(raw: any): QbTableData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw httpError(400, 'A table must be an object with title, head and rows.');
  const title = String(raw.title ?? '').trim();
  if (title.length > 160) throw httpError(400, 'Table title is too long (max 160 characters).');
  const head: string[] = Array.isArray(raw.head) ? raw.head.map((c: any) => String(c ?? '').trim()) : [];
  if (head.length < 2 || head.length > 6) throw httpError(400, 'A table needs 2 to 6 headings.');
  if (head.some((c: string) => c.length > 40)) throw httpError(400, 'A table heading is too long (max 40 characters).');
  if (!Array.isArray(raw.rows) || raw.rows.length < 1 || raw.rows.length > 14) throw httpError(400, 'A table needs 1 to 14 rows.');
  const rows: string[][] = raw.rows.map((r: any) => {
    if (!Array.isArray(r) || r.length !== head.length) throw httpError(400, 'Every table row must match the heading width.');
    const out = r.map((c: any) => String(c ?? '').trim());
    if (out.some((c: string) => c.length > 60)) throw httpError(400, 'A table cell is too long (max 60 characters).');
    return out;
  });
  return { title, head, rows };
}

interface ValidatedQuestion {
  kind: Kind;
  examType: ExamType;
  year: number | null;
  topic: string;
  subject: string;
  klass: string;
  difficulty: Difficulty | null;
  text: string;
  options: { key: OptionKey; text: string }[];
  correct: OptionKey;
  explanation: string;
  imageLink: string;
  use: UseKind;
  // Batch 275: essay questions carry a marking guide and their own marks and
  // skip the options/correct pair entirely.
  type: QuestionType;
  markingGuide: string;
  marks: number | null;
  // Batch 339: the optional data table and the combined-stem group id.
  table: QbTableData | null;
  stemGroup: string;
}

function parseYear(raw: any, required: boolean): number | null {
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw httpError(400, 'Year is required.');
    return null;
  }
  const y = Number(raw);
  if (!Number.isInteger(y) || y < EARLIEST_YEAR || y > 2099) {
    throw httpError(400, `Year must be a whole number between ${EARLIEST_YEAR} and 2099.`);
  }
  return y;
}

async function validateQuestion(body: any): Promise<ValidatedQuestion> {
  if (!body || typeof body !== 'object') throw httpError(400, 'Invalid request body.');

  const kindRaw = String(body.kind ?? 'practice').trim().toLowerCase();
  if (!(KINDS as readonly string[]).includes(kindRaw)) throw httpError(400, 'Kind must be practice or mock.');
  const kind = kindRaw as Kind;
  const reg = await registryExam(body.examType ?? 'jamb');
  if (reg.questionType === 'theory') {
    throw httpError(400, `${reg.key.toUpperCase()} is set to essay questions only. Switch it to MCQ or Both in Question types before saving objective questions.`);
  }
  const examType = reg.key as ExamType;

  // Batch 275: the question type. Absent reads as MCQ so older clients and
  // older imports keep saving objective questions untouched.
  const qtypeRaw = String(body.type ?? 'mcq').trim().toLowerCase();
  if (!(QUESTION_TYPES as readonly string[]).includes(qtypeRaw)) {
    throw httpError(400, 'Question type must be MCQ or essay.');
  }
  const qtype = qtypeRaw as QuestionType;
  if (qtype === 'essay') {
    // Batch 408: essays now serve the mock bank too, so a mock shelf can hold
    // the essay questions its papers will draw once the essay pipeline ships.
    if (reg.questionType === 'mcq') {
      throw httpError(400, `${reg.key.toUpperCase()} is set to objective questions only. Switch it to Both in Question types before saving essay questions.`);
    }
  }

  const subject = String(body.subject ?? '').trim();
  const klass = String(body.klass ?? '').trim();
  const topic = String(body.topic ?? '').trim();
  const difficulty = String(body.difficulty ?? '').trim().toLowerCase();
  const text = String(body.text ?? '').trim();
  const explanation = String(body.explanation ?? '').trim();
  const imageLink = String(body.imageLink ?? '').trim();

  if (!subject) throw httpError(400, 'Subject is required.');
  if (subject.length > 120) throw httpError(400, 'Subject is too long (max 120 characters).');
  if (klass.length > 120) throw httpError(400, 'Class is too long (max 120 characters).');
  if (!topic) throw httpError(400, 'Topic is required.');
  if (topic.length > 160) throw httpError(400, 'Topic is too long (max 160 characters).');
  // Mock questions carry no year and no difficulty (MB1 rule): both are
  // ignored for kind=mock, whatever the client sends.
  if (kind !== 'mock' && !(DIFFICULTIES as readonly string[]).includes(difficulty)) {
    throw httpError(400, 'Difficulty is easy or hard only.');
  }
  if (!text) throw httpError(400, 'Question text is required.');
  if (text.length > TEXT_MAX) throw httpError(400, `Question text is too long (max ${TEXT_MAX} characters).`);
  if (explanation.length > TEXT_MAX) throw httpError(400, `Explanation is too long (max ${TEXT_MAX} characters).`);
  if (imageLink) {
    if (!/^https:\/\//i.test(imageLink)) {
      throw httpError(400, 'Image link must be an https:// URL.');
    }
    if (imageLink.length > 2048) throw httpError(400, 'Image link is too long.');
  }
  const year = kind === 'mock' || qtype === 'essay' ? null : parseYear(body.year, true);

  // Batch 275: essays carry a marking guide instead of options.
  const markingGuide = qtype === 'essay' ? String(body.markingGuide ?? '').trim() : '';
  if (qtype === 'essay') {
    if (!markingGuide) throw httpError(400, 'Marking guide is required.');
    if (markingGuide.length > TEXT_MAX) throw httpError(400, `Marking guide is too long (max ${TEXT_MAX} characters).`);
  }
  const marks = qtype === 'essay' ? (() => {
    const m = Number(body.marks);
    if (!Number.isInteger(m) || m < 1 || m > 100) throw httpError(400, 'Marks must be a whole number between 1 and 100.');
    return m;
  })() : null;
  const rawOptions: any[] = qtype === 'essay' ? [] : (Array.isArray(body.options) ? body.options : []);
  if (qtype !== 'essay' && rawOptions.length !== 4) throw httpError(400, 'Exactly four options (A to D) are required.');
  const options = qtype === 'essay' ? [] : OPTION_KEYS.map((key, i) => {
    const t = String(rawOptions[i]?.text ?? '').trim();
    if (!t) throw httpError(400, `Option ${key} must not be empty.`);
    if (t.length > OPTION_TEXT_MAX) throw httpError(400, `Option ${key} is too long (max ${OPTION_TEXT_MAX} characters).`);
    return { key, text: t };
  });

  // Batch 339: the optional table and stem-group id. Absent on every legacy
  // question; the parser rejects a malformed table loudly.
  const table = body.table != null ? normalizeQbTable(body.table) : null;
  const stemGroup = String(body.stemGroup ?? '').trim();
  if (stemGroup.length > 80) throw httpError(400, 'Stem group is too long (max 80 characters).');

  // Batch 235: where this question may serve. Default both.
  const useRaw = String(body.use ?? 'both').trim().toLowerCase();
  if (!(USE_KINDS as readonly string[]).includes(useRaw)) {
    throw httpError(400, 'Use must be practice, assessment or both.');
  }
  const use = useRaw as UseKind;

  const correct = qtype === 'essay' ? '' : String(body.correct ?? '').trim().toUpperCase();
  if (qtype !== 'essay' && !(OPTION_KEYS as readonly string[]).includes(correct)) {
    throw httpError(400, 'The correct answer must be one of A, B, C or D.');
  }

  return { kind, examType, year, topic, subject, klass, difficulty: (kind === 'mock' ? null : difficulty) as Difficulty | null, text, options, correct: correct as OptionKey, explanation, imageLink, use, type: qtype, markingGuide, marks, table, stemGroup };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------
async function readAllMeta(): Promise<Record<Kind, { currentVersion: number; currentFileUrl: string; currentPublishedAt: string | null }>> {
  const [practice, mock] = await Promise.all([
    adminDb.collection(QB_META).doc('practice').get(),
    adminDb.collection(QB_META).doc('mock').get(),
  ]);
  const shape = (doc: FirebaseFirestoreLikeDocument) => {
    const d = (doc.exists ? doc.data() : {}) as any;
    return {
      currentVersion: Number(d?.currentVersion) || 0,
      currentFileUrl: String(d?.currentFileUrl || ''),
      currentPublishedAt: d?.currentPublishedAt ? String(d.currentPublishedAt) : null,
    };
  };
  return { practice: shape(practice), mock: shape(mock) };
}
// Local type so the helper above reads naturally without pulling the SDK type.
type FirebaseFirestoreLikeDocument = { exists: boolean; data(): any };

function publicQuestion(d: DocumentData, id: string) {
  return {
    id,
    kind: String(d.kind || 'practice'),
    examType: String(d.examType || 'jamb'),
    year: d.year ?? null,
    topic: String(d.topic || ''),
    subject: String(d.subject || ''),
    klass: String(d.klass || ''),
    difficulty: String(d.difficulty || ''),
    use: String(d.use || 'both'),
    type: String(d.type || 'mcq'),
    markingGuide: String(d.markingGuide || ''),
    marks: d.marks ?? null,
    text: String(d.text || ''),
    options: Array.isArray(d.options) ? d.options : [],
    correct: String(d.correct || ''),
    explanation: String(d.explanation || ''),
    imageLink: String(d.imageLink || ''),
    status: String(d.status || 'draft'),
    updatedAt: d.updatedAt || d.createdAt || '',
    publishedVersion: d.publishedVersion ?? null,
    // Batch 339: the optional table and stem-group id ride to every reader.
    table: d.table ?? null,
    stemGroup: String(d.stemGroup || ''),
  };
}

// Deltas against the currently published version. Exported for the publish
// preview route and the publish route to share one definition of "changed".
function computeChanges(
  snaps: QueryDocumentSnapshot[],
  currentPublishedAt: string | null,
  currentVersion: number,
  kind: Kind,
): { added: QueryDocumentSnapshot[]; edited: QueryDocumentSnapshot[]; removed: QueryDocumentSnapshot[] } {
  const added: QueryDocumentSnapshot[] = [];
  const edited: QueryDocumentSnapshot[] = [];
  const removed: QueryDocumentSnapshot[] = [];
  snaps.forEach((s) => {
    const d = s.data() as any;
    // Questions belong to one stream only; each publishes separately.
    if (String(d.kind || 'practice') !== kind) return;
    const status = String(d.status || 'draft');
    const after = !currentPublishedAt || String(d.updatedAt || '') > currentPublishedAt;
    if (status === 'draft') {
      if (after || !currentPublishedAt) added.push(s);
    } else if (status === 'published') {
      if (after) edited.push(s);
    } else if (status === 'removed') {
      // A removed question only counts against the live version it once
      // appeared in.
      const wasInLive = currentVersion === 0 ? false : (Number(d.publishedVersion) || 0) > 0 && (Number(d.publishedVersion) || 0) <= currentVersion;
      if (wasInLive && after) removed.push(s);
    }
  });
  return { added, edited, removed };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
export async function seedEssaysForTopic(opts: {
  examType?: string;
  subject: string;
  topic: string;
  askCount: number;
  skipExisting: boolean;
  actor: { uid: string; email: string };
  suppliedBlocks?: string[];
}): Promise<{ ok: boolean; created: number; existing: number; skipped?: boolean; warnings?: string[] }> {
  const examType = String(opts.examType ?? 'waec_neco').trim().toLowerCase();
  if (examType !== 'waec_neco') {
    throw httpError(400, 'Essay seeding runs on the shared WAEC/NECO pool only.');
  }
  const subject = String(opts.subject ?? '').trim();
  const topic = String(opts.topic ?? '').trim();
  if (!subject || subject.length > 120) throw httpError(400, 'Subject is required.');
  if (!topic || topic.length > 160) throw httpError(400, 'Topic is required.');
  const askCount = Math.min(10, Math.max(1, Math.floor(Number(opts.askCount) || 10)));
  const skipExisting = Boolean(opts.skipExisting);

      // One query on the composite the topic-questions read already uses
      // (kind + subjectKey + topicKey), so no new Firestore index is needed;
      // the pool exam filter runs in code.
      const snap = await adminDb.collection(QB_QUESTIONS)
        .where('kind', '==', 'practice')
        .where('subjectKey', '==', mapKey(subject))
        .where('topicKey', '==', mapKey(topic))
        .orderBy('__name__')
        .limit(300)
        .get();
      let existingEssays = 0;
      const existingTexts = new Set<string>();
      const scopeStems: string[] = [];
      snap.forEach((d) => {
        const v = (d.data() || {}) as any;
        if (String(v.examType ?? '').toLowerCase() !== 'waec_neco') return;
        if (String(v.type || 'mcq') === 'essay') {
          existingEssays += 1;
          existingTexts.add(String(v.text || '').trim().toLowerCase().replace(/\s+/g, ' '));
        } else if (scopeStems.length < 6 && String(v.text || '').trim()) {
          scopeStems.push(String(v.text).trim());
        }
      });
      // Top-up semantics: with skipExisting the route tops the topic up to
      // the ask count instead of skipping topics that already have some.
      const genCount = skipExisting ? askCount - existingEssays : askCount;
      if (genCount <= 0) {
        return { ok: true, skipped: true, existing: existingEssays, created: 0 };
      }

      const stripAnswers = (block: string): string =>
        block.split('\n').filter((l) => !/^\s*answer\s*:/i.test(l)).join('\n').trim();
      const stripLeadingNumber = (t: string): string => t.replace(/^\s*\d+\s*[.:)]\s*/, '');
      const textKey = (t: string): string => t.trim().toLowerCase().replace(/\s+/g, ' ');

      // Batch 285: Fo-authored mode. When the caller supplies finished essay
      // blocks, the app AI never runs on this path; the blocks ride the same
      // validation, dedupe and insert flow below.
      const supplied = Array.isArray(opts.suppliedBlocks) ? opts.suppliedBlocks : null;
      const ai = supplied ? null : await getAiClient();
      const scopeLine = scopeStems.length
        ? `These existing questions on this topic show its scope; keep every essay inside it:\n${scopeStems.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
        : '';
      const prompt = `You are a professional CBT essay question generator. Generate ${genCount} structured essay questions for ${subject} on the topic "${topic}" for the WAEC/NECO senior secondary curriculum. ${scopeLine}\n\nFormat every question EXACTLY like this, because the output is imported directly into a CBT engine:\n\na. Define inflation.\nAnswer: Inflation is a persistent increase in the general price level of goods and services over a period of time.\nb. State:\ni. Two major causes of inflation.\nAnswer: Excessive money supply and increased production costs.\nii. One effect of inflation on consumers.\nAnswer: Reduced purchasing power.\n###\n\nRULES:\n- Start every essay directly at its first part line (a. ...). Never write an opening statement or instruction line before the first part. Any directive wording belongs inside the part that needs it.\n- Use lowercase letters for parts (a., b., c.) and lowercase Roman numerals for sub-points (i., ii., iii.).\n- Each essay has 2 to 4 lettered parts. Sub-points are optional: place them under whichever part suits the question and vary the placement across your questions - some under part a, some under b, some under c, some under more than one part, some with none at all. Never put sub-points under the same part letter in every essay.\n- A question line contains only what the student sees. Never put solutions, hints, working or final answers in it.\n- Every part or sub-point that asks something has its own single-line 'Answer:' directly below it. Do not write an Answer line for the opening statement.\n- Write each Answer on ONE line. Chain calculation steps with semicolons. Never start a line inside an answer with a letter, Roman numeral or number followed by a period or bracket.\n- Answers are complete but concise, with key working and the final result with units.\n- Do not mention marks, mark allocation or totals anywhere. The system assigns marks.\n- Write all maths, equations, formulas, matrices and chemical formulas in LaTeX inside single $...$, for example $x^{2}$, $\\frac{3}{5}$, $\\begin{pmatrix} 5 & 2 \\\\ 7 & 3 \\end{pmatrix}$, $\\mathrm{CuSO_4}$. Ordinary words stay outside the dollar signs. No unicode superscripts.\n- Put a line containing only ### after each question.\n- Do not repeat any sentence or phrase. No introduction, no closing sentence, no commentary, no tables, no bullets, no headings. Output only the questions and answers.`;

      const genBlocks = async (n: number): Promise<string[]> => {
        if (supplied) return supplied;
        const response = await ai.models.generateContent({
          model: AI_MODEL,
          contents: prompt.replace(`Generate ${genCount} structured`, `Generate ${n} structured`),
          config: { maxOutputTokens: 16000 }
        });
        return splitEssayBlocks(response.text || '');
      };

      const kept: string[] = [];
      const keepIfFresh = (block: string): void => {
        if (kept.length >= genCount) return;
        if (!validateEssayBlock(block).valid) return;
        const key = textKey(stripAnswers(block));
        if (existingTexts.has(key) || kept.some((b) => textKey(stripAnswers(b)) === key)) return;
        kept.push(block);
      };
      for (const b of await genBlocks(genCount)) keepIfFresh(b);
      const shortfall = genCount - kept.length;
      if (shortfall >= 2 && !supplied) {
        for (const b of await genBlocks(shortfall)) keepIfFresh(b);
      }

      if (kept.length === 0) {
        return { ok: true, created: 0, existing: existingEssays, warnings: ['The generator returned no usable essays for this topic. Try again.'] };
      }

      const now = new Date().toISOString();
      const batch = adminDb.batch();
      let created = 0;
      for (let i = 0; i < kept.length; i++) {
        const block = kept[i];
        const studentText = stripLeadingNumber(stripAnswers(block)).replace(/\n{3,}/g, '\n\n').trim();
        const markingGuide = stripLeadingNumber(block).replace(/\n{3,}/g, '\n\n').trim();
        const payload = {
          kind: 'practice',
          examType: 'waec_neco',
          type: 'essay',
          subject,
          topic,
          klass: '',
          difficulty: i % 2 === 0 ? 'easy' : 'hard',
          text: studentText,
          markingGuide,
          marks: 20,
          use: 'both',
          explanation: '',
          imageLink: ''
        };
        const q = await validateQuestion(payload);
        const docData = {
          ...q,
          ...enrichFields({ kind: q.kind, examType: q.examType, subject: q.subject, topic: q.topic, year: q.year, text: q.text, correct: q.correct }),
          status: 'draft',
          createdAt: now,
          updatedAt: now,
          publishedVersion: null,
          createdByUid: opts.actor.uid,
          createdByEmail: opts.actor.email || ''
        };
        const ref = adminDb.collection(QB_QUESTIONS).doc();
        batch.create(ref, docData);
        counterOpsForBatch(batch, q.kind, null, docData);
        created += 1;
      }
      await batch.commit();
      readCacheDrop('qb:');
      await audit({
        actorUid: opts.actor.uid,
        action: 'QB_AI_ESSAY_SEED',
        target: `${subject} / ${topic}`,
        after: { created, existing: existingEssays }
      });
      return { ok: true, created, existing: existingEssays, skipped: false };
}

// ---------------------------------------------------------------------------
// Batch 977: AI MCQ seeding for the shared WAEC/NECO pool. One topic per
// call, the essay-seed pattern at objective size: the topic's existing
// questions set the scope and the dedupe keys, the generator writes easier
// questions first, and the tags land 2007-2016 easy / 2017-2026 hard exactly
// like the JAMB sets. dryRun returns the parsed preview without writing
// anything; drafts wait for review and the next library publish.
// ---------------------------------------------------------------------------
export async function seedMcqsForTopic(opts: {
  examType?: string;
  subject: string;
  topic: string;
  askCount: number;
  skipExisting: boolean;
  actor: { uid: string; email: string };
  dryRun?: boolean;
}): Promise<{ ok: boolean; created: number; existing: number; skipped?: boolean; warnings?: string[]; dryRun?: boolean; generated?: number; preview?: { text: string; options: string[]; correct: string; explanation: string }[] }> {
  const examType = String(opts.examType ?? 'waec_neco').trim().toLowerCase();
  if (examType !== 'waec_neco') {
    throw httpError(400, 'MCQ seeding runs on the shared WAEC/NECO pool only.');
  }
  const subject = String(opts.subject ?? '').trim();
  const topic = String(opts.topic ?? '').trim();
  if (!subject || subject.length > 120) throw httpError(400, 'Subject is required.');
  if (!topic || topic.length > 160) throw httpError(400, 'Topic is required.');
  const askCount = Math.min(20, Math.max(1, Math.floor(Number(opts.askCount) || 20)));
  const skipExisting = Boolean(opts.skipExisting);
  const dryRun = Boolean(opts.dryRun);

  // One query on the composite the topic-questions read already uses
  // (kind + subjectKey + topicKey), so no new Firestore index is needed;
  // the pool exam filter runs in code.
  const snap = await adminDb.collection(QB_QUESTIONS)
    .where('kind', '==', 'practice')
    .where('subjectKey', '==', mapKey(subject))
    .where('topicKey', '==', mapKey(topic))
    .orderBy('__name__')
    .limit(300)
    .get();
  let existingMcqs = 0;
  const existingTexts = new Set<string>();
  const scopeStems: string[] = [];
  snap.forEach((d) => {
    const v = (d.data() || {}) as any;
    if (String(v.examType ?? '').toLowerCase() !== 'waec_neco') return;
    if (String(v.type || 'mcq') !== 'essay') {
      existingMcqs += 1;
      existingTexts.add(mcqTextKey(String(v.text || '')));
      if (scopeStems.length < 6 && String(v.text || '').trim()) scopeStems.push(String(v.text).trim());
    }
  });
  // Top-up semantics: with skipExisting the route tops the topic up to the
  // ask count instead of skipping topics that already have some.
  const genCount = skipExisting ? askCount - existingMcqs : askCount;
  if (genCount <= 0) {
    return { ok: true, skipped: true, existing: existingMcqs, created: 0 };
  }

  // The generator writes easier questions first: assignMcqTags hands the
  // first half the easy years 2007-2016 and the second half the hard years
  // 2017-2026, exactly the JAMB pattern the owner approved.
  const tags = assignMcqTags(genCount);
  const scopeLine = scopeStems.length
    ? `These existing questions on this topic show its scope; keep every question inside it:\n${scopeStems.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
    : '';
  const prompt = `You are a professional CBT objective question generator. Generate ${genCount} multiple-choice questions for ${subject} on the topic "${topic}" for the WAEC/NECO senior secondary curriculum. ${scopeLine}\n\nFormat every question EXACTLY like this, because the output is imported directly into a CBT engine:\n\n1. Which process best describes photosynthesis?\nA. Conversion of light energy into chemical energy\nB. Breakdown of glucose for energy release\nC. Transport of water through the xylem\nD. Absorption of mineral salts by the roots\nAnswer: A\nExplanation: Photosynthesis converts light energy into chemical energy stored in glucose.\n###\n\nRULES:\n- Exactly four options (A to D) per question and exactly one correct answer.\n- Spread the correct answers across A, B, C and D evenly; never let more than two consecutive questions share the same correct letter.\n- Write the questions EASIER first: the first half must be simple recall and single-step understanding, the second half application, analysis and multi-step problems.\n- Distractors are plausible but clearly wrong. Never use "all of the above", "none of the above" or duplicate options.\n- The Answer line carries the letter only (A, B, C or D).\n- Every question carries a one-line Explanation stating why the correct answer is right.\n- Do not mention marks, years or difficulty anywhere. The system assigns them.\n- Write all maths, equations, formulas and chemical formulas in LaTeX inside single $...$, for example $x^{2}$, $\\frac{3}{5}$, $\\mathrm{CuSO_4}$. Ordinary words stay outside the dollar signs. No unicode superscripts.\n- Put a line containing only ### after each question.\n- Do not repeat any question or option. No introduction, no closing sentence, no commentary, no tables, no headings. Output only the questions.`;

  const ai = await getAiClient();
  const genBatch = async (n: number): Promise<ParsedMcq[]> => {
    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: prompt.replace(`Generate ${genCount} multiple-choice`, `Generate ${n} multiple-choice`),
      config: { maxOutputTokens: 16000 }
    });
    return splitMcqBlocks(response.text || '').map(parseMcqBlock);
  };

  const kept: ParsedMcq[] = [];
  const keepIfFresh = (m: ParsedMcq | null): void => {
    if (kept.length >= genCount) return;
    if (!m || !validateMcq(m)) return;
    const key = mcqTextKey(m.text);
    if (existingTexts.has(key) || kept.some((k) => mcqTextKey(k.text) === key)) return;
    kept.push(m);
  };
  for (const m of await genBatch(genCount)) keepIfFresh(m);
  const shortfall = genCount - kept.length;
  if (shortfall >= 2) {
    for (const m of await genBatch(shortfall)) keepIfFresh(m);
  }

  if (kept.length === 0) {
    return { ok: true, created: 0, existing: existingMcqs, warnings: ['The generator returned no usable MCQs for this topic. Try again.'] };
  }

  if (dryRun) {
    return {
      ok: true, dryRun: true, created: 0, existing: existingMcqs,
      generated: kept.length,
      preview: kept.slice(0, 3).map((m) => ({
        text: m.text,
        options: m.options.map((o) => `${o.key}. ${o.text}`),
        correct: `${m.correct}. ${m.options.find((o) => o.key === m.correct)?.text ?? ''}`,
        explanation: m.explanation,
      })),
    };
  }

  const now = new Date().toISOString();
  const batch = adminDb.batch();
  let created = 0;
  for (let i = 0; i < kept.length; i++) {
    const m = kept[i];
    const payload = {
      kind: 'practice',
      examType: 'waec_neco',
      type: 'mcq',
      subject,
      topic,
      klass: '',
      difficulty: tags[i].difficulty,
      year: tags[i].year,
      text: m.text,
      options: m.options,
      correct: m.correct,
      explanation: m.explanation,
      imageLink: '',
      use: 'both'
    };
    const q = await validateQuestion(payload);
    const docData = {
      ...q,
      ...enrichFields({ kind: q.kind, examType: q.examType, subject: q.subject, topic: q.topic, year: q.year, text: q.text, correct: q.correct }),
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      publishedVersion: null,
      createdByUid: opts.actor.uid,
      createdByEmail: opts.actor.email || ''
    };
    const ref = adminDb.collection(QB_QUESTIONS).doc();
    batch.create(ref, docData);
    counterOpsForBatch(batch, q.kind, null, docData);
    created += 1;
  }
  await batch.commit();
  readCacheDrop('qb:');
  await audit({
    actorUid: opts.actor.uid,
    action: 'QB_AI_MCQ_SEED',
    target: `${subject} / ${topic}`,
    after: { created, existing: existingMcqs }
  });
  return { ok: true, created, existing: existingMcqs, skipped: false };
}

export function registerQuestionBankRoutes(app: express.Express): void {

  // Publish preview (Prompt L6): counter-based. Instead of scanning the bank,
  // it reads the stream's meta document, runs three aggregated count queries
  // (index entries only) and pulls at most ten sample questions per category.
  // About 35 reads at any bank size, where the old preview read every question.
  app.get('/api/tos/questionbank/publish-preview', async (req, res) => {
    try {
      requireTos(req);
      const kindRaw = String(req.query.kind ?? 'practice').trim().toLowerCase();
      if (!(KINDS as readonly string[]).includes(kindRaw)) throw httpError(400, 'Kind must be practice or mock.');
      const kind = kindRaw as Kind;
      const metaDoc = await adminDb.collection(QB_META).doc(kind).get();
      const md = (metaDoc.exists ? metaDoc.data() : {}) as any;
      const currentVersion = Number(md?.currentVersion) || 0;
      const currentPublishedAt = md?.currentPublishedAt ? String(md.currentPublishedAt) : null;
      const lastLive = Number(md?.liveCount) || 0;

      const base = adminDb.collection(QB_QUESTIONS).where('kind', '==', kind);
      const changes: { subject: string; action: string; title: string }[] = [];
      let sampleDocs = 0;

      // Added = every current draft. A publish stamps all drafts, so any
      // draft that exists now was created after the last publish.
      const draftsCount = (await base.where('status', '==', 'draft').count().get()).data().count || 0;
      let editedCount = 0;
      let removedCount = 0;
      if (currentVersion > 0 && currentPublishedAt) {
        const [eSnap, rSnap] = await Promise.all([
          base.where('status', '==', 'published').where('updatedAt', '>', currentPublishedAt).count().get(),
          base.where('status', '==', 'removed').where('updatedAt', '>', currentPublishedAt).count().get(),
        ]);
        editedCount = eSnap.data().count || 0;
        removedCount = rSnap.data().count || 0;
      }

      // Samples: at most ten per category, newest first.
      const draftSamples = await base.where('status', '==', 'draft').orderBy('updatedAt', 'desc').limit(10).get();
      sampleDocs += draftSamples.size;
      draftSamples.docs.forEach((s) => changes.push({
        subject: String((s.data() as any).subject || ''), action: 'added', title: String((s.data() as any).text || '').slice(0, 120),
      }));
      if (currentVersion > 0 && currentPublishedAt) {
        const editedSamples = await base.where('status', '==', 'published').where('updatedAt', '>', currentPublishedAt).orderBy('updatedAt', 'desc').limit(10).get();
        sampleDocs += editedSamples.size;
        editedSamples.docs.forEach((s) => changes.push({
          subject: String((s.data() as any).subject || ''), action: 'edited', title: String((s.data() as any).text || '').slice(0, 120),
        }));
        const removedSamples = await base.where('status', '==', 'removed').where('updatedAt', '>', currentPublishedAt).orderBy('updatedAt', 'desc').limit(10).get();
        sampleDocs += removedSamples.size;
        removedSamples.docs.forEach((s) => changes.push({
          subject: String((s.data() as any).subject || ''), action: 'removed', title: String((s.data() as any).text || '').slice(0, 120),
        }));
      }

      const liveCount = currentVersion === 0 ? draftsCount : Math.max(0, lastLive + draftsCount - removedCount);
      const subjects = Object.keys(md?.bySubject || {}).sort((a: string, b: string) => a.localeCompare(b));
      const countQueries = currentVersion === 0 ? 1 : 3;
      res.json({
        kind,
        currentVersion,
        nextVersion: currentVersion + 1,
        added: draftsCount,
        edited: editedCount,
        removed: removedCount,
        changes,
        liveCount,
        subjects,
        fileName: kind === 'mock' ? 'No public file (mock papers stay private)' : `questionbank_${kind}_v${currentVersion + 1}.json`,
        counterBased: true,
        readsReport: { metaDocs: 1, countQueries, sampleDocs, approxTotalReads: 1 + countQueries + sampleDocs },
        note: 'This preview reads the meta document and three small count queries instead of scanning the bank, so it costs about the same at any size. The removed count is approximate: it counts questions touched since the last publish that are now removed.',
      });
    } catch (error: any) {
      console.error('[tos/questionbank/preview] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to build the publish preview.' });
    }
  });

  // MB1 Step 1: one small summary for the bank hub and the tab badges.
  // Counter-based like the publish preview: the meta document plus a handful
  // of count queries, so it costs about the same at any bank size. The mock
  // side adds two numbers only the mock needs: how many questions are locked
  // inside scheduled/live/closed mocks (read from their frozen papers), and
  // how many mocks the Mock papers tab lists (everything past Draft).
  app.get('/api/tos/questionbank/bank-summary', async (req, res) => {
    try {
      requireTos(req);
      const summarize = async (kind: Kind) => {
        const metaDoc = await adminDb.collection(QB_META).doc(kind).get();
        const md = (metaDoc.exists ? metaDoc.data() : {}) as any;
        const base = adminDb.collection(QB_QUESTIONS).where('kind', '==', kind);
        const [totalSnap, draftsSnap] = await Promise.all([
          base.count().get(),
          base.where('status', '==', 'draft').count().get(),
        ]);
        let edited = 0;
        let removed = 0;
        const currentVersion = Number(md?.currentVersion) || 0;
        const currentPublishedAt = md?.currentPublishedAt ? String(md.currentPublishedAt) : null;
        if (currentVersion > 0 && currentPublishedAt) {
          const [eSnap, rSnap] = await Promise.all([
            base.where('status', '==', 'published').where('updatedAt', '>', currentPublishedAt).count().get(),
            base.where('status', '==', 'removed').where('updatedAt', '>', currentPublishedAt).count().get(),
          ]);
          edited = eSnap.data().count || 0;
          removed = rSnap.data().count || 0;
        }
        const drafts = draftsSnap.data().count || 0;
        return {
          kind,
          currentVersion,
          currentPublishedAt,
          currentFileUrl: String(md?.currentFileUrl || ''),
          questions: totalSnap.data().count || 0,
          subjects: Object.keys(md?.bySubject || {}).length,
          drafts,
          edited,
          removed,
          pending: drafts + edited + removed,
        };
      };
      const [practice, mockBase] = await Promise.all([summarize('practice'), summarize('mock')]);

      const activeStatuses = ['scheduled', 'live', 'closed', 'released'];
      const lockStatuses = ['scheduled', 'live', 'closed'];
      const [papersCountSnap, lockMocksSnap] = await Promise.all([
        adminDb.collection(MOCKS).where('status', 'in', activeStatuses).count().get(),
        adminDb.collection(MOCKS).where('status', 'in', lockStatuses).get(),
      ]);
      const lockedIds = new Set<string>();
      for (const m of lockMocksSnap.docs) {
        const frozen = (m.data() as any)?.frozenQuestionIds;
        if (Array.isArray(frozen)) {
          for (const qid of frozen) {
            const k = String(qid || '');
            if (k) lockedIds.add(k);
          }
        } else {
          const p = await adminDb.collection(MOCK_PAPERS).doc(m.id).get();
          if (p.exists) {
            for (const q of ((p.data() as any)?.questions || []) as any[]) {
              const qid = String(q?.id || '');
              if (qid) lockedIds.add(qid);
            }
          }
        }
      }
      const mock = { ...mockBase, locked: lockedIds.size, mockPapersCount: papersCountSnap.data().count || 0 };
      res.json({ practice, mock });
    } catch (error: any) {
      console.error('[tos/questionbank/bank-summary] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to build the bank summary.' });
    }
  });



  // Create a draft question.
  app.post('/api/tos/questionbank/questions', async (req, res) => {
    try {
      const caller = requireTos(req);
      const q = await validateQuestion(req.body);
      const now = new Date().toISOString();
      const docData = {
        ...q,
        ...enrichFields({ kind: q.kind, examType: q.examType, subject: q.subject, topic: q.topic, year: q.year, text: q.text, correct: q.correct }),
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        publishedVersion: null,
        createdByUid: caller.uid,
        createdByEmail: caller.email || '',
      };
      const ref = adminDb.collection(QB_QUESTIONS).doc();
      const batch = adminDb.batch();
      batch.create(ref, docData);
      counterOpsForBatch(batch, q.kind, null, docData);
      await batch.commit();
      await audit({
        actorUid: caller.uid,
        action: 'QUESTION_CREATED',
        target: ref.id,
        after: { subject: q.subject, klass: q.klass, difficulty: q.difficulty },
      });
      readCacheDrop('qb:');
      res.json({ id: ref.id, ok: true });
    } catch (error: any) {
      console.error('[tos/questionbank/create] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to create the question.' });
    }
  });

  // Edit a draft or a published question. Editing a published question marks
  // it as a pending change that the next publish picks up; it never rewrites
  // the live file on its own.
  app.post('/api/tos/questionbank/questions/:id', async (req, res) => {
    try {
      const caller = requireTos(req);
      const q = await validateQuestion(req.body);
      const ref = adminDb.collection(QB_QUESTIONS).doc(req.params.id);
      const doc = await ref.get();
      if (!doc.exists) throw httpError(404, 'Question not found.');
      const prev = doc.data() as any;
      if (prev?.status === 'removed') throw httpError(409, 'This question was removed. Restore is not supported; add it again as a new question.');
      const now = new Date().toISOString();
      const next = { ...prev, ...q, updatedAt: now, editedByUid: caller.uid, editedByEmail: caller.email || '' };
      const batch = adminDb.batch();
      batch.update(ref, next);
      counterOpsForBatch(batch, (String(prev.kind || 'practice') as 'practice' | 'mock'), prev, next);
      await batch.commit();
      await audit({
        actorUid: caller.uid,
        action: 'QUESTION_EDITED',
        target: ref.id,
        before: { subject: prev?.subject, status: prev?.status },
        after: { subject: q.subject, klass: q.klass, difficulty: q.difficulty },
      });
      readCacheDrop('qb:');
      res.json({ id: ref.id, ok: true });
    } catch (error: any) {
      console.error('[tos/questionbank/edit] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to save the question.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Batch 279: AI essay seeding. One topic per call: the route reads the
  // topic's existing questions for scope context, generates structured essay
  // blocks through the same Vertex AI path the question generator uses,
  // validates each with the shared block validator, and saves the survivors
  // as draft questions in the practice bank, tagged for practice AND
  // assessments (essays serve both). Nothing publishes here; the drafts wait
  // for review and the next library publish.
  // ---------------------------------------------------------------------------
  app.post('/api/tos/questionbank/essay-seed', async (req, res) => {
    try {
      const caller = requireTos(req);
      const out = await seedEssaysForTopic({
        subject: String(req.body?.subject ?? ''),
        topic: String(req.body?.topic ?? ''),
        askCount: Number(req.body?.count) || 10,
        skipExisting: Boolean(req.body?.skipExisting),
        actor: { uid: caller.uid, email: caller.email || '' },
      });
      res.json(out);
    } catch (error: any) {
      console.error('[tos/questionbank/essay-seed] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Essay seeding failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Batch 279/281: AI essay seeding. One topic per call: the write path reads
  // the topic's existing questions for scope context, generates structured
  // essay blocks through the same Vertex AI path the question generator uses,
  // validates each with the shared block validator, and saves the survivors
  // as draft questions in the practice bank, tagged for practice AND
  // assessments (essays serve both). Nothing publishes here; the drafts wait
  // for review and the next library publish.
  // Batch 281: the body moved into the exported seedEssaysForTopic so the
  // fo-db-proxy essay door (x-fo-key gated, no staff session) runs the exact
  // same seeding; the route above stays staff-only and wraps it.
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Batch 977: AI MCQ seeding. One topic per call: the topic's existing
  // questions set the scope and the dedupe keys, easier questions first, and
  // the tags land 2007-2016 easy / 2017-2026 hard exactly like the JAMB
  // sets. dryRun returns the parsed preview without writing anything.
  // ---------------------------------------------------------------------------
  app.post('/api/tos/questionbank/mcq-seed', async (req, res) => {
    try {
      const caller = requireTos(req);
      const out = await seedMcqsForTopic({
        subject: String(req.body?.subject ?? ''),
        topic: String(req.body?.topic ?? ''),
        askCount: Number(req.body?.count) || 20,
        skipExisting: req.body?.skipExisting !== false,
        dryRun: Boolean(req.body?.dryRun),
        actor: { uid: caller.uid, email: caller.email || '' },
      });
      res.json(out);
    } catch (error: any) {
      console.error('[tos/questionbank/mcq-seed] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'MCQ seeding failed.' });
    }
  });

  // Bulk import from the paste box: the client runs the same parsing engine
  // the centres' publisher uses, then posts the parsed questions here with
  // the shared defaults (pipeline, subject, class, year, topic, difficulty).
  // Every item is re-validated server-side; the UI's parse is a preview, not
  // a trust boundary. One call, capped, all-or-nothing per item.
  app.post('/api/tos/questionbank/import', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      const kindRaw = String(body.kind ?? 'practice').trim().toLowerCase();
      if (!(KINDS as readonly string[]).includes(kindRaw)) throw httpError(400, 'Kind must be practice or mock.');
      const kind = kindRaw as Kind;
      const reg = await registryExam(body.examType ?? 'jamb');
      if (reg.questionType === 'theory') {
        throw httpError(400, `${reg.key.toUpperCase()} is set to essay questions only. Switch it to MCQ or Both in Question types before importing objective questions.`);
      }
      const examType = reg.key as ExamType;
      const subject = String(body.subject ?? '').trim();
      const klass = String(body.klass ?? '').trim();
      const topic = String(body.topic ?? '').trim();
      let difficultyRaw = String(body.difficulty ?? 'easy').trim().toLowerCase();
      // Mock questions carry no difficulty; practice stays easy or hard.
      if (kind === 'mock') difficultyRaw = '';
      else if (!(DIFFICULTIES as readonly string[]).includes(difficultyRaw)) throw httpError(400, 'Difficulty is easy or hard only.');
      if (!subject) throw httpError(400, 'Subject is required for an import.');
      if (subject.length > 120) throw httpError(400, 'Subject is too long (max 120 characters).');
      if (klass.length > 120) throw httpError(400, 'Class is too long (max 120 characters).');
      if (!topic) throw httpError(400, 'Topic is required for an import.');
      if (topic.length > 160) throw httpError(400, 'Topic is too long (max 160 characters).');
      const year = kind === 'mock' ? null : parseYear(body.year, true);

      const items: any[] = Array.isArray(body.questions) ? body.questions : [];
      if (items.length === 0) throw httpError(400, 'No parsed questions arrived. Parse the paste again and try once more.');
      if (items.length > IMPORT_MAX) throw httpError(400, `Too many questions in one import (${items.length}). The cap is ${IMPORT_MAX} per import; split the paste.`);

      const now = new Date().toISOString();
      const batchId = `imp-${randomUUID()}`;
      const valid: any[] = [];
      items.forEach((item) => {
        const text = String(item?.text ?? '').trim();
        const explanation = String(item?.explanation ?? '').trim();
        const rawOptions: any[] = Array.isArray(item?.options) ? item.options : [];
        if (!text || text.length > TEXT_MAX) return;
        if (rawOptions.length !== 4) return;
        if (explanation.length > TEXT_MAX) return;
        const options = OPTION_KEYS.map((key, i) => {
          const t = String(rawOptions[i]?.text ?? '').trim();
          if (!t || t.length > OPTION_TEXT_MAX) return null;
          return { key, text: t };
        });
        if (options.some((o) => o === null)) return;
        const correct = String(item?.correct ?? '').trim().toUpperCase();
        if (!(OPTION_KEYS as readonly string[]).includes(correct)) return;
        // Per-question overrides (rebuild piece 0): practice questions may
        // carry their own year and difficulty; the batch values are the
        // fallback. Mocks keep no year and no difficulty (server-enforced).
        let itemYear = year;
        if (kind === 'practice' && item?.year != null && String(item.year).trim() !== '') {
          const iy = Number(item.year);
          if (!Number.isInteger(iy) || iy < 1978 || iy > 2099) return;
          itemYear = iy;
        }
        const itemDifficultyRaw = String(item?.difficulty ?? '').trim().toLowerCase();
        const itemDifficulty = kind === 'practice' && ['easy', 'hard'].includes(itemDifficultyRaw)
          ? itemDifficultyRaw
          : difficultyRaw;
        // Batch 339: imports may carry a data table and a stem-group id per
        // item. A malformed table fails the whole import loudly rather than
        // landing a half-shaped stem in the bank.
        const itemTable = item?.table != null ? normalizeQbTable(item.table) : null;
        const itemStemGroup = String(item?.stemGroup ?? '').trim().slice(0, 80);
        valid.push({
          enriched: enrichFields({ kind, examType, subject, topic, year: itemYear, text, correct, batchId }),
          itemYear, itemDifficulty,
          text, options, correct: correct as OptionKey, explanation,
          itemTable, itemStemGroup,
        });
      });
      if (valid.length === 0) throw httpError(400, 'None of the parsed questions passed validation. Check the paste format and try again.');

      // Duplicate check (L5): questions that share a stream, subject, wording
      // and correct answer share a hash. Checked in chunks of 30 with `in`,
      // so a 400-question paste costs 14 indexed queries, never a scan.
      const dupHashes = new Set<string>();
      const dupSamples: string[] = [];
      for (let i = 0; i < valid.length; i += 30) {
        const chunk = valid.slice(i, i + 30).map((v) => String(v.enriched.hash));
        const hits = await adminDb.collection(QB_QUESTIONS).where('hash', 'in', chunk).get();
        hits.docs.forEach((h) => dupHashes.add(String((h.data() as any).hash || '')));
      }
      const duplicateCount = valid.filter((v) => dupHashes.has(String(v.enriched.hash))).length;
      if (duplicateCount > 0) {
        valid.forEach((v) => {
          if (dupHashes.has(String(v.enriched.hash)) && dupSamples.length < 8) dupSamples.push(String(v.text).slice(0, 120));
        });
        const choice = String(body.duplicates ?? '').trim().toLowerCase();
        if (choice !== 'skip' && choice !== 'import') {
          res.json({
            ok: true,
            needsDecision: true,
            duplicateCount,
            total: valid.length,
            samples: dupSamples,
            note: `${duplicateCount} of the ${valid.length} questions in this paste already exist in the bank (same subject, wording and correct answer). Nothing was written. Skip the duplicates and import the rest, or import everything anyway.`,
          });
          return;
        }
      }
      const write = duplicateCount > 0 && String(body.duplicates).trim().toLowerCase() === 'skip'
        ? valid.filter((v) => !dupHashes.has(String(v.enriched.hash)))
        : valid;
      if (write.length === 0) {
        res.json({ ok: true, imported: 0, skipped: items.length, duplicateSkipped: valid.length, note: 'Everything in this paste already exists in the bank. Nothing was written.' });
        return;
      }
      const batch = adminDb.batch();
      const count = write.length;
      write.forEach((v) => {
        batch.create(adminDb.collection(QB_QUESTIONS).doc(), {
          kind, examType, subject, klass, topic,
          year: kind === 'mock' ? null : v.itemYear,
          difficulty: kind === 'mock' ? null : v.itemDifficulty,
          ...v.enriched,
          batchId,
          text: v.text, options: v.options, correct: v.correct, explanation: v.explanation, imageLink: '',
          // Batch 339: the optional table and stem-group id ride the import.
          table: v.itemTable ?? null, stemGroup: v.itemStemGroup,
          status: 'draft', createdAt: now, updatedAt: now, publishedVersion: null,
          createdByUid: caller.uid, createdByEmail: caller.email || '',
        });
      });
      // Every import gets a record in qbImports so the Library screen can
      // list batches and undo one. Same atomic batch as the questions.
      batch.create(adminDb.collection(QB_IMPORTS).doc(batchId), {
        batchId, kind, examType, subject, klass, topic, year, difficulty: kind === 'mock' ? null : difficultyRaw,
        count, importedAt: now, importedByUid: caller.uid, importedByEmail: caller.email || '',
        status: 'active', undoneAt: null, undoneByUid: null,
      });
      // The whole import totals into the counters in memory; each counter
      // document is written exactly once, in the same atomic batch.
      // Counts follow each question's own year, so a mixed-year paste lands
      // in the right byYear buckets. One counter write per distinct year.
      const byYearCount = new Map<number | null, number>();
      write.forEach((v) => {
        const y = kind === 'mock' ? null : v.itemYear;
        byYearCount.set(y, (byYearCount.get(y) || 0) + 1);
      });
      byYearCount.forEach((n, y) => {
        counterOpsForBatchMany(batch, kind, null, { kind, examType, subject, topic, year: y, status: 'draft' }, n);
      });
      await batch.commit();
      await audit({
        actorUid: caller.uid,
        action: 'QUESTIONBANK_IMPORTED',
        after: { kind, examType, subject, topic, year, count, batchId, duplicateSkipped: valid.length - count },
      });
      readCacheDrop('qb:');
      res.json({ ok: true, imported: count, skipped: items.length - count, duplicateSkipped: valid.length - count, batchId });
    } catch (error: any) {
      console.error('[tos/questionbank/import] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Import failed.' });
    }
  });

  // Remove a question. Drafts are deleted outright; published questions are
  // soft-removed so the next publish records the removal in the version
  // history instead of leaving the live file silently out of date.
  app.delete('/api/tos/questionbank/questions/:id', async (req, res) => {
    try {
      const caller = requireTos(req);
      const ref = adminDb.collection(QB_QUESTIONS).doc(req.params.id);
      const doc = await ref.get();
      if (!doc.exists) throw httpError(404, 'Question not found.');
      const prev = doc.data() as any;
      if (prev?.status === 'removed') throw httpError(409, 'This question is already removed.');
      const now = new Date().toISOString();
      const batch = adminDb.batch();
      if (prev?.status === 'draft') {
        batch.delete(ref);
        counterOpsForBatch(batch, (String(prev.kind || 'practice') as 'practice' | 'mock'), prev, null);
      } else {
        const next = { ...prev, status: 'removed', removedAt: now, removedByUid: caller.uid, updatedAt: now };
        batch.update(ref, next);
        counterOpsForBatch(batch, (String(prev.kind || 'practice') as 'practice' | 'mock'), prev, next);
      }
      await batch.commit();
      await audit({
        actorUid: caller.uid,
        action: 'QUESTION_REMOVED',
        target: ref.id,
        before: { subject: prev?.subject, status: prev?.status },
      });
      readCacheDrop('qb:');
      res.json({ ok: true, hard: prev?.status === 'draft' });
    } catch (error: any) {
      console.error('[tos/questionbank/delete] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to remove the question.' });
    }
  });

  // Publish: build the versioned JSON file, upload it to Cloudinary, verify
  // the served bytes, then record the version and stamp the questions.
  // Nothing is written to Firestore unless the file round-trips.
  app.post('/api/tos/questionbank/publish', async (req, res) => {
    try {
      const caller = requireTos(req);
      if (req.body?.confirm !== 'PUBLISH') {
        throw httpError(400, 'Missing confirm. This route publishes the whole live question bank and must be called with confirm:"PUBLISH" from the console review screen.');
      }

      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) {
        throw httpError(500, 'Cloudinary is not configured on this deployment (missing cloud name or upload preset).');
      }

      const kindRaw = String(req.body?.kind ?? 'practice').trim().toLowerCase();
      if (!(KINDS as readonly string[]).includes(kindRaw)) throw httpError(400, 'Kind must be practice or mock.');
      const kind = kindRaw as Kind;
      // Paged read on press (Prompt L6): the scan walks the stream 500 at a
      // time through cursors instead of loading it in one go, and reports how
      // much it read. No cap can truncate a publish.
      const startedAt = Date.now();
      const metaDoc = await adminDb.collection(QB_META).doc(kind).get();
      const md = (metaDoc.exists ? metaDoc.data() : {}) as any;
      const m = {
        currentVersion: Number(md?.currentVersion) || 0,
        currentFileUrl: String(md?.currentFileUrl || ''),
        currentPublishedAt: md?.currentPublishedAt ? String(md.currentPublishedAt) : null,
      };
      const added: QueryDocumentSnapshot[] = [];
      const edited: QueryDocumentSnapshot[] = [];
      const removed: QueryDocumentSnapshot[] = [];
      const live: QueryDocumentSnapshot[] = [];
      let pages = 0;
      let docsRead = 0;
      let cursor: QueryDocumentSnapshot | undefined;
      for (;;) {
        let page = adminDb.collection(QB_QUESTIONS).where('kind', '==', kind).orderBy('__name__').limit(500) as Query;
        if (cursor) page = page.startAfter(cursor);
        const snap = await page.get();
        pages += 1;
        docsRead += snap.size;
        if (!snap.empty) {
          const pageChanges = computeChanges(snap.docs, m.currentPublishedAt, m.currentVersion, kind);
          added.push(...pageChanges.added);
          edited.push(...pageChanges.edited);
          removed.push(...pageChanges.removed);
          snap.docs.forEach((s) => {
            const d = s.data() as any;
            if (['published', 'draft'].includes(String(d.status || ''))) live.push(s);
          });
        }
        if (snap.empty || snap.size < 500) break;
        cursor = snap.docs[snap.docs.length - 1];
      }
      if (added.length + edited.length + removed.length === 0) {
        throw httpError(400, `Nothing to publish: no question was added, edited or removed since version ${m.currentVersion}.`);
      }

      const version = m.currentVersion + 1;
      const publishedAt = new Date().toISOString();

      // The live set: everything currently published plus the new drafts;
      // soft-removed questions drop out. Collected during the paged scan.
      const questionsOut = live.map((s) => {
        const d = s.data() as any;
        const opts: Record<string, string> = {};
        (Array.isArray(d.options) ? d.options : []).forEach((o: any) => {
          if (o && typeof o.key === 'string') opts[o.key.toUpperCase()] = String(o.text ?? '');
        });
        const row: any = {
          id: s.id,
          examType: String(d.examType || 'jamb'),
          subject: String(d.subject || ''),
          klass: String(d.klass || ''),
          topic: String(d.topic || ''),
          year: Number(d.year) || null,
          difficulty: String(d.difficulty || 'medium'),
          text: String(d.text || ''),
          options: opts,
          correct: String(d.correct || ''),
          explanation: String(d.explanation || ''),
          imageLink: String(d.imageLink || ''),
          // Batch 275: essay questions ride the same published file with their
          // marking guide and marks; MCQ rows carry the type stamp. use rides
          // too, the batch 235 field the file shape never carried.
          type: String(d.type || 'mcq'),
          markingGuide: String(d.markingGuide || ''),
          marks: d.marks ?? null,
          use: String(d.use || 'both'),
          // Batch 339: the optional data table and stem-group id publish with
          // the row, so every reader of the bank file can render the stem.
          table: d.table ?? null,
          stemGroup: String(d.stemGroup || ''),
        };
        // Batch 1005: empty filler fields no longer ride the published file,
        // exactly as in the door publish (foDbProxy qb-publish-practice).
        for (const k of ['klass', 'explanation', 'imageLink', 'markingGuide', 'stemGroup']) {
          if (!String(row[k] || '')) delete row[k];
        }
        if (row.year == null) delete row.year;
        if (row.marks == null) delete row.marks;
        if (row.table == null) delete row.table;
        return row;
      });
      const bySubject: Record<string, number> = {};
      questionsOut.forEach((q) => { bySubject[q.subject] = (bySubject[q.subject] || 0) + 1; });

      // Practice publishes the public CDN file. MB1 decision: the Mock Bank
      // publishes no public file at all (mock questions stay in Firestore,
      // where the mock freeze reads them, and each mock's paper is built as
      // a PRIVATE Cloudinary file at schedule time), so a mock publish only
      // stamps the drafts and bumps the bank version.
      const changes = [
        ...added.map((s) => ({ subject: String((s.data() as any).subject || ''), action: 'added', title: String((s.data() as any).text || '').slice(0, 120) })),
        ...edited.map((s) => ({ subject: String((s.data() as any).subject || ''), action: 'edited', title: String((s.data() as any).text || '').slice(0, 120) })),
        ...removed.map((s) => ({ subject: String((s.data() as any).subject || ''), action: 'removed', title: String((s.data() as any).text || '').slice(0, 120) })),
      ];

      // Batch 1076: the practice bank publishes one file per exam type AND
      // subject (questionbank_{kind}_v{N}_{examType}_{subject}), the same
      // split the door publish writes. Cloudinary's free plan caps a single
      // file at 10 MB and the jamb file now sits against it, so each subject
      // carries its own file. The meta doc keeps currentFileUrl (the first
      // file) for older readers and gains currentFiles, the per-exam-type-
      // and-subject map the pointer serves.
      let publicId = '';
      let fileUrl = '';
      let filesMap: Record<string, string> = {};
      let filesOut: Array<{ examType: string; subject: string; publicId: string; fileUrl: string; count: number }> = [];
      if (kind !== 'mock') {
        // Batch 1076: the split runs per exam type AND subject, the same
        // split the door publish writes. The subject slug carries the file
        // name; two differently named subjects that slug to the same string
        // get a counter suffix so neither ever overwrites the other's file.
        const groups: Record<string, any[]> = {};
        questionsOut.forEach((q) => {
          const key = `${String((q as any).examType || 'jamb')}::${String((q as any).subject || '')}`;
          (groups[key] = groups[key] || []).push(q);
        });
        const subjectSlug = (s: string) =>
          s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        const usedSlugs: Record<string, Set<string>> = {};
        const payloads: Array<{ examType: string; subject: string; bodyText: string; publicId: string; count: number; bytes: number }> = [];
        for (const key of Object.keys(groups).sort()) {
          const group = groups[key];
          const et = String((group[0] as any)?.examType || 'jamb');
          const subject = String((group[0] as any)?.subject || '');
          const subjectCounts: Record<string, number> = { [subject]: group.length };
          const payload = {
            format: 'tos-questionbank',
            kind,
            version,
            publishedAt,
            examType: et,
            subject,
            count: group.length,
            subjects: subjectCounts,
            questions: group,
          };
          const bodyText = JSON.stringify(payload);
          // Loud failure, never silent truncation: the cap applies per file,
          // so a single subject file that grows past it fails this publish.
          const bodyBytes = Buffer.byteLength(bodyText, 'utf8');
          if (bodyBytes > 9.5 * 1024 * 1024) {
            throw httpError(413, `The ${et} ${subject || "(no subject)"} ${kind} file is ${(bodyBytes / 1024 / 1024).toFixed(1)} MB for ${group.length} questions. Cloudinary's free plan caps one file at 10 MB, so this publish would fail mid-upload. Nothing was uploaded.`);
          }
          let slug = subjectSlug(subject) || "general";
          const used = usedSlugs[et] || (usedSlugs[et] = new Set<string>());
          if (used.has(slug)) {
            let n = 2;
            while (used.has(`${slug}_${n}`)) n += 1;
            slug = `${slug}_${n}`;
          }
          used.add(slug);

          // The preset is unsigned and never overwrites: if a previous publish
          // attempt died between upload and verification, the target file
          // already exists and is an orphan of exactly this version, so the
          // retry lands on a "-r" suffixed name for the same version instead.
          let etPublicId = `questionbank_${kind}_v${version}_${et}_${slug}`;
          const targetUrl = `https://res.cloudinary.com/${cloud}/raw/upload/tos/${etPublicId}.json`;
          const preexisting = await fetch(targetUrl, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
          if (preexisting) etPublicId = `${etPublicId}r`;
          payloads.push({ examType: et, subject, bodyText, publicId: etPublicId, count: group.length, bytes: bodyBytes });
        }
        const uploadOnce = async (pid: string, bodyText: string) => {
          const form = new FormData();
          form.append('upload_preset', preset);
          form.append('public_id', pid);
          form.append('folder', 'tos');
          form.append('file', new Blob([bodyText], { type: 'application/json' }), `${pid}.json`);
          const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/raw/upload`, { method: 'POST', body: form });
          const data: any = await resp.json().catch(() => null);
          if (!resp.ok) {
            const detail = data?.error?.message || `Cloudinary returned ${resp.status}`;
            throw httpError(502, `The question bank file could not be uploaded to Cloudinary: ${detail}`);
          }
          return data;
        };
        for (const p of payloads) {
          const upload = await uploadOnce(p.publicId, p.bodyText);
          const etUrl = String(upload.secure_url || '');

          // Verify each served file before anything is recorded.
          const verify = await fetch(etUrl).catch(() => null);
          if (!verify || !verify.ok) {
            throw httpError(502, `The published ${p.examType} ${p.subject || "(no subject)"} file was uploaded but the verification read failed (${verify ? verify.status : 'no response'}). Nothing was recorded; try publishing again.`);
          }
          const verifyBody: any = await verify.json().catch(() => null);
          if (!verifyBody || verifyBody.version !== version || verifyBody.count !== p.count) {
            throw httpError(502, `The uploaded ${p.examType} ${p.subject || "(no subject)"} ${kind} file did not round-trip with the expected contents. Nothing was recorded; try publishing again.`);
          }
          filesOut.push({ examType: p.examType, subject: p.subject, publicId: p.publicId, fileUrl: etUrl, count: p.count });
        }
        publicId = filesOut[0].publicId;
        fileUrl = filesOut[0].fileUrl;
        filesOut.forEach((f) => { filesMap[`${f.examType}::${f.subject}`] = f.fileUrl; });
      }

      // File verified. Record the version, refresh the meta doc, and stamp
      // every draft and edited question as part of this version.
      const stampRefs = [...added, ...edited].map((s) => s.ref);
      // Firestore batches cap at 500 operations. The first batch carries the
      // version record and meta doc, later batches carry the stamps only.
      const stampChunk = (refs: typeof stampRefs, includeRecords: boolean): WriteBatch => {
        const b = adminDb.batch();
        if (includeRecords) {
          b.set(adminDb.collection(QB_PUBLISHES).doc(), {
            kind,
            version,
            publicId,
            fileUrl,
            publishedAt,
            publishedByUid: caller.uid,
            publishedByEmail: caller.email || '',
            counts: { added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
            subjects: bySubject,
            files: filesOut.map((f) => ({ examType: f.examType, subject: f.subject, publicId: f.publicId, fileUrl: f.fileUrl, count: f.count })),
            changes: changes.slice(0, CHANGES_LIST_CAP),
            changesTruncated: changes.length > CHANGES_LIST_CAP,
          });
          b.set(adminDb.collection(QB_META).doc(kind), {
            currentVersion: version,
            currentFileUrl: fileUrl,
            currentPublicId: publicId,
            currentFiles: filesMap,
            currentPublishedAt: publishedAt,
            liveCount: questionsOut.length,
            bySubject,
          }, { merge: false });
        }
        refs.forEach((r) => b.update(r, { status: 'published', publishedVersion: version, publishedAt }));
        return b;
      };
      const CHUNK = 450; // leaves room for the two set() calls in batch one
      for (let i = 0; i < stampRefs.length; i += CHUNK) {
        await stampChunk(stampRefs.slice(i, i + CHUNK), i === 0).commit();
      }
      if (stampRefs.length === 0) {
        await stampChunk([], true).commit();
      }

      // Counter books: the added drafts move draft -> published and the
      // changed count resets. Its own batch, so the 450-op stamp chunks keep
      // headroom; if a crash ever lands between the two, Recount repairs it.
      const addedGroups: { sKey: string; count: number }[] = [];
      const groupTotals = new Map<string, number>();
      added.forEach((s) => {
        const k = mapKey((s.data() as any).subject);
        if (k) groupTotals.set(k, (groupTotals.get(k) || 0) + 1);
      });
      groupTotals.forEach((cnt, sKey) => addedGroups.push({ sKey, count: cnt }));
      if (added.length > 0) {
        const counterBatch = adminDb.batch();
        appendPublishCounterOps(counterBatch, kind, addedGroups, added.length);
        await counterBatch.commit();
      }

      await audit({
        actorUid: caller.uid,
        action: 'QUESTIONBANK_PUBLISHED',
        after: { version, fileUrl, added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
      });

      // CH1 Step 6: announce the publish in the TOS channel. Fire-and-forget:
      // a chat failure never blocks or fails the publish itself.
      void postAutoTos('practicePublished');
      readCacheDrop('qb:');

      res.json({
        ok: true,
        version,
        fileUrl,
        files: filesMap,
        counts: { added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
        subjects: bySubject,
        reads: { pages, docsRead },
        elapsedMs: Date.now() - startedAt,
      });
    } catch (error: any) {
      console.error('[tos/questionbank/publish] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Publish failed.' });
    }
  });

  registerQuestionBankLibraryRoutes(app, requireTos);
}
