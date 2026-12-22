import express from 'express';
import { FieldValue, WriteBatch } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin';
import { cleanMockTitle, isAutomatedMockDoc, liveMockTitle } from '../lib/mockTitles';
import { Caller, httpError } from './tenantService';
import * as crypto from 'crypto';
// Batch 315: the registry's compulsory subject pins gate every mock save.
import { compulsorySubjectNames } from '../lib/examSubjects';
// Batch 926: the programme-scoped mock id (the exam key lives here already).
import { examKeyOf, examMatchesProgramme, programmeMockIdFor } from './examProgrammeGate';
// Batch 1028: the objective draw and the readiness counts read the shared
// practice-bank pool (the separate mock bank retires).
import { countPracticeMcq, practicePoolRows } from './practiceBankPool';
import { addDaysYmd, AutomationCycleGrid, AutomationSettings, AutomationSubject, buildCycleGrid, cycleForDate, DEFAULT_AUTOMATION_SETTINGS, normName, normalizeAutomationSettings } from '../lib/mockAutomationGrid';

/**
 * TOS Mocks (Prompt M, piece M2): the data model and the TOS-only management
 * routes. Mocks are owned entirely by Tutorial OS: centres, admins and tutors
 * cannot create, edit, see inside or use them. Questions come only from the
 * question bank: MCQs from the shared practice bank, hard questions first
 * and easy only to top up (batch 1028 retired the separate mock bank);
 * the essay part draws from the shared practice bank (batch 317).
 *
 * The security spine (agreed in M1): before results are released, a paper
 * reaches a student's device WITHOUT its answers. The frozen paper holds
 * questions and options only; the marking key (correct answers and
 * explanations) is stored server-side and read only by the server's marking
 * code. Nothing here ever puts correct answers or explanations into a
 * browser response before release.
 *
 * All times live on the server in Africa/Lagos. The browser never gets a
 * vote on windows, deadlines or the one-attempt rule.
 *
 * Every route requires the `tos` claim (checked here, not only in the UI).
 * Nothing writes on a GET. Every mutation leaves an auditLogs record.
 *
 * Collections this piece owns (all deny-all for browsers in firestore.rules):
 *   mocks           one document per mock. Batch 926: one per day per exam
 *                   programme, so several programmes can share a date. Legacy
 *                   ids stay mock-<YYYY-MM-DD> and keep working; new ids carry
 *                   the programme: mock-<YYYY-MM-DD>-<examKey>. Statuses:
 *                   draft | scheduled | live | closed | released | archived |
 *                   cancelled | void.
 *   mockPapers      the frozen paper: questions and options only.
 *   mockKeys        the server-only marking key: correct + explanation.
 *   mockAttempts    one per student per mock (later student-side piece):
 *                   uid, username snapshot, centreId (internal counts only),
 *                   startedAt/deadline (server time), savedAnswers, status,
 *                   score {answered, correct} + flat scoreCorrect, and
 *                   sortMs (milliseconds taken) so the leaderboard can order
 *                   tied scores by faster finish with one stored sort field.
 *   mockScoreTally  the tally sheet: one tiny doc per score per shard,
 *                   `${mockId}__s${score}__k${shard}`, bumped with atomic
 *                   increments (never transactions) so a busy score never
 *                   hits a per-document write limit. Summed at release.
 *   mockLeaderboards  one doc per mock: top 100 usernames with scores.
 *   mockSettings    doc 'global': durations, per-subject default counts,
 *                   compulsory subjects, release time, timezone, tally
 *                   shards. Changing settings never alters a Scheduled mock:
 *                   the freeze copies the values it needs, and nothing reads
 *                   settings after freeze.
 *   usernames       the uniqueness register (piece M5b): one doc per claimed
 *                   username pointing to the student. Boards keep the username
 *                   snapshot they were built with.
 *
 * There is deliberately NO per-student review collection: the post-release
 * review is built on request from the attempt plus the paper and the key
 * (reads only, no writes, no storage).
 */

export const MOCKS = 'mocks';
export const MOCK_ATTEMPTS = 'mockAttempts';
export const MOCK_TALLY = 'mockScoreTally';
export const MOCK_LEADERBOARDS = 'mockLeaderboards';
export const MOCK_PAPERS = 'mockPapers';
export const MOCK_KEYS = 'mockKeys';
const MOCK_SETTINGS = 'mockSettings'; // doc id 'global'
export const USERNAMES = 'usernames'; // doc id = the username lowercased
const QB_QUESTIONS = 'qbQuestions';
const QB_SCAN_CAP = 2000; // same windowed-read ceiling the bank uses

const STATUSES = ['draft', 'scheduled', 'live', 'closed', 'released', 'archived', 'cancelled', 'void'] as const;
type MockStatus = (typeof STATUSES)[number];
const EXAM_TYPES = ['jamb', 'waec_neco'] as const;
// Batch 60: a mock carries any registered exam key (normalised exam name).
type ExamType = string;

const TITLE_MAX = 120;
const SUBJECT_MAX = 80;
export const SUBJECTS_MAX = 9;
const COUNT_MAX = 500;
const TOTAL_MAX = 2000;
const QUESTION_IDS_MAX = 2000;

// Seed values for mockSettings/global. They are defaults, not constants: the
// TOS settings screen overwrites them, and every mock copies what it needs at
// freeze time so later setting changes never touch Scheduled mocks.
// Batch 401: each programme family carries its own daily schedule, editable
// in the console (the Mock tab's settings screen). Defaults mirror the
// platform's behaviour before this batch: attempts open at 06:00 Lagos, the
// window closes at 22:00, results release at 06:00 the morning after. Every
// value lives in Firestore data, never in code.
const DEFAULT_SCHEDULE = {
  mocksPerDay: 1,
  windowStartHourLagos: 6,
  windowStartMinuteLagos: 0,
  windowEndHourLagos: 22,
  windowEndMinuteLagos: 0,
  resultsHourLagos: 6,
  resultsMinuteLagos: 0,
  resultsNextDay: true,
  resultsMode: 'fixed' as const,
};
const DEFAULT_SETTINGS = {
  jamb: { durationMinutes: 120, compulsorySubject: 'English', compulsoryCount: 60, otherCount: 40, subjectCount: 4, scoreScale: 400, perQuestionSeconds: 0, schedule: { ...DEFAULT_SCHEDULE } },
  waecNeco: { durationMinutes: 90, scoreScale: 100, subjectCount: 9, perQuestionSeconds: 0, schedule: { ...DEFAULT_SCHEDULE } },
  compulsorySubjects: ['English', 'Mathematics', 'Civic Education'],
  releaseHourLagos: 6,
  releaseMinuteLagos: 0,
  timezone: 'Africa/Lagos',
  tallyShards: 4,
  // Batch 918: the exam countdown ships pre-filled with the 2027 sittings
  // the user gave: JAMB Mar 15, NECO Apr 1, WAEC May 11. Every other exam
  // stays Not set until TOS fills it. A stored doc overwrites these.
  examDates: { JAMB: '2027-03-15', NECO: '2027-04-01', WAEC: '2027-05-11' } as Record<string, string | null>,
};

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

export function audit(entry: Record<string, any>): Promise<unknown> {
  return adminDb
    .collection('auditLogs')
    .add({ ...entry, at: entry.at || new Date().toISOString() })
    .catch((err) => console.error('[mocks] audit write failed:', err?.message || err));
}

// ---------------------------------------------------------------------------
// Time: everything is Africa/Lagos, on the server.
// ---------------------------------------------------------------------------
export function lagosToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

// ---------------------------------------------------------------------------
// Validation. Fields outside the whitelist are dropped, never stored.
// ---------------------------------------------------------------------------
// Batch 60: exams come from the registry. The legacy jamb and waec_neco
// pipeline keys keep working when the registry has no match yet, so mocks
// made before this change stay readable and editable.
let examRegistryCache: { at: number; exams: Array<{ key: string; name: string; questionType: string; subjects: unknown }> } | null = null;
export async function loadExamRegistry(): Promise<Array<{ key: string; name: string; questionType: string; subjects: unknown }>> {
  if (examRegistryCache && Date.now() - examRegistryCache.at < 60_000) return examRegistryCache.exams;
  const snap = await adminDb.collection('examTypes').get();
  const exams = snap.docs
    .map((d) => {
      const x = d.data() as any;
      const name = String(x?.name || d.id.replace(/^exam-/, ''));
      const qt = String(x?.questionType || 'mcq').trim().toLowerCase();
      return { key: examKeyOf(name), name, questionType: ['mcq', 'theory', 'both'].includes(qt) ? qt : 'mcq', subjects: Array.isArray(x?.subjects) ? x.subjects : [] };
    })
    .filter((e) => e.key);
  examRegistryCache = { at: Date.now(), exams };
  return exams;
}

// Candidate bank keys for one exam: the old combined WAEC/NECO pipeline still
// answers for WAEC and NECO mocks, exactly as the question bank reads do.
export function examCandidateKeysOf(key: string): string[] {
  if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];
  if (key === 'waec' || key === 'neco') return [key, 'waec_neco'];
  return [key];
}

// Batch 315: the subjects the TOS admin pinned compulsory on an exam live in
// the registry. Every mock for that programme must carry them, so a stale
// page or a hand-built request cannot slip a mock past the pins.
async function assertCompulsorySubjects(examKey: string, subjects: Array<{ subject: unknown }>): Promise<void> {
  const fam = examCandidateKeysOf(examKey);
  const exams = await loadExamRegistry();
  const norm = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const missing: string[] = [];
  for (const e of exams) {
    if (!fam.includes(e.key)) continue;
    for (const name of compulsorySubjectNames(e.subjects)) {
      const n = norm(name);
      if (!n) continue;
      const hit = subjects.some((s) => { const h = norm(s?.subject); return h === n || h.includes(n) || n.includes(h); });
      if (hit) continue;
      if (!missing.some((m) => norm(m) === n)) missing.push(String(name));
    }
  }
  if (missing.length > 0) {
    const label = exams.find((e) => fam.includes(e.key))?.name || examKey;
    throw httpError(400, `This mock is missing the compulsory subjects for ${label}: ${missing.join(', ')}. Every ${label} mock must include them.`);
  }
}

// Exams that are one paper on one date take exactly one subject, as WAEC and
// NECO always have. Everything else follows the JAMB shape (subjectCount cap).
function isSinglePaperExam(key: string): boolean {
  return ['waec', 'neco', 'waec_neco'].includes(key);
}

async function parseExamType(v: unknown): Promise<{ key: string; name: string; questionType: string }> {
  const pick = examKeyOf(v);
  if (!pick) throw httpError(400, 'Exam type is required.');
  const exams = await loadExamRegistry();
  const hit = exams.find((e) => e.key === pick);
  if (hit) return { key: hit.key, name: hit.name, questionType: hit.questionType };
  if ((EXAM_TYPES as readonly string[]).includes(pick)) {
    const jamb = exams.find((e) => e.key === 'jamb');
    return { key: pick, name: pick === 'jamb' ? 'JAMB' : 'WAEC/NECO', questionType: pick === 'jamb' && jamb ? jamb.questionType : 'both' };
  }
  throw httpError(400, 'That exam is not registered. Register it under Exams first.');
}

function parseDate(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw httpError(400, 'Date must be YYYY-MM-DD.');
  const d = new Date(s + 'T12:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw httpError(400, 'Date must be a real calendar date.');
  return s;
}

function parseTitle(v: unknown): string {
  const s = String(v ?? '').trim();
  if (s.length < 1 || s.length > TITLE_MAX) throw httpError(400, `Title must be 1 to ${TITLE_MAX} characters.`);
  return s;
}

interface SubjectSpec {
  subject: string;
  count: number;
  // Batch 407: the essay part of the subject, worked separately from the
  // MCQ count. Both share the subject's exam day. Legacy rows carry zero.
  essay: number;
  // Batch 405: the day this subject's questions run on (one of the mock's
  // dates). Legacy single-date subjects carry none and fall back to the
  // mock's own date.
  date?: string;
  questionIds?: string[];
}

function parseSubjects(raw: unknown, settings: MockSettings, examType: ExamType, questionSource: 'random' | 'picked', dates?: string[], qtype?: string): SubjectSpec[] {
  if (!Array.isArray(raw) || raw.length < 1) throw httpError(400, 'At least one subject is required.');
  if (raw.length > SUBJECTS_MAX) throw httpError(400, `At most ${SUBJECTS_MAX} subjects.`);
  // Batch 405: every programme builds its mock the same way now - subjects
  // picked freely (up to the platform cap; since batch 911 the per-programme
  // Subjects-per-mock setting governs the student's attempt selection
  // instead, it no longer caps the mock), each attached to one of the mock's
  // dates. The old one-paper rule for single-paper exams is gone: a date can
  // carry one subject or several, per date.
  const maxSubjects = SUBJECTS_MAX;
  if (raw.length > maxSubjects) {
    throw httpError(400, `A mock takes at most ${maxSubjects} subjects.`);
  }
  const seen = new Set<string>();
  let total = 0;
  const out: SubjectSpec[] = [];
  for (const item of raw) {
    const subject = String((item as any)?.subject ?? '').trim();
    if (subject.length < 1 || subject.length > SUBJECT_MAX) throw httpError(400, 'Each subject needs a name of 1 to 80 characters.');
    const key = subject.toLowerCase();
    if (seen.has(key)) throw httpError(400, `Subject "${subject}" appears twice.`);
    seen.add(key);
    // Batch 407: MCQ and essay carry separate counts per subject. Legacy
    // callers (and stored drafts) send only `count`, which stays the MCQ
    // count; essay arrives as its own number, defaulting to zero.
    const mcq = Number.isInteger((item as any)?.mcq) ? (item as any).mcq : Number((item as any)?.count);
    const essay = Number.isInteger((item as any)?.essay) ? (item as any).essay : 0;
    if (!Number.isInteger(mcq) || mcq < 0 || mcq > COUNT_MAX) throw httpError(400, `MCQ question count for "${subject}" must be a whole number from 0 to ${COUNT_MAX}.`);
    if (!Number.isInteger(essay) || essay < 0 || essay > COUNT_MAX) throw httpError(400, `Essay question count for "${subject}" must be a whole number from 0 to ${COUNT_MAX}.`);
    if (mcq + essay < 1) throw httpError(400, `"${subject}" needs at least one MCQ or essay question.`);
    if (qtype === 'mcq' && essay > 0) throw httpError(400, `"${subject}" carries essays, but this exam takes MCQ questions only. Set the essay count to zero.`);
    total += mcq + essay;
    if (total > TOTAL_MAX) throw httpError(400, `A mock holds at most ${TOTAL_MAX} questions in total.`);
    const spec: SubjectSpec = { subject, count: mcq, essay };
    // Batch 405: the subject's own day. When the caller passes the mock's
    // dates the subject must name one of them, so every question lands on a
    // day the mock actually runs.
    if (dates) {
      const d = String((item as any)?.date ?? '').trim();
      if (!dates.includes(d)) {
        throw httpError(400, `Each subject needs one of the mock's dates ("${subject}" ${d ? `named ${d}` : 'named none'}).`);
      }
      spec.date = d;
    }
    if (questionSource === 'picked') {
      // Hand-picked ids stay tied to the MCQ part; the essay part draws at
      // random like every other mock.
      const ids = (item as any)?.questionIds;
      if (!Array.isArray(ids) || ids.length !== mcq) {
        throw httpError(400, `Hand-picked mocks need exactly ${mcq} question ids for "${subject}".`);
      }
      spec.questionIds = ids.map((x: unknown) => String(x ?? '').trim()).filter(Boolean);
      if (spec.questionIds.length !== mcq) throw httpError(400, `Invalid question id in "${subject}".`);
    }
    out.push(spec);
  }
  // Batch 404: the compulsory subject leaves the platform settings; the
  // admin picks every subject a mock takes, and per-student compulsory
  // subjects arrive with the student-records build.
  // Batch 405: when the mock's dates are known, every day must carry at
  // least one subject - a date with nothing on it would open an empty exam.
  if (dates) {
    const covered = new Set(out.map((x) => x.date || ''));
    for (const d of dates) {
      if (!covered.has(d)) throw httpError(400, `No subject is set for ${d}. Every day the mock runs needs at least one subject.`);
    }
  }
  return out;
}

// Batch 405: a mock can span several dates (one exam, its subjects spread
// across days). Dates arrive as YYYY-MM-DD strings, 1 to MOCK_DATES_MAX of
// them, deduplicated and sorted ascending. One date keeps the old shape.
export const MOCK_DATES_MAX = 31;
export function parseMockDates(raw: unknown, fallback?: string): string[] {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : (fallback ? [fallback] : []);
  if (list.length < 1) throw httpError(400, 'Pick at least one date for the mock.');
  if (list.length > MOCK_DATES_MAX) throw httpError(400, `A mock can span at most ${MOCK_DATES_MAX} days.`);
  const seen = new Set<string>();
  for (const item of list) {
    const d = parseDate(item);
    if (!seen.has(d)) seen.add(d);
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

// Batch 925: the mock's per-day exam times. The admin can give each day of
// the run its own opening time (Africa/Lagos wall clock, 24-hour hour and
// minute); a day without one keeps the programme's default window start.
// Nothing hard-coded: the times live on the mock and freeze into each day's
// own schedule at scheduling time.
export function parseDayTimes(raw: unknown, dates: string[]): Record<string, { hour: number; minute: number }> {
  const out: Record<string, { hour: number; minute: number }> = {};
  if (raw === undefined || raw === null) return out;
  const want = new Set(dates);
  const rows: Array<Record<string, unknown>> = Array.isArray(raw)
    ? (raw as unknown[]).filter((x) => x && typeof x === 'object') as Array<Record<string, unknown>>
    : raw && typeof raw === 'object'
      ? Object.entries(raw as Record<string, unknown>).map(([date, v]) => {
          const row = (v && typeof v === 'object') ? (v as Record<string, unknown>) : {};
          return { date, hour: row.hour, minute: row.minute };
        })
      : [];
  if (rows.length > MOCK_DATES_MAX) throw httpError(400, `A mock can carry at most ${MOCK_DATES_MAX} exam times.`);
  for (const row of rows) {
    const date = String(row?.date || '');
    if (!date) continue;
    if (!want.has(date)) throw httpError(400, `An exam time was set for ${date}, which is not one of the mock's dates.`);
    const hour = Math.trunc(Number(row?.hour));
    const minute = Math.trunc(Number(row?.minute));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      throw httpError(400, `The exam time for ${date} must be a real time of day.`);
    }
    out[date] = { hour, minute };
  }
  return out;
}

// Batch 926: a mock's sibling day documents follow the mock's own id shape:
// a legacy mock keeps mock-<date> on every day it covers, a programme-
// scoped mock carries mock-<date>-<examKey>. Cancels and voids walk every
// day of the mock through this, old or new.
function mockChildIdsOf(mock: any): string[] {
  const days = Array.isArray(mock?.dates) && mock.dates.length
    ? mock.dates.map((d: unknown) => String(d))
    : [String(mock?.date || '')];
  const key = examKeyOf(mock?.examType);
  const legacy = !key || String(mock?.id || '') === `mock-${String(mock?.date || '')}`;
  return days.map((d) => (legacy ? `mock-${d}` : `mock-${d}-${key}`));
}

// Batch 926: mocks are one per day PER EXAM PROGRAMME, so a date is free
// when no other mock of the same programme covers it. JAMB, WAEC and IJMB
// can all hold a mock on the same day and run all year. A new or edited
// draft may not overlap any live mock of its own programme; cancelled and
// void mocks release theirs. Multi-date mocks advertise every day they
// cover in their `dates` array, so one array query answers for them; every
// other document (legacy and programme-scoped) answers through its `date`
// field, so one `in` query covers the rest without guessing ids.
export async function assertMockDatesFree(dates: string[], excludeId: string, mockTitle: string, examLabel?: string): Promise<void> {
  const live = (m: any) => !['cancelled', 'void'].includes(String(m?.status || ''));
  const key = examLabel === undefined ? '' : examKeyOf(examLabel);
  const sameProgramme = (m: any) => !key || examKeyOf(m?.examType) === key;
  const label = examLabel === undefined ? 'mock' : `${examLabel} mock`;
  const hits = new Set<string>();
  let hitTitle = '';
  const q = await adminDb.collection(MOCKS).where('dates', 'array-contains-any', dates.slice(0, 30)).get();
  for (const doc of q.docs) {
    if (doc.id === excludeId) continue;
    const m = doc.data() as any;
    if (!live(m) || !sameProgramme(m)) continue;
    const hit = (Array.isArray(m.dates) ? m.dates : []).find((d: string) => dates.includes(d));
    if (hit && !hits.has(String(hit))) { hits.add(String(hit)); hitTitle = String(m?.title || mockTitle); }
  }
  const q2 = await adminDb.collection(MOCKS).where('date', 'in', dates.slice(0, 30)).get();
  for (const doc of q2.docs) {
    if (doc.id === excludeId) continue;
    const m = doc.data() as any;
    if (!live(m) || !sameProgramme(m)) continue;
    const hit = String(m?.date || '');
    if (dates.includes(hit) && !hits.has(hit)) { hits.add(hit); hitTitle = String(m?.title || mockTitle); }
  }
  const hit = Array.from(hits)[0];
  if (hit) throw httpError(409, `${hit} already has a ${label} ("${hitTitle}").`);
}

// Subject names can differ in wording ("English" in settings vs "English
// Language" in the bank), so matching normalises to lowercase words and
// accepts containment in either direction.
function sameSubject(a: unknown, b: unknown): boolean {
  const norm = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

function parseQuestionSource(v: unknown): 'random' | 'picked' {
  const s = String(v ?? 'random').trim().toLowerCase();
  if (s !== 'random' && s !== 'picked') throw httpError(400, 'Question source must be random or picked.');
  return s;
}

function rejectDuplicateIds(subjects: SubjectSpec[]) {
  const seen = new Set<string>();
  for (const s of subjects) {
    for (const id of s.questionIds || []) {
      if (seen.has(id)) throw httpError(400, `Question ${id} is picked more than once.`);
      seen.add(id);
    }
  }
}

// ---------------------------------------------------------------------------
// Settings: read with defaults, write with validation. Changing settings
// never alters a Scheduled mock: freeze copies the values it needs and
// nothing reads settings after freeze.
// ---------------------------------------------------------------------------
export interface MockSchedule {
  mocksPerDay: number;
  windowStartHourLagos: number;
  windowStartMinuteLagos: number;
  windowEndHourLagos: number;
  windowEndMinuteLagos: number;
  resultsHourLagos: number;
  resultsMinuteLagos: number;
  resultsNextDay: boolean;
  resultsMode: 'fixed' | 'unfixed';
}

export interface MockSettings {
  jamb: { durationMinutes: number; compulsorySubject: string; compulsoryCount: number; otherCount: number; subjectCount: number; scoreScale: number; perQuestionSeconds: number; schedule: MockSchedule };
  waecNeco: { durationMinutes: number; scoreScale: number; subjectCount: number; perQuestionSeconds: number; schedule: MockSchedule };
  compulsorySubjects: string[];
  releaseHourLagos: number;
  releaseMinuteLagos: number;
  timezone: string;
  tallyShards: number;
  // Batch 918: the exam countdown calendar. Keyed by the exam's registry
  // name: the day its papers begin, or null while TOS has not set one.
  examDates: Record<string, string | null>;
}

let settingsCache: { at: number; value: { settings: MockSettings; stored: boolean } } | null = null;

export async function readSettings(): Promise<{ settings: MockSettings; stored: boolean }> {
  if (settingsCache && Date.now() - settingsCache.at < 5 * 60 * 1000) return settingsCache.value;
  const snap = await adminDb.collection(MOCK_SETTINGS).doc('global').get();
  if (!snap.exists) return { settings: DEFAULT_SETTINGS, stored: false };
  const d = snap.data() as any;
  // Batch 401: the legacy global release times answer as the fallback when a
  // stored doc carries no per-programme schedule yet.
  const legacyHour = Number.isInteger(d?.releaseHourLagos) ? d.releaseHourLagos : DEFAULT_SETTINGS.releaseHourLagos;
  const legacyMinute = Number.isInteger(d?.releaseMinuteLagos) ? d.releaseMinuteLagos : DEFAULT_SETTINGS.releaseMinuteLagos;
  const rawJamb = d?.jamb && typeof d.jamb === 'object' ? d.jamb : {};
  const rawWaecNeco = d?.waecNeco && typeof d.waecNeco === 'object' ? d.waecNeco : {};
  const settings = {
    jamb: { ...DEFAULT_SETTINGS.jamb, ...rawJamb, schedule: scheduleFromStored(rawJamb.schedule, legacyHour, legacyMinute) },
    waecNeco: { ...DEFAULT_SETTINGS.waecNeco, ...rawWaecNeco, schedule: scheduleFromStored(rawWaecNeco.schedule, legacyHour, legacyMinute) },
    compulsorySubjects: Array.isArray(d?.compulsorySubjects) && d.compulsorySubjects.length > 0 ? d.compulsorySubjects : DEFAULT_SETTINGS.compulsorySubjects,
    releaseHourLagos: Number.isInteger(d?.releaseHourLagos) ? d.releaseHourLagos : DEFAULT_SETTINGS.releaseHourLagos,
    releaseMinuteLagos: Number.isInteger(d?.releaseMinuteLagos) ? d.releaseMinuteLagos : DEFAULT_SETTINGS.releaseMinuteLagos,
    timezone: typeof d?.timezone === 'string' && d.timezone ? d.timezone : DEFAULT_SETTINGS.timezone,
    tallyShards: Number.isInteger(d?.tallyShards) ? d.tallyShards : DEFAULT_SETTINGS.tallyShards,
    // Batch 918: the countdown dates ride the same doc. A stored value wins
    // over the default, a stored null keeps the exam off the countdown, and
    // junk entries drop to the default.
    examDates: mergeExamDates(d?.examDates),
  };
  const value = { settings, stored: true };
  settingsCache = { at: Date.now(), value };
  return value;
}

// ---------------------------------------------------------------------------
// Batch 401: per-programme schedules. WAEC and NECO (and every single-paper
// exam) run the waecNeco block; everything else runs the JAMB block, the
// same split the freeze already uses. All times are Lagos wall clock.
// ---------------------------------------------------------------------------
export function scheduleFromStored(raw: unknown, legacyHour: number, legacyMinute: number): MockSchedule {
  const s = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown, fb: number): number => (Number.isInteger(v) ? (v as number) : fb);
  return {
    mocksPerDay: int(s.mocksPerDay, DEFAULT_SCHEDULE.mocksPerDay),
    windowStartHourLagos: int(s.windowStartHourLagos, legacyHour),
    windowStartMinuteLagos: int(s.windowStartMinuteLagos, legacyMinute),
    windowEndHourLagos: int(s.windowEndHourLagos, DEFAULT_SCHEDULE.windowEndHourLagos),
    windowEndMinuteLagos: int(s.windowEndMinuteLagos, DEFAULT_SCHEDULE.windowEndMinuteLagos),
    resultsHourLagos: int(s.resultsHourLagos, legacyHour),
    resultsMinuteLagos: int(s.resultsMinuteLagos, legacyMinute),
    resultsNextDay: typeof s.resultsNextDay === 'boolean' ? s.resultsNextDay : true,
    resultsMode: s.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',
  };
}

export function programmeScheduleKey(examType: string): 'jamb' | 'waecNeco' {
  return isSinglePaperExam(String(examType || '')) ? 'waecNeco' : 'jamb';
}

export function scheduleOf(settings: MockSettings, examType: string): MockSchedule {
  return settings[programmeScheduleKey(examType)].schedule;
}

// Lagos is UTC+1 with no daylight saving, so a Lagos wall-clock instant on
// a date is UTC midnight of that date plus (hour - 1) hours.
export function lagosInstantMs(ymd: string, hour: number, minute: number): number {
  return Date.parse(`${ymd}T00:00:00.000Z`) + (hour - 1) * 3600_000 + minute * 60_000;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Batch 404: the moment a mock's results come out. 'fixed' keeps the old
// model: the programme's results hour on the mock day or the morning after.
// 'unfixed' releases the moment the attempt window closes, the same day. The
// sweep, the manual release route and the student-side release times all read
// this one helper, so the three can never disagree.
export function mockReleaseDueMs(mockDate: string, sched: MockSchedule): number {
  if (sched.resultsMode === 'unfixed') return lagosInstantMs(String(mockDate), sched.windowEndHourLagos, sched.windowEndMinuteLagos);
  return lagosInstantMs(addDays(String(mockDate), sched.resultsNextDay ? 1 : 0), sched.resultsHourLagos, sched.resultsMinuteLagos);
}

export function formatLagosClock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function lagosClockFromIso(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const o: Record<string, string> = {};
  for (const p of parts) o[p.type] = p.value;
  return `${o.hour}:${o.minute}`;
}

function intIn(v: unknown, lo: number, hi: number, label: string): number {
  if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw httpError(400, `${label} must be a whole number from ${lo} to ${hi}.`);
  return v as number;
}

function validateSchedule(raw: any, label: string): MockSchedule {
  const s = raw || {};
  // Batch 404: 'unfixed' releases as soon as the attempt window closes;
  // anything else (and anything older) stays the fixed daily time.
  const resultsMode = s.resultsMode === 'unfixed' ? 'unfixed' : 'fixed';
  const startMin = intIn(s.windowStartHourLagos, 0, 23, `${label} window start hour`) * 60 + intIn(s.windowStartMinuteLagos, 0, 59, `${label} window start minute`);
  const endMin = intIn(s.windowEndHourLagos, 0, 23, `${label} window end hour`) * 60 + intIn(s.windowEndMinuteLagos, 0, 59, `${label} window end minute`);
  if (endMin <= startMin) throw httpError(400, `${label}: the attempt window must end after it starts.`);
  return {
    mocksPerDay: intIn(s.mocksPerDay, 1, 10, `${label} mocks per day`),
    windowStartHourLagos: intIn(s.windowStartHourLagos, 0, 23, `${label} window start hour`),
    windowStartMinuteLagos: intIn(s.windowStartMinuteLagos, 0, 59, `${label} window start minute`),
    windowEndHourLagos: intIn(s.windowEndHourLagos, 0, 23, `${label} window end hour`),
    windowEndMinuteLagos: intIn(s.windowEndMinuteLagos, 0, 59, `${label} window end minute`),
    resultsHourLagos: intIn(s.resultsHourLagos, 0, 23, `${label} results hour`),
    resultsMinuteLagos: intIn(s.resultsMinuteLagos, 0, 59, `${label} results minute`),
    // Batch 405: the release-day choice left the settings; results release
    // the morning after the mock's own day, at the fixed time.
    resultsNextDay: true,
    resultsMode,
  };
}

// Batch 316: the per-question clock. 0 (or empty) keeps the classic
// single-countdown mock; 5 to 600 seconds turns the per-question mode on.
function perQuestionSeconds(v: unknown, prevV: number | undefined, label: string): number {
  if (v === undefined || v === null || v === '') return Number(prevV ?? 0);
  if (Number(v) === 0) return 0;
  return intIn(v, 5, 600, label);
}

function validateSettingsBody(body: any, prev?: MockSettings): MockSettings {
  const jamb = body?.jamb || {};
  const waecNeco = body?.waecNeco || {};
  const compulsory = body?.compulsorySubjects;
  if (!Array.isArray(compulsory) || compulsory.length < 1 || compulsory.length > SUBJECTS_MAX) {
    throw httpError(400, 'Compulsory subjects must be a list of 1 to 12 subject names.');
  }
  const names = compulsory.map((x: unknown) => String(x ?? '').trim());
  if (names.some((n: string) => n.length < 1 || n.length > SUBJECT_MAX)) throw httpError(400, 'Each compulsory subject name must be 1 to 80 characters.');
  if (new Set(names.map((n: string) => n.toLowerCase())).size !== names.length) throw httpError(400, 'Compulsory subjects must not repeat.');
  const settings: MockSettings = {
    jamb: {
      durationMinutes: intIn(jamb.durationMinutes, 15, 360, 'JAMB duration'),
      // Batch 404: the compulsory fields left the settings card. They ride
      // along as legacy values (what the caller sends, else what is stored,
      // else the defaults) so nothing reading the old shape breaks.
      compulsorySubject: typeof jamb.compulsorySubject === 'string' && jamb.compulsorySubject.trim()
        ? String(jamb.compulsorySubject).trim().slice(0, SUBJECT_MAX)
        : String(prev?.jamb?.compulsorySubject || DEFAULT_SETTINGS.jamb.compulsorySubject),
      compulsoryCount: Number.isInteger(jamb.compulsoryCount)
        ? intIn(jamb.compulsoryCount, 1, COUNT_MAX, 'JAMB compulsory count')
        : Number(prev?.jamb?.compulsoryCount ?? DEFAULT_SETTINGS.jamb.compulsoryCount),
      otherCount: Number.isInteger(jamb.otherCount)
        ? intIn(jamb.otherCount, 1, COUNT_MAX, 'JAMB other-subject count')
        : Number(prev?.jamb?.otherCount ?? DEFAULT_SETTINGS.jamb.otherCount),
      subjectCount: intIn(jamb.subjectCount, 1, SUBJECTS_MAX, 'JAMB subject count'),
      scoreScale: intIn(jamb.scoreScale, 20, 2000, 'JAMB score scale'),
      perQuestionSeconds: perQuestionSeconds(jamb.perQuestionSeconds, prev?.jamb?.perQuestionSeconds, 'JAMB seconds per question'),
      schedule: validateSchedule(jamb.schedule, 'JAMB'),
    },
    waecNeco: {
      durationMinutes: intIn(waecNeco.durationMinutes, 15, 360, 'WAEC/NECO duration'),
      scoreScale: intIn(waecNeco.scoreScale, 10, 1000, 'WAEC/NECO score scale'),
      // Batch 911: "Subjects per mock" caps how many subjects a student
      // selects when attempting, and it now persists for every programme
      // block. Older stored docs carry none: the stored value, else the
      // default (no practical cap), keeps them working.
      subjectCount: Number.isInteger(waecNeco.subjectCount)
        ? intIn(waecNeco.subjectCount, 1, SUBJECTS_MAX, 'WAEC/NECO subject count')
        : Number(prev?.waecNeco?.subjectCount ?? DEFAULT_SETTINGS.waecNeco.subjectCount),
      perQuestionSeconds: perQuestionSeconds(waecNeco.perQuestionSeconds, prev?.waecNeco?.perQuestionSeconds, 'WAEC/NECO seconds per question'),
      schedule: validateSchedule(waecNeco.schedule, 'WAEC/NECO'),
    },
    compulsorySubjects: names,
    releaseHourLagos: intIn(body?.releaseHourLagos, 0, 23, 'Release hour'),
    releaseMinuteLagos: intIn(body?.releaseMinuteLagos, 0, 59, 'Release minute'),
    timezone: 'Africa/Lagos',
    // Batch 406: Tally shards left the settings card. It rides along as a
    // legacy value (what the caller sends, else what is stored, else the
    // default) so the score tally keeps its shard docs with no admin field.
    tallyShards: Number.isInteger(body?.tallyShards)
      ? intIn(body.tallyShards, 1, 8, 'Tally shards')
      : Number(prev?.tallyShards ?? DEFAULT_SETTINGS.tallyShards),
    // Batch 918: the exam countdown dates travel in the same body. Absent
    // rides along as the stored value (else the defaults) so older callers
    // that never send the block keep their dates.
    examDates: validateExamDatesBody(body?.examDates, prev),
  };
  return settings;
}

// ---------------------------------------------------------------------------
// Batch 918: the exam countdown. One date per exam programme in the registry,
// the day its papers begin, TOS-owned like every mock setting. The student
// app turns the exams a student registered for into a once-a-day countdown.
// ---------------------------------------------------------------------------

export function isExamDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// The tolerant read: valid YYYY-MM-DD values and deliberate nulls (Not set)
// ride through, junk drops so a bad write can never break the countdown.
export function mergeExamDates(raw: unknown): Record<string, string | null> {
  const out: Record<string, string | null> = { ...DEFAULT_SETTINGS.examDates };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const name = String(k ?? '').trim();
    if (!name || name.length > 40) continue;
    if (v === null) { out[name] = null; continue; }
    if (isExamDate(v)) out[name] = v;
  }
  return out;
}

// The strict write: the settings POST either sends a clean map or omits the
// block; anything malformed fails loudly instead of quietly corrupting.
function validateExamDatesBody(raw: unknown, prev?: MockSettings): Record<string, string | null> {
  if (raw == null) return prev?.examDates ? mergeExamDates(prev.examDates) : { ...DEFAULT_SETTINGS.examDates };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw httpError(400, 'Exam start dates must be a list of exam names with dates.');
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 40) throw httpError(400, 'Too many exam start dates.');
  const out: Record<string, string | null> = {};
  for (const [k, v] of entries) {
    const name = String(k ?? '').trim();
    if (!name || name.length > 40) throw httpError(400, 'Each exam name must be 1 to 40 characters.');
    if (v === null || v === '') { out[name] = null; continue; }
    if (!isExamDate(v)) throw httpError(400, 'Each exam start date must be a real date (YYYY-MM-DD).');
    out[name] = v as string;
  }
  return out;
}

// The student-facing countdown list: every exam with a start date, soonest
// first. Days-only math lives on the student device against its own clock.
export function countdownExams(settings: MockSettings): Array<{ name: string; date: string }> {
  const rows: Array<{ name: string; date: string }> = [];
  for (const [name, date] of Object.entries(settings.examDates || {})) {
    if (isExamDate(date)) rows.push({ name, date });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Freezing: build the frozen paper (questions and options only) and the
// server-only key from the mock stream of the question bank.
// ---------------------------------------------------------------------------
export interface PaperQuestion {
  id: string;
  subject: string;
  topic: string;
  year: number | null;
  text: string;
  options: string[];
  imageLink: string;
  // The essay part rides the same frozen paper: no options, a typed answer,
  // and the essay's own total the AI marker needs.
  type?: 'mcq' | 'essay';
  marks?: number;
}

export interface KeyItem {
  id: string;
  correct: string;
  explanation: string;
  subject: string;
  topic: string;
  // Essay rows carry their total and marking guide for the AI marker; the
  // MCQ key never reads them.
  type?: 'mcq' | 'essay';
  marks?: number;
  markingGuide?: string;
}


// Question options are stored as { key, text } objects (A to D); the paper
// carries the option texts in that order. Plain strings are accepted too.
export function optionTexts(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((o: any) => String((o && typeof o === 'object' ? (o.text ?? o.value ?? '') : (o ?? ''))).trim());
}

function shuffle<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function pickRandom(subject: string, count: number, examKeys: string[]): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  // Batch 1028: the separate mock bank retires; the objective draw pulls the
  // shared practice bank, hard questions first and easy only to top up, the
  // same shelf the automated generators read. Essays still draw from the
  // practice bank's essay shelf (pickEssays below).
  const hard = await practicePoolRows(subject, examKeys, 'hard');
  const easy = await practicePoolRows(subject, examKeys, 'easy');
  if (hard.length + easy.length < count) {
    throw httpError(409, `Not enough published practice questions for "${subject}": ${hard.length + easy.length} available, ${count} needed.`);
  }
  const docs = [
    ...shuffle(hard).slice(0, count),
    ...shuffle(easy).slice(0, Math.max(0, count - hard.length)),
  ];
  const paper: PaperQuestion[] = [];
  const key: KeyItem[] = [];
  for (const d of docs) {
    paper.push({
      id: d.id,
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
      year: typeof d.year === 'number' ? d.year : null,
      text: String(d.text || ''),
      options: optionTexts(d.options),
      imageLink: String(d.imageLink || ''),
    });
    key.push({
      id: d.id,
      correct: String(d.correct || ''),
      explanation: String(d.explanation || ''),
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
    });
  }
  return { paper: shuffle(paper), key };
}

// Batch 317: the essay part draws from the SHARED practice bank, never a
// second mock bank (the user's ruling). Published practice essays marked
// use=both or use=practice serve the mock; assessment-only essays stay in
// assessments. The freeze pulls them once, so the paper carries the essays
// and the key carries each essay's total and marking guide for the AI marker.
async function pickEssays(subject: string, count: number, examKeys: string[]): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  if (count < 1) return { paper: [], key: [] };
  const snap = await adminDb
    .collection(QB_QUESTIONS)
    .where('kind', '==', 'practice')
    .where('type', '==', 'essay')
    .where('status', '==', 'published')
    .where('subject', '==', subject)
    .where('examType', 'in', examKeys.slice(0, 10))
    .get();
  const eligible = snap.docs.filter((d) => {
    const use = String((d.data() as Record<string, unknown>).use || 'both');
    return use !== 'assessment';
  });
  if (eligible.length > QB_SCAN_CAP) throw httpError(413, `Too many essay questions for "${subject}" to pick from; trim the bank.`);
  if (eligible.length < count) {
    throw httpError(409, `Not enough published essay questions in the practice bank for "${subject}": ${eligible.length} available, ${count} needed.`);
  }
  const docs = shuffle(eligible).slice(0, count);
  const paper: PaperQuestion[] = [];
  const key: KeyItem[] = [];
  for (const doc of docs) {
    const d = doc.data() as any;
    const marks = Number(d.marks) > 0 ? Number(d.marks) : 20;
    paper.push({
      id: doc.id,
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
      year: typeof d.year === 'number' ? d.year : null,
      text: String(d.text || ''),
      options: [],
      imageLink: String(d.imageLink || ''),
      type: 'essay',
      marks,
    });
    key.push({
      id: doc.id,
      correct: '',
      explanation: '',
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
      type: 'essay',
      marks,
      markingGuide: String(d.markingGuide || ''),
    });
  }
  return { paper: shuffle(paper), key };
}

async function uploadPrivatePaper(
  mockId: string,
  doc: { examType: string; date: string; durationMinutes: number; questionCount: number; scoreScale: number; questions: PaperQuestion[] },
): Promise<{ publicId: string; version: string; uploadedAt: string }> {
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '');
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '');
  if (!cloud || !apiKey || !apiSecret) {
    throw httpError(500, 'The private paper file could not be stored: Cloudinary credentials are missing on the server. The mock was not scheduled.');
  }
  const publicId = `tos/mock-papers/${mockId}`;
  const timestamp = Math.floor(Date.now() / 1000);
  // Signed-upload signature: the request params below, sorted alphabetically,
  // joined as key=value with &, with the API secret appended, hashed SHA-1 hex.
  const toSign = ['overwrite=true', `public_id=${publicId}`, `timestamp=${timestamp}`, 'type=authenticated'].join('&') + apiSecret;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');
  const form = new FormData();
  const payload = Buffer.from(JSON.stringify(doc), 'utf8').toString('base64');
  form.append('file', `data:application/json;charset=utf-8;base64,${payload}`);
  form.append('overwrite', 'true');
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('type', 'authenticated');
  form.append('api_key', apiKey);
  form.append('signature', signature);
  let resp: any = null;
  try {
    resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/raw/upload`, { method: 'POST', body: form });
  } catch (err: any) {
    throw httpError(502, `The private paper file could not be stored (the upload did not go through): ${err?.message || err}. The mock was not scheduled.`);
  }
  const data = (await resp.json().catch(() => null)) as any;
  if (!resp.ok || !data || !data.public_id || !data.version) {
    const detail = data?.error?.message ? ` (${data.error.message})` : '';
    throw httpError(502, `The private paper file could not be stored${detail}. The mock was not scheduled.`);
  }
  return { publicId: String(data.public_id), version: String(data.version), uploadedAt: new Date().toISOString() };
}


// Removing the private paper file when a Scheduled mock is cancelled or
// voided, so no frozen paper lingers for a mock that never runs. Best effort:
// the file is authenticated (no URL reaches it without a signature), so a
// failed delete never blocks or endangers the cancel/void; it is audited.
async function destroyPrivatePaper(mockId: string): Promise<boolean> {
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '');
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '');
  if (!cloud || !apiKey || !apiSecret) return false;
  const publicId = `tos/mock-papers/${mockId}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = [`public_id=${publicId}`, `timestamp=${timestamp}`].join('&') + apiSecret;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');
  const form = new FormData();
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('api_key', apiKey);
  form.append('signature', signature);
  try {
    const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/raw/destroy`, { method: 'POST', body: form });
    const data = (await resp.json().catch(() => null)) as any;
    return Boolean(resp.ok && data?.result === 'deleted' || data?.result === 'not found');
  } catch {
    return false;
  }
}

// Batch 334, piece 2: the freeze core. The schedule route and the daily
// generator share one path: build the frozen paper and key, upload the
// private paper file, then write the papers, keys and scheduled day
// documents. The schedule route keeps its own checks (draft only, not in
// the past); the generator pre-checks and calls this directly.
// Batch 1031: the programme's total time reads live from mockSettings, so a
// settings change lands on the student and facility-admin surfaces the moment
// it saves. The mock's own frozen value only backs the read when the settings
// carry none.
export function liveDurationMinutes(settings: MockSettings, examType: string, doc: any): number {
  const live = isSinglePaperExam(String(examType || ''))
    ? Number((settings as any)?.waecNeco?.durationMinutes || 0)
    : Number((settings as any)?.jamb?.durationMinutes || 0);
  if (Number.isFinite(live) && live > 0) return live;
  return Number(doc?.durationMinutes || 0);
}

export async function freezeScheduledMock(mock: any, caller: { uid: string }): Promise<{ ok: true; id: string; questionCount: number; durationMinutes: number; dates: string[] }> {
  const { settings } = await readSettings();
  // JAMB keeps its own settings shape; single-paper exams run the
  // WAEC/NECO shape; every other registered exam follows the JAMB shape
  // until per-exam settings arrive.
  const singlePaper = isSinglePaperExam(String(mock.examType || ''));
  const durationMinutes = singlePaper ? settings.waecNeco.durationMinutes : settings.jamb.durationMinutes;
  const scoreScale = singlePaper ? settings.waecNeco.scoreScale : settings.jamb.scoreScale;
  // Batch 316: the per-question clock freezes with the paper like every
  // other value the mock needs; changing settings never alters a
  // scheduled mock.
  const perQuestionSeconds = singlePaper ? settings.waecNeco.perQuestionSeconds : settings.jamb.perQuestionSeconds;
  // Batch 401: the programme's daily schedule freezes with the paper, so
  // a scheduled mock keeps its own window and results time even if the
  // settings change later. Mocks frozen before this batch carry no
  // schedule and fall back to the settings at read time.
  const schedule = scheduleOf(settings, String(mock.examType || ''));
  const examKeys = examCandidateKeysOf(String(mock.examType || 'jamb'));
  const allSubjects: SubjectSpec[] = mock.subjects || [];
  const nowIso = new Date().toISOString();
  // Batch 926: the day documents follow the mock's own id shape: a
  // legacy mock keeps mock-<date> on every day it covers, a programme-
  // scoped mock carries mock-<date>-<examKey>.
  const mockKey = examKeyOf(mock.examType);
  const legacyShape = !mockKey || String(mock.id || '') === `mock-${String(mock.date || '')}`;
  const dates: string[] = Array.isArray(mock.dates) && mock.dates.length > 0
    ? mock.dates.map((d: unknown) => String(d))
    : [String(mock.date)];
  if (dates[0] < lagosToday()) throw httpError(400, 'The mock date is in the past.');
  const batch = adminDb.batch();
  let totalQuestions = 0;
  for (const d of dates) {
    const childId = legacyShape ? `mock-${d}` : `mock-${d}-${mockKey}`;
    // Batch 925: the day's own exam time. A day the admin timed opens at
    // its own hour and minute (still inside the day, still Lagos); every
    // other day keeps the programme's default window start.
    const dayTime = (mock.dayTimes && typeof mock.dayTimes === 'object' ? (mock.dayTimes as Record<string, { hour: number; minute: number }>)[d] : null) || null;
    const childSchedule = dayTime
      ? { ...schedule, windowStartHourLagos: Math.max(0, Math.min(23, Math.trunc(Number(dayTime.hour) || 0))), windowStartMinuteLagos: Math.max(0, Math.min(59, Math.trunc(Number(dayTime.minute) || 0))) }
      : schedule;
    const daySubjects = allSubjects.filter((s) => (s.date || mock.date) === d);
    if (daySubjects.length < 1) throw httpError(409, `No subject is set for ${d}.`);
    const paper: PaperQuestion[] = [];
    const key: KeyItem[] = [];
    for (const s of daySubjects) {
      const mcq = mock.questionSource === 'picked'
        ? await pickPicked(s.subject, (s.questionIds || []).slice(0, QUESTION_IDS_MAX), examKeys)
        : mock.questionSource === 'automation'
          ? await pickAutomationMockQuestions(s.subject, s.count, examKeys, d)
          : await pickRandom(s.subject, s.count, examKeys);
      paper.push(...mcq.paper);
      key.push(...mcq.key);
      // Batch 317: the essay part draws from the shared practice bank at
      // freeze, picked mocks included (hand-picked ids stay MCQ-only).
      const essayCount = Number(s.essay) || 0;
      if (essayCount > 0) {
        const essays = await pickEssays(s.subject, essayCount, examKeys);
        paper.push(...essays.paper);
        key.push(...essays.key);
      }
    }
    const expected = daySubjects.reduce((sum, s) => sum + s.count + (Number(s.essay) || 0), 0);
    if (paper.length !== expected) {
      throw httpError(409, `Freeze built ${paper.length} questions for ${d} but the mock declares ${expected}. Nothing was written.`);
    }
    totalQuestions += paper.length;
    // MB1 Step 2: the paper itself is stored privately (authenticated
    // Cloudinary asset, questions and options only) before anything is
    // written to Firestore, so a failed upload never leaves a half-scheduled
    // mock. The upload overwrites the same public id, so re-scheduling a
    // date whose earlier mock was cancelled replaces the stale file.
    const paperFile = await uploadPrivatePaper(childId, {
      examType: mock.examType,
      date: d,
      durationMinutes,
      questionCount: paper.length,
      scoreScale,
      questions: paper,
    });
    batch.set(adminDb.collection(MOCK_PAPERS).doc(childId), {
      mockId: childId,
      examType: mock.examType,
      date: d,
      durationMinutes,
      questionCount: paper.length,
      scoreScale,
      questions: paper,
    });
    // Server-only marking key: correct answers and explanations. Stored in
    // mockKeys, deny-all for browsers, read only by the marking code.
    batch.set(adminDb.collection(MOCK_KEYS).doc(childId), {
      mockId: childId,
      examType: mock.examType,
      date: d,
      items: key,
    });
    const child = {
      id: childId,
      examType: mock.examType,
      examQuestionType: mock.examQuestionType || null,
      // Batch 1010: the frozen doc stores the CLEAN title for an automation
      // draft. This used to write the display title ("Live JAMB mock"), and
      // every later read prepended "Live " again, so the title read
      // "Live Live JAMB mock" on the student's day card. liveMockTitle stays
      // the read-side rule.
      title: isAutomatedMockDoc(mock) ? cleanMockTitle(mock.title) : String(mock.title || ''),
      date: d,
      dates,
      // Batch 405: multi-day mocks link their days by group id (the
      // draft's id), so cancel and void reach every day at once.
      groupId: dates.length > 1 ? String(mock.id || '') : null,
      status: 'scheduled' as MockStatus,
      questionSource: mock.questionSource || 'random',
      subjects: daySubjects,
      // MB1 Step 2: the ids the paper froze, kept on the mock itself so the
      // bank's lock gate and the hub's locked count never read whole papers.
      frozenQuestionIds: paper.map((q) => q.id),
      paperFilePublicId: paperFile.publicId,
      paperFileVersion: paperFile.version,
      paperFileUploadedAt: paperFile.uploadedAt,
      durationMinutes,
      questionCount: paper.length,
      scoreScale,
      perQuestionSeconds,
      schedule: childSchedule,
      tallyShards: settings.tallyShards,
      createdAt: mock.createdAt || nowIso,
      createdBy: mock.createdBy || caller.uid,
      frozenAt: nowIso,
      frozenBy: caller.uid,
      updatedAt: nowIso,
      updatedBy: caller.uid,
      // Batch 334: the daily generator marks its own mocks, so the console
      // and the sweeps can tell them apart from a hand-built one.
      automated: mock.automated === true,
    };
    if (childId === String(mock.id || '')) batch.update(adminDb.collection(MOCKS).doc(childId), child as any);
    else batch.set(adminDb.collection(MOCKS).doc(childId), child as any);
  }
  // Batch 405: a draft whose first date moved (the dates were edited)
  // leaves its old doc behind; the children cover the real dates, so the
  // stale draft doc goes away.
  if (String(mock.id || '') !== (legacyShape ? `mock-${dates[0]}` : `mock-${dates[0]}-${mockKey}`)) batch.delete(adminDb.collection(MOCKS).doc(String(mock.id || '')));
  await batch.commit();
  void audit({ area: 'mocks', action: 'schedule', mockId: String(mock.id || ''), by: caller.uid, questionCount: totalQuestions, days: dates.length });
  return { ok: true, id: String(mock.id || ''), questionCount: totalQuestions, durationMinutes, dates };
}

// Batch 334: the automated draw, served by the generator module. Loaded
// through a dynamic import so the generator and this file can need each
// other without a module cycle.
async function pickAutomationMockQuestions(subject: string, count: number, examKeys: string[], dayKey: string): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  // Batch 335: JAMB keeps the practice-hard draw; WAEC and NECO ride the
  // cycle draw from the published WAEC/NECO bank, seeded per programme and
  // day so the two programmes never show the same paper.
  if (!examKeys.includes('jamb')) {
    const cyc: any = await import('./mockAutomationCycle');
    return cyc.pickCycleMockMcq(subject, count, examKeys, dayKey);
  }
  const mod: any = await import('./mockAutomationDaily');
  if (normName(subject) === 'use of english') return mod.pickUseOfEnglish(subject, count, examKeys, dayKey);
  return mod.pickPracticeHardMcq(subject, count, examKeys, dayKey);
}

async function pickPicked(subject: string, ids: string[], examKeys: string[]): Promise<{ paper: PaperQuestion[]; key: KeyItem[] }> {
  const paper: PaperQuestion[] = [];
  const key: KeyItem[] = [];
  for (const id of ids) {
    const doc = await adminDb.collection(QB_QUESTIONS).doc(id).get();
    if (!doc.exists) throw httpError(409, `Question ${id} no longer exists.`);
    const d = doc.data() as any;
    if (String(d.kind || '') !== 'mock' || String(d.status || '') !== 'published') {
      throw httpError(409, `Question ${id} is not a published mock question.`);
    }
    if (String(d.type || 'mcq') === 'essay') {
      throw httpError(409, `Question ${id} is an essay question. Hand-picked ids stay tied to the MCQ part; the essay part draws from the practice bank.`);
    }
    if (String(d.subject || '') !== subject) {
      throw httpError(409, `Question ${id} belongs to "${String(d.subject || '')}", not "${subject}".`);
    }
    if (!examCandidateKeysOf(String(d.examType || 'jamb')).some((k) => examKeys.includes(k))) {
      throw httpError(409, `Question ${id} belongs to a different exam's bank (${String(d.examType || 'jamb')}).`);
    }
    paper.push({
      id: doc.id,
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
      year: typeof d.year === 'number' ? d.year : null,
      text: String(d.text || ''),
      options: optionTexts(d.options),
      imageLink: String(d.imageLink || ''),
    });
    key.push({
      id: doc.id,
      correct: String(d.correct || ''),
      explanation: String(d.explanation || ''),
      subject: String(d.subject || subject),
      topic: String(d.topic || ''),
    });
  }
  return { paper: shuffle(paper), key };
}

// The tally bump the submit route (student-side piece) will call. Atomic
// increment, never a transaction, and sharded across the mock's stored shard
// count so a busy score never hits a per-document write limit. set+merge
// creates the shard doc on first bump.
export async function bumpMockTally(mockId: string, score: number, shards: number): Promise<void> {
  const shard = Math.floor(Math.random() * Math.max(1, shards));
  const ref = adminDb.collection('mockScoreTally').doc(`${mockId}__s${score}__k${shard}`);
  await ref.set(
    { mockId, score, count: FieldValue.increment(1), updatedAt: new Date().toISOString() },
    { merge: true },
  );
}

// ---------------------------------------------------------------------------
// Series builder (M4): a WAEC/NECO series is a calendar of single-subject
// papers, twice a month, cycling through the subjects with every compulsory
// subject from settings included. Nothing hard-coded: the compulsory list
// comes from mockSettings, and the cadence days and subject rotation are
// chosen by TOS staff for each series.
// ---------------------------------------------------------------------------
const pad2 = (n: number) => String(n).padStart(2, '0');

function shiftMonthStr(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

interface SeriesRequest {
  start: string;
  days: number[];
  months: number;
  subjects: string[];
  count: number;
  titlePrefix: string;
}

function parseSeriesRequest(body: any, settings: MockSettings): SeriesRequest {
  const start = parseDate(body?.start);
  const rawDays = Array.isArray(body?.cadenceDays) ? body.cadenceDays : [];
  if (rawDays.length !== 2) throw httpError(400, 'Pick exactly two days of the month for the papers.');
  const days = [...new Set(rawDays.map((d: unknown) => Number(d)))] as number[];
  if (days.length !== 2 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 28)) {
    throw httpError(400, 'The two cadence days must be different days between the 1st and the 28th.');
  }
  days.sort((x, y) => x - y);
  const months = body?.months;
  if (!Number.isInteger(months) || months < 1 || months > 12) throw httpError(400, 'Series length must be 1 to 12 months.');
  const subjects = Array.isArray(body?.subjects) ? body.subjects.map((x: unknown) => String(x ?? '').trim()) : [];
  if (subjects.length < 1 || subjects.length > SUBJECTS_MAX) throw httpError(400, 'List 1 to 9 subjects for the series rotation.');
  if (subjects.some((x: string) => x.length < 1 || x.length > SUBJECT_MAX)) throw httpError(400, 'Each subject name must be 1 to 80 characters.');
  if (new Set(subjects.map((x: string) => x.toLowerCase())).size !== subjects.length) throw httpError(400, 'Subjects must not repeat in the rotation.');
  const missing = settings.compulsorySubjects.filter((c) => !subjects.some((x: string) => sameSubject(x, c)));
  if (missing.length > 0) throw httpError(400, `The series must cover every compulsory subject. Missing: ${missing.join(', ')}.`);
  const count = body?.count;
  if (!Number.isInteger(count) || count < 1 || count > COUNT_MAX) throw httpError(400, 'Questions per paper must be a whole number from 1 to 500.');
  const titlePrefix = body?.titlePrefix ? String(body.titlePrefix).trim().slice(0, 80) : '';
  return { start, days, months, subjects, count, titlePrefix };
}

function buildSeriesPlan(req: SeriesRequest): Array<{ date: string; subject: string; title: string }> {
  const papers: Array<{ date: string; subject: string; title: string }> = [];
  let idx = 0;
  for (let i = 0; i < req.months; i += 1) {
    const ym = shiftMonthStr(req.start.slice(0, 7), i);
    for (const d of req.days) {
      const date = `${ym}-${pad2(d)}`;
      if (date < req.start) continue;
      const subject = req.subjects[idx % req.subjects.length];
      idx += 1;
      papers.push({ date, subject, title: req.titlePrefix ? `${req.titlePrefix} · ${subject}` : subject });
    }
  }
  if (papers.length < req.subjects.length) {
    throw httpError(400, `The series has only ${papers.length} papers but ${req.subjects.length} subjects to cover. Add a month or fewer subjects.`);
  }
  return papers;
}

// Which dates in the plan already hold a mock: one month query per affected
// month, at most twelve. Returns status per date ('' when free).
// Batch 926: the series plans one programme's papers, so an existing mock
// only blocks a date when it serves the SAME exam programme; a JAMB mock on
// the date never blocks the WAEC series.
async function existingStatuses(papers: Array<{ date: string }>, examType?: unknown): Promise<Record<string, string>> {
  const key = examType === undefined ? '' : examKeyOf(examType);
  const months = new Set(papers.map((p) => p.date.slice(0, 7)));
  const out: Record<string, string> = {};
  for (const ym of months) {
    const snap = await adminDb
      .collection(MOCKS)
      .where('date', '>=', `${ym}-01`)
      .where('date', '<=', `${ym}-31`)
      .get();
    for (const doc of snap.docs) {
      const d = doc.data() as any;
      if (key && examKeyOf(d?.examType) !== key) continue;
      out[String(d.date)] = String(d.status || '');
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Routes. TOS staff only, on the server.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// M5b: the username register. One doc per claimed leaderboard username, the
// doc id being the username lowercased, so uniqueness is structural and
// case-insensitive. Boards keep the username snapshot they were built with:
// resetting a username never rewrites a past board.
// ---------------------------------------------------------------------------
const USERNAME_RE = /^[A-Za-z0-9_]{4,16}$/;
const USERNAME_LIST_CAP = 100;

function entryView(d: any): Record<string, unknown> {
  const data = d.data ? d.data() : d;
  return {
    username: String(data?.username || d.id),
    studentId: String(data?.studentId || ''),
    studentName: String(data?.studentName || ''),
    centreId: String(data?.centreId || ''),
    updatedAt: String(data?.updatedAt || ''),
  };
}

async function findStudentUsernameDocs(studentId: string) {
  const snap = await adminDb.collection(USERNAMES).where('studentId', '==', studentId).limit(5).get();
  return snap.docs;
}

export function registerMockRoutes(app: express.Express): void {
  // Batch 918: the exam countdown, read-only and public like the exam
  // registry. Every exam with a start date rides out; the student app turns
  // the ones the student registered for into the once-a-day splash. Reads
  // nothing per-facility and writes nothing.
  app.get('/api/public/exam-countdown', async (req, res) => {
    try {
      const { settings } = await readSettings();
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, exams: countdownExams(settings) });
    } catch (error: any) {
      console.error('[mocks] exam countdown read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the exam countdown.' });
    }
  });

  // Settings: read (defaults served when nothing is stored yet; a GET never
  // writes) and replace with validation.
  app.get('/api/tos/mocks/settings', async (req, res) => {
    try {
      requireTos(req);
      const { settings, stored } = await readSettings();
      res.json({ ok: true, settings, stored });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] settings read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load mock settings.' });
    }
  });

  app.post('/api/tos/mocks/settings', async (req, res) => {
    try {
      const caller = requireTos(req);
      const prev = (await readSettings()).settings;
      const settings = validateSettingsBody(req.body || {}, prev);
      settingsCache = null;
      await adminDb.collection(MOCK_SETTINGS).doc('global').set({
        ...settings,
        updatedAt: new Date().toISOString(),
        updatedBy: caller.uid,
      });
      void audit({ area: 'mocks', action: 'settings', by: caller.uid });
      res.json({ ok: true, settings });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] settings write failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save mock settings.' });
    }
  });

  // -----------------------------------------------------------------------

  // -----------------------------------------------------------------------
  // Batch 333, piece 1: the mock automation. One place where TOS switches
  // the year-round cycle on: JAMB daily, WAEC and NECO on a shared two-week
  // Monday grid. The grid is computed, never stored: the same (anchor,
  // cycle, salt, majors) always builds the same arrangement, so every
  // reader of a cycle agrees without a write. The only write here is the
  // settings document, and only from the TOS console; a GET never writes.
  // Facility admins and tutors see the results read-only.
  // -----------------------------------------------------------------------

  const MOCK_AUTOMATION = 'mockAutomation'; // doc id 'global'

  let automationCache: { at: number; settings: AutomationSettings; stored: boolean } | null = null;
  async function readAutomationSettings(): Promise<{ settings: AutomationSettings; stored: boolean }> {
    if (automationCache && Date.now() - automationCache.at < 60_000) return automationCache;
    let stored = false;
    let raw: unknown = null;
    try {
      const snap = await adminDb.collection(MOCK_AUTOMATION).doc('global').get();
      if (snap.exists) {
        stored = true;
        raw = snap.data();
      }
    } catch (error: any) {
      // A read failure never blocks the console: defaults serve, a GET
      // still never writes.
      console.error('[mocks] automation settings read failed:', error?.message || error);
    }
    const settings = raw ? normalizeAutomationSettings(raw) : DEFAULT_AUTOMATION_SETTINGS;
    automationCache = { at: Date.now(), settings, stored };
    return automationCache;
  }

  // The WAEC/NECO arranger reads the registry subjects, so a subject added
  // to the registry flows into the next cycle automatically.
  async function waecNecoArrangerSubjects(): Promise<AutomationSubject[]> {
    const exams = await loadExamRegistry();
    const entry = exams.find((e) => e.key === 'waec') || exams.find((e) => e.key === 'neco') || exams.find((e) => e.key === 'waec_neco');
    const raw = Array.isArray(entry?.subjects) ? (entry!.subjects as unknown[]) : [];
    return raw
      .map((s: unknown) => {
        if (typeof s === 'string') return { name: s, departments: [] as string[] };
        const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const name = String(o.name || '');
        const departments = Array.isArray(o.departments)
          ? (o.departments as unknown[]).map(String)
          : (o.department ? [String(o.department)] : []);
        return { name, departments };
      })
      .filter((s: AutomationSubject) => s.name.trim().length > 0);
  }

  function cycleGrids(settings: AutomationSettings, subjects: AutomationSubject[]): { grid: AutomationCycleGrid | null; nextGrid: AutomationCycleGrid | null } {
    if (!settings.waecNeco.enabled || subjects.length === 0) return { grid: null, nextGrid: null };
    const build = (cycleIndex: number) =>
      buildCycleGrid(subjects, settings.waecNeco.anchorMonday, cycleIndex, settings.waecNeco.salt, settings.waecNeco.majors);
    const current = cycleForDate(settings.waecNeco.anchorMonday, lagosToday()).cycleIndex;
    return { grid: build(current), nextGrid: build(current + 1) };
  }

  app.get('/api/tos/mocks/automation', async (req, res) => {
    try {
      requireTos(req);
      const { settings, stored } = await readAutomationSettings();
      const subjects = await waecNecoArrangerSubjects();
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, settings, stored, subjects: subjects.map((s) => s.name), ...cycleGrids(settings, subjects) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] automation read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the mock automation.' });
    }
  });

  app.post('/api/tos/mocks/automation', async (req, res) => {
    try {
      const caller = requireTos(req);
      const settings = normalizeAutomationSettings(req.body || {});
      const subjects = await waecNecoArrangerSubjects();
      const known = new Set(subjects.map((s) => normName(s.name)));
      const unknown = settings.waecNeco.majors.filter((m) => known.size > 0 && !known.has(normName(m)));
      if (unknown.length > 0) {
        return res.status(400).json({ error: `Unknown major subjects: ${unknown.join(', ')}. Pick majors from the WAEC/NECO registry.` });
      }
      automationCache = null;
      await adminDb.collection(MOCK_AUTOMATION).doc('global').set({
        ...settings,
        updatedAt: new Date().toISOString(),
        updatedBy: caller.uid,
      });
      void audit({ area: 'mocks', action: 'automation', by: caller.uid });
      res.json({ ok: true, settings, ...cycleGrids(settings, subjects) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] automation write failed:', error?.message || error);
      res.status(500).json({ error: error?.message || 'Could not save the mock automation.' });
    }
  });

  // Reshuffle: the coming cycle takes a fresh arrangement on demand. The
  // seed moves, nothing else changes.
  app.post('/api/tos/mocks/automation/reshuffle', async (req, res) => {
    try {
      const caller = requireTos(req);
      const { settings } = await readAutomationSettings();
      const next = normalizeAutomationSettings({ ...settings, waecNeco: { ...settings.waecNeco, salt: settings.waecNeco.salt + 1 } });
      automationCache = null;
      await adminDb.collection(MOCK_AUTOMATION).doc('global').set({
        ...next,
        updatedAt: new Date().toISOString(),
        updatedBy: caller.uid,
      });
      void audit({ area: 'mocks', action: 'automation-reshuffle', by: caller.uid });
      const subjects = await waecNecoArrangerSubjects();
      res.json({ ok: true, settings: next, ...cycleGrids(next, subjects) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] automation reshuffle failed:', error?.message || error);
      res.status(500).json({ error: 'Could not reshuffle the cycle.' });
    }
  });

  // Batch 334, piece 2: a manual run of the daily generator. The same pass
  // the hourly sweep runs, bounded to the HTTP timeout so the console always
  // gets an answer; the sweep finishes the rest of the week.
  app.post('/api/tos/mocks/automation/generate', async (req, res) => {
    try {
      requireTos(req);
      const { runAutomationDailySweep } = await import('./mockAutomationDaily');
      // Batch 949: clearCancelled lets this one pass also rebuild cancelled
      // or void leftovers; the normal run never touches them.
      const result = await runAutomationDailySweep({ budgetMs: 45_000, clearCancelled: req.body?.clearCancelled === true });
      res.json(result);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] automation generate failed:', error?.message || error);
      res.status(500).json({ error: 'The generator could not run.' });
    }
  });

  // Batch 335: the WAEC/NECO cycle generator, same shape as the daily one.
  app.post('/api/tos/mocks/automation/generate-cycle', async (req, res) => {
    try {
      requireTos(req);
      const { runAutomationCycleSweep } = await import('./mockAutomationCycle');
      const result = await runAutomationCycleSweep({ budgetMs: 90_000 });
      res.json(result);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] automation cycle generate failed:', error?.message || error);
      res.status(500).json({ error: 'The cycle generator could not run.' });
    }
  });

  // M5b: the leaderboard view and the username register tools.
  // -----------------------------------------------------------------------

  // Board: the released leaderboard for one mock, usernames only. A GET
  // never writes.
  app.get('/api/tos/mocks/:id/board', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params.id || '').trim();
      const mockSnap = await adminDb.collection(MOCKS).doc(id).get();
      if (!mockSnap.exists) throw httpError(404, 'Mock not found.');
      const mock = mockSnap.data() as any;
      if (String(mock.status) === 'void') throw httpError(409, 'This mock was voided; its board is hidden.');
      if (String(mock.status) !== 'released') throw httpError(409, `Results are not out yet (this mock is ${mock.status}).`);
      const boardSnap = await adminDb.collection(MOCK_LEADERBOARDS).doc(id).get();
      if (!boardSnap.exists) throw httpError(404, 'No board has been built for this mock yet.');
      const b = boardSnap.data() as any;
      res.json({
        ok: true,
        mock: { id, title: liveMockTitle(mock), date: mock.date, examType: mock.examType, status: mock.status },
        board: {
          releasedAt: b.releasedAt || null,
          totalAttempts: Number.isInteger(b.totalAttempts) ? b.totalAttempts : null,
          entries: Array.isArray(b.entries) ? b.entries : [],
          lastEntryScore: b.lastEntryScore ?? null,
        },
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] board read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the leaderboard.' });
    }
  });

  // Batch 403: the TOS console's programme leaderboard. One live board per
  // exam programme: the best released score per username across the
  // programme's released mocks. Only released boards feed it, so the console
  // sees exactly what students can see. A GET never writes.
  app.get('/api/tos/mocks/leaderboard', async (req, res) => {
    try {
      requireTos(req);
      const exam = String(req.query.exam || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{1,32}$/.test(exam)) throw httpError(400, 'Name the exam programme.');
      // Batch 973: the console board carries the same three filters the
      // student board does. Daily lands on the newest released day that
      // actually has names; Weekly and Monthly rebuild the window from the
      // first attempts the same way the student board does. No window named
      // keeps the all-time best-of board below.
      const window = ['daily', 'weekly', 'monthly'].includes(String(req.query.window || ''))
        ? (String(req.query.window) as 'daily' | 'weekly' | 'monthly')
        : '';
      if (window === 'weekly' || window === 'monthly') {
        const { buildWindowBoard, fillWindowFaces } = await import('./studentMockRoutes');
        const win = await buildWindowBoard(window, { programme: exam, meUid: '' });
        await fillWindowFaces(win);
        return res.json({ ok: true, window, start: win.start, end: win.end, released: win.released, entries: win.entries, totalAttempts: win.totalAttempts });
      }
      if (window === 'daily') {
        const { latestReleasedBoardDay } = await import('./studentMockRoutes');
        const qDate = String(req.query.date || '');
        const date = /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : ((await latestReleasedBoardDay(exam)) || addDaysYmd(lagosToday(), -1));
        const candidateIds = [`mock-${date}`];
        const dayMocks = (await adminDb.collection(MOCKS).where('date', '==', date).get()).docs
          .map((d) => ({ id: d.id, data: d.data() as any }))
          .filter((m) => !['cancelled', 'void', 'draft', 'archived'].includes(String(m.data.status)))
          .sort((a, b) => String(a.data.examType).localeCompare(String(b.data.examType)) || a.id.localeCompare(b.id));
        for (const m of dayMocks) {
          if (!candidateIds.includes(m.id)) candidateIds.push(m.id);
        }
        const boardSnaps = await adminDb.getAll(...candidateIds.map((id) => adminDb.collection(MOCK_LEADERBOARDS).doc(id)));
        let boardIdx = -1;
        for (let bi = 0; bi < boardSnaps.length; bi += 1) {
          const snap: any = boardSnaps[bi];
          if (!snap || !snap.exists) continue;
          const b = snap.data() as any;
          if (!examMatchesProgramme(String(b.examType || ''), exam) && !examMatchesProgramme(exam, String(b.examType || ''))) continue;
          // Batch 973: the first matching board answers, but when that board
          // holds no names the day's next board with names wins instead.
          if (boardIdx === -1) boardIdx = bi;
          if (Array.isArray(b.entries) && b.entries.length > 0) { boardIdx = bi; break; }
        }
        if (boardIdx < 0) return res.json({ ok: true, window: 'daily', date, released: false, entries: [], totalAttempts: 0 });
        const board = boardSnaps[boardIdx].data() as any;
        const mockId = candidateIds[boardIdx];
        const mockDoc = await adminDb.collection(MOCKS).doc(mockId).get();
        const mockData = (mockDoc.data() || {}) as any;
        const scale = Number(mockData.scoreScale) || 100;
        const entries = ((board.entries || []) as any[]).slice(0, 100).map((e) => ({
          rank: Number(e.rank), username: String(e.username || ''), score: Number(e.score),
          sortMs: Number(e.sortMs) || 0, scale,
          mockTitle: liveMockTitle(mockData), mockDate: String(board.mockDate || mockData.date || date),
        }));
        return res.json({ ok: true, window: 'daily', date, released: true, entries, totalAttempts: Number(board.totalAttempts) || entries.length });
      }
      const mockSnap = await adminDb.collection(MOCKS).where('examType', '==', exam).limit(200).get();
      const released = mockSnap.docs
        .map((d) => ({ id: d.id, data: d.data() as any }))
        .filter((m) => String(m.data.status) === 'released')
        .sort((a, b) => String(b.data.date || '').localeCompare(String(a.data.date || '')))
        .slice(0, 60);
      if (released.length === 0) return res.json({ ok: true, exam, boards: 0, totalAttempts: 0, entries: [] });
      const boardSnaps = await adminDb.getAll(...released.map((m) => adminDb.collection(MOCK_LEADERBOARDS).doc(m.id)));
      const best = new Map<string, { username: string; score: number; scale: number; sortMs: number; mockTitle: string; mockDate: string }>();
      let totalAttempts = 0;
      released.forEach((m, i) => {
        const b = (boardSnaps[i] && boardSnaps[i].data()) as any;
        if (!b) return;
        totalAttempts += Number(b.totalAttempts) || 0;
        const scale = Number(m.data.scoreScale) || 100;
        const entries = Array.isArray(b.entries) ? b.entries : [];
        for (const e of entries as any[]) {
          const username = String(e.username || '').trim();
          const score = Number(e.score) || 0;
          if (!username) continue;
          const prev = best.get(username);
          const pct = score / scale;
          const better = !prev || pct > prev.score / prev.scale || (pct === prev.score / prev.scale && (Number(e.sortMs) || 0) < prev.sortMs);
          if (better) best.set(username, { username, score, scale, sortMs: Number(e.sortMs) || 0, mockTitle: liveMockTitle(m.data) || String(b.mockTitle || ''), mockDate: String(b.mockDate || m.data.date || '') });
        }
      });
      const rows = [...best.values()]
        .sort((a, b) => (b.score / b.scale) - (a.score / a.scale) || a.sortMs - b.sortMs || a.username.localeCompare(b.username))
        .slice(0, 100);
      const entries: Array<{ rank: number; username: string; score: number; scale: number; mockTitle: string; mockDate: string }> = [];
      rows.forEach((r, i) => {
        const prev = i > 0 ? rows[i - 1] : null;
        const rank = prev && prev.score / prev.scale === r.score / r.scale ? entries[entries.length - 1].rank : i + 1;
        entries.push({ rank, username: r.username, score: r.score, scale: r.scale, mockTitle: r.mockTitle, mockDate: r.mockDate });
      });
      res.json({ ok: true, exam, boards: released.length, totalAttempts, entries });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] programme board read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the leaderboard.' });
    }
  });

  // Search the register: ?q= matches the start of a username (case folded),
  // ?studentId= finds one student's current claim. At most 100 rows.
  app.get('/api/tos/mock-usernames', async (req, res) => {
    try {
      requireTos(req);
      const studentId = String(req.query.studentId || '').trim();
      if (studentId) {
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(studentId)) throw httpError(400, 'That student id looks wrong.');
        const docs = await findStudentUsernameDocs(studentId);
        return res.json({ ok: true, entries: docs.map((d) => entryView(d)) });
      }
      const q = String(req.query.q || '').trim().toLowerCase();
      if (q.length > 64) throw httpError(400, 'Search is at most 64 characters.');
      let query: any = adminDb.collection(USERNAMES).orderBy('usernameLower');
      if (q) query = query.where('usernameLower', '>=', q).where('usernameLower', '<=', `${q}\uf8ff`);
      const snap = await query.limit(USERNAME_LIST_CAP).get();
      res.json({ ok: true, entries: snap.docs.map((d) => entryView(d)) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] username search failed:', error?.message || error);
      res.status(500).json({ error: 'Could not search usernames.' });
    }
  });

  // Assign (or change) one student's leaderboard username. The student's name
  // and centre come from the student record, never from the request. One
  // username per student: their previous claim is freed in the same batch.
  app.post('/api/tos/mock-usernames', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      const studentId = String(body.studentId ?? '').trim();
      const username = String(body.username ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(studentId)) throw httpError(400, 'That student id looks wrong.');
      if (!USERNAME_RE.test(username)) throw httpError(400, 'Usernames are 4 to 16 letters, numbers or underscores.');
      const lower = username.toLowerCase();
      const studentSnap = await adminDb.collection('students').doc(studentId).get();
      if (!studentSnap.exists) throw httpError(404, 'Student record not found.');
      const s = studentSnap.data() as any;
      const taken = await adminDb.collection(USERNAMES).doc(lower).get();
      if (taken.exists && String((taken.data() as any)?.studentId || '') !== studentId) {
        throw httpError(409, 'That username is already taken.');
      }
      const oldDocs = await findStudentUsernameDocs(studentId);
      const freed = oldDocs.filter((d) => d.id !== lower).map((d) => String((d.data() as any)?.username || d.id));
      const batch = adminDb.batch();
      for (const d of oldDocs) if (d.id !== lower) batch.delete(d.ref);
      batch.set(adminDb.collection(USERNAMES).doc(lower), {
        username,
        usernameLower: lower,
        studentId,
        uid: String(s?.uid || studentId),
        studentName: String(s?.name || s?.fullName || s?.fullname || ''),
        centreId: String(s?.centreId || ''),
        setBy: caller.uid,
        updatedAt: new Date().toISOString(),
      });
      await batch.commit();
      void audit({ area: 'mocks', action: 'username.assign', studentId, username, freed, by: caller.uid });
      res.json({ ok: true, username, studentId, freed });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] username assign failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save the username.' });
    }
  });

  // Free a student's username. Nothing is lost: past boards keep their
  // snapshot, and the name becomes available to be claimed again.
  app.delete('/api/tos/mock-usernames/:studentId', async (req, res) => {
    try {
      const caller = requireTos(req);
      const studentId = String(req.params.studentId || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(studentId)) throw httpError(400, 'That student id looks wrong.');
      const docs = await findStudentUsernameDocs(studentId);
      if (docs.length === 0) throw httpError(404, 'That student has no username on the register.');
      const freed: string[] = [];
      const batch = adminDb.batch();
      for (const d of docs) {
        batch.delete(d.ref);
        freed.push(String((d.data() as any)?.username || d.id));
      }
      await batch.commit();
      void audit({ area: 'mocks', action: 'username.free', studentId, freed, by: caller.uid });
      res.json({ ok: true, freed });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] username free failed:', error?.message || error);
      res.status(500).json({ error: 'Could not free the username.' });
    }
  });

  // Create a Draft. The document id is the date, so one-mock-per-day is
  // structural; a cancelled slot can be reused as a fresh draft.
  // Batch 401 note: each programme's mocksPerDay is stored (default 1), and
  // this structural one-per-date guard is what enforces it today; raising
  // the number waits for the multi-mock-day build.
  app.post('/api/tos/mocks', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      const { settings } = await readSettings();
      const exam = await parseExamType(body.examType);
      const examType = exam.key;
      // Batch 405: the mock's dates (one exam, subjects spread across days).
      // A single date keeps the old shape and behaviour exactly.
      const dates = parseMockDates(body.dates, body.date);
      const date = dates[0];
      // Batch 925: each day of the run can carry its own exam time.
      const dayTimes = parseDayTimes(body.dayTimes, dates);
      const title = parseTitle(body.title);
      // Batch 405: the question source left the form; new mocks always draw
      // at random when scheduled. A caller still naming 'picked' keeps the
      // legacy path.
      const questionSource = body.questionSource === undefined ? 'random' as const : parseQuestionSource(body.questionSource);
      // Batch 407: the exam's own question type gates the essay part - an
      // exam that takes MCQ only refuses essay counts here.
      const subjects = parseSubjects(body.subjects, settings, examType, questionSource, dates, exam.questionType);
      // Batch 315: the registry's compulsory pins ride every create.
      await assertCompulsorySubjects(examType, subjects);
      if (exam.questionType === 'theory') {
        throw httpError(400, `${exam.name} takes essay questions only. The essay pipeline is still being built, so its mock paper cannot be built yet; switch the exam to MCQ or Both in Question types first.`);
      }
      if (questionSource === 'picked') rejectDuplicateIds(subjects);
      // Batch 926: the id carries the exam programme, so one day can hold
      // one mock per programme.
      const id = programmeMockIdFor(date, examType);
      const now = new Date().toISOString();
      // Batch 405: every date the mock covers must be free before the draft
      // lands.
      await assertMockDatesFree(dates, '', title, exam.name);
      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection(MOCKS).doc(id);
        const snap = await tx.get(ref);
        if (snap.exists) {
          const st = String((snap.data() as any)?.status || '');
          if (st !== 'cancelled' && st !== 'void') throw httpError(409, `A mock already exists for ${date}.`);
        }
        tx.set(ref, {
          id,
          examType,
          examQuestionType: exam.questionType,
          title,
          date,
          dates,
          status: 'draft' as MockStatus,
          questionSource,
          subjects,
          dayTimes: Object.keys(dayTimes).length > 0 ? dayTimes : null,
          seriesId: body.seriesId ? String(body.seriesId).trim().slice(0, 60) : null,
          createdAt: now,
          createdBy: caller.uid,
          updatedAt: now,
          updatedBy: caller.uid,
        });
      });
      void audit({ area: 'mocks', action: 'create', mockId: id, by: caller.uid, examType, date });
      res.json({ ok: true, id });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] create failed:', error?.message || error);
      res.status(500).json({ error: 'Could not create the mock.' });
    }
  });

  // Edit a Draft only. The date is immutable: to move a mock, cancel it and
  // create a new one on the other date.
  app.post('/api/tos/mocks/:id/edit', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params.id || '');
      const body = req.body || {};
      const { settings } = await readSettings();
      const now = new Date().toISOString();
      await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection(MOCKS).doc(id);
        const snap = await tx.get(ref);
        if (!snap.exists) throw httpError(404, 'Mock not found.');
        const mock = snap.data() as any;
        if (mock.status !== 'draft') throw httpError(409, 'Only Draft mocks can be edited. Scheduled mocks are frozen.');
        // Tolerant read: the stored exam key was validated at creation.
        const examType = examKeyOf(mock.examType) || 'jamb';
        // Batch 405: a draft's dates can change (the doc keeps its id;
        // `date` stays the first date). The question source left the form,
        // so editing a legacy hand-picked draft turns it into a random one.
        const dates = parseMockDates(body.dates !== undefined ? body.dates : (mock.dates ?? mock.date));
        const questionSource = body.questionSource === undefined ? 'random' as const : parseQuestionSource(body.questionSource);
        const subjects = parseSubjects(body.subjects ?? mock.subjects, settings, examType, questionSource, dates, String(mock.examQuestionType || 'both'));
        // Batch 315: the registry's compulsory pins ride every edit too.
        await assertCompulsorySubjects(examType, subjects);
        if (questionSource === 'picked') rejectDuplicateIds(subjects);
        await assertMockDatesFree(dates, id, mock.title, String(mock.examType || 'mock').replace(/_/g, ' ').toUpperCase());
        // Batch 925: the per-day exam times ride the edit. A body without
        // them keeps whatever the draft already holds.
        const dayTimes: Record<string, { hour: number; minute: number }> | null = body.dayTimes === undefined
          ? (mock.dayTimes && typeof mock.dayTimes === 'object' ? (mock.dayTimes as Record<string, { hour: number; minute: number }>) : null)
          : (() => { const parsed = parseDayTimes(body.dayTimes, dates); return Object.keys(parsed).length > 0 ? parsed : null; })();
        tx.update(ref, {
          title: body.title !== undefined ? parseTitle(body.title) : mock.title,
          subjects,
          questionSource,
          date: dates[0],
          dates,
          dayTimes,
          updatedAt: now,
          updatedBy: caller.uid,
        });
      });
      void audit({ area: 'mocks', action: 'edit', mockId: id, by: caller.uid });
      res.json({ ok: true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] edit failed:', error?.message || error);
      res.status(500).json({ error: 'Could not edit the mock.' });
    }
  });

  // List by month. Reads exactly the mocks in the month (31 at most).
  app.get('/api/tos/mocks', async (req, res) => {
    try {
      requireTos(req);
      const month = String((req.query.month as string) || '').trim();
      if (!/^\d{4}-\d{2}$/.test(month)) throw httpError(400, 'Month must be YYYY-MM.');
      const start = `${month}-01`;
      const end = `${month}-31`;
      const snap = await adminDb
        .collection(MOCKS)
        .where('date', '>=', start)
        .where('date', '<=', end)
        .orderBy('date', 'asc')
        .get();
      const mocks = snap.docs.map((doc) => {
        const d = doc.data() as any;
        return {
          id: doc.id,
          examType: d.examType,
          title: d.title,
          date: d.date,
          status: d.status,
          questionCount: d.questionCount ?? null,
          durationMinutes: d.durationMinutes ?? null,
          seriesId: d.seriesId ?? null,
          paperFilePublicId: d.paperFilePublicId ?? null,
          paperFileUploadedAt: d.paperFileUploadedAt ?? null,
          // Batch 958: the calendar and the upcoming list read the day's
          // subjects and automation stamps straight off this list, so a day
          // with a mock shows its subjects instead of "No subjects".
          subjects: d.subjects ?? null,
          automated: d.automated === true,
          questionSource: d.questionSource ?? null,
        };
      });
      res.json({ ok: true, month, mocks });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] list failed:', error?.message || error);
      res.status(500).json({ error: 'Could not list mocks.' });
    }
  });

  // Get one mock (the draft's definition or the frozen summary; never the key).
  app.get('/api/tos/mocks/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params.id || '');
      const snap = await adminDb.collection(MOCKS).doc(id).get();
      if (!snap.exists) throw httpError(404, 'Mock not found.');
      const d = snap.data() as any;
      res.json({
        ok: true,
        mock: {
          id: snap.id,
          examType: d.examType,
          title: d.title,
          date: d.date,
          status: d.status,
          questionSource: d.questionSource,
          subjects: d.subjects,
          seriesId: d.seriesId ?? null,
          durationMinutes: d.durationMinutes ?? null,
          questionCount: d.questionCount ?? null,
          frozenAt: d.frozenAt ?? null,
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        },
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] get failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the mock.' });
    }
  });

  // The frozen paper, questions and options only, for the TOS preview. The
  // key is never read here and never leaves the server.
  app.get('/api/tos/mocks/:id/paper', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params.id || '');
      const mockSnap = await adminDb.collection(MOCKS).doc(id).get();
      if (!mockSnap.exists) throw httpError(404, 'Mock not found.');
      const status = String((mockSnap.data() as any)?.status || '');
      if (!['scheduled', 'live', 'closed', 'released', 'archived'].includes(status)) {
        throw httpError(409, 'The paper exists only after the mock is scheduled.');
      }
      const snap = await adminDb.collection(MOCK_PAPERS).doc(id).get();
      if (!snap.exists) throw httpError(404, 'Frozen paper not found.');
      res.json({ ok: true, paper: snap.data() });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] paper failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the paper.' });
    }
  });

  // Readiness check: warnings and errors a TOS staff member should see before
  // scheduling. Uses cheap count aggregations, never full document reads.
  app.get('/api/tos/mocks/:id/readiness', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params.id || '');
      const snap = await adminDb.collection(MOCKS).doc(id).get();
      if (!snap.exists) throw httpError(404, 'Mock not found.');
      const mock = snap.data() as any;
      const { settings } = await readSettings();
      const warnings: Array<{ level: 'warn' | 'error'; code: string; message: string }> = [];
      const counts: Record<string, number> = {};
      const essayCounts: Record<string, number> = {};
      if (mock.status !== 'draft') {
        warnings.push({ level: 'warn', code: 'status', message: `This mock is ${mock.status}; readiness matters for Drafts.` });
      }
      if (mock.date < lagosToday()) {
        warnings.push({ level: 'error', code: 'past-date', message: 'The mock date is in the past and can no longer be scheduled.' });
      }
      const subjects: SubjectSpec[] = mock.subjects || [];
      const dupes = new Set<string>();
      for (const s of subjects) {
        for (const q of s.questionIds || []) {
          if (dupes.has(q)) warnings.push({ level: 'error', code: 'duplicate-question', message: `Question ${q} is picked more than once.` });
          dupes.add(q);
        }
      }
      const examKeys = examCandidateKeysOf(String(mock.examType || 'jamb'));
      for (const s of subjects) {
        // Batch 1028: readiness counts the shared practice bank now, MCQs
        // only, matched on the canonical subjectKey with the display-name
        // fallback (the separate mock bank retires).
        const available = await countPracticeMcq(s.subject, examKeys);
        counts[s.subject] = available;
        if (mock.questionSource !== 'picked' && available < s.count) {
          warnings.push({ level: 'error', code: 'not-enough-questions', message: `"${s.subject}" has only ${available} published practice questions but the mock needs ${s.count}.` });
        } else if (mock.questionSource !== 'picked' && available < Math.ceil(s.count * 1.2)) {
          warnings.push({ level: 'warn', code: 'low-margin', message: `"${s.subject}" has only ${available - s.count} spare questions beyond the ${s.count} needed.` });
        }
        // Batch 317: the essay part draws from the shared practice bank, so
        // readiness counts it there too.
        const essayCount = Number(s.essay) || 0;
        if (essayCount > 0) {
          const essayAgg = await adminDb
            .collection(QB_QUESTIONS)
            .where('kind', '==', 'practice')
            .where('type', '==', 'essay')
            .where('status', '==', 'published')
            .where('subject', '==', s.subject)
            .where('examType', 'in', examKeys.slice(0, 10))
            .count()
            .get();
          const essayAvailable = essayAgg.data().count;
          essayCounts[s.subject] = essayAvailable;
          if (essayAvailable < essayCount) {
            warnings.push({ level: 'error', code: 'not-enough-essays', message: `"${s.subject}" has only ${essayAvailable} published essay questions in the practice bank but the mock needs ${essayCount}.` });
          } else if (essayAvailable < Math.ceil(essayCount * 1.2)) {
            warnings.push({ level: 'warn', code: 'low-essay-margin', message: `"${s.subject}" has only ${essayAvailable - essayCount} spare essay questions beyond the ${essayCount} needed.` });
          }
        }
      }
      if (examCandidateKeysOf(String(mock.examType || 'jamb')) && mock.examQuestionType === 'theory') {
        warnings.push({ level: 'error', code: 'exam-theory-only', message: `${String(mock.examType)} is set to essay questions only. The essay pipeline is still being built, so its mock bank has no auto-markable questions yet; switch the exam to MCQ or Both in Question types.` });
      }
      res.json({ ok: true, ready: !warnings.some((w) => w.level === 'error'), warnings, counts, essayCounts, examQuestionType: mock.examQuestionType || 'mcq' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] readiness failed:', error?.message || error);
      res.status(500).json({ error: 'Could not run the readiness check.' });
    }
  });


// ---------------------------------------------------------------------------
// The private paper file (MB1 Step 2): at freeze the frozen paper (questions
// and options only, never answers or explanations) is written to Cloudinary
// as an AUTHENTICATED asset, so no unauthenticated URL can ever serve it.
// Students reach it only through a short-lived signed link minted on Start
// (the student-side piece). Credentials come from the server's environment
// only (Netlify env vars); the unsigned public preset is never used here.
// If the file cannot be stored, scheduling fails loudly and nothing is
// written: a mock never goes live without its paper safely stored.
// ---------------------------------------------------------------------------
  // Schedule (freeze): build the frozen paper without answers, build the
  // server-only key, and lock the mock. One batch write: paper + key + mock
  // status land together or not at all.
  app.post('/api/tos/mocks/:id/schedule', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params.id || '');
      const mockSnap = await adminDb.collection(MOCKS).doc(id).get();
      if (!mockSnap.exists) throw httpError(404, 'Mock not found.');
      const mock = mockSnap.data() as any;
      if (mock.status !== 'draft') throw httpError(409, 'Only a Draft can be scheduled.');
      if (mock.date < lagosToday()) throw httpError(400, 'The mock date is in the past.');
      const out = await freezeScheduledMock(mock, caller);
      res.json(out);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] schedule failed:', error?.message || error);
      res.status(500).json({ error: 'Could not schedule the mock.' });
    }
  });

  // Cancel: Draft or Scheduled only. A cancelled slot's date can be reused by
  // creating a new draft. Cancelling a Scheduled mock also deletes its paper
  // and key, so no frozen secret lingers for a mock that never runs.
  app.post('/api/tos/mocks/:id/cancel', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params.id || '');
      const pre = await adminDb.collection(MOCKS).doc(id).get();
      if (!pre.exists) throw httpError(404, 'Mock not found.');
      const mock = pre.data() as any;
      const status = String(mock.status || '');
      if (status !== 'draft' && status !== 'scheduled') {
        throw httpError(409, `A ${status} mock cannot be cancelled.`);
      }
      const wasScheduled = status === 'scheduled';
      // Batch 405: a multi-day mock's days are sibling docs; cancelling the
      // mock cancels every day and clears each day's paper and key.
      const ids: string[] = wasScheduled && Array.isArray(mock.dates) && mock.dates.length > 1
        ? mockChildIdsOf(mock)
        : [id];
      const now = new Date().toISOString();
      const files = adminDb.batch();
      for (const cid of ids) {
        const snap = await adminDb.collection(MOCKS).doc(cid).get();
        if (!snap.exists) continue;
        const m = snap.data() as any;
        const st = String(m.status || '');
        if (st !== 'draft' && st !== 'scheduled') continue;
        await adminDb.collection(MOCKS).doc(cid).update({
          status: 'cancelled' as MockStatus,
          cancelledAt: now,
          cancelledBy: caller.uid,
        });
        if (st === 'scheduled') {
          files.delete(adminDb.collection(MOCK_PAPERS).doc(cid));
          files.delete(adminDb.collection(MOCK_KEYS).doc(cid));
        }
      }
      await files.commit();
      let paperFileRemoved: boolean | null = null;
      if (wasScheduled) {
        for (const cid of ids) {
          const snap = await adminDb.collection(MOCKS).doc(cid).get();
          if (snap.exists && String((snap.data() as any)?.paperFilePublicId || '')) {
            paperFileRemoved = await destroyPrivatePaper(cid);
          }
        }
      }
      void audit({ area: 'mocks', action: 'cancel', mockId: id, by: caller.uid, wasScheduled, days: ids.length, ...(paperFileRemoved !== null ? { paperFileRemoved } : {}) });
      res.json({ ok: true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] cancel failed:', error?.message || error);
      res.status(500).json({ error: 'Could not cancel the mock.' });
    }
  });

  // -----------------------------------------------------------------------
  // M5c: correct one question, and void a mock.
  // -----------------------------------------------------------------------

  // Correct one question on a frozen or released paper. Drafts use the full
  // editor instead; live and closed mocks are blocked because an exam must
  // not change while students sit it. Correcting never re-scores: once a
  // mock is released its marks stand. If a correction is material, void the
  // mock and run it again on another date. The corrected answer is written
  // server-side only; it is never sent to a browser.
  app.post('/api/tos/mocks/:id/correct-question', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params.id || '').trim();
      const body = req.body || {};
      const questionId = String(body.questionId ?? '').trim();
      if (questionId.length < 1 || questionId.length > 128) throw httpError(400, 'A question id is required.');
      const mockSnap = await adminDb.collection(MOCKS).doc(id).get();
      if (!mockSnap.exists) throw httpError(404, 'Mock not found.');
      const status = String((mockSnap.data() as any)?.status || '');
      if (status === 'draft') throw httpError(409, 'Drafts are edited with the editor, not question corrections.');
      if (status === 'live' || status === 'closed') throw httpError(409, `A ${status} exam cannot be corrected while students sit it.`);
      if (status !== 'scheduled' && status !== 'released') throw httpError(409, `A ${status} mock cannot be corrected.`);
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : {};
      const hasText = patch.question !== undefined;
      const hasOptions = patch.options !== undefined;
      const hasCorrect = patch.correctIndex !== undefined;
      const hasExplanation = patch.explanation !== undefined;
      if (!hasText && !hasOptions && !hasCorrect && !hasExplanation) {
        throw httpError(400, 'Nothing to change: send question text, options, the correct answer or an explanation.');
      }
      let text: string | null = null;
      if (hasText) {
        text = String(patch.question ?? '').trim();
        if (text.length < 1 || text.length > 2000) throw httpError(400, 'Question text must be 1 to 2000 characters.');
      }
      let options: string[] | null = null;
      if (hasOptions) {
        if (!Array.isArray(patch.options) || patch.options.length < 2 || patch.options.length > 4) {
          throw httpError(400, 'Options must be 2 to 4 choices, the same count the question already has.');
        }
        options = patch.options.map((o: unknown) => String(o ?? '').trim());
        if (options.some((o: string) => o.length < 1 || o.length > 300)) throw httpError(400, 'Each option must be 1 to 300 characters.');
      }
      let correctIndex: number | null = null;
      if (hasCorrect) {
        if (!Number.isInteger(patch.correctIndex) || (patch.correctIndex as number) < 0) throw httpError(400, 'The correct answer must be an option number.');
        correctIndex = patch.correctIndex as number;
      }
      let explanation: string | null = null;
      if (hasExplanation) {
        explanation = String(patch.explanation ?? '').trim();
        if (explanation.length > 4000) throw httpError(400, 'The explanation must be at most 4000 characters.');
      }
      const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(id).get();
      const keySnap = await adminDb.collection(MOCK_KEYS).doc(id).get();
      if (!paperSnap.exists || !keySnap.exists) throw httpError(409, 'The paper and marking key are not in place for this mock.');
      const paperDoc = paperSnap.data() as any;
      const keyDoc = keySnap.data() as any;
      const questions: PaperQuestion[] = Array.isArray(paperDoc.questions) ? paperDoc.questions : [];
      const idx = questions.findIndex((q) => String(q.id) === questionId);
      if (idx < 0) throw httpError(404, 'That question is not in this mock.');
      const oldQ = questions[idx];
      const newOptions = options || oldQ.options;
      if (hasCorrect && correctIndex! >= newOptions.length) {
        throw httpError(400, `The correct answer must be option A to ${String.fromCharCode(64 + newOptions.length)}.`);
      }
      const updatedQ: PaperQuestion = {
        ...oldQ,
        ...(text !== null ? { text } : {}),
        ...(options !== null ? { options } : {}),
      };
      questions[idx] = updatedQ;
      const items: KeyItem[] = Array.isArray(keyDoc.items) ? keyDoc.items : [];
      const kIdx = items.findIndex((k) => String(k.id) === questionId);
      if (kIdx < 0) throw httpError(409, 'No marking key entry exists for that question.');
      const oldItem = items[kIdx];
      const updatedItem: KeyItem = {
        ...oldItem,
        ...(correctIndex !== null ? { correct: String.fromCharCode(65 + correctIndex!) } : {}),
        ...(explanation !== null ? { explanation } : {}),
      };
      items[kIdx] = updatedItem;
      const changed: string[] = [];
      if (text !== null && text !== oldQ.text) changed.push('text');
      if (options !== null && JSON.stringify(options) !== JSON.stringify(oldQ.options)) changed.push('options');
      if (correctIndex !== null) changed.push('answer');
      if (explanation !== null) changed.push('explanation');
      const batch = adminDb.batch();
      batch.set(adminDb.collection(MOCK_PAPERS).doc(id), { ...paperDoc, questions }, { merge: true });
      batch.set(adminDb.collection(MOCK_KEYS).doc(id), { ...keyDoc, items }, { merge: true });
      await batch.commit();
      void audit({
        area: 'mocks', action: 'question.corrected', mockId: id, questionId, changed,
        oldAnswer: correctIndex !== null ? String(oldItem.correct || '') : undefined,
        newAnswer: correctIndex !== null ? String.fromCharCode(65 + correctIndex!) : undefined,
        by: caller.uid,
      });
      res.json({ ok: true, questionId, changed, scoresStand: status === 'released' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] question correction failed:', error?.message || error);
      res.status(500).json({ error: 'Could not correct the question.' });
    }
  });

  // Void a mock: Scheduled, Live, Closed or Released (a Draft is cancelled
  // instead). A voided mock holds no results: the board, if one was built,
  // is marked voided and hidden, and the day's date can be reused by a fresh
  // draft, exactly like a cancelled slot. Attempt records are kept for the
  // audit trail. Voiding a Scheduled mock deletes its frozen paper and key,
  // so no secret lingers for a mock that never runs.
  app.post('/api/tos/mocks/:id/void', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params.id || '').trim();
      if (String((req.body || {}).confirm || '').trim() !== 'VOID') throw httpError(400, 'Type VOID to confirm voiding this mock.');
      const pre = await adminDb.collection(MOCKS).doc(id).get();
      if (!pre.exists) throw httpError(404, 'Mock not found.');
      const mock = pre.data() as any;
      const status = String(mock.status || '');
      if (status === 'draft') throw httpError(409, 'A draft is cancelled, not voided. Use Cancel mock.');
      if (!['scheduled', 'live', 'closed', 'released'].includes(status)) {
        throw httpError(409, `A ${status} mock cannot be voided.`);
      }
      const wasScheduled = ['scheduled', 'live', 'closed'].includes(status);
      // Batch 405: a multi-day mock's days are sibling docs; voiding the
      // mock voids every day, hides every day's board and clears every
      // unfrozen day's paper.
      const ids: string[] = Array.isArray(mock.dates) && mock.dates.length > 1
        ? mockChildIdsOf(mock)
        : [id];
      let hadBoard = false;
      let paperFileRemoved: boolean | null = null;
      const now = new Date().toISOString();
      for (const cid of ids) {
        const snap = await adminDb.collection(MOCKS).doc(cid).get();
        if (!snap.exists) continue;
        const m = snap.data() as any;
        const st = String(m.status || '');
        if (st === 'void' || st === 'cancelled') continue;
        await adminDb.collection(MOCKS).doc(cid).update({
          status: 'void' as MockStatus,
          voidedAt: now,
          voidedBy: caller.uid,
          voidedFrom: st,
        });
        if (['scheduled', 'live', 'closed'].includes(st)) {
          const files = adminDb.batch();
          files.delete(adminDb.collection(MOCK_PAPERS).doc(cid));
          files.delete(adminDb.collection(MOCK_KEYS).doc(cid));
          await files.commit();
          if (String(m.paperFilePublicId || '')) paperFileRemoved = await destroyPrivatePaper(cid);
        }
        const boardSnap = await adminDb.collection(MOCK_LEADERBOARDS).doc(cid).get();
        if (boardSnap.exists) {
          hadBoard = true;
          await adminDb.collection(MOCK_LEADERBOARDS).doc(cid).set({
            voided: true,
            voidedAt: now,
            voidedBy: caller.uid,
          }, { merge: true });
        }
      }
      void audit({ area: 'mocks', action: 'void', mockId: id, by: caller.uid, wasScheduled, hadBoard, days: ids.length, ...(paperFileRemoved !== null ? { paperFileRemoved } : {}) });
      res.json({ ok: true, hadBoard });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] void failed:', error?.message || error);
      res.status(500).json({ error: 'Could not void the mock.' });
    }
  });

  // Monitor: cheap live counts for the console. Count aggregations only,
  // nothing written on a GET.
  app.get('/api/tos/mocks/:id/monitor', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params.id || '').trim();
      const mockSnap = await adminDb.collection(MOCKS).doc(id).get();
      if (!mockSnap.exists) throw httpError(404, 'Mock not found.');
      const mock = mockSnap.data() as any;
      const attempts = adminDb.collection(MOCK_ATTEMPTS).where('mockId', '==', id);
      const [started, open, submitted] = await Promise.all([
        attempts.count().get(),
        attempts.where('status', '==', 'open').count().get(),
        attempts.where('status', '==', 'submitted').count().get(),
      ]);
      res.json({
        ok: true,
        status: mock.status,
        date: mock.date,
        started: started.data().count,
        openNow: open.data().count,
        submitted: submitted.data().count,
        releasedTotal: Number.isInteger(mock?.releasedTotalAttempts) ? mock.releasedTotalAttempts : null,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] monitor read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the monitor counts.' });
    }
  });

  // Manual release: the fallback when the overnight job could not release a
  // mock. Typed confirm, per the platform confirm-gate rule. Release only
  // ever runs for a mock whose day has ended.
  app.post('/api/tos/mocks/release', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      if (String(body.confirm || '').trim() !== 'RELEASE') throw httpError(400, 'Type RELEASE to confirm releasing the results.');
      const { releaseMock } = await import('./mockRelease');
      const r = await releaseMock(String(body.mockId || ''), { source: 'manual', by: caller.uid });
      res.json({ ok: true, outcome: r.outcome });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] manual release failed:', error?.message || error);
      res.status(500).json({ error: 'Could not release the mock.' });
    }
  });

  // Series preview: the planned papers with what each date already holds.
  // A preview reads only; nothing is written.
  app.post('/api/tos/mocks/series/preview', async (req, res) => {
    try {
      requireTos(req);
      const { settings } = await readSettings();
      const parsed = parseSeriesRequest(req.body || {}, settings);
      const papers = buildSeriesPlan(parsed);
      const statuses = await existingStatuses(papers, 'waec_neco');
      const plan = papers.map((p) => ({ ...p, existing: statuses[p.date] || null }));
      res.json({
        ok: true,
        plan,
        firstDate: papers[0]?.date ?? null,
        lastDate: papers[papers.length - 1]?.date ?? null,
        total: papers.length,
        compulsorySubjects: settings.compulsorySubjects,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] series preview failed:', error?.message || error);
      res.status(500).json({ error: 'Could not build the series preview.' });
    }
  });

  // Series creation: one draft per paper date. Requires the typed confirm
  // word after the preview, per the platform confirm-gate rule. Safe to
  // re-run: dates that already hold a live mock are skipped and reported,
  // and a cancelled slot is rewritten as a fresh draft. Every created draft
  // carries the same seriesId plus the series' first and last dates.
  app.post('/api/tos/mocks/series', async (req, res) => {
    try {
      const caller = requireTos(req);
      const body = req.body || {};
      if (String(body.confirm || '').trim() !== 'CREATE SERIES') {
        throw httpError(400, 'Type CREATE SERIES to confirm creating the drafts.');
      }
      const { settings } = await readSettings();
      const parsed = parseSeriesRequest(body, settings);
      if (parsed.start < lagosToday()) throw httpError(400, 'The series start date is in the past.');
      const papers = buildSeriesPlan(parsed);
      const statuses = await existingStatuses(papers, 'waec_neco');
      const seriesId = `series-${parsed.start}-${Date.now().toString(36)}`;
      const now = new Date().toISOString();
      const created: string[] = [];
      const skipped: Array<{ date: string; reason: string }> = [];
      const failed: Array<{ date: string; error: string }> = [];
      for (const p of papers) {
        const existing = statuses[p.date];
        if (existing && existing !== 'cancelled' && existing !== 'void') {
          skipped.push({ date: p.date, reason: `A ${existing} mock is already on this date.` });
          continue;
        }
        try {
          await adminDb.runTransaction(async (tx) => {
            const ref = adminDb.collection(MOCKS).doc(programmeMockIdFor(p.date, 'waec_neco'));
            const snap = await tx.get(ref);
            if (snap.exists) {
              const st = String((snap.data() as any)?.status || '');
              if (st !== 'cancelled' && st !== 'void') {
                skipped.push({ date: p.date, reason: `A ${st} mock was created for this date moments ago.` });
                return;
              }
            }
            tx.set(ref, {
              id: programmeMockIdFor(p.date, 'waec_neco'),
              examType: 'waec_neco',
              title: p.title,
              date: p.date,
              status: 'draft' as MockStatus,
              questionSource: 'random',
              subjects: [{ subject: p.subject, count: parsed.count }],
              seriesId,
              seriesFirst: papers[0].date,
              seriesLast: papers[papers.length - 1].date,
              createdAt: now,
              createdBy: caller.uid,
              updatedAt: now,
              updatedBy: caller.uid,
            });
          });
          created.push(p.date);
        } catch (e: any) {
          failed.push({ date: p.date, error: e?.message || 'write failed' });
        }
      }
      void audit({ area: 'mocks', action: 'series-create', seriesId, by: caller.uid, total: papers.length, created: created.length, skipped: skipped.length, failed: failed.length });
      res.json({ ok: true, seriesId, total: papers.length, created, skipped, failed });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[mocks] series create failed:', error?.message || error);
      res.status(500).json({ error: 'Could not create the series.' });
    }
  });
}
