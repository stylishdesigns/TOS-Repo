import express from 'express';
import * as crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin';
import { liveMockTitle, mockTitleOnDay } from '../lib/mockTitles';
import { addDaysYmd, buildCycleGrid, cycleForDate, DEFAULT_AUTOMATION_SETTINGS, jambWeekForDate, normalizeAutomationSettings, weekdayOfYmd } from '../lib/mockAutomationGrid';
import { centreMockGate, examKeyOf, examMatchesProgramme, programmeChipsFor, programmeMockIdFor } from './examProgrammeGate';
import { postMockOpenOnce } from './chatAutoPosts';
import { Caller, effectiveStatus, getBillingDoc, getPlatformConfig, httpError, listActiveMembershipsForUser, requireMembership } from './tenantService';
import {
  MOCKS,
  MOCK_ATTEMPTS,
  MOCK_TALLY,
  MOCK_LEADERBOARDS,
  MOCK_PAPERS,
  MOCK_KEYS,
  USERNAMES,
  audit,
  lagosToday,
  bumpMockTally,
  readSettings,
  liveDurationMinutes,
  MockSettings,
  MockSchedule,
  scheduleFromStored,
  scheduleOf,
  mockReleaseDueMs,
  lagosInstantMs,
  formatLagosClock,
  lagosClockFromIso,
  KeyItem,
  programmeScheduleKey,
  loadExamRegistry,
  SUBJECTS_MAX,
} from './mockRoutes';
// Batch 316: the per-question clock's shared math (one definition, two
// readers: the phone and these routes agree on every rule).
import { pqStart } from '../lib/mockTimer';
import { markEssays, MarkedLeafGrade, MarkingItem } from './essayMarking';
import { normSubject, essayAttemptFields, foldEssayMarks, EssayGradeRow } from './mockEssayMath';
// Batch 319: the essay math lives in mockEssayMath.ts (Firebase-free, so
// the batch tests unit-test it); the routes re-export what the release
// sweep and older imports read.
export { normSubject, essayAttemptFields, foldEssayMarks } from './mockEssayMath';

// Batch 1055: a mock id opens with its date (mock-YYYY-MM-DD), and batch
// 982 may hang a programme suffix off the end (mock-2026-12-23-jamb_5_months).
// A fixed slice(5) carried the suffix into every date read, so the result
// page printed Invalid date; every mock-id date read goes through this
// extractor now.
const mockIdDateOf = (mockId: string): string => {
  const m = /^mock-(\d{4}-\d{2}-\d{2})/.exec(String(mockId || ''));
  return m ? m[1] : '';
};


/**
 * Student Mock (Prompt S, piece S2): the student-facing half of the TOS
 * daily mock. Every route here is for the signed-in student of an active
 * centre; identity and centre come from the verified token plus a
 * server-side membership lookup, never from the request body.
 *
 * The spine is unchanged from M1: the paper reaches the device WITHOUT its
 * answers, the marking key is read only inside the submit path, nothing is
 * scored or shown before release, and every time window is computed on the
 * server in Africa/Lagos.
 *
 * Attempt contract (extends the shape mockRelease.ts already expects):
 *   id `${mockId}__${uid}` (one per student per mock, structural),
 *   mockId, uid, centreId, studentId, examType, startedAt, deadline,
 *   status 'open' | 'submitted', submittedAt, markedAt, autoSubmitted,
 *   savedAnswers { [questionId]: { choice, flag, ts } }, lastSavedAt,
 *   shuffleSeed, score {answered, correct}, scoreCorrect, scoreScaled,
 *   perSubject, perTopic, sortMs, username, keyVersion,
 *   questionCount, tallyShards, scoreScale, resultSeenAt,
 *   groupId | null, cycleDay | null, cycleDayCount | null (Batch 912: the
 *   multi-day cycle linkage; results accumulate across the cycle's days).
 *
 * savedAnswers entries keep the client timestamp (ts) of the last write so a
 * resume can merge the device copy with the server copy by timestamp.
 *
 * Read/write budget per action (measured, Firestore counts):
 *   status: 3-5 reads (username, today's attempt, week strip; yesterday's
 *           attempt and its mock only when an unseen result is possible),
 *           cached in instance memory for 60 s. 0 writes.
 *   username/check: 1 read, 0 writes (a GET never writes).
 *   username POST: 2 reads, 2-3 writes (claim, freed old claim, audit).
 *   start: 3 reads (attempt, mock, paper), 1 write on first start + audit,
 *          0 writes on resume. The username lookup rides the cached status
 *          when possible; it is 1 extra read on the cold path.
 *   save: 1 read + 2 writes (attempt update + audit) per batch.
 *   submit: 2 reads inside the transaction (attempt + key), then 1 write to
 *           the attempt, 1 tally shard, 1 audit. A second submit writes
 *           nothing and returns the stored receipt.
 */

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const QID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CHOICES = ['A', 'B', 'C', 'D'] as const;
const SAVE_BATCH_MAX = 50;
const SAVE_PAYLOAD_MAX = 64 * 1024;
const SAVE_PER_MINUTE = 30; // per server instance; the payload cap is the real guard
const STATUS_CACHE_TTL_MS = 60 * 1000;
const STATUS_CACHE_MAX = 500;

// Starter blocklist, checked case-insensitively on the server. Deliberately
// short: it blocks the obvious, and staff review stays the real control.
const USERNAME_BLOCKED = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'arsehole', 'dick', 'pussy',
  'cunt', 'nigger', 'nigga', 'faggot', 'wanker', 'slut', 'whore', 'porn',
  'sex', 'rape', 'hitler', 'terror',
];

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

/** Lagos wall-clock helpers. All windows live on the server. */
function lagosNowParts(d = new Date()): { ymd: string; hh: number; mm: number; ss: number } {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  return { ymd, hh: Number(parts.hour) % 24, mm: Number(parts.minute), ss: Number(parts.second) };
}

/** The instant Lagos "today" flips to tomorrow, as a UTC millisecond. */
function lagosDayEndMs(ymd: string): number {
  // Lagos is always UTC+1 (no DST), so midnight Lagos is 23:00 UTC of the
  // same calendar date. The timezone is fixed in settings and never changes.
  return Date.parse(`${ymd}T23:00:00.000Z`) + 999;
}

function dateAddDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Status cache: repeat taps cost nothing. Cleared by every mutation this
// student makes, and small enough to stay harmless in memory.
// ---------------------------------------------------------------------------
const statusCache = new Map<string, { at: number; body: any }>();

function cacheGet(key: string): any | null {
  const hit = statusCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > STATUS_CACHE_TTL_MS) {
    statusCache.delete(key);
    return null;
  }
  return hit.body;
}

function cacheClearFor(uid: string): void {
  for (const key of statusCache.keys()) {
    if (key.startsWith(`status:${uid}:`)) statusCache.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Student identity: token-verified caller + an active student membership in
// an existing, enabled centre. Two centres never share data: the attempt
// records the centre the membership points at, and nothing else reads it.
// ---------------------------------------------------------------------------
interface StudentContext {
  caller: Caller;
  centreId: string;
  studentId: string;
  /** Batch 920: the student's profile picture, read once here off their
   *  students record ('' when they have not uploaded one). It rides every
   *  new mock attempt so the leaderboard shows a face beside each name
   *  without rereading anyone at board time. */
  avatar: string;
  /** Batch 56: the centre's exam-programme gate for platform mocks, or null
   *  when the centre records no programmes (older facilities see all). */
  mockGate: ((examType: string) => boolean) | null;
  /** Batch 911: the student's registered exam programmes with their subject
   *  combinations (academic details). They decide which of a mock's subjects
   *  are open to this student; empty when the record carries none. */
  programmes: Array<{ programmeId?: string; programmeName?: string; subjects?: string[] }>;
}

async function requireStudent(req: express.Request): Promise<StudentContext> {
  const caller = getCaller(req);
  if (caller.tos) throw httpError(403, 'TOS staff do not take mocks. Use a student account.');
  const memberships = await listActiveMembershipsForUser(caller.uid, caller.email);
  const student = memberships.find((m) => String(m.role) === 'student' && String(m.status) === 'active');
  if (!student) throw httpError(403, 'You are not an active student of any facility.');
  const centreSnap = await adminDb.collection('centres').doc(student.centreId).get();
  if (!centreSnap.exists) throw httpError(403, 'Your facility is not available.');
  const centre = centreSnap.data() as any;
  // The platform's own member gate (same rule as validateActiveCentreService):
  // only a suspended centre loses its students. Trial and awaiting-payment
  // centres stay open for the students already enrolled in them.
  const billing = await getBillingDoc(student.centreId);
  const config = await getPlatformConfig();
  const effStatus = effectiveStatus({ ...centre } as any, billing, config);
  if (effStatus === 'suspended') throw httpError(403, 'Your facility is not available.');
  // The student record keyed by uid: the username register needs its id.
  const stuSnap = await adminDb.collection('students').where('uid', '==', caller.uid).limit(1).get();
  const stuDoc = stuSnap.docs[0];
  if (!stuDoc) throw httpError(403, 'No student record found for your sign-in.');
  const stuData = (stuDoc.data() || {}) as any;
  const programmes: StudentContext['programmes'] = Array.isArray(stuData.programmes) ? stuData.programmes : [];
  return { caller, centreId: student.centreId, studentId: stuDoc.id, avatar: typeof stuData.avatar === 'string' ? stuData.avatar.slice(0, 2000) : '', mockGate: centreMockGate(centre.audienceTypes), programmes };
}

// ---------------------------------------------------------------------------
// Batch 913: the facility admin's read-only window on the TOS mock.
// Facilities cannot create or edit mocks (TOS sets them; their only creation
// surface is assessments), so this surface is READ-ONLY: an admin sees the
// mocks set for their exam programmes, the frozen paper narrowed to the
// subjects their facility runs, and a leaderboard holding only their own
// students' rows. Nothing here starts, saves, submits or edits an attempt;
// every gate is server-side: an admins record plus an active owner/admin
// membership in the requested centre, the centre not suspended, and the
// centre's exam-programme gate on every mock served.
// ---------------------------------------------------------------------------

type MockAdminContext = {
  caller: Caller;
  centreId: string;
  centre: any;
  mockGate: ((examType: string) => boolean) | null;
};

async function requireMockAdmin(req: express.Request, centreId: string): Promise<MockAdminContext> {
  const caller = getCaller(req);
  const emailKey = String(caller.email || '').trim().toLowerCase();
  let adm = await adminDb.collection('admins').where('uid', '==', caller.uid).limit(1).get();
  if (adm.empty && emailKey) {
    adm = await adminDb.collection('admins').where('email', '==', emailKey).limit(1).get();
  }
  if (adm.empty) throw httpError(403, 'You are not an admin of this deployment.');
  const cid = String(centreId || '').trim().slice(0, 120);
  if (!cid) throw httpError(400, 'centreId is required.');
  // The centre scoping is server-side: the caller must hold an active owner
  // or admin membership in the facility they are asking about.
  await requireMembership(caller, cid, ['owner', 'admin']);
  const centreSnap = await adminDb.collection('centres').doc(cid).get();
  if (!centreSnap.exists) throw httpError(404, 'Facility not found.');
  const centre = centreSnap.data() as any;
  const billing = await getBillingDoc(cid);
  const config = await getPlatformConfig();
  const effStatus = effectiveStatus({ ...centre } as any, billing, config);
  if (effStatus === 'suspended') throw httpError(403, 'Your facility is not available.');
  return { caller, centreId: cid, centre, mockGate: centreMockGate(centre.audienceTypes) };
}

/** One read: the student's current username claim, by uid. */
async function findUsernameByUid(uid: string) {
  const snap = await adminDb.collection(USERNAMES).where('uid', '==', uid).limit(1).get();
  return snap.docs[0] || null;
}

/** Shape of the verified caller context the username helpers take. */
type UsernameCtx = { caller: { uid: string }; centreId: string; studentId: string };

/** The caller's own claim, for the Profile screen (CH1 Step 1). Returns the
 * current username, when it may change again, and whose record it is. */
async function usernameStatusFor(ctx: UsernameCtx) {
  let doc = await findUsernameByUid(ctx.caller.uid);
  // Batch 107 self-heal: students enrolled from the admin dashboard before
  // enrolment started claiming the register carry their username only on the
  // student record. When Profile opens, claim that same name if it is still
  // free, so the record and the register agree without anyone doing anything.
  if (!doc) {
    const stuSnap = await adminDb.collection('students').doc(ctx.studentId).get().catch(() => null);
    const saved = String((stuSnap && stuSnap.exists ? (stuSnap.data() as any)?.username : '') || '').trim();
    if (saved && /^[a-z0-9_]{3,40}$/.test(saved) && !USERNAME_BLOCKED.some((w) => saved.includes(w))) {
      const lower = saved.toLowerCase();
      try {
        await adminDb.runTransaction(async (tx) => {
          const target = await tx.get(adminDb.collection(USERNAMES).doc(lower));
          if (!target.exists || String((target.data() as any)?.studentId || '') === ctx.studentId) {
            const nowIso = new Date().toISOString();
            tx.set(adminDb.collection(USERNAMES).doc(lower), {
              username: saved,
              usernameLower: lower,
              studentId: ctx.studentId,
              uid: ctx.caller.uid,
              studentName: '',
              centreId: ctx.centreId,
              setBy: ctx.caller.uid,
              setByStudent: false,
              lastChangedAt: nowIso,
              updatedAt: nowIso,
            });
          }
        });
        doc = await findUsernameByUid(ctx.caller.uid);
      } catch {
        // Taken by someone else or a transient failure: Profile keeps
        // offering the normal claim flow, nothing is broken.
      }
    }
  }
  const username = doc ? String((doc.data() as any).username || '') : '';
  const lastChangedAt = doc ? String((doc.data() as any).lastChangedAt || (doc.data() as any).updatedAt || '') : '';
  // Usernames are changeable at any time: no cooldown, nothing to wait for.
  return { username, lastChangedAt: lastChangedAt || null, canChangeAt: null, canChange: true, studentId: ctx.studentId };
}

/** Claim or change the caller's username: one transaction so two students can
 * never hold one name. Shared by the mock gate and the Profile screen. */
async function claimStudentUsername(ctx: UsernameCtx, name: string): Promise<{ username: string; changed: boolean }> {
  if (!/^[A-Za-z0-9_-]{4,16}$/.test(name)) throw httpError(400, 'Usernames are 4 to 16 letters, numbers, underscores or dashes.');
  const lower = name.toLowerCase();
  if (USERNAME_BLOCKED.some((w) => lower.includes(w))) throw httpError(400, 'That name is not allowed. Pick another.');
  const nowIso = new Date().toISOString();
  let changed = false;
  await adminDb.runTransaction(async (tx) => {
    const mine = await tx.get(adminDb.collection(USERNAMES).where('studentId', '==', ctx.studentId));
    const current = mine.docs[0] || null;
    if (current) {
      if (current.id === lower) {
        // Same name, nothing to do.
        return;
      }
    }
    const target = await tx.get(adminDb.collection(USERNAMES).doc(lower));
    if (target.exists && String((target.data() as any)?.studentId || '') !== ctx.studentId) {
      throw httpError(409, 'That username is already taken.');
    }
    changed = true;
    for (const d of mine.docs) if (d.id !== lower) tx.delete(d.ref);
    tx.set(adminDb.collection(USERNAMES).doc(lower), {
      username: name,
      usernameLower: lower,
      studentId: ctx.studentId,
      uid: ctx.caller.uid,
      studentName: '',
      centreId: ctx.centreId,
      setBy: ctx.caller.uid,
      setByStudent: true,
      lastChangedAt: nowIso,
      updatedAt: nowIso,
    });
  });
  cacheClearFor(ctx.caller.uid);
  if (!changed) {
    void audit({ area: 'student-mock', action: 'username.keep', studentId: ctx.studentId, username: name, by: ctx.caller.uid });
    return { username: name, changed: false };
  }
  void audit({ area: 'student-mock', action: 'username.claim', studentId: ctx.studentId, username: name, by: ctx.caller.uid });
  return { username: name, changed: true };
}

// ---------------------------------------------------------------------------
// Marking. A pure function over the saved answers and the server-only key.
// The score scale comes from the mock's frozen settings, never from code.
// ---------------------------------------------------------------------------
export interface MarkResult {
  answered: number;
  correct: number;
  scoreScaled: number;
  perSubject: Array<{ subject: string; correct: number; total: number }>;
  perTopic: Array<{ subject: string; topic: string; correct: number; total: number }>;
}

export function markWithKey(savedAnswers: Record<string, any>, keyItems: KeyItem[], scoreScale: number): MarkResult {
  let answered = 0;
  let correct = 0;
  const subj = new Map<string, { correct: number; total: number }>();
  const topic = new Map<string, { subject: string; topic: string; correct: number; total: number }>();
  // Essay rows are marked by the AI marker, not the key: they sit out of the
  // MCQ scoring here until their marks fold in (batch 317 draws them; the
  // marking wiring lands next).
  const mcqItems = (keyItems || []).filter((item) => String((item as any).type || 'mcq') !== 'essay');
  for (const item of mcqItems) {
    const pick = savedAnswers?.[item.id];
    const choice = pick && typeof pick === 'object' ? String(pick.choice || '') : String(pick || '');
    const isAnswered = (CHOICES as readonly string[]).includes(choice);
    if (isAnswered) answered += 1;
    const isCorrect = isAnswered && choice === String(item.correct || '').toUpperCase();
    if (isCorrect) correct += 1;
    const subject = String(item.subject || 'General');
    const s = subj.get(subject) || { correct: 0, total: 0 };
    s.total += 1;
    if (isCorrect) s.correct += 1;
    subj.set(subject, s);
    const tKey = `${subject}||${String(item.topic || '')}`;
    const t = topic.get(tKey) || { subject, topic: String(item.topic || ''), correct: 0, total: 0 };
    t.total += 1;
    if (isCorrect) t.correct += 1;
    topic.set(tKey, t);
  }
  const total = mcqItems.length || 1;
  const scale = Number.isFinite(scoreScale) && scoreScale > 0 ? scoreScale : 100;
  return {
    answered,
    correct,
    scoreScaled: Math.round((correct / total) * scale),
    perSubject: [...subj.entries()].map(([subject, v]) => ({ subject, ...v })),
    perTopic: [...topic.values()],
  };
}

// ---------------------------------------------------------------------------
// Batch 319: essay marking wiring. The mock's essay rows sit out of the MCQ
// key mark (markWithKey above) and are marked by the same AI marker practice
// uses (essayMarking.ts). At submit the attempt records the essay part's
// shape (total, answered count); the marking runs right after submit in the
// background, and when it lands the attempt's score folds the essay marks
// in, the tally gains them, and an Immediate programme's live board is
// rebuilt from the final score. The hourly release sweep retries anything
// still unmarked before it releases, so results never hang on one AI round
// trip and a released board always carries final scores.
// ---------------------------------------------------------------------------
const ESSAY_MARK_RETRIES = 5;
const ESSAY_ITEMS_PER_CALL = 15;

// Batch 1039: every essay question carries exactly 10 marks in total (the
// user's ruling), so the frozen paper's older marks no longer decide; the
// marker divides each essay's 10 across its parts and the fold counts 10.
const MOCK_ESSAY_TOTAL = 10;

/** The marking request for one attempt's essays: stem and guide come from the
 *  frozen paper and the key, the student's answer from their saved work.
 *  Each essay is one item with one total (the bank's essays carry a single
 *  mark, no per-part marks), so the marker returns one grade per essay. */
async function buildMockMarkingItems(mockId: string, essayRows: KeyItem[], savedAnswers: Record<string, any>, examType: string): Promise<MarkingItem[]> {
  if (essayRows.length === 0) return [];
  const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(mockId).get();
  const paperRows = ((paperSnap.data() as any)?.questions || []) as any[];
  const textById = new Map<string, string>(paperRows.map((q) => [String(q.id), String(q.text || '')]));
  return essayRows.map((k, i) => {
    const stem = (textById.get(String(k.id)) || '').slice(0, 4000);
    const marks = MOCK_ESSAY_TOTAL;
    return {
      questionIndex: i,
      stem,
      subject: String(k.subject || 'General').slice(0, 120),
      topic: String(k.topic || '').slice(0, 160),
      targetExam: String(examType || 'Standard').slice(0, 60),
      totalEssayMarks: marks,
      essayMarks: marks,
      leaves: [{
        key: 'essay',
        question: stem.slice(0, 2000),
        modelAnswer: String(k.markingGuide || '').slice(0, 8000),
        maxMarks: marks,
        studentAnswer: String(savedAnswers?.[String(k.id)]?.text || '').slice(0, 8000),
      }],
    };
  });
}

/** Mark one attempt's essays with the AI marker and fold the marks into its
 *  score. Claims the attempt in a transaction first, so a submit-path mark
 *  and a sweep retry can never run twice on the same attempt. On failure the
 *  attempt goes back to the retry queue (the release sweep picks it up). */
async function markMockEssayAttempt(mockId: string, uid: string, attemptDocIdIn?: string): Promise<void> {
  const attemptRef = adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocIdIn || attemptDocId(mockId, uid, 1));
  const claimed = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(attemptRef);
    if (!snap.exists) return false;
    const a = snap.data() as any;
    if (String(a.status || '') !== 'submitted') return false;
    const attempts = Number(a.essayMarkAttempts || 0);
    if (attempts >= ESSAY_MARK_RETRIES) return false;
    const state = String(a.essayMarking || '');
    const staleRunning = state === 'running' && Date.now() - (Date.parse(String(a.essayMarkingAt || '')) || 0) > 10 * 60 * 1000;
    if (state !== 'pending' && state !== 'failed' && !staleRunning) return false;
    tx.update(attemptRef, { essayMarking: 'running', essayMarkingAt: new Date().toISOString() });
    return true;
  });
  if (!claimed) return;
  try {
    const a = ((await attemptRef.get()).data() || {}) as any;
    const keySnap = await adminDb.collection(MOCK_KEYS).doc(mockId).get();
    const allKey = ((keySnap.data() as any)?.items || []) as KeyItem[];
    const picked = Array.isArray(a.selectedSubjects) && a.selectedSubjects.length > 0
      ? (a.selectedSubjects as unknown[]).map((s: unknown) => normSubject(s))
      : null;
    const scopedKey = picked ? allKey.filter((k) => picked.includes(normSubject(k.subject))) : allKey;
    const essayRows = scopedKey.filter((k) => String((k as any).type || 'mcq') === 'essay');
    const saved = a.savedAnswers || {};
    const mockSnap = await adminDb.collection(MOCKS).doc(mockId).get();
    const mock = mockSnap.exists ? (mockSnap.data() as any) : null;
    const fields = essayAttemptFields(scopedKey, saved);
    if (essayRows.length === 0 || !fields.anyText) {
      // Nothing to send the marker: score the essays zero in place.
      await attemptRef.update({
        essayMarking: 'done',
        essayMarked: true,
        essayMarkedAt: new Date().toISOString(),
        essayScore: 0,
        essayGrades: fields.zeroGrades,
      });
      return;
    }
    const items = await buildMockMarkingItems(mockId, essayRows, saved, String(mock?.examType || ''));
    let grades: MarkedLeafGrade[] = [];
    for (let i = 0; i < items.length; i += ESSAY_ITEMS_PER_CALL) {
      // One AI round trip per chunk; the items carry their paper-wide index,
      // so the grades map back onto the essay rows regardless of chunking.
      grades = grades.concat(await markEssays(items.slice(i, i + ESSAY_ITEMS_PER_CALL)));
    }
    const byIdx = new Map<number, MarkedLeafGrade>(grades.map((g) => [g.questionIndex, g]));
    const gradeRows: EssayGradeRow[] = essayRows.map((k, i) => {
      const g = byIdx.get(i);
      if (!g) throw new Error(`essay ${i} came back unmarked`);
      const marks = MOCK_ESSAY_TOTAL;
      return {
        id: String(k.id),
        marksAwarded: Math.max(0, Math.min(marks, Number(g.marksAwarded) || 0)),
        essayMarks: marks,
        feedback: String(g.feedback || ''),
        missedPoints: Array.isArray(g.missedPoints) ? g.missedPoints.slice(0, 3) : [],
      };
    });
    const fold = foldEssayMarks(
      { answered: Number(a.score?.answered || 0), correct: Number(a.mcqScore ?? a.score?.correct ?? 0), perSubject: a.perSubject || [], perTopic: a.perTopic || [] },
      gradeRows,
      essayRows,
      Number(a.mcqCount || 0),
      fields.essayAnswered,
      Number(a.scoreScale || 100),
    );
    await attemptRef.update({
      essayMarking: 'done',
      essayMarked: true,
      essayMarkedAt: new Date().toISOString(),
      essayScore: fold.essayScore,
      essayGrades: gradeRows,
      score: { answered: fold.answered, correct: fold.combined },
      scoreCorrect: fold.combined,
      scoreScaled: fold.scaled,
      weightMarks: fold.weightMarks,
      perSubject: fold.perSubject,
      perTopic: fold.perTopic,
    });
    await bumpMockTally(mockId, fold.essayScore, Number(a.tallyShards || 1));
    // Immediate programmes show the result the moment it is final: rebuild
    // the live board from the full score, the same idempotent rebuild the
    // sweep runs at window close.
    const sched = scheduleFromStored(mock?.schedule, 6, 0);
    if (sched.resultsMode === 'unfixed') {
      const meta = {
        examType: String(mock?.examType || '') || null,
        mockTitle: liveMockTitle(mock),
        mockDate: String(mock?.date || mockIdDateOf(mockId)),
      };
      const groupId = mock && mock.groupId ? String(mock.groupId) : '';
      if (groupId && Array.isArray(mock?.dates) && mock.dates.length > 1) {
        await releaseCycleLive(groupId, mockId, meta);
      } else {
        const { scoreCounts } = await rebuildDayBoard(mockId, meta);
        let higher = 0;
        for (const k of Object.keys(scoreCounts)) {
          const v = Number(k);
          if (v > fold.combined) higher += Number(scoreCounts[k] || 0);
        }
        await attemptRef.update({ rankCorrect: higher + 1 });
      }
    }
  } catch (error: any) {
    await attemptRef.update({ essayMarking: 'failed', essayMarkAttempts: FieldValue.increment(1) }).catch(() => undefined);
    throw error;
  }
}

/** The sweep's retry: mark every still-unmarked essay attempt of one mock
 *  (or of a whole cycle), a bounded batch per pass. Returns how many are
 *  still outstanding so a release can wait for the next hourly pass. */
export async function markPendingMockEssays(opts: { mockId?: string; groupId?: string; cap?: number }): Promise<{ marked: number; remaining: number }> {
  const cap = Math.max(1, Math.min(12, Number(opts?.cap) || 6));
  let query = adminDb.collection(MOCK_ATTEMPTS) as any;
  if (opts?.groupId) query = query.where('groupId', '==', opts.groupId);
  else if (opts?.mockId) query = query.where('mockId', '==', opts.mockId);
  else return { marked: 0, remaining: 0 };
  const snap = await query.where('essayPending', '==', true).limit(60).get();
  const pending = snap.docs
    .map((d) => ({ ref: d.ref, a: d.data() as any }))
    .filter((r) => String(r.a.status || '') === 'submitted')
    // Batch 982: a retake marks at its own submit; the record sweep skips it.
    .filter((r) => r.a.retake !== true)
    .filter((r) => Number(r.a.essayMarkAttempts || 0) < ESSAY_MARK_RETRIES)
    .filter((r) => {
      const state = String(r.a.essayMarking || '');
      if (state === 'pending' || state === 'failed') return true;
      return state === 'running' && Date.now() - (Date.parse(String(r.a.essayMarkingAt || '')) || 0) > 10 * 60 * 1000;
    });
  let marked = 0;
  for (const r of pending.slice(0, cap)) {
    try {
      await markMockEssayAttempt(String(r.a.mockId || ''), String(r.a.uid || ''));
      marked += 1;
    } catch (e: any) {
      console.error(`[student-mock] sweep essay marking failed for ${String(r.a.mockId || '')}__${String(r.a.uid || '')}:`, e?.message || e);
    }
  }
  return { marked, remaining: Math.max(0, pending.length - marked) };
}

// ---------------------------------------------------------------------------
// Batch 911: the student attempt side of the mock redesign. "Subjects per
// mock" now caps how many subjects a student SELECTS when starting an
// attempt, and the student's registered subject combination (academic
// details, per programme) decides which of the mock's subjects show to
// them. The mock's own subject list stays whatever the admin set; the
// paper and the marking key follow the selection.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

/** The subjects of this mock that are open to this student on a given day:
 *  the mock's own subjects, narrowed to that day's subjects on a multi-day
 *  mock, then narrowed to the student's registered combination for the
 *  programme (matched on the programme id or its name). A student with no
 *  registered subjects for the programme, or an empty intersection, sees
 *  everything, so nobody is locked out of a mock by empty or stale
 *  academic details. */
/** Batch 936: the FULL subject list a mock runs on a given day, before any
 *  registered-subject scoping. The calendar's full timetable shows this, so
 *  a student can see which other subjects write on a day that is not theirs. */
export function dayMockSubjects(mock: any, onDate?: string): string[] {
  let specs: any[] = Array.isArray(mock?.subjects) ? mock.subjects : [];
  if (onDate && Array.isArray(mock?.dates) && mock.dates.length > 1) {
    const day = specs.filter((s) => normSubject(s?.date || mock.date) === normSubject(onDate));
    if (day.length > 0) specs = day;
  }
  const out: string[] = [];
  for (const s of specs) {
    const name = String(s?.subject || '').trim();
    if (name && !out.some((x) => normSubject(x) === normSubject(name))) out.push(name);
  }
  return out;
}

/** Batch 936: the subject names the student registered for, on the exam
 *  programme this mock belongs to. Empty when the student has no academic
 *  details on file (legacy accounts). */
export function registeredMockSubjects(mock: any, programmes: unknown): string[] {
  const list = Array.isArray(programmes) ? programmes : [];
  const exam = normSubject(mock?.examType);
  const prog = list.find((p: any) => normSubject(p?.programmeId) === exam || normSubject(p?.programmeName) === exam);
  return prog && Array.isArray(prog.subjects)
    ? prog.subjects.map((s: unknown) => String(s || '').trim()).filter(Boolean)
    : [];
}

export function visibleMockSubjects(mock: any, programmes: unknown, onDate?: string): string[] {
  const all = dayMockSubjects(mock, onDate);
  const registered = registeredMockSubjects(mock, programmes).map((s) => normSubject(s));
  if (registered.length === 0) return all;
  // Batch 936 user ruling: when none of the day's subjects are the
  // student's, an EMPTY list IS the answer. There is no fallback to the
  // day's full list any more; the app answers with guidance instead.
  return all.filter((s) => registered.includes(normSubject(s)));
}

/** Batch 936 -> 984: no surface reads the word "Automated" any more, admin
 *  or student. An automation-made mock reads "Live" (liveMockTitle, keyed on
 *  the doc's automation mark); stored legacy strings like
 *  "Automated NECO mock" map here. Manual mocks keep their own title. */
export function studentMockTitle(t: unknown): string {
  return String(t || '').replace(/^\s*automated\s+/i, 'Live ');
}

/** Batch 320: the registered exam programme a picker name points at,
 *  matched on the stored name or id. */
function resolveStudentProgramme(
  programmes: StudentContext['programmes'],
  name: string,
): StudentContext['programmes'][number] | null {
  const want = name.trim().toLowerCase();
  return programmes.find((p) => String(p.programmeName || '').trim().toLowerCase() === want
    || String(p.programmeId || '').trim().toLowerCase() === want) || null;
}

/** "Subjects per mock" per programme: the JAMB block's subjectCount for the
 *  multi-subject programmes, the WAEC/NECO block's for single-paper exams. */
export function mockSubjectCap(examType: string, settings: MockSettings): number {
  const key = programmeScheduleKey(examType);
  const raw = key === 'jamb' ? settings.jamb.subjectCount : settings.waecNeco.subjectCount;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= SUBJECTS_MAX ? n : SUBJECTS_MAX;
}


/** Batch 1048: the selected subjects' MCQ and essay counts separately, so the
 * day card can spell both out for the student instead of one merged total. */
export function selectedQuestionSplit(mock: any, selected: string[]): { mcq: number; essay: number } {
  const set = new Set(selected.map((s) => normSubject(s)));
  let mcq = 0;
  let essay = 0;
  for (const s of Array.isArray(mock?.subjects) ? mock.subjects : []) {
    if (set.has(normSubject(s?.subject))) {
      mcq += Number(s?.count || 0);
      essay += Number(s?.essay || 0);
    }
  }
  return { mcq, essay };
}

/** Total questions the selected subjects carry (MCQ + essay per subject). */
export function selectedQuestionCount(mock: any, selected: string[]): number {
  const set = new Set(selected.map((s) => normSubject(s)));
  let total = 0;
  for (const s of Array.isArray(mock?.subjects) ? mock.subjects : []) {
    if (set.has(normSubject(s?.subject))) total += Number(s?.count || 0) + Number(s?.essay || 0);
  }
  return total;
}

// ---------------------------------------------------------------------------
// Batch 912: the multi-day attempt engine's result accumulation. A multi-day
// mock freezes one child mock per day (every child shares the draft's id as
// its groupId), so each day is already its own attempt, paper, key, tally and
// release. What this batch adds is the accumulation the spec calls for: each
// day's subjects add to the previous results until the cycle completes, the
// leaderboard ranks accumulated totals, and nothing ever mixes two exam
// programmes together.
// ---------------------------------------------------------------------------

/** A student's accumulated result across the submitted days of one mock
 *  cycle: correct answers and taken questions sum, per-subject and per-topic
 *  rows merge, and the scaled score is the question-weighted average of the
 *  days. One day alone reads exactly like the old single-day result. */
export interface AccumulatedResult {
  answered: number;
  correct: number;
  questionCount: number;
  scoreScaled: number | null;
  scoreScale: number;
  perSubject: Array<{ subject: string; correct: number; total: number }>;
  perTopic: Array<{ subject: string; topic: string; correct: number; total: number }>;
}

/** The mock's own dates: its `dates` array, or its single `date`. */
export function mockDatesOf(mock: any): string[] {
  const list = Array.isArray(mock?.dates) && mock.dates.length > 0
    ? mock.dates.map((d: unknown) => String(d)).filter(Boolean)
    : [String(mock?.date || '')].filter(Boolean);
  return list;
}

/** Batch 982: retakes. The "Attempts per day" value on a programme's mock
 *  settings lets a student sit the same day's mock more than once. The
 *  mock's frozen schedule carries the value it was frozen with; a mock
 *  frozen before the setting meant anything answers to the programme's
 *  current setting, so raising the number works on today's mock at once. */
function attemptsAllowedOf(mock: any, settings: MockSettings): number {
  const raw = Number(mock?.schedule?.mocksPerDay);
  if (Number.isInteger(raw) && raw >= 1 && raw <= 10) return raw;
  const cur = Number(scheduleOf(settings, String(mock?.examType || ''))?.mocksPerDay);
  return Number.isInteger(cur) && cur >= 1 && cur <= 10 ? cur : 1;
}

/** Batch 982: attempt doc ids. The first attempt (the record) keeps the
 *  plain id; a retake appends __r<attemptNo>. */
function attemptDocId(mockId: string, uid: string, attemptNo: number): string {
  return attemptNo > 1 ? `${mockId}__${uid}__r${attemptNo}` : `${mockId}__${uid}`;
}

/** Batch 982: every attempt one student holds on one mock, record first.
 *  A retake can only exist once the record is submitted, so a student who
 *  has not finished pays one read, not one per allowed attempt. */
async function loadStudentAttempts(mockId: string, uid: string, allowed: number) {
  const first = await adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocId(mockId, uid, 1)).get();
  if (!first.exists) return [];
  const rows: Array<{ no: number; data: any }> = [{ no: 1, data: first.data() as any }];
  const allowedN = Math.max(1, Math.min(10, Number.isInteger(allowed) ? allowed : 1));
  if (String(rows[0].data.status || '') === 'submitted' && allowedN > 1) {
    const rest = await adminDb.getAll(...Array.from({ length: allowedN - 1 }, (_, i) =>
      adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocId(mockId, uid, i + 2))));
    rest.forEach((snap: any, i: number) => {
      if (snap && snap.exists) rows.push({ no: i + 2, data: snap.data() as any });
    });
  }
  return rows.sort((a, b) => a.no - b.no);
}

export function accumulateStudentAttempts(attempts: unknown[]): AccumulatedResult {
  let answered = 0;
  let correct = 0;
  let questionCount = 0;
  let scale = 0;
  let weightedScaled = 0;
  let weightedN = 0;
  const subj = new Map<string, { subject: string; correct: number; total: number }>();
  const topic = new Map<string, { subject: string; topic: string; correct: number; total: number }>();
  for (const a of attempts || []) {
    const row = a as any;
    if (!row || String(row.status || '') !== 'submitted') continue;
    answered += Number(row.score?.answered ?? 0) || 0;
    correct += Number(row.scoreCorrect ?? row.score?.correct ?? 0) || 0;
    // Batch 319: a paper with essays weighs by its marks total (MCQs one
    // mark each, essays their own totals), recorded as weightMarks; older
    // and MCQ-only rows keep their question count.
    const qc = Number(row.weightMarks ?? row.questionCount ?? 0) || 0;
    questionCount += qc;
    const sc = Number(row.scoreScale || 0);
    if (sc > 0) scale = sc;
    const sScaled = row.scoreScaled == null ? null : Number(row.scoreScaled);
    if (sScaled != null && qc > 0) {
      weightedScaled += sScaled * qc;
      weightedN += qc;
    }
    for (const r of Array.isArray(row.perSubject) ? row.perSubject : []) {
      const key = normSubject(r?.subject);
      const cur = subj.get(key) || { subject: String(r?.subject || 'General'), correct: 0, total: 0 };
      cur.correct += Number(r?.correct ?? 0) || 0;
      cur.total += Number(r?.total ?? 0) || 0;
      subj.set(key, cur);
    }
    for (const r of Array.isArray(row.perTopic) ? row.perTopic : []) {
      const key = `${normSubject(r?.subject)}||${normSubject(r?.topic)}`;
      const cur = topic.get(key) || { subject: String(r?.subject || 'General'), topic: String(r?.topic || ''), correct: 0, total: 0 };
      cur.correct += Number(r?.correct ?? 0) || 0;
      cur.total += Number(r?.total ?? 0) || 0;
      topic.set(key, cur);
    }
  }
  return {
    answered,
    correct,
    questionCount,
    scoreScaled: weightedN > 0 ? Math.round(weightedScaled / weightedN) : null,
    scoreScale: scale,
    perSubject: [...subj.values()],
    perTopic: [...topic.values()],
  };
}

/** One row per student for a cycle leaderboard: accumulated correct across
 *  the cycle's submitted days, tie-broken by their fastest single day. */
export function accumulateCycleRows(attempts: unknown[]): Array<{ username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }> {
  const byUser = new Map<string, { username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }>();
  for (const a of attempts || []) {
    const row = a as any;
    if (!row || String(row.status || '') !== 'submitted') continue;
    const username = String(row.username || '').trim();
    if (!username) continue;
    // Batch 920: a cycle groups by the student's own uid when the attempt
    // carries it, falling back to the username for older rows, and each
    // student's facility and profile picture ride their row onto the board.
    const uid = String(row.uid || '').trim().slice(0, 64);
    const centreId = String(row.centreId || '').trim().slice(0, 64);
    const avatar = typeof row.avatar === 'string' ? row.avatar.slice(0, 2000) : '';
    const key = uid || username;
    const cur = byUser.get(key) || { username, score: 0, sortMs: Number.MAX_SAFE_INTEGER, uid: uid || undefined, centreId: centreId || undefined, avatar: avatar || undefined };
    cur.score += Number(row.scoreCorrect ?? 0) || 0;
    const ms = Number(row.sortMs ?? 0) || 0;
    if (ms >= 0 && ms < cur.sortMs) cur.sortMs = ms;
    if (!cur.uid && uid) cur.uid = uid;
    if (!cur.centreId && centreId) cur.centreId = centreId;
    if (!cur.avatar && avatar) cur.avatar = avatar;
    byUser.set(key, cur);
  }
  return [...byUser.values()].map((r) => ({ ...r, sortMs: r.sortMs === Number.MAX_SAFE_INTEGER ? 0 : r.sortMs }));
}

/** The cycle standings from accumulated rows: score desc, the faster day
 *  breaks a tie, tied scores share the first of their group's rank, and the
 *  histogram keeps every row (not just the top N) so each student's own-rank
 *  math at read time stays exact. */
export function buildCycleStandings(rows: Array<{ username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }>, topN = 100): {
  entries: Array<{ rank: number; username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }>;
  scoreCounts: Record<string, number>;
  totalAttempts: number;
} {
  const sorted = [...(rows || [])].sort((a, b) => (b.score - a.score) || (a.sortMs - b.sortMs));
  const entries: Array<{ rank: number; username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }> = [];
  sorted.slice(0, topN).forEach((e, i) => {
    const rank = i > 0 && sorted[i - 1].score === e.score ? entries[i - 1].rank : i + 1;
    entries.push({ rank, username: e.username, score: e.score, sortMs: e.sortMs, uid: e.uid, centreId: e.centreId, avatar: e.avatar });
  });
  const scoreCounts: Record<string, number> = {};
  for (const r of sorted) {
    const k = String(r.score);
    scoreCounts[k] = (scoreCounts[k] || 0) + 1;
  }
  return { entries, scoreCounts, totalAttempts: sorted.length };
}

/** Batch 920: the record behind a tapped student's card comes from their
 *  first attempts only. A retake is practice, never a record: it adds no
 *  mock to the count and its score never becomes the best one. Each mock
 *  day keeps its earliest submitted attempt; a cycle's days then sum
 *  together the same way the board ranks them, and standalone mocks stand
 *  alone. Nothing on the student side ever says the rule out loud. */
export function firstAttemptRecord(attempts: unknown[]): { mocksTaken: number; bestScore: number | null } {
  const firstByMock = new Map<string, { gid: string; score: number; at: string }>();
  for (const a of attempts || []) {
    const row = a as any;
    if (!row || String(row.status || '') !== 'submitted') continue;
    const mockId = String(row.mockId || '').trim() || String(row.id || '').trim();
    if (!mockId) continue;
    const at = String(row.submittedAt || '');
    const score = Number(row.scoreCorrect || 0) || 0;
    const cur = firstByMock.get(mockId);
    if (!cur || (at && (!cur.at || at < cur.at))) {
      firstByMock.set(mockId, { gid: String(row.groupId || '').trim(), score, at });
    }
  }
  const mocksTaken = firstByMock.size;
  let bestScore = 0;
  const cycleTotals = new Map<string, number>();
  for (const f of firstByMock.values()) {
    if (f.gid) cycleTotals.set(f.gid, (cycleTotals.get(f.gid) || 0) + f.score);
    else if (f.score > bestScore) bestScore = f.score;
  }
  for (const t of cycleTotals.values()) if (t > bestScore) bestScore = t;
  return { mocksTaken, bestScore: bestScore > 0 ? bestScore : null };
}

/** Rank from an accumulated histogram: 1 + everyone who scored higher. */
export function rankFromCounts(scoreCounts: Record<string, number>, score: number): number {
  let higher = 0;
  for (const k of Object.keys(scoreCounts || {})) {
    const v = Number(k);
    if (v > score) higher += Number(scoreCounts[k] || 0);
  }
  return higher + 1;
}

/** Batch 926: every usable mock set for one date, whatever exam programme
 *  it serves. The date query reads legacy mock-<date> documents and
 *  programme-scoped mock-<date>-<examKey> documents alike, so one day can
 *  carry a mock for every programme at once. */
export async function mocksForDate(date: string): Promise<any[]> {
  const snap = await adminDb.collection(MOCKS).where('date', '==', date).get();
  return snap.docs
    .map((d) => d.data() as any)
    .filter((m) => !['cancelled', 'void', 'draft', 'archived'].includes(String(m.status)));
}

/** Batch 926: the student's live attempt for today, whichever programme's
 *  mock it opened. The exam screen sends its mock id when it knows it; a
 *  request without one resolves the day's open attempts and takes the
 *  newest, so the exam loop keeps working on both id shapes. */
async function openTodayAttempt(
  uid: string,
  today: string,
  bodyMockId: unknown,
  attemptId?: unknown,
): Promise<{ attempt: any; mockId: string; attemptNo: number } | null> {
  const dateMocks = await mocksForDate(today);
  const candidateIds = Array.from(new Set([
    ...dateMocks.map((m) => String(m.id || programmeMockIdFor(today, m.examType))),
    `mock-${today}`,
  ]));
  // Batch 982: the exam screen names its attempt when it knows it; one read
  // resolves it. The id shape is checked, never trusted blindly.
  const hint = String(attemptId || '').trim();
  if (hint) {
    const tail = /__r(\d{1,2})$/.exec(hint);
    const no = tail ? Number(tail[1]) : 1;
    const base = tail ? hint.slice(0, hint.length - tail[0].length) : hint;
    if (no >= 1 && no <= 10 && base.endsWith(`__${uid}`)) {
      const hintMock = base.slice(0, base.length - uid.length - 2);
      if (/^mock-\d{4}-\d{2}-\d{2}(-[a-z0-9_]+)?$/.test(hintMock) && hintMock.startsWith(`mock-${today}`)) {
        const snap = await adminDb.collection(MOCK_ATTEMPTS).doc(hint).get();
        if (snap.exists) {
          const a = snap.data() as any;
          if (String(a.status || '') === 'open') return { attempt: a, mockId: hintMock, attemptNo: no };
        }
      }
    }
  }
  const snaps = candidateIds.length
    ? await adminDb.getAll(...candidateIds.map((id) => adminDb.collection(MOCK_ATTEMPTS).doc(`${id}__${uid}`)))
    : [];
  const open: Array<{ id: string; attempt: any; attemptNo: number }> = [];
  snaps.forEach((snap: any, i: number) => {
    if (!snap || !snap.exists) return;
    const a = snap.data() as any;
    if (String(a.status || '') === 'open') open.push({ id: candidateIds[i], attempt: a, attemptNo: 1 });
  });
  if (!open.length) {
    // Batch 982: an open retake answers too (a client that names no attempt).
    const retakeDocs: Array<{ id: string; no: number; docId: string }> = [];
    for (const id of candidateIds) {
      for (let n = 2; n <= 10; n += 1) retakeDocs.push({ id, no: n, docId: `${id}__${uid}__r${n}` });
    }
    if (retakeDocs.length) {
      const rs = await adminDb.getAll(...retakeDocs.map((r) => adminDb.collection(MOCK_ATTEMPTS).doc(r.docId)));
      rs.forEach((snap: any, i: number) => {
        if (!snap || !snap.exists) return;
        const a = snap.data() as any;
        if (String(a.status || '') === 'open') open.push({ id: retakeDocs[i].id, attempt: a, attemptNo: retakeDocs[i].no });
      });
    }
  }
  if (!open.length) return null;
  const wanted = String(bodyMockId || '').trim();
  const pick = (wanted && open.find((o) => o.id === wanted))
    || open.sort((a, b) => String(b.attempt.startedAt || '').localeCompare(String(a.attempt.startedAt || '')))[0];
  return { attempt: pick.attempt, mockId: pick.id, attemptNo: pick.attemptNo };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// GET status?date=: one day's mock view for the student date strip. Today is
// served by the main status route; this covers past and upcoming days: what
// was scheduled, whether the student took it, and the released result.
// ---------------------------------------------------------------------------
// Batch 971: the WAEC/NECO cycle's last day, read from the automation
// anchor and cached briefly, so the day gates never add a read per tap.
let cycleAnchorCache: { at: number; anchor: string } | null = null;
async function activeCycleLastFor(today: string): Promise<string> {
  if (cycleAnchorCache && Date.now() - cycleAnchorCache.at < 300_000) {
    const anchor = cycleAnchorCache.anchor;
    return anchor ? addDaysYmd(anchor, cycleForDate(anchor, today).cycleIndex * 14 + 13) : '';
  }
  let anchor = '';
  try {
    const snap = await adminDb.collection('mockAutomation').doc('global').get();
    if (snap.exists) {
      const wn = ((snap.data() as any)?.waecNeco) || {};
      if (wn.enabled === true && /^\d{4}-\d{2}-\d{2}$/.test(String(wn.anchorMonday || ''))) anchor = String(wn.anchorMonday);
    }
  } catch { anchor = ''; }
  cycleAnchorCache = { at: Date.now(), anchor };
  return anchor ? addDaysYmd(anchor, cycleForDate(anchor, today).cycleIndex * 14 + 13) : '';
}

async function dayStatus(
  res: express.Response,
  ctx: StudentContext,
  date: string,
  today: string,
  qProgRaw = '',
  qProg: StudentContext['programmes'][number] | null = null,
): Promise<unknown> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'That date is not valid.');
    const diff = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
    if (Math.abs(diff) > 62) throw httpError(400, 'That date is out of range.');

    // Batch 322: past days answer for themselves whatever programme the
    // picker holds - the day's mock is the day's mock, so the picker never
    // has to appear on a past date.
    const past = diff < 0;
    const cacheKey = `status:${ctx.caller.uid}:${date}:${past ? 'past' : qProg ? qProgRaw : 'all'}`;
    const cached = cacheGet(cacheKey);
    if (cached) return res.json(cached);

    // Batch 926: one date can carry a mock per exam programme. The day
    // reads every mock on the date once and picks the one this student is
    // reading: a past day answers with the mock they actually sat (batch
    // 322), today and upcoming answer the picked programme's own mock
    // (batch 320).
    const allMocks = (await mocksForDate(date)).slice()
      .sort((a, b) => String(a.examType).localeCompare(String(b.examType)) || String(a.id).localeCompare(String(b.id)));
    // Batch 971: today and upcoming answer through the same cycle gates the
    // calendar keeps. WAEC and NECO show nothing beyond the running
    // two-week cycle, and JAMB rides a weekly cycle: Monday to Saturday
    // carry the mock, Sunday rests, the next week appears only when its
    // Monday begins. Past days keep whatever they carried.
    const activeCycleLast = past ? '' : await activeCycleLastFor(today);
    const jambWeekEnd = past ? '' : jambWeekForDate(today).weekEnd;
    const dateMocks = past ? allMocks : allMocks.filter((mm) => {
      const t = String(mm.examType || '');
      if (activeCycleLast && date > activeCycleLast && examMatchesProgramme(t, 'waec_neco')) return false;
      if (jambWeekEnd && date > jambWeekEnd && examMatchesProgramme(t, 'jamb')) return false;
      if (weekdayOfYmd(date) === 'Sunday' && examMatchesProgramme(t, 'jamb')) return false;
      return true;
    });
    const attemptSnaps = dateMocks.length
      ? await adminDb.getAll(...dateMocks.map((mm) => adminDb.collection(MOCK_ATTEMPTS).doc(`${String(mm.id)}__${ctx.caller.uid}`)))
      : [];
    const attemptOf = new Map<string, any>();
    attemptSnaps.forEach((snap: any, i: number) => {
      if (snap && snap.exists) attemptOf.set(String(dateMocks[i].id), snap.data());
    });
    let m: any = null;
    if (past) {
      const sat = dateMocks.find((mm) => String((attemptOf.get(String(mm.id)) || {}).status || '') === 'submitted');
      m = sat || dateMocks[0] || null;
    } else {
      const gated = ctx.mockGate ? dateMocks.filter((mm) => ctx.mockGate!(String(mm.examType || ''))) : dateMocks;
      const picked = qProg
        ? gated.filter((mm) => examMatchesProgramme(String(mm.examType || ''), qProg) || examMatchesProgramme(qProg, String(mm.examType || '')))
        : gated;
      m = picked[0] || null;
    }
    const usable = Boolean(m);
    const a = m ? (attemptOf.get(String(m.id)) || null) : null;

    // Batch 56: a day's mock only shows as upcoming when the facility's exam
    // programmes include this mock's exam. Past days keep attempt-based state,
    // so results a student already sat stay visible.
    // Batch 320: the pick scopes today and upcoming days - the programme
    // picker decides what "upcoming" means for the student reading it.
    // Batch 322: a past day ignores the pick entirely, so the picker never
    // shows on past dates and the day answers with what actually happened.
    // Batch 925: a past day answers with what actually happened to this
    // student, irrespective of the exam type - the gate only scopes what is
    // coming (today and upcoming), so a mock whose programme has since been
    // archived or removed still shows on the day it was sat.
    const allowed = usable && (past || (!ctx.mockGate || ctx.mockGate(String(m.examType || ''))))
      && (past || !qProg || examMatchesProgramme(String(m.examType || ''), qProg));
    const { settings } = await readSettings();
    // Batch 1031: the day card answers with the settings' live duration.
    const mock = usable && allowed ? {
      id: String(m.id),
      // Batch 1056: the day card reads the calendar: Past/Live/Upcoming.
      title: mockTitleOnDay(m, date, today),
      examType: String(m.examType || ''),
      subjects: (m.subjects || []).map((x: any) => String(x.subject || x)),
      questionCount: Number(m.questionCount || 0),
      durationMinutes: liveDurationMinutes(settings, String(m.examType || ''), m),
      perQuestionSeconds: Math.max(0, Number(m.perQuestionSeconds || 0)),
      status: String(m.status),
    } : null;

    let state = 'no_mock';
    if (diff > 0 && allowed) state = 'upcoming';
    // Batch 322: a past day answers with what happened on it, whichever
    // programme the picker holds.
    else if (diff < 0 && usable) state = a && String(a.status) === 'submitted' ? 'submitted' : 'missed';

    const released = state === 'submitted' && Boolean(
      (m && String(m.status) === 'released')
      || a?.rankCorrect != null
      || (a?.releasesAt && Date.now() >= Date.parse(String(a.releasesAt))),
    );

    // Batch 401: the mock's own frozen schedule answers first.
    const sched = scheduleFromStored(m?.schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
    // Batch 317: unfixed programmes release on submit, so no drop time.
    const resultsMode = sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed';
    const releaseAt = resultsMode === 'fixed'
      ? new Date(mockReleaseDueMs(date, sched)).toISOString()
      : null;

    // Batch 912: a past day of a multi-day cycle also reports the running
    // total through that day (each day added to the previous ones), so the
    // date strip reads the same accumulating result the Today card shows.
    let cycleTotal: { correct: number; questionCount: number; daysDone: number; dayCount: number | null; dayIndex: number | null } | null = null;
    if (released && a?.groupId) {
      const sib = await adminDb.collection(MOCK_ATTEMPTS)
        .where('groupId', '==', String(a.groupId))
        .where('uid', '==', ctx.caller.uid)
        .get();
      const mine = sib.docs.map((d) => d.data() as any)
        .filter((x) => String(x.status || '') === 'submitted' && mockIdDateOf(String(x.mockId || '')) <= date);
      const acc = accumulateStudentAttempts(mine);
      cycleTotal = {
        correct: acc.correct,
        questionCount: acc.questionCount,
        daysDone: mine.length,
        dayCount: Number(a.cycleDayCount || 0) || null,
        dayIndex: Number(a.cycleDay || 0) || null,
      };
    }

    // Batch 925: the past day's own results, every exam programme the
    // student sat that day listed separately - the past day carries no
    // programme chips, so nothing here asks the student for a pick. One
    // mock runs each day today; the list is the shape a day with two needs.
    let pastResults: Array<{
      mockId: string; title: string; examType: string; programme: string;
      subjects: string[]; questionCount: number; durationMinutes: number;
      released: boolean; submittedAt: string | null;
      result: { scoreCorrect: number; questionCount: number; scoreScaled: number | null; scoreScale: number; rank: number | null } | null;
    }> = [];
    if (past) {
      const labelFor = (examType: string): string => {
        if (!examType) return 'Mock';
        const hit = (ctx.programmes || []).find((p: any) => examMatchesProgramme(examType, p) || examMatchesProgramme(String((p as any)?.programmeName || p || ''), examType));
        return String((hit as any)?.programmeName || examType);
      };
      type Found = { mockId: string; attempt: any };
      const found: Found[] = [];
      try {
        const q = await adminDb.collection(MOCK_ATTEMPTS)
          .where('uid', '==', ctx.caller.uid)
          .where('mockDate', '==', date)
          .get();
        q.docs.forEach((d) => {
          const data = d.data() as any;
          if (String(data.status || '') === 'submitted') found.push({ mockId: String(data.mockId || d.id), attempt: data });
        });
      } catch { /* the listing stays empty; the single attempt below still answers */ }
      if (a && String(a.status || '') === 'submitted' && m && !found.some((f) => f.mockId === String(m.id))) {
        found.push({ mockId: String(m.id), attempt: a });
      }
      const mockDocs = new Map<string, any>();
      if (m) mockDocs.set(String(m.id), m);
      const others = Array.from(new Set(found.map((f) => f.mockId))).filter((id) => id && id !== String(m?.id || '')).slice(0, 4);
      await Promise.all(others.map(async (id) => {
        try {
          const snap = await adminDb.collection(MOCKS).doc(id).get();
          if (snap.exists) mockDocs.set(id, snap.data());
        } catch { /* an unreadable mock still lists, with what the attempt carries */ }
      }));
      pastResults = found.map((f) => {
        const md = (mockDocs.get(f.mockId) || {}) as any;
        const examType = String(md.examType || f.attempt.examType || '');
        const released = Boolean(
          String(md.status || '') === 'released'
          || f.attempt.rankCorrect != null
          || (f.attempt.releasesAt && Date.now() >= Date.parse(String(f.attempt.releasesAt))),
        );
        return {
          mockId: f.mockId,
          title: mockTitleOnDay(md, date, today) || studentMockTitle(f.attempt.mockTitle || ''),
          examType,
          programme: labelFor(examType),
          subjects: (md.subjects || []).map((x: any) => String(x.subject || x)),
          questionCount: Number(md.questionCount || f.attempt.questionCount || 0),
          durationMinutes: liveDurationMinutes(settings, examType, md),
          released,
          submittedAt: f.attempt.submittedAt ? String(f.attempt.submittedAt) : null,
          result: released ? {
            scoreCorrect: Number(f.attempt.scoreCorrect || 0),
            // Batch 985: the result quotes what the student sat, never the
            // whole paper: the picked subjects' own question total. An
            // attempt with no recorded selection keeps the stored count.
            questionCount: (Array.isArray(f.attempt.selectedSubjects) && f.attempt.selectedSubjects.length > 0
              ? (selectedQuestionCount(md, f.attempt.selectedSubjects) || Number(f.attempt.questionCount || 0))
              : Number(f.attempt.questionCount || 0)),
            scoreScaled: f.attempt.scoreScaled == null ? null : Number(f.attempt.scoreScaled),
            scoreScale: Number(f.attempt.scoreScale || 0),
            rank: f.attempt.rankCorrect == null ? null : Number(f.attempt.rankCorrect),
          } : null,
        };
      });
    }

    // Batch 1010: an upcoming day answers with the scheduled subject list the
    // student's calendar card shows. The day's own subjects (the WAEC/NECO
    // cycle grid reads the days the sweep never stamped) narrowed to the
    // student's registered subjects, each with its question count. Batch 936:
    // when none of the day's subjects are theirs, the empty list IS the
    // answer. Nothing here writes.
    let upcomingSubjects: string[] = [];
    let upcomingQuestions: number[] = [];
    if (state === 'upcoming' && m) {
      let daySubs: string[] = dayMockSubjects(m, date);
      if (daySubs.length === 0 && (m.automated === true || String(m.questionSource || '') === 'automation')
        && examMatchesProgramme(String(m.examType || ''), 'waec_neco')) {
        try {
          const autoSnap = await adminDb.collection('mockAutomation').doc('global').get();
          const auto = autoSnap.exists ? normalizeAutomationSettings(autoSnap.data()) : DEFAULT_AUTOMATION_SETTINGS;
          const wn = (auto as any).waecNeco || {};
          const anchor = String(wn.anchorMonday || '');
          if (wn.enabled === true && /^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
            const cyc = cycleForDate(anchor, date);
            if (!cyc.isRestDay) {
              const waecEntry = (await loadExamRegistry()).find((e: any) => String(e?.key || '') === 'waec');
              const waecSubjects = (Array.isArray(waecEntry?.subjects) ? (waecEntry as any).subjects as unknown[] : [])
                .map((s: unknown) => {
                  if (typeof s === 'string') return { name: String(s), departments: [] as string[] };
                  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
                  const name = String((o as any).name || '');
                  const departments = Array.isArray((o as any).departments)
                    ? ((o as any).departments as unknown[]).map(String)
                    : ((o as any).department ? [String((o as any).department)] : []);
                  return { name, departments };
                })
                .filter((s) => String(s.name || '').trim().length > 0);
              const grid = buildCycleGrid(
                waecSubjects,
                anchor,
                Math.max(0, cyc.cycleIndex),
                Number(wn.salt) || 0,
                Array.isArray(wn.majors)
                  ? (wn.majors as unknown[]).map((x) => String(x || '')).filter(Boolean)
                  : DEFAULT_AUTOMATION_SETTINGS.waecNeco.majors.slice(),
              );
              const dayObj: any = grid.days[cyc.dayIndex];
              if (dayObj && !dayObj.rest) daySubs = (dayObj.subjects || []).map((s: any) => String(s.name || '')).filter(Boolean);
            }
          }
        } catch (gridError: any) {
          console.error('[student-mock] day-status cycle grid unavailable:', gridError?.message || gridError);
        }
      }
      const mineSet = registeredMockSubjects(m, ctx.programmes).map((x) => normSubject(x));
      upcomingSubjects = daySubs.filter((x) => mineSet.includes(normSubject(x)));
      upcomingQuestions = upcomingSubjects.map((x) => selectedQuestionCount(m, [x]));
    }

    const body = {
      ok: true,
      date,
      isToday: false,
      state,
      mock,
      attempt: a ? {
        status: String(a.status || ''),
        submittedAt: a.submittedAt || null,
        autoSubmitted: Boolean(a.autoSubmitted),
      } : null,
      released,
      result: released ? {
        scoreCorrect: Number(a.scoreCorrect || 0),
        // Batch 985: the picked subjects' own total, never the whole paper.
        questionCount: (m && Array.isArray(a.selectedSubjects) && a.selectedSubjects.length > 0
          ? (selectedQuestionCount(m, a.selectedSubjects) || Number(a.questionCount || 0))
          : Number(a.questionCount || 0)),
        scoreScaled: a.scoreScaled == null ? null : Number(a.scoreScaled),
        scoreScale: Number(a.scoreScale || 0),
        rank: a.rankCorrect == null ? null : Number(a.rankCorrect),
      } : null,
      cycleTotal,
      resultsMode,
      releaseAt,
      // Batch 925: the past day lists every result taken that day.
      ...(past ? { pastResults } : {}),
      // Batch 1010: the upcoming day carries the scheduled subjects the
      // calendar card shows, so the mock page answers with them instead of
      // "come back on the day".
      ...(state === 'upcoming' ? { yours: upcomingSubjects, yoursQuestions: upcomingQuestions } : {}),
    };
    if (statusCache.size >= STATUS_CACHE_MAX) statusCache.clear();
    statusCache.set(cacheKey, { at: Date.now(), body });
    res.json(body);
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    console.error('[student-mock] day status failed:', error?.message || error);
    res.status(500).json({ error: 'Could not load that day.' });
  }
}

// ---------------------------------------------------------------------------
// Batch 405: immediate results. A programme whose results mode is "unfixed"
// (Immediate) shows each student their result the moment they finish. The
// submit path has already marked the attempt and bumped the tally shards,
// so this takes the new score into the day's leaderboard in one transaction
// and stamps the attempt as released. The mock's own status stays open
// until the normal release sweep closes the day; the sweep re-sums the
// tally and rebuilds the board, so it also corrects any drift from these
// live updates. Fixed programmes never call this.
// ---------------------------------------------------------------------------
const LIVE_TOP_ENTRIES = 100;

// Batch 912: a multi-day (cycle) mock's live release. Instead of appending
// one day's score, the board is rebuilt from every submitted attempt in the
// cycle: each student's accumulated total, ranked together. The board doc
// stays the day's own board id, so the leaderboard route and every admin
// view read it exactly as before. Plain reads and one idempotent write: the
// next release (or the sweep) rebuilds it again, so a concurrent submit can
// never leave the board permanently wrong.
async function releaseCycleLive(groupId: string, boardMockId: string, a: {
  examType: string | null;
  mockTitle: string;
  mockDate: string;
}): Promise<void> {
  const sibSnap = await adminDb.collection(MOCK_ATTEMPTS)
    .where('groupId', '==', groupId)
    .get();
  const rows = accumulateCycleRows(sibSnap.docs.map((d) => d.data()));
  const { entries, scoreCounts, totalAttempts } = buildCycleStandings(rows, LIVE_TOP_ENTRIES);
  const releasedAt = new Date().toISOString();
  await adminDb.collection(MOCK_LEADERBOARDS).doc(boardMockId).set({
    id: boardMockId,
    mockId: boardMockId,
    groupId,
    examType: a.examType,
    mockDate: a.mockDate,
    mockTitle: a.mockTitle,
    releasedAt,
    totalAttempts,
    entries,
    scoreCounts,
    lastEntryScore: entries.length ? entries[entries.length - 1].score : null,
    cycle: true,
  });
  // Every submitted attempt in the cycle carries the student's accumulated
  // standing, batched in chunks like the release sweep's rank write.
  let batch = adminDb.batch();
  let n = 0;
  for (const d of sibSnap.docs) {
    const data = d.data() as any;
    if (String(data.status || '') !== 'submitted') continue;
    batch.update(d.ref, { rankCorrect: rankFromCounts(scoreCounts, Number(data.scoreCorrect || 0)) });
    n += 1;
    if (n % 400 === 0) { await batch.commit(); batch = adminDb.batch(); }
  }
  if (n % 400 !== 0) await batch.commit();
}

// Batch 319: rebuild a single-day board from the tally shards and the
// attempts, without touching the mock's own status. The essay marking's
// live rebuild uses it: the score the submit put on the board was the MCQ
// interim, and the essay marks fold in here once marking lands. Idempotent,
// like every other board write: the next release (or the sweep) rebuilds it
// again.
async function rebuildDayBoard(mockId: string, meta: { examType: string | null; mockTitle: string; mockDate: string }): Promise<{ scoreCounts: Record<string, number> }> {
  const tallySnap = await adminDb.collection(MOCK_TALLY).where('mockId', '==', mockId).get();
  const scoreCounts: Record<string, number> = {};
  for (const doc of tallySnap.docs) {
    const d = doc.data() as any;
    const score = Number(d.score);
    if (!Number.isFinite(score)) continue;
    const k = String(score);
    scoreCounts[k] = (scoreCounts[k] || 0) + (Number(d.count) || 0);
  }
  const totalAttempts = Object.values(scoreCounts).reduce((x: number, y: number) => x + y, 0);
  const topSnap = await adminDb.collection(MOCK_ATTEMPTS)
    .where('mockId', '==', mockId)
    .orderBy('scoreCorrect', 'desc')
    .limit(LIVE_TOP_ENTRIES)
    .get();
  const rows = topSnap.docs
    .map((d) => d.data() as any)
    .filter((d) => String(d.status || '') === 'submitted')
    // Batch 920: the face and the facility ride the attempt into the board,
    // so every rebuilt row stays openable.
    .map((d) => ({
      username: String(d.username || ''),
      score: Number(d.scoreCorrect) || 0,
      sortMs: Number(d.sortMs) || 0,
      uid: String(d.uid || '').slice(0, 64) || undefined,
      centreId: String(d.centreId || '').slice(0, 64) || undefined,
      avatar: typeof d.avatar === 'string' && d.avatar ? d.avatar.slice(0, 2000) : undefined,
    }));
  rows.sort((x, y) => (y.score - x.score) || (x.sortMs - y.sortMs));
  const entries: Array<{ rank: number; username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }> = [];
  rows.forEach((e, i) => {
    const rank = i > 0 && rows[i - 1].score === e.score ? entries[i - 1].rank : i + 1;
    entries.push({ rank, username: e.username, score: e.score, sortMs: e.sortMs, uid: e.uid, centreId: e.centreId, avatar: e.avatar });
  });
  const prevSnap = await adminDb.collection(MOCK_LEADERBOARDS).doc(mockId).get();
  const prev = prevSnap.exists ? (prevSnap.data() as any) : null;
  await adminDb.collection(MOCK_LEADERBOARDS).doc(mockId).set({
    id: mockId,
    mockId,
    examType: meta.examType ?? prev?.examType ?? null,
    mockDate: meta.mockDate || prev?.mockDate || null,
    mockTitle: meta.mockTitle || prev?.mockTitle || '',
    releasedAt: prev?.releasedAt || new Date().toISOString(),
    totalAttempts,
    entries,
    scoreCounts,
    lastEntryScore: entries.length ? entries[entries.length - 1].score : null,
  }, { merge: true });
  return { scoreCounts };
}

/** Batch 920: the deterministic friend-request document id, mirroring the
 *  chat side's pairId('fr', a, b) exactly, so both sides read the same
 *  record and the card never disagrees with the Friends screen. */
function friendPairId(a: string, b: string): string {
  const pair = [a.slice(0, 64), b.slice(0, 64)].sort();
  return `fr-${pair[0]}__${pair[1]}`;
}

async function releaseAttemptLive(mockId: string, a: {
  ref: any;
  username: string;
  scoreCorrect: number;
  sortMs: number;
  uid?: string;
  centreId?: string;
  avatar?: string;
  examType: string | null;
  mockTitle: string;
  mockDate: string;
}): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const boardRef = adminDb.collection(MOCK_LEADERBOARDS).doc(mockId);
    const boardSnap = await tx.get(boardRef);
    const prev = boardSnap.exists ? (boardSnap.data() as any) : null;
    const scoreCounts: Record<string, number> = { ...(prev?.scoreCounts || {}) };
    const key = String(a.scoreCorrect);
    scoreCounts[key] = (scoreCounts[key] || 0) + 1;
    const totalAttempts = Object.values(scoreCounts).reduce((x: number, y: number) => x + y, 0);
    // Batch 920: the face rides the board. Older entries without it keep
    // their shape; new submissions carry uid, centreId and avatar in.
    const rows = ((prev?.entries || []) as any[]).map((e) => ({
      username: String(e.username || ''),
      score: Number(e.score) || 0,
      sortMs: Number(e.sortMs) || 0,
      uid: String(e.uid || '').slice(0, 64) || undefined,
      centreId: String(e.centreId || '').slice(0, 64) || undefined,
      avatar: typeof e.avatar === 'string' && e.avatar ? e.avatar.slice(0, 2000) : undefined,
    }));
    rows.push({ username: a.username, score: a.scoreCorrect, sortMs: a.sortMs, uid: a.uid || undefined, centreId: a.centreId || undefined, avatar: a.avatar || undefined });
    rows.sort((x, y) => (y.score - x.score) || (x.sortMs - y.sortMs));
    const entries: Array<{ rank: number; username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }> = [];
    rows.slice(0, LIVE_TOP_ENTRIES).forEach((e, i) => {
      const rank = i > 0 && rows[i - 1].score === e.score ? entries[i - 1].rank : i + 1;
      entries.push({ rank, username: e.username, score: e.score, sortMs: e.sortMs, uid: e.uid, centreId: e.centreId, avatar: e.avatar });
    });
    tx.set(boardRef, {
      id: mockId,
      mockId,
      examType: a.examType,
      mockDate: a.mockDate,
      mockTitle: a.mockTitle,
      releasedAt: prev?.releasedAt || new Date().toISOString(),
      totalAttempts,
      entries,
      scoreCounts,
      lastEntryScore: entries.length ? entries[entries.length - 1].score : null,
    });
    let higher = 0;
    for (const k of Object.keys(scoreCounts)) {
      const v = Number(k);
      if (v > a.scoreCorrect) higher += Number(scoreCounts[k] || 0);
    }
    tx.update(a.ref, { releasesAt: new Date().toISOString(), rankCorrect: higher + 1 });
  });
}

// ---------------------------------------------------------------------------
// Batch 922: leaderboard windows. The daily board keeps its per-day shape;
// weekly and monthly boards are rebuilt from the attempts themselves, so
// each student contributes the first attempt they submitted on every
// distinct mock day inside the window (a retake is practice and never
// enters; a cycle's days each carry their own first attempt and sum
// together exactly the way the cycle board ranks them). Only released
// attempts enter: the release stamps rankCorrect on every attempt, or a
// live-released attempt carries releasesAt that has passed. The window is
// one range read over the attempts' own id lane (mock ids are
// mock-YYYY-MM-DD, so the window is a lexicographic band on mockId and
// needs no new index), then all ranking happens in memory.
// ---------------------------------------------------------------------------
const BOARD_WINDOW_DAYS: Record<'weekly' | 'monthly', number> = { weekly: 7, monthly: 30 };

function windowStart(endDay: string, window: 'weekly' | 'monthly'): string {
  return dateAddDays(endDay, -(BOARD_WINDOW_DAYS[window] - 1));
}

function attemptReleased(a: any, nowMs: number): boolean {
  if (a.rankCorrect != null) return true;
  const rel = a.releasesAt ? Date.parse(String(a.releasesAt)) : NaN;
  return Number.isFinite(rel) && nowMs >= rel;
}

export interface WindowBoard {
  window: 'weekly' | 'monthly';
  start: string;
  end: string;
  entries: Array<{ rank: number; username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }>;
  scoreCounts: Record<string, number>;
  totalAttempts: number;
  released: boolean;
  me: { rank: number; score: number; username: string; avatar?: string; uid?: string } | null;
}

export async function buildWindowBoard(
  window: 'weekly' | 'monthly',
  opts: { endDay?: string; programme?: string; centreId?: string; meUid?: string },
): Promise<WindowBoard> {
  const nowMs = Date.now();
  const end = opts.endDay || lagosToday();
  const start = windowStart(end, window);
  const snap = await adminDb.collection(MOCK_ATTEMPTS)
    .where('mockId', '>=', `mock-${start}`)
    .where('mockId', '<=', `mock-${end}\uf8ff`)
    .get();
  // First attempt per mock day per student: the earliest submitted attempt
  // on each day is the score the day remembers; a retake never enters.
  const firstBy = new Map<string, Map<string, { score: number; at: string }>>();
  const who = new Map<string, { username: string; uid?: string; centreId?: string; avatar?: string }>();
  let released = false;
  for (const d of snap.docs) {
    const a = d.data() as any;
    if (String(a.status || '') !== 'submitted') continue;
    if (a.retake === true) continue; // Batch 982: a retake is practice, never a record.
    if (!attemptReleased(a, nowMs)) continue;
    released = true;
    // Batch 925: the window's programme skip reads the same tolerance in
    // BOTH directions, matching the section and the day default.
    if (opts.programme && !examMatchesProgramme(String(a.examType || ''), opts.programme) && !examMatchesProgramme(opts.programme, String(a.examType || ''))) continue;
    if (opts.centreId && String(a.centreId || '') !== opts.centreId) continue;
    const key = String(a.uid || '').trim() || `name:${String(a.username || '').trim()}`;
    const mockId = String(a.mockId || d.id || '').trim();
    if (!key || key === 'name:' || !mockId) continue;
    const at = String(a.submittedAt || '');
    const score = Number(a.scoreCorrect || 0) || 0;
    let perMock = firstBy.get(key);
    if (!perMock) { perMock = new Map(); firstBy.set(key, perMock); }
    const cur = perMock.get(mockId);
    if (!cur || (at && (!cur.at || at < cur.at))) perMock.set(mockId, { score, at });
    const info = who.get(key) || {
      username: '',
      uid: String(a.uid || '').slice(0, 64) || undefined,
      centreId: String(a.centreId || '').slice(0, 64) || undefined,
      avatar: '',
    };
    if (!info.username) info.username = String(a.username || '');
    if (!info.avatar && typeof a.avatar === 'string' && a.avatar) info.avatar = a.avatar.slice(0, 2000);
    who.set(key, info);
  }
  // One row per student across the window: their first attempts summed,
  // ranked score-desc with ties sharing a rank, top 100 on the board and
  // the full histogram kept for own-rank math.
  const rows: Array<{ username: string; score: number; sortMs: number; uid?: string; centreId?: string; avatar?: string }> = [];
  for (const [key, perMock] of firstBy) {
    let score = 0;
    for (const f of perMock.values()) score += f.score;
    const info = who.get(key);
    rows.push({ username: info?.username || '', score, sortMs: 0, uid: info?.uid, centreId: info?.centreId, avatar: info?.avatar || undefined });
  }
  // A facility board ranks the facility's own students among themselves.
  const scope = opts.centreId ? rows.filter((r) => String(r.centreId || '') === opts.centreId) : rows;
  const standings = buildCycleStandings(scope, LIVE_TOP_ENTRIES);
  let me: WindowBoard['me'] = null;
  if (opts.meUid) {
    const mine = firstBy.get(String(opts.meUid));
    if (mine) {
      let score = 0;
      for (const f of mine.values()) score += f.score;
      const info = who.get(String(opts.meUid));
      me = {
        rank: rankFromCounts(standings.scoreCounts, score),
        score,
        username: info?.username || '',
        avatar: info?.avatar || undefined,
        uid: String(opts.meUid).slice(0, 64),
      };
    }
  }
  return { window, start, end, entries: standings.entries, scoreCounts: standings.scoreCounts, totalAttempts: standings.totalAttempts, released, me };
}

// Batch 922: window rows keep the same face rules as the daily board: the
// picture rides the attempt, and older attempts fall back to the students
// record in one chunked pass. Reads only; nothing writes.
export async function fillWindowFaces(board: WindowBoard): Promise<void> {
  const need = [...new Set(board.entries.filter((e) => e.uid && !e.avatar).map((e) => e.uid as string))];
  if (board.me?.uid && !board.me.avatar) need.push(board.me.uid);
  if (need.length === 0) return;
  const lookups: Record<string, string> = {};
  for (let i = 0; i < need.length; i += 10) {
    const chunk = need.slice(i, i + 10);
    const ps = await adminDb.collection('students').where('uid', 'in', chunk).get();
    ps.forEach((d) => {
      const data = d.data() as any;
      const uid = String(data?.uid || '');
      const av = typeof data?.avatar === 'string' ? String(data.avatar).slice(0, 2000) : '';
      if (uid && av) lookups[uid] = av;
    });
  }
  for (const e of board.entries) {
    if (!e.avatar && e.uid && lookups[e.uid]) e.avatar = lookups[e.uid];
  }
  if (board.me?.uid && !board.me.avatar && lookups[board.me.uid]) board.me.avatar = lookups[board.me.uid];
}

// Batch 922: the day a leaderboard lands on when no date is asked for: the
// newest day whose board exists (a board only appears when its results are
// released) and whose exam matches the programme asked for. Scanned from
// today backwards over the boards collection, chunked so a long quiet
// stretch costs a handful of reads, and cached five minutes so a burst of
// taps does not rescan.
const boardDayCache = new Map<string, { day: string | null; at: number }>();
const BOARD_DAY_CACHE_MS = 5 * 60 * 1000;
const BOARD_DAY_SCAN_LIMIT = 62;

export async function latestReleasedBoardDay(programme: string): Promise<string | null> {
  const cacheKey = programme || '';
  const hit = boardDayCache.get(cacheKey);
  if (hit && Date.now() - hit.at < BOARD_DAY_CACHE_MS) return hit.day;
  const today = lagosToday();
  let found: string | null = null;
  // Batch 926: boards live on the mock's own id, and one day can carry a
  // board per exam programme. The board document carries its mockDate, so
  // one ordered query walks the newest boards first; the legacy doc-id scan
  // stays as the fallback for boards old enough to predate mockDate.
  const oldest = dateAddDays(today, -BOARD_DAY_SCAN_LIMIT);
  try {
    const q = await adminDb.collection(MOCK_LEADERBOARDS)
      .where('mockDate', '>=', oldest)
      .where('mockDate', '<=', today)
      .orderBy('mockDate', 'desc')
      .limit(BOARD_DAY_SCAN_LIMIT * 8)
      .get();
    // Batch 972: a released day whose board carries no names is not a day
    // to open on. Walk the boards newest first and land on the first day
    // that actually has entries, so Daily never opens on a released day
    // nobody sat (the automated mocks release a board every day, and most
    // of those boards hold zero attempts). If every board in range is
    // empty, the newest day still answers so the empty state shows a real
    // date instead of a fallback.
    let newest: string | null = null;
    for (const doc of q.docs) {
      const b = doc.data() as any;
      // Batch 925: the programme skip reads the same tolerance in BOTH
      // directions, so a board whose mock exam key carries the programme's
      // extras still lands the default day on it.
      if (programme && !examMatchesProgramme(String(b.examType || ''), programme) && !examMatchesProgramme(programme, String(b.examType || ''))) continue;
      const md = String(b.mockDate || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(md)) continue;
      if (!newest) newest = md;
      const entries = Array.isArray(b.entries) ? b.entries : [];
      if (entries.length > 0) { found = md; break; }
    }
    if (!found) found = newest;
  } catch { /* the legacy scan answers instead */ }
  if (!found) {
    // Batch 972: the legacy scan skips empty boards the same way, so an
    // old board with no attempts never wins the default day either.
    for (let i = 0; i <= BOARD_DAY_SCAN_LIMIT && !found; i += 14) {
      const days: string[] = [];
      for (let j = i; j < i + 14 && j <= BOARD_DAY_SCAN_LIMIT; j++) days.push(dateAddDays(today, -j));
      const snaps = await adminDb.getAll(...days.map((d) => adminDb.collection(MOCK_LEADERBOARDS).doc(`mock-${d}`)));
      let legacyNewest: string | null = null;
      for (let k = 0; k < snaps.length; k++) {
        const snap = snaps[k] as any;
        if (!snap || !snap.exists) continue;
        const b = snap.data() as any;
        // Batch 925: the programme skip reads the same tolerance in BOTH
        // directions, so a board whose mock exam key carries the programme's
        // extras still lands the default day on it.
        if (programme && !examMatchesProgramme(String(b.examType || ''), programme) && !examMatchesProgramme(programme, String(b.examType || ''))) continue;
        const entries = Array.isArray(b.entries) ? b.entries : [];
        if (entries.length > 0) { found = days[k]; break; }
        if (!legacyNewest) legacyNewest = days[k];
      }
      if (!found && legacyNewest) { found = legacyNewest; break; }
    }
  }
  boardDayCache.set(cacheKey, { day: found, at: Date.now() });
  if (boardDayCache.size > 32) boardDayCache.clear();
  return found;
}

export function registerStudentMockRoutes(app: express.Express): void {
  // -----------------------------------------------------------------------
  // GET status: everything the Today tab needs, in one call.
  // -----------------------------------------------------------------------
  app.get('/api/student/mock/status', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const today = lagosToday();
      const qDate = String((req.query as any)?.date || '');
      // Batch 320: the exam-programme picker. A student sitting more than
      // one exam programme picks the programme first, and everything this
      // route answers (today's mock, the week strip, the subjects and the
      // cap) scopes to that one programme, so each programme's mocks are
      // sat and read separately and never mix.
      const qProgRaw = String((req.query as any)?.programme || '').trim().slice(0, 80);
      const qProg = qProgRaw ? resolveStudentProgramme(ctx.programmes, qProgRaw) : null;
      if (qProgRaw && !qProg) throw httpError(400, 'That is not one of your exam programmes.');
      if (qDate && qDate !== today) return dayStatus(res, ctx, qDate, today, qProgRaw, qProg);
      const cacheKey = `status:${ctx.caller.uid}:${today}:${qProg ? qProgRaw : 'all'}`;
      const cached = cacheGet(cacheKey);
      if (cached) return res.json(cached);

      const now = Date.now();
      const serverNow = new Date(now).toISOString();
      const { settings } = await readSettings();

      // One week strip query covers today's mock too (date >= today).
      const weekEnd = dateAddDays(today, 6);
      const weekSnap = await adminDb.collection(MOCKS)
        .where('date', '>=', today)
        .where('date', '<=', weekEnd)
        .get();
      const weekAll = weekSnap.docs
        .map((d) => d.data() as any)
        .filter((m) => !['cancelled', 'void', 'draft', 'archived'].includes(String(m.status)))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((m) => {
          // Batch 1031: the programme's total time reads live from
          // mockSettings, so a settings change lands on the week strip, the
          // today card and the window maths at once.
          m.durationMinutes = liveDurationMinutes(settings, String(m.examType || ''), m);
          return {
          id: m.id, date: m.date, title: mockTitleOnDay(m, m.date, today), examType: m.examType, status: m.status,
          durationMinutes: m.durationMinutes, subjects: m.subjects, questionCount: m.questionCount,
          // Batch 316: the per-question clock rides the week row so the
          // today card can show the style picker.
          perQuestionSeconds: Math.max(0, Number(m.perQuestionSeconds || 0)),
          schedule: (m as any).schedule || null,
          };
        });
      // Batch 56: the facility's exam programmes decide which mocks its
      // students see. A centre with none recorded sees everything.
      // Batch 56: the facility's exam programmes decide which mocks its
      // students see. A centre with none recorded sees everything.
      // Batch 320: a picked programme scopes the week strip too, so the
      // week's dots and the next-mock date only ever show that
      // programme's own mocks.
      const week = (ctx.mockGate ? weekAll.filter((m) => ctx.mockGate!(String(m.examType || ''))) : weekAll)
        .filter((m) => !qProg || examMatchesProgramme(String(m.examType || ''), qProg) || examMatchesProgramme(qProg, String(m.examType || '')));
      const todayMock = week.find((m) => m.date === today) || null;
      const nextMock = week.find((m) => m.date !== today && ['scheduled', 'live'].includes(String(m.status))) || null;

      // The attempt for today, by id: no query. Batch 982: retakes ride the
      // same day card. The record is read first; only a submitted record
      // asks for the retake docs, so a student who has not finished pays
      // one read, not one per allowed attempt.
      let attemptRows: Array<{ no: number; data: any }> = [];
      if (todayMock) {
        attemptRows = await loadStudentAttempts(String(todayMock.id), ctx.caller.uid, attemptsAllowedOf(todayMock, settings));
      }
      const recordAttempt: any = attemptRows.find((r) => r.no === 1)?.data || null;
      const submittedRows = attemptRows.filter((r) => String(r.data.status || '') === 'submitted');
      const openRow = attemptRows.find((r) => String(r.data.status || '') === 'open') || null;
      // The active attempt: an open one is what the exam resumes; the last
      // submitted one is what the card reports.
      const activeRow = openRow || (submittedRows.length ? submittedRows[submittedRows.length - 1] : (attemptRows[0] || null));
      const attempt: any = activeRow ? activeRow.data : null;
      const attemptsUsed = submittedRows.length;
      const attemptsAllowed = todayMock ? attemptsAllowedOf(todayMock, settings) : 1;

      // Unseen result: yesterday's attempt only (the release lands the
      // morning after; anything older surfaces in Past). Batch 926: a date
      // can carry a mock per programme, so every mock on the date is read
      // once and each candidate's attempt checked.
      let unseen: { mockId: string; date: string } | null = null;
      const yesterday = dateAddDays(today, -1);
      const yMocks = await mocksForDate(yesterday);
      if (yMocks.length) {
        const ySnaps = await adminDb.getAll(...yMocks.map((ym) => adminDb.collection(MOCK_ATTEMPTS).doc(`${String(ym.id)}__${ctx.caller.uid}`)));
        for (let yi = 0; yi < ySnaps.length; yi += 1) {
          const y = ySnaps[yi] && ySnaps[yi].exists ? (ySnaps[yi] as any).data() : null;
          if (!y || String(y.status) !== 'submitted' || y.resultSeenAt) continue;
          // Batch 405: an Immediate-programme attempt is released the moment
          // it is marked (rankCorrect written at submit), even before the
          // mock's own status flips at the window close.
          if (y.rankCorrect != null || String(yMocks[yi].status) === 'released') {
            unseen = { mockId: String(yMocks[yi].id), date: yesterday };
            break;
          }
        }
      }

      const usernameDoc = await findUsernameByUid(ctx.caller.uid);
      const username = usernameDoc
        ? { username: String((usernameDoc.data() as any).username), lastChangedAt: String((usernameDoc.data() as any).lastChangedAt || (usernameDoc.data() as any).updatedAt || '') }
        : null;

      // State machine. Everything time-related is the server's Lagos clock.
      const dayEnd = lagosDayEndMs(today);
      let state = 'no_mock';
      let canStart = false;
      let canRetake = false;
      let sched: MockSchedule | null = null;
      let windowStart = 0;
      let windowEnd = dayEnd;
      if (todayMock) {
        const durationMs = Number(todayMock.durationMinutes || 0) * 60 * 1000;
        const status = String(todayMock.status);
        // Batch 401: the programme's own schedule owns today's window. The
        // frozen schedule answers first; the current settings back older mocks.
        sched = scheduleFromStored((todayMock as any).schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
        windowStart = lagosInstantMs(today, sched.windowStartHourLagos, sched.windowStartMinuteLagos);
        windowEnd = Math.min(lagosInstantMs(today, sched.windowEndHourLagos, sched.windowEndMinuteLagos), dayEnd);
        const openNow = ['scheduled', 'live'].includes(status) && attempt?.status !== 'submitted';
        if (attempt?.status === 'submitted' || (attempt?.status === 'open' && now > Number(Date.parse(attempt.deadline)))) {
          state = 'submitted';
        } else if (attempt?.status === 'open') {
          state = 'in_progress';
        } else if (openNow && now >= windowStart && now + durationMs <= windowEnd) {
          state = 'open';
          canStart = true;
        } else if (openNow && now < windowStart) {
          // The mock is on today but its window has not opened yet.
          state = 'open';
        } else if (now < windowEnd && now + durationMs > windowEnd) {
          // The window has not closed, but a full attempt no longer fits.
          state = 'closed';
        } else {
          state = 'missed';
        }
        // Batch 982: the retake button rides the submitted card when the
        // programme's attempts-per-day allows more and a full attempt still
        // fits inside today's window.
        canRetake = Boolean(
          state === 'submitted'
          && attemptsUsed < attemptsAllowed
          && ['scheduled', 'live'].includes(status)
          && now >= windowStart
          && now + durationMs <= windowEnd,
        );

      // CH1 Step 6: the first time today's mock registers as open to any
      // student, announce it in the TOS channel. The once-per-mock claim
      // lives on the mock doc itself; fire-and-forget, never blocks this
      // response and never posts twice.
      if (state === 'open' && canStart && todayMock) {
        void postMockOpenOnce(adminDb.collection(MOCKS).doc(String(todayMock.id)));
      }
      }

      // Lagos results time from the programme's own schedule (Batch 401):
      // same day or the next day, at the hour the programme set.
      // Batch 317: the student sees the truth. A fixed programme states
      // its own results time; an unfixed programme releases each result
      // the moment the student submits (Batch 405), so it shows no drop
      // time at all - the old value here was the attempt window's end,
      // which read as a countdown to results that never waited.
      const resultsMode = sched?.resultsMode === 'unfixed' ? 'unfixed' : 'fixed';
      const releaseAt = sched && resultsMode === 'fixed'
        ? new Date(mockReleaseDueMs(today, sched)).toISOString()
        : null;

      // Batch 917: the today card can state the result the moment it is
      // out. Same rule as the day route: the mock's own release, the
      // attempt's rank, or its release time. The score rides the response,
      // so the card shows it the way a past day's card already does.
      const released = Boolean(attempt && String(attempt.status) === 'submitted' && (
        (todayMock && String(todayMock.status) === 'released')
        || attempt.rankCorrect != null
        || (attempt.releasesAt && now >= Date.parse(String(attempt.releasesAt)))
      ));
      let result: { scoreCorrect: number; questionCount: number; scoreScaled: number | null; scoreScale: number; rank: number | null } | null = null;
      let cycleTotal: { correct: number; questionCount: number; daysDone: number; dayCount: number | null; dayIndex: number | null } | null = null;
      if (released && attempt) {
        result = {
          scoreCorrect: Number(attempt.scoreCorrect || 0),
          // Batch 985: the today card quotes what the student sat, never the
          // whole paper: the picked subjects' own question total.
          questionCount: (todayMock && Array.isArray(attempt.selectedSubjects) && attempt.selectedSubjects.length > 0
            ? (selectedQuestionCount(todayMock, attempt.selectedSubjects) || Number(attempt.questionCount || 0))
            : Number(attempt.questionCount || 0)),
          scoreScaled: attempt.scoreScaled == null ? null : Number(attempt.scoreScaled),
          scoreScale: Number(attempt.scoreScale || 0),
          rank: attempt.rankCorrect == null ? null : Number(attempt.rankCorrect),
        };
        // Batch 912: on a multi-day mock the today card carries the running
        // total through today, the same accumulating figure the day strip
        // and the leaderboard read.
        if (recordAttempt && recordAttempt.groupId) {
          const sib = await adminDb.collection(MOCK_ATTEMPTS)
            .where('groupId', '==', String(recordAttempt.groupId))
            .where('uid', '==', ctx.caller.uid)
            .get();
          const mine = sib.docs.map((d) => d.data() as any)
            .filter((x) => String(x.status || '') === 'submitted' && mockIdDateOf(String(x.mockId || '')) <= today);
          const acc = accumulateStudentAttempts(mine);
          cycleTotal = {
            correct: acc.correct,
            questionCount: acc.questionCount,
            daysDone: mine.length,
            dayCount: Number(recordAttempt.cycleDayCount || 0) || null,
            dayIndex: Number(recordAttempt.cycleDay || 0) || null,
          };
        }
      }

      // Batch 911: the subjects open to THIS student today (their registered
      // combination, and only the day's subjects on a multi-day mock) and the
      // "Subjects per mock" cap they pick within. The app asks them to
      // choose before the timer starts; the server still validates at start.
      const selectables = todayMock
        ? visibleMockSubjects(todayMock, qProg ? [qProg] : ctx.programmes, today).map((name) => {
            // Batch 1048: the paper's own MCQ and essay split rides beside the
            // merged total, so the day card spells both out for the student.
            const split = selectedQuestionSplit(todayMock, [name]);
            return {
              subject: name,
              questions: selectedQuestionCount(todayMock, [name]),
              mcq: split.mcq,
              essay: split.essay,
            };
          })
        : [];
      const subjectCap = todayMock ? mockSubjectCap(String(todayMock.examType || ''), settings) : 0;
      // Batch 912: on a multi-day mock the student is sitting one day of a
      // cycle. The app labels the card "Day X of Y" and the results
      // accumulate across the days until the cycle completes.
      const cycleBadge = todayMock
        ? (() => {
            const ds = mockDatesOf(todayMock);
            return ds.length > 1 ? { dayIndex: ds.indexOf(today) + 1, dayCount: ds.length } : null;
          })()
        : null;

      const body = {
        ok: true,
        serverNow,
        today,
        state,
        canStart,
        mock: todayMock ? {
          id: todayMock.id,
          title: mockTitleOnDay(todayMock, today, today),
          examType: todayMock.examType,
          subjects: (todayMock.subjects || []).map((s: any) => s.subject),
          // Batch 953: the registered subjects of that day's paper, so the
          // day card lists only what the student sits, never another
          // programme's combination.
          yours: registeredMockSubjects(todayMock, ctx.programmes),
          selectableSubjects: selectables,
          subjectCap,
          durationMinutes: todayMock.durationMinutes,
          perQuestionSeconds: Math.max(0, Number(todayMock.perQuestionSeconds || 0)),
          questionCount: todayMock.questionCount,
          status: todayMock.status,
          cycle: cycleBadge,
        } : null,
        attempt: attempt ? {
          attemptNo: Number(attempt.attemptNo || 1),
          status: attempt.status,
          startedAt: attempt.startedAt,
          deadline: attempt.deadline,
          submittedAt: attempt.submittedAt || null,
          autoSubmitted: Boolean(attempt.autoSubmitted),
        } : null,
        // Batch 982: the day's attempt accounting, so the card offers the
        // retake only while the setting allows one.
        attempts: { used: attemptsUsed, allowed: attemptsAllowed, canRetake },
        cutoffAt: todayMock ? new Date(windowEnd - Number(todayMock.durationMinutes || 0) * 60 * 1000).toISOString() : null,
        opensAt: todayMock ? new Date(windowStart).toISOString() : null,
        windowEndsAt: todayMock ? new Date(windowEnd).toISOString() : null,
        resultsMode,
        releaseAt,
        released,
        result,
        cycleTotal,
        nextMockDate: nextMock ? nextMock.date : null,
        week,
        // Batch 320: the picker's rows (the student's registered exam
        // programmes, names only) and the programme the unscoped default
        // actually matched, so the app shows the right chip active without
        // a second fetch.
        programmes: ctx.programmes.map((p) => ({ name: String(p.programmeName || p.programmeId || '').trim() })),
        programmeMatched: (() => {
          if (!todayMock) return null;
          if (qProg) return qProgRaw;
          const hit = ctx.programmes.find((p) => examMatchesProgramme(String(todayMock.examType || ''), p));
          return hit ? String(hit.programmeName || hit.programmeId || '').trim() : null;
        })(),
        username,
        unseen,
      };
      if (statusCache.size >= STATUS_CACHE_MAX) statusCache.clear();
      statusCache.set(cacheKey, { at: Date.now(), body });
      res.json(body);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] status failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load your mock status.' });
    }
  });

  // -----------------------------------------------------------------------
  // Username: live availability check (GET, never writes) and the claim
  // (POST, one transaction so two students can never hold one name).
  // -----------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // Batch 927: the mock calendar the day strip opens. Every day the
  // student's own exam programmes hold a mock, one row per programme with
  // its closing time and the student's registered subjects. Reads only;
  // nothing here writes.
  // -------------------------------------------------------------------------
  app.get('/api/student/mock/calendar-days', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const today = lagosToday();
      // Batch 971: JAMB's weekly window (Monday to Sunday, Sunday resting)
      // sets where its dots stop; the gate below uses the week's Sunday.
      const jambWeek = jambWeekForDate(today);
      const ymd = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
      let from = ymd((req.query as any)?.start) || `${today.slice(0, 7)}-01`;
      let to = ymd((req.query as any)?.end);
      if (!to) {
        const [yy, mm] = from.split('-').map(Number);
        to = `${yy}-${String(mm).padStart(2, '0')}-${String(new Date(Date.UTC(yy, mm, 0)).getUTCDate()).padStart(2, '0')}`;
      }
      if (to < from) { const t = from; from = to; to = t; }
      // The window stays inside the 62-day reach the rest of the mock
      // screen reads, so a calendar month is one bounded query.
      if (dateAddDays(from, 61) < to) to = dateAddDays(from, 61);
      const cacheKey = `cal:${ctx.caller.uid}:${from}:${to}`;
      const cached = cacheGet(cacheKey);
      if (cached) return res.json(cached);
      const { settings } = await readSettings();
      // Batch 953: the student calendar carries the same cycle windows the
      // TOS admin's automation timetable shows, so the calendar reads as a
      // bounded cycle (this one and when the next begins) instead of an
      // open run of dots. Rest dates ride the cycle's two Sundays, the same
      // rule the admin's grid keeps; the automation doc holds the anchor.
      const cycles: Array<{ cycleIndex: number; startMonday: string; lastDay: string; restDates: string[] }> = [];
      // Batch 957: the cycle grid also answers a day's subjects, so the
      // calendar never reads "no subjects" on a day the automation owns.
      let autoAnchor = '';
      // Batch 971: the running cycle's last day, for the gate below.
      let activeCycleLast = '';
      let gridSubjects: ((cycleIndex: number, dayIndex: number) => string[]) | null = null;
      try {
        const autoSnap = await adminDb.collection('mockAutomation').doc('global').get();
        const auto = autoSnap.exists ? normalizeAutomationSettings(autoSnap.data()) : DEFAULT_AUTOMATION_SETTINGS;
        const wn = (auto as any).waecNeco || {};
        const anchor = String(wn.anchorMonday || '');
        const rides = wn.enabled === true && (Array.isArray(ctx.programmes) ? (ctx.programmes as any[]) : []).some((p) => {
          const name = String(p?.programmeName || p?.programmeId || '').trim();
          return Boolean(name) && (examMatchesProgramme('waec_neco', name) || examMatchesProgramme(name, 'waec_neco'));
        });
        if (rides && /^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
          const firstK = Math.max(0, cycleForDate(anchor, from).cycleIndex);
          const lastK = cycleForDate(anchor, to).cycleIndex;
          for (let k = firstK; k <= lastK; k += 1) {
            const startMonday = addDaysYmd(anchor, k * 14);
            cycles.push({
              cycleIndex: k,
              startMonday,
              lastDay: addDaysYmd(startMonday, 13),
              restDates: [addDaysYmd(startMonday, 6), addDaysYmd(startMonday, 13)],
            });
          }
          // Batch 971: the day gates below use the running cycle's last
          // day, so rows beyond it never reach the student's calendar.
          activeCycleLast = addDaysYmd(anchor, cycleForDate(anchor, today).cycleIndex * 14 + 13);
        }
        // Batch 957: the grid reads the WAEC/NECO arrangement the sweep
        // follows, so a cycle day's subjects answer from the same source the
        // automation writes from. The registry entry holds the subjects the
        // arranger placed; one grid per cycle, cached for this request.
        autoAnchor = anchor;
        try {
          const waecEntry = (await loadExamRegistry()).find((e) => String(e?.key || '') === 'waec');
          const waecSubjects = (Array.isArray(waecEntry?.subjects) ? (waecEntry as any).subjects as unknown[] : [])
            .map((s: unknown) => {
              if (typeof s === 'string') return { name: String(s), departments: [] as string[] };
              const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
              const name = String((o as any).name || '');
              const departments = Array.isArray((o as any).departments) ? ((o as any).departments as unknown[]).map(String) : ((o as any).department ? [String((o as any).department)] : []);
              return { name, departments };
            })
            .filter((s) => String(s.name || '').trim().length > 0);
          const gridSalt = Number(wn.salt) || 0;
          const gridMajors = Array.isArray(wn.majors) ? (wn.majors as unknown[]).map((x) => String(x || '')).filter(Boolean) : DEFAULT_AUTOMATION_SETTINGS.waecNeco.majors.slice();
          const gridTables = new Map<number, string[][]>();
          gridSubjects = (cycleIndex: number, dayIndex: number): string[] => {
            let table = gridTables.get(cycleIndex);
            if (!table) {
              const g = buildCycleGrid(waecSubjects, anchor, cycleIndex, gridSalt, gridMajors);
              table = g.days.map((d) => (d.rest ? [] : d.subjects.map((s) => s.name)));
              gridTables.set(cycleIndex, table);
            }
            return (table[dayIndex] || []).slice();
          };
        } catch (gridError: any) {
          console.error('[student-mock] cycle grid subjects unavailable:', gridError?.message || gridError);
        }
      } catch (error: any) {
        console.error('[student-mock] cycle windows read failed:', error?.message || error);
      }
      const snap = await adminDb.collection(MOCKS)
        .where('date', '>=', from)
        .where('date', '<=', to)
        .get();
      const days: Record<string, Array<{ examType: string; label: string; closes: { hour: number; minute: number }; subjects: string[] }>> = {};
      const pendingResults: Array<{ key: string; mockId: string; row: any }> = [];
      for (const doc of snap.docs) {
        const m = doc.data() as any;
        if (['cancelled', 'void', 'draft', 'archived'].includes(String(m.status))) continue;
        if (ctx.mockGate && !ctx.mockGate(String(m.examType || ''))) continue;
        // The student sees only the mock exam programmes they registered
        // for; the row carries the name they know it by.
        const hit = (Array.isArray(ctx.programmes) ? (ctx.programmes as any[]) : []).find((p) => {
          const name = String(p?.programmeName || p?.programmeId || '').trim();
          return Boolean(name) && (examMatchesProgramme(String(m.examType || ''), name) || examMatchesProgramme(name, String(m.examType || '')));
        });
        if (!hit) continue;
        // A multi-day run puts its dot on every day it covers, one row per
        // programme per day, never the same programme twice on a day.
        for (const d of mockDatesOf(m)) {
          const key = String(d);
          if (key < from || key > to) continue;
          // Batch 947: the row's exam type is read before any row exists,
          // so the per-day dedupe never touches a not-yet-built row (the
          // reference used to fire before `row` was declared and 500'd the
          // route on every month that holds a mock).
          const rowExamType = String(m.examType || '');
          // Batch 971: the student calendar mirrors the console's cycles.
          // WAEC and NECO show nothing beyond the running two-week cycle,
          // and JAMB rides a weekly cycle: Monday to Saturday carry the
          // mock, Sunday rests, and the next week appears only when its
          // Monday begins. Past days keep whatever they carried.
          if (activeCycleLast && key > activeCycleLast && examMatchesProgramme(rowExamType, 'waec_neco')) continue;
          if (key > jambWeek.weekEnd && examMatchesProgramme(rowExamType, 'jamb')) continue;
          if (key >= today && weekdayOfYmd(key) === 'Sunday' && examMatchesProgramme(rowExamType, 'jamb')) continue;
          if ((days[key] || []).some((r) => r.examType === rowExamType)) continue;
          const sched = scheduleFromStored((m as any).schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
          // Exams have no start time, only a closing time after which that
          // day's mock can no longer be taken; it rides the mock's own
          // schedule, which the settings wrote.
          let daySubjects = dayMockSubjects(m, key);
          // Batch 957: automation records the sweep finished before the
          // subject stamping landed carry no subjects and the sweep's finish
          // path keeps them as they stand, so the day would read with no
          // subjects forever. The cycle grid knows the day's subjects, so
          // the row reads them from the grid; nothing here writes.
          if (daySubjects.length === 0 && autoAnchor && gridSubjects
            && (m.automated === true || String(m.questionSource || '') === 'automation')
            && examMatchesProgramme(rowExamType, 'waec_neco')) {
            const cyc = cycleForDate(autoAnchor, key);
            if (!cyc.isRestDay) daySubjects = gridSubjects(Math.max(0, cyc.cycleIndex), cyc.dayIndex);
          }
          const mineSet = registeredMockSubjects(m, ctx.programmes).map((x) => normSubject(x));
          const mine = daySubjects.filter((x) => mineSet.includes(normSubject(x)));
          const row = {
            examType: rowExamType,
            label: String(hit.programmeName || hit.programmeId || '').trim(),
            closes: { hour: Number(sched.windowEndHourLagos), minute: Number(sched.windowEndMinuteLagos) },
            // Batch 936: the FULL subject combination that day, so the
            // student can see which other subjects write too, plus `yours`:
            // which of them they are registered for. The calendar card uses
            // `yours`, the full timetable shows the whole combination.
            subjects: daySubjects,
            yours: mine,
            // Batch 975: the questions the mock prepared per subject, so the
            // calendar card counts each subject in front of it instead of
            // one total for the day.
            yoursQuestions: mine.map((x) => selectedQuestionCount(m, [x])),
          };
          if (!days[key]) days[key] = [];
          days[key].push(row);
          // Batch 957: past days carry their result on the row (below), so
          // the calendar can show the subject and the score together.
          if (key <= today) pendingResults.push({ key, mockId: String(doc.id || ''), row });
        }
      }
      // Batch 957: a past day the student sat carries the result the day
      // earned on its row, so the calendar shows the subject and the score
      // together. The release rule is the leaderboard's: the rank is
      // stamped, or the attempt's release moment has passed.
      if (pendingResults.length > 0) {
        const snaps = await adminDb.getAll(...pendingResults.map((p) => adminDb.collection(MOCK_ATTEMPTS).doc(`${p.mockId}__${ctx.caller.uid}`)));
        pendingResults.forEach((p, i) => {
          const d = (snaps[i] && typeof (snaps[i] as any).data === 'function') ? (snaps[i] as any).data() : null;
          if (!d || String(d.status || '') !== 'submitted') return;
          const released = d.rankCorrect != null || (d.releasesAt && Date.now() >= Date.parse(String(d.releasesAt)));
          p.row.mine = {
            correct: Number(d.scoreCorrect || 0) || 0,
            total: Number(d.questionCount || 0) || 0,
            released: Boolean(released),
          };
        });
      }
      const payload = {
        ok: true,
        today,
        serverNow: new Date().toISOString(),
        programmes: (Array.isArray(ctx.programmes) ? (ctx.programmes as any[]) : []).map((p) => String(p.programmeName || p.programmeId || '').trim()).filter(Boolean),
        range: { min: from, max: to },
        days,
        cycles,
        releaseClock: { hour: Number((settings as any).releaseHourLagos ?? 6), minute: Number((settings as any).releaseMinuteLagos ?? 0) },
      };
      if (statusCache.size >= STATUS_CACHE_MAX) statusCache.clear();
      statusCache.set(cacheKey, { at: Date.now(), body: payload });
      res.json(payload);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] calendar days failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the mock calendar.' });
    }
  });

  app.get('/api/student/mock/username/check', async (req, res) => {
    try {
      await requireStudent(req);
      const name = String(req.query.name || '').trim();
      if (!/^[A-Za-z0-9_-]{4,16}$/.test(name)) {
        return res.json({ ok: true, name, valid: false, available: false, reason: 'Usernames are 4 to 16 letters, numbers, underscores or dashes.' });
      }
      const lower = name.toLowerCase();
      if (USERNAME_BLOCKED.some((w) => lower.includes(w))) {
        return res.json({ ok: true, name, valid: false, available: false, reason: 'That name is not allowed. Pick another.' });
      }
      const snap = await adminDb.collection(USERNAMES).doc(lower).get();
      return res.json({ ok: true, name, valid: true, available: !snap.exists, reason: snap.exists ? 'That username is taken.' : null });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] username check failed:', error?.message || error);
      res.status(500).json({ error: 'Could not check that username.' });
    }
  });

  app.post('/api/student/mock/username', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const name = String(req.body?.name || '').trim();
      const r = await claimStudentUsername(ctx, name);
      res.json({ ok: true, username: r.username, changed: r.changed });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] username claim failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save your username.' });
    }
  });

  // -----------------------------------------------------------------------
  // CH1 Step 1: the same username register, but Profile is the only screen
  // that offers it. The mock leaderboard keeps reading the same claim; these
  // routes exist so Profile can show, check and save it, and so the mock and
  // chat welcome screens can send an empty student to Profile.
  // -----------------------------------------------------------------------
  app.get('/api/student/profile/username', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const status = await usernameStatusFor(ctx);
      res.json({ ok: true, ...status });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] profile username status failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load your username.' });
    }
  });

  app.get('/api/student/profile/username/check', async (req, res) => {
    try {
      await requireStudent(req);
      const name = String(req.query.name || '').trim();
      if (!/^[A-Za-z0-9_-]{4,16}$/.test(name)) {
        return res.json({ ok: true, name, valid: false, available: false, reason: 'Usernames are 4 to 16 letters, numbers, underscores or dashes.' });
      }
      const lower = name.toLowerCase();
      if (USERNAME_BLOCKED.some((w) => lower.includes(w))) {
        return res.json({ ok: true, name, valid: false, available: false, reason: 'That name is not allowed. Pick another.' });
      }
      const snap = await adminDb.collection(USERNAMES).doc(lower).get();
      return res.json({ ok: true, name, valid: true, available: !snap.exists, reason: snap.exists ? 'That username is taken.' : null });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] profile username check failed:', error?.message || error);
      res.status(500).json({ error: 'Could not check that username.' });
    }
  });

  app.post('/api/student/profile/username', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const name = String(req.body?.name || '').trim();
      const r = await claimStudentUsername(ctx, name);
      res.json({ ok: true, username: r.username, changed: r.changed });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] profile username claim failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save your username.' });
    }
  });

  // -----------------------------------------------------------------------
  // Profile picture hosting: the signed-in caller must be an active student
  // of a real centre, and the media host details come from this
  // deployment's own environment, never from the client.
  // -----------------------------------------------------------------------
  app.post('/api/student/profile/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const memberships = await listActiveMembershipsForUser(caller.uid, caller.email);
      if (!memberships || memberships.length === 0) {
        throw httpError(403, 'You are not an active student of any facility.');
      }
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(500, 'Media hosting is not configured on this deployment.');
      res.json({ ok: true, cloud, preset, folder: 'tos/avatar' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] profile upload config failed:', error?.message || error);
      res.status(500).json({ error: 'Could not start your picture upload.' });
    }
  });

  // -----------------------------------------------------------------------
  // Batch 283: profile picture hosting for facility admins. The signed-in
  // caller must be a real admin (the admins record found by uid first, then
  // by email), and the media host details come from this deployment's own
  // environment, never from the client.
  // -----------------------------------------------------------------------
  app.post('/api/admin/profile/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const emailKey = String(caller.email || '').trim().toLowerCase();
      let adm = await adminDb.collection('admins').where('uid', '==', caller.uid).limit(1).get();
      if (adm.empty && emailKey) {
        adm = await adminDb.collection('admins').where('email', '==', emailKey).limit(1).get();
      }
      if (adm.empty) throw httpError(403, 'You are not an admin of this deployment.');
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(500, 'Media hosting is not configured on this deployment.');
      res.json({ ok: true, cloud, preset, folder: 'tos/avatar' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] admin profile upload config failed:', error?.message || error);
      res.status(500).json({ error: 'Could not start your picture upload.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Batch 913 admin routes (READ-ONLY). Gated by requireMockAdmin above.
  // ---------------------------------------------------------------------------

  // GET section?centreId=&programme=: the same 62-day window the student
  // strip serves (batch 322), gated to the exam programmes the centre runs
  // and narrowable to one of them with ?programme=, with each day's release
  // time and cycle badge. The paper itself only opens for today and past
  // days, exactly like the students' day strip.
  app.get('/api/admin/mock/section', async (req, res) => {
    try {
      const ctx = await requireMockAdmin(req, String((req.query as any)?.centreId || ''));
      const today = lagosToday();
      const from = dateAddDays(today, -62);
      const to = dateAddDays(today, 62);
      // Batch 925: the chips are the facility's CURRENT exam programmes, so
      // a programme the owner removed on the Exam Programs page leaves the
      // toggle instead of lingering from the signup list: the active
      // programme tracks (status Active) name the chips. A facility that
      // never built tracks keeps its signup list, the same fallback the
      // mock gate uses, so nothing empties out because an old field is
      // missing. One chip at a time, like the student's picker.
      const trackSnap = await adminDb.collection('programmes').where('centreId', '==', ctx.centreId).get();
      const ownProgrammes = programmeChipsFor(
        ctx.centre.audienceTypes,
        trackSnap.docs.map((d) => d.data() as any),
      );
      const qProgRaw = String((req.query as any)?.programme || '').trim().slice(0, 120);
      let qProg: string | null = null;
      if (qProgRaw) {
        qProg = ownProgrammes.find((p) => p.toLowerCase() === qProgRaw.toLowerCase()) || null;
        if (!qProg) throw httpError(400, "That is not one of your facility's exam programmes.");
      }
      const snap = await adminDb.collection(MOCKS)
        .where('date', '>=', from)
        .where('date', '<=', to)
        .get();
      const { settings } = await readSettings();
      const days = snap.docs
        .map((d) => d.data() as any)
        .filter((m) => !['cancelled', 'void', 'draft', 'archived'].includes(String(m.status)))
        .filter((m) => !ctx.mockGate || ctx.mockGate(String(m.examType || '')))
        // Batch 925: the chip match reads the same tolerance in BOTH
        // directions, so a mock whose exam key carries the programme's
        // extras ('jamb_5_months') still sits under the facility's 'JAMB'
        // chip, the way the student picker already matches.
        .filter((m) => !qProg || examMatchesProgramme(String(m.examType || ''), qProg) || examMatchesProgramme(qProg, String(m.examType || '')))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((m) => {
          const ds = mockDatesOf(m);
          const sched = scheduleFromStored((m as any).schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
          return {
            id: String(m.id || `mock-${m.date}`),
            date: String(m.date),
            // Batch 984: the automation word reads "Live" on the admin too.
            title: liveMockTitle(m) || 'Mock',
            examType: String(m.examType || ''),
            status: String(m.status || ''),
            durationMinutes: liveDurationMinutes(settings, String(m.examType || ''), m),
            questionCount: Number(m.questionCount || 0),
            subjects: (Array.isArray(m.subjects) ? m.subjects : []).map((s: any) => String(s?.subject || '')),
            // Batch 317: the facility card states the truth too: unfixed
            // programmes release each result the moment the student submits.
            resultsMode: sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',
            releaseAt: sched.resultsMode === 'unfixed'
              ? null
              : new Date(mockReleaseDueMs(String(m.date), sched)).toISOString(),
            // Batch 925: the day's own exam time, as the admin timed it.
            startAt: { hour: Number(sched.windowStartHourLagos), minute: Number(sched.windowStartMinuteLagos) },
            cycle: ds.length > 1 ? { dayIndex: ds.indexOf(String(m.date)) + 1, dayCount: ds.length } : null,
            paperAvailable: String(m.date) <= today,
          };
        });
      res.json({ ok: true, today, serverNow: new Date().toISOString(), programmes: ownProgrammes, programme: qProg, range: { min: from, max: to }, days });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] admin section failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the mock section.' });
    }
  });

  // GET paper?centreId=&date=: the frozen paper in READ-ONLY. The same shape
  // the student paper route serves (answers never leave mockKeys), narrowed
  // to the subjects the facility runs; a centre that records no subject tags
  // sees the whole paper. Today and past days only; no attempt side.
  app.get('/api/admin/mock/paper', async (req, res) => {
    try {
      const ctx = await requireMockAdmin(req, String((req.query as any)?.centreId || ''));
      const qDate = String((req.query as any)?.date || '');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : lagosToday();
      const today = lagosToday();
      if (date > today) throw httpError(403, 'That day has not come yet.');
      // Batch 926: a date can carry a mock per exam programme; the mirror's
      // programme pick (or the day's only mock) chooses which paper.
      const qProgRaw = String((req.query as any)?.programme || '').slice(0, 120);
      const dateMocks = await mocksForDate(date);
      const gatedMocks = ctx.mockGate ? dateMocks.filter((m) => ctx.mockGate!(String(m.examType || ''))) : dateMocks;
      const pickedMocks = qProgRaw
        ? gatedMocks.filter((m) => examMatchesProgramme(String(m.examType || ''), qProgRaw) || examMatchesProgramme(qProgRaw, String(m.examType || '')))
        : gatedMocks;
      if (!pickedMocks.length) throw httpError(404, 'There is no mock on that day.');
      const mock = pickedMocks[0];
      const mockId = String(mock.id || `mock-${date}`);
      const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(mockId).get();
      if (!paperSnap.exists) throw httpError(404, 'The paper for that day is not available yet.');
      const paper = paperSnap.data() as any;
      // The facility's own subjects decide what they see of the paper.
      const subjSnap = await adminDb.collection('subjects').where('centreId', '==', ctx.centreId).get();
      const centreSubjects = new Set(
        subjSnap.docs.map((d) => normSubject((d.data() as any)?.name)).filter(Boolean),
      );
      const allQuestions = (paper.questions || []) as any[];
      const questions = centreSubjects.size
        ? allQuestions.filter((q: any) => centreSubjects.has(normSubject(q?.subject)))
        : allQuestions;
      const counts = new Map<string, { subject: string; count: number }>();
      for (const q of questions) {
        const key = normSubject(q?.subject);
        const cur = counts.get(key) || { subject: String(q?.subject || 'General'), count: 0 };
        cur.count += 1;
        counts.set(key, cur);
      }
      res.set('Cache-Control', 'no-store');
      res.json({
        ok: true,
        paper: {
          mockId,
          date,
          // Batch 984: the automation word reads "Live" on the admin too.
          title: liveMockTitle(mock) || 'Mock',
          examType: String(paper.examType || mock.examType || ''),
          durationMinutes: Number(paper.durationMinutes ?? mock.durationMinutes ?? 0),
          questionCount: questions.length,
          subjectCounts: [...counts.values()],
          questions: questions.map((q: any) => ({
            id: q.id, subject: q.subject, topic: q.topic, year: q.year ?? null,
            text: q.text, options: q.options || [], imageLink: q.imageLink || '',
            // Batch 339: the optional data table and stem-group id ride the
            // served paper, so accounting questions can render their stem.
            table: q.table ?? null, stemGroup: String(q.stemGroup || ''),
            // Batch 319: essays answer with a typed answer, not choices, and
            // carry their own marks for the exam screen's chip.
            type: String(q.type || 'mcq'),
            marks: String(q.type || 'mcq') === 'essay' ? (Number(q.marks) > 0 ? Number(q.marks) : 20) : null,
          })),
        },
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] admin paper failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the paper.' });
    }
  });

  // GET leaderboard?centreId=&window=&programme=: the board holding ONLY
  // the facility's own students. Daily keeps the day board; the rows come
  // from the attempts (they carry centreId, never trusted from the
  // request), the ranks come from the full histogram, so a centre sees its
  // students' real positions on the full board. On a multi-day cycle the
  // accumulated scores are used, exactly what the students see. Weekly and
  // Monthly rebuild the window from the first attempts and rank the
  // facility's own students among themselves.
  app.get('/api/admin/mock/leaderboard', async (req, res) => {
    try {
      const ctx = await requireMockAdmin(req, String((req.query as any)?.centreId || ''));
      // Batch 922: the window pick mirrors the student board's. Daily keeps
      // the day board and lands on the newest released day for the
      // programme asked for; Weekly and Monthly rebuild the window and rank
      // the facility's own students among themselves.
      const window = ['weekly', 'monthly'].includes(String((req.query as any)?.window || ''))
        ? (String((req.query as any)?.window) as 'weekly' | 'monthly')
        : 'daily';
      const programme = String((req.query as any)?.programme || '').slice(0, 120);
      if (window !== 'daily') {
        const win = await buildWindowBoard(window, { programme, centreId: ctx.centreId });
        await fillWindowFaces(win);
        return res.json({
          ok: true, window,
          date: win.end, start: win.start, end: win.end,
          released: win.released,
          entries: win.entries, totalAttempts: win.totalAttempts,
        });
      }
      const qDate = String((req.query as any)?.date || '');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : (await latestReleasedBoardDay(programme)) || dateAddDays(lagosToday(), -1);
      // Batch 926: a date can carry a mock per exam programme; the pick (or
      // the day's only mock) chooses which board the mirror reads.
      const dateMocks = await mocksForDate(date);
      const gatedMocks = ctx.mockGate ? dateMocks.filter((m) => ctx.mockGate!(String(m.examType || ''))) : dateMocks;
      const pickedMocks = programme
        ? gatedMocks.filter((m) => examMatchesProgramme(String(m.examType || ''), programme) || examMatchesProgramme(programme, String(m.examType || '')))
        : gatedMocks;
      if (!pickedMocks.length) throw httpError(404, 'There is no mock on that day.');
      const mock = pickedMocks[0];
      const mockId = String(mock.id || `mock-${date}`);
      const { settings } = await readSettings();
      const ds = mockDatesOf(mock);
      const cycle = ds.length > 1 ? { dayIndex: ds.indexOf(date) + 1, dayCount: ds.length } : null;
      const sched = scheduleFromStored((mock as any).schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
      // Batch 317: unfixed programmes release on submit; the board view says so.
      const resultsMode = sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed';
      const releaseAt = resultsMode === 'fixed'
        ? new Date(mockReleaseDueMs(date, sched)).toISOString()
        : null;
      const boardSnap = await adminDb.collection(MOCK_LEADERBOARDS).doc(mockId).get();
      if (!boardSnap.exists) {
        return res.json({
          ok: true, date, released: false,
          mockTitle: liveMockTitle(mock) || 'Mock',
          examType: String(mock.examType || ''),
          resultsMode,
          releaseAt, totalAttempts: 0, cycle, entries: [],
        });
      }
      const board = boardSnap.data() as any;
      const counts: Record<string, number> = board.scoreCounts || {};
      // The centre's own students only, decided server-side from the attempts.
      let snap = await adminDb.collection(MOCK_ATTEMPTS).where('mockId', '==', mockId).get();
      let rows = snap.docs.map((d) => d.data() as any);
      const groupId = rows.map((r) => String(r.groupId || '')).find(Boolean);
      if (groupId) {
        snap = await adminDb.collection(MOCK_ATTEMPTS).where('groupId', '==', groupId).get();
        rows = snap.docs.map((d) => d.data() as any);
      }
      const mine = rows.filter((r) => String(r.status || '') === 'submitted' && String(r.centreId || '') === ctx.centreId);
      const byUid = new Map<string, any[]>();
      for (const r of mine) {
        const uid = String(r.uid || '');
        if (!uid) continue;
        const list = byUid.get(uid) || [];
        list.push(r);
        byUid.set(uid, list);
      }
      const entries = [...byUid.values()]
        .map((list) => {
          const score = accumulateStudentAttempts(list).correct;
          const avatar = list.map((r) => (typeof r?.avatar === 'string' ? r.avatar : '')).find(Boolean);
          return { rank: rankFromCounts(counts, score), username: String(list[0]?.username || ''), score, avatar: avatar || undefined, uid: String(list[0]?.uid || '') || undefined };
        })
        .sort((a, b) => (b.score - a.score) || a.username.localeCompare(b.username));
      // Older attempts carry no picture, so the students record fills the
      // gaps: one chunked read over the board's own students, keyed by uid.
      const missing = [...new Set(entries.filter((e) => !e.avatar && e.uid).map((e) => e.uid as string))];
      const lookups: Record<string, string> = {};
      for (let i = 0; i < missing.length; i += 10) {
        const chunk = missing.slice(i, i + 10);
        const ps = await adminDb.collection('students').where('uid', 'in', chunk).get();
        ps.forEach((d) => {
          const data = d.data() as any;
          const uid = String(data?.uid || '');
          const av = typeof data?.avatar === 'string' ? data.avatar.slice(0, 2000) : '';
          if (uid && av) lookups[uid] = av;
        });
      }
      for (const e of entries) {
        if (!e.avatar && e.uid && lookups[e.uid]) e.avatar = lookups[e.uid];
      }
      res.json({
        ok: true, date, released: true, window: 'daily',
        mockTitle: liveMockTitle(mock) || studentMockTitle(board.mockTitle) || 'Mock',
        examType: String(board.examType || mock.examType || ''),
        resultsMode,
        releaseAt,
        totalAttempts: Number(board.totalAttempts || 0),
        cycle,
        entries,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] admin leaderboard failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the leaderboard.' });
    }
  });

  // -----------------------------------------------------------------------
  // POST start: one attempt, idempotent, the clock set on the server.
  // -----------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // The short-lived paper link (MB1 Step 3). The student never receives the
  // paper in the start response; they receive a signed, 10-minute link that
  // only their own identity can open, re-minted on every start and resume.
  // The link is an HMAC token over mockId, uid and an expiry, signed with a
  // server-side secret, so it cannot be forged, shared usefully (the uid is
  // bound), or reused after it expires. The paper is served by GET
  // /api/student/mock/paper only while the attempt is open and the mock is
  // scheduled or live; answers stay in mockKeys, never in any link or
  // response.
  // ---------------------------------------------------------------------------
  const PAPER_LINK_TTL_MS = 10 * 60 * 1000; // the 10-minute link, re-minted on resume

  function paperLinkSecret(): string {
    const secret = String(process.env.MOCK_PAPER_SECRET || process.env.INTERNAL_API_SECRET || '');
    if (!secret) throw httpError(500, 'The server is missing its paper-link secret. Contact support.');
    return secret;
  }

  function mintPaperLink(mockId: string, uid: string, attemptNo = 1): { url: string; expiresAt: string } {
    const exp = Date.now() + PAPER_LINK_TTL_MS;
    // Batch 982: a retake's link names its own attempt (a fourth part).
    const payload = attemptNo > 1 ? `${mockId}|${uid}|${exp}|${attemptNo}` : `${mockId}|${uid}|${exp}`;
    const sig = crypto.createHmac('sha256', paperLinkSecret()).update(payload).digest('base64url');
    const token = `${Buffer.from(payload).toString('base64url')}.${sig}`;
    return { url: `/api/student/mock/paper?t=${encodeURIComponent(token)}`, expiresAt: new Date(exp).toISOString() };
  }

  function verifyPaperLink(token: string): { mockId: string; uid: string; exp: number; attemptNo: number } {
    const dot = String(token || '').lastIndexOf('.');
    if (dot <= 0) throw httpError(403, 'That paper link is not valid. Tap Start to get a fresh one.');
    const body = String(token).slice(0, dot);
    const sig = String(token).slice(dot + 1);
    let payload = '';
    try {
      payload = Buffer.from(body, 'base64url').toString('utf8');
    } catch {
      throw httpError(403, 'That paper link is not valid. Tap Start to get a fresh one.');
    }
    const expected = crypto.createHmac('sha256', paperLinkSecret()).update(payload).digest('base64url');
    if (sig !== expected) throw httpError(403, 'That paper link is not valid. Tap Start to get a fresh one.');
    const parts = payload.split('|');
    const exp = Number(parts[2]);
    // Batch 982: three parts is a record attempt, four names a retake.
    if ((parts.length !== 3 && parts.length !== 4) || !Number.isFinite(exp)) throw httpError(403, 'That paper link is not valid. Tap Start to get a fresh one.');
    if (exp < Date.now()) throw httpError(401, 'Your paper link expired. Tap Start again to get a fresh one.');
    const attemptNo = parts.length === 4 ? Math.max(1, Math.min(10, Math.floor(Number(parts[3]) || 1))) : 1;
    return { mockId: parts[0], uid: parts[1], exp, attemptNo };
  }

  app.post('/api/student/mock/start', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const { settings } = await readSettings();
      const today = lagosToday();
      const now = Date.now();

      // Batch 320: the programme the picker chose owns this attempt. A
      // picked programme the day's mock does not serve fails loudly, and
      // the subjects scope to that programme's own registered list, so two
      // programmes' data never mix in one attempt.
      const qProgRaw = String((req.body as any)?.programme || '').trim().slice(0, 80);
      const qProg = qProgRaw ? resolveStudentProgramme(ctx.programmes, qProgRaw) : null;
      if (qProgRaw && !qProg) throw httpError(400, 'That is not one of your exam programmes.');
      // Batch 926: one day can carry a mock per exam programme. Resolve the
      // mock being sat: the picked programme's own mock when a pick rides
      // in, else the day's only open mock.
      const dateMocks = (await mocksForDate(today))
        .filter((m) => ['scheduled', 'live'].includes(String(m.status)))
        .sort((a, b) => String(a.examType).localeCompare(String(b.examType)) || String(a.id).localeCompare(String(b.id)));
      if (!dateMocks.length) throw httpError(404, 'There is no mock today.');
      // Batch 56: the server, not the phone, owns the exam-programme gate. A
      // facility that does not prepare students for this mock's exam cannot
      // start it, however the request arrives.
      const gated = ctx.mockGate ? dateMocks.filter((m) => ctx.mockGate!(String(m.examType || ''))) : dateMocks;
      if (!gated.length) throw httpError(404, 'There is no mock today for your facility.');
      let mock: any;
      if (qProg) {
        mock = gated.find((m) => examMatchesProgramme(String(m.examType || ''), qProg) || examMatchesProgramme(qProg, String(m.examType || '')));
        if (!mock) throw httpError(409, `Today's mock is not a ${qProgRaw} mock. Pick the day it sits.`);
      } else {
        mock = gated[0];
      }
      const mockId = String(mock.id);
      // A mockId in the body is ignored on purpose: the route can only ever
      // open today's mock, so no future or past paper is reachable at all.
      // Batch 1031: a new attempt opens on the settings' live duration.
      mock.durationMinutes = liveDurationMinutes(settings, String(mock.examType || ''), mock);
      const durationMs = Number(mock.durationMinutes || 0) * 60 * 1000;
      // Batch 401: the programme's own schedule owns the window. A scheduled
      // mock carries the schedule it froze with; older mocks fall back to the
      // current settings, which fall back to the legacy global times.
      const sched = scheduleFromStored(mock.schedule, settings.releaseHourLagos, settings.releaseMinuteLagos);
      const windowStart = lagosInstantMs(today, sched.windowStartHourLagos, sched.windowStartMinuteLagos);
      const windowEnd = Math.min(lagosInstantMs(today, sched.windowEndHourLagos, sched.windowEndMinuteLagos), lagosDayEndMs(today));
      if (now < windowStart) {
        throw httpError(409, `Today's mock opens at ${formatLagosClock(sched.windowStartHourLagos, sched.windowStartMinuteLagos)}. Come back then.`);
      }
      if (now + durationMs > windowEnd) {
        throw httpError(409, `Too late to start today: the window closes at ${formatLagosClock(sched.windowEndHourLagos, sched.windowEndMinuteLagos)}, so a full attempt no longer fits.`);
      }

      const usernameDoc = await findUsernameByUid(ctx.caller.uid);
      if (!usernameDoc) throw httpError(409, 'username_required');

      // Batch 911: the student picks their subjects before the timer starts.
      // The server owns the visible set (the registered combination) and the
      // cap. A request with no selection (older app bundles, or a single
      // subject) takes every subject open to it, which is the behaviour this
      // batch replaces.
      const multiDay = mockDatesOf(mock).length > 1;
      const selectables = visibleMockSubjects(mock, qProg ? [qProg] : ctx.programmes, today);
      // Batch 936 user ruling: when none of today's subjects are the student's,
      // there is no paper for them. Answer with guidance; never create an
      // attempt out of subjects they are not registered for.
      if (selectables.length === 0) {
        throw httpError(409, "Your subject is not part of today's subject combination. Check the calendar for when your next paper comes up.");
      }
      const cap = mockSubjectCap(String(mock.examType || ''), settings);
      const rawSel = Array.isArray((req.body as any)?.selectedSubjects) ? (req.body as any).selectedSubjects : null;
      let selected: string[];
      if (rawSel) {
        const seen = new Set<string>();
        selected = [];
        for (const r of rawSel) {
          const name = String(r ?? '').trim().slice(0, 80);
          if (!name) continue;
          const k = normSubject(name);
          if (seen.has(k)) continue;
          if (!selectables.some((s) => normSubject(s) === k)) {
            throw httpError(400, `"${name}" is not open to you in this mock.`);
          }
          seen.add(k);
          selected.push(name);
        }
        if (selected.length < 1) throw httpError(400, 'Pick at least one subject to start.');
        if (selected.length > cap) throw httpError(400, `You can take at most ${cap} subject${cap === 1 ? '' : 's'} in this mock.`);
      } else {
        selected = selectables;
      }

      // Batch 316: the per-question clock. A programme may set seconds per
      // question; when it does, the student picks a mock style before the
      // timer starts: Classic (the single countdown) or Sprint. Classic
      // needs no clock; a timer style seeds question 1.
      const pqSeconds = Math.max(0, Number(mock.perQuestionSeconds || 0));
      const pqModeIn = String((req.body as any)?.mode || '').trim().toLowerCase();
      const pqInit = pqSeconds > 0 && pqModeIn === 'one_chance' ? pqStart(pqSeconds * 1000, now) : null;

      // Batch 982: retakes. The programme's "Attempts per day" setting lets
      // a student sit this day's mock more than once; every attempt after
      // the first is practice, never a record. The doc an attempt lives on
      // follows its number: __r2, __r3, ... Only a genuine ask opens a
      // retake; a plain start that finds a submitted record stops here.
      const allowed = attemptsAllowedOf(mock, settings);
      const prior = await loadStudentAttempts(mockId, ctx.caller.uid, allowed);
      const openPrior = prior.find((p) => String(p.data.status || '') === 'open');
      const bodyRetake = (req.body as any)?.retake === true;
      let attemptNo = 1;
      let isRetake = false;
      if (openPrior) {
        attemptNo = openPrior.no;
        isRetake = attemptNo > 1;
      } else {
        const submittedCount = prior.filter((p) => String(p.data.status || '') === 'submitted').length;
        if (submittedCount > 0) {
          if (!bodyRetake) throw httpError(409, 'You have already submitted this mock.');
          if (submittedCount >= allowed) throw httpError(409, allowed === 1
            ? 'You have already submitted this mock.'
            : `That was attempt ${submittedCount} of ${allowed}. You have used every attempt for this mock.`);
          attemptNo = submittedCount + 1;
          isRetake = true;
        }
      }
      const attemptRef = adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocId(mockId, ctx.caller.uid, attemptNo));
      let created = false;
      const attemptData = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(attemptRef);
        if (snap.exists) {
          const a = snap.data() as any;
          if (String(a.status) === 'submitted') throw httpError(409, 'You have already submitted this mock.');
          return a;
        }
        created = true;
        // Batch 316: the style gate lives on the created path only; resuming
        // an attempt carries its own mode and needs no fresh answer.
        if (pqSeconds > 0 && !['classic', 'one_chance'].includes(pqModeIn)) throw httpError(400, 'Pick a mock style first: Classic or Sprint.');
        if (pqSeconds === 0 && pqModeIn && pqModeIn !== 'classic') throw httpError(400, 'This mock has no per-question clock.');
        const startedAt = new Date(now).toISOString();
        const attempt = {
          id: attemptDocId(mockId, ctx.caller.uid, attemptNo),
          mockId,
          uid: ctx.caller.uid,
          // Batch 982: a retake names itself, so every reader that counts
          // first attempts can tell it from the record.
          ...(isRetake ? { retake: true, attemptNo } : {}),
          centreId: ctx.centreId,
          studentId: ctx.studentId,
          avatar: ctx.avatar || '',
          examType: mock.examType,
          startedAt,
          deadline: new Date(now + durationMs).toISOString(),
          status: 'open' as const,
          savedAnswers: {} as Record<string, any>,
          lastSavedAt: null as string | null,
          shuffleSeed: Math.floor(Math.random() * 2_147_483_647),
          username: String((usernameDoc!.data() as any).username || ''),
          mockTitle: liveMockTitle(mock) || 'Mock',
          releasesAt: new Date(
            mockReleaseDueMs(String(mock.date), sched)
          ).toISOString(),
          keyVersion: 1,
          questionCount: selectedQuestionCount(mock, selected),
          selectedSubjects: selected,
          tallyShards: Number(mock.tallyShards || 1),
          scoreScale: Number(mock.scoreScale || 100),
          // Batch 316: the per-question clock rides the attempt so a reload
          // resumes the same pointer. Classic (or no seconds set) carries
          // none of it: the single countdown stays the whole exam.
          ...(pqInit ? {
            pqMode: pqModeIn as 'one_chance',
            pqSeconds,
            pqIndex: pqInit.index,
            pqBankMs: pqInit.bankMs,
            pqBankTotalMs: pqInit.bankTotalMs,
            pqDeadline: new Date(pqInit.deadlineMs).toISOString(),
          } : {
            pqMode: null as string | null,
            pqSeconds: 0,
            pqIndex: null as number | null,
            pqBankMs: null as number | null,
            pqBankTotalMs: null as number | null,
            pqDeadline: null as string | null,
          }),
          // Batch 912: multi-day cycle linkage. A multi-day mock freezes one
          // child mock per day and every child shares the draft's id as its
          // groupId, so the attempt records which cycle it belongs to, which
          // day it sat, and how long the cycle runs. Results accumulate
          // across those days; a single-day attempt carries no cycle.
          // Batch 982: a retake carries no cycle linkage, so cycle boards
          // and cycle totals never read it.
          groupId: multiDay && !isRetake ? String(mock.id || mockId) : null,
          cycleDay: multiDay && !isRetake ? mockDatesOf(mock).indexOf(today) + 1 : null,
          cycleDayCount: multiDay && !isRetake ? mockDatesOf(mock).length : null,
        };
        tx.set(attemptRef, attempt);
        return attempt;
      });
      if (created) void audit({ area: 'student-mock', action: 'start', mockId, studentId: ctx.studentId, by: ctx.caller.uid });
      cacheClearFor(ctx.caller.uid);

      // The frozen paper stays server-side (MB1 Step 3): only its shape is
      // confirmed here, and the student receives a short-lived link to fetch
      // it. The paper never rides in this response; answers never leave
      // mockKeys.
      const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(mockId).get();
      if (!paperSnap.exists) throw httpError(500, 'The frozen paper is missing. Contact your facility.');
      const paper = paperSnap.data() as any;
      const link = mintPaperLink(mockId, ctx.caller.uid, attemptNo);

      res.json({
        ok: true,
        serverNow: new Date().toISOString(),
        created,
        // Batch 317: the exam screen states the release rule the programme
        // actually runs: fixed states its time, unfixed says the result
        // appears the moment the student submits.
        release: {
          mode: sched.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',
          at: sched.resultsMode === 'unfixed'
            ? null
            : new Date(mockReleaseDueMs(today, sched)).toISOString(),
        },
        attempt: {
          id: attemptDocId(mockId, ctx.caller.uid, attemptNo),
          attemptNo: Number(attemptData.attemptNo || 1),
          status: attemptData.status,
          startedAt: attemptData.startedAt,
          deadline: attemptData.deadline,
          shuffleSeed: attemptData.shuffleSeed,
          savedAnswers: attemptData.savedAnswers || {},
          scoreScale: attemptData.scoreScale,
          // Batch 316: the clock the attempt runs, if any.
          pqMode: attemptData.pqMode ?? null,
          pqSeconds: Number(attemptData.pqSeconds || 0),
          pqIndex: attemptData.pqIndex ?? null,
          pqBankMs: attemptData.pqBankMs ?? null,
          pqBankTotalMs: attemptData.pqBankTotalMs ?? null,
          pqDeadline: attemptData.pqDeadline ?? null,
          // Batch 916: the question the student was on when they left, so a
          // Classic resume opens there. In Sprint the clock's own pointer
          // decides the resume question instead.
          currentIndex: Number.isFinite(Number(attemptData.currentIndex)) ? Number(attemptData.currentIndex) : 0,
        },
        paper: {
          mockId,
          examType: paper.examType,
          durationMinutes: paper.durationMinutes,
          questionCount: paper.questionCount,
          url: link.url,
          urlExpiresAt: link.expiresAt,
        },
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] start failed:', error?.message || error);
      res.status(500).json({ error: 'Could not start the mock.' });
    }
  });

  // GET the paper through the short-lived link. Every check runs again here:
  // the link must be valid and unexpired and belong to the caller, the mock
  // must be today's and open, and the attempt must be open. A submitted
  // attempt closes the door at once: a finished exam cannot re-download its
  // paper before results release.
  app.get('/api/student/mock/paper', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const parsed = verifyPaperLink(String(req.query.t || ''));
      if (parsed.uid !== ctx.caller.uid) throw httpError(403, 'That paper link belongs to another student.');
      const today = lagosToday();
      // Batch 926: today's mock id carries the programme (mock-<today>-<examKey>),
      // so the gate reads the day prefix both shapes share.
      if (!String(parsed.mockId || '').startsWith(`mock-${today}`)) throw httpError(403, 'That paper link is not for today. Tap Start.');
      const mockSnap = await adminDb.collection(MOCKS).doc(parsed.mockId).get();
      if (!mockSnap.exists) throw httpError(404, 'There is no mock today.');
      if (!['scheduled', 'live'].includes(String((mockSnap.data() as any)?.status))) {
        throw httpError(409, "Today's mock is not open.");
      }
      // Batch 982: a retake's link opens its own attempt, not the record's.
      const attemptDoc = parsed.attemptNo > 1 ? `${parsed.mockId}__${ctx.caller.uid}__r${parsed.attemptNo}` : `${parsed.mockId}__${ctx.caller.uid}`;
      const attemptSnap = await adminDb.collection(MOCK_ATTEMPTS).doc(attemptDoc).get();
      if (!attemptSnap.exists) throw httpError(404, 'No attempt in progress. Tap Start.');
      if (String((attemptSnap.data() as any)?.status) !== 'open') {
        const relMs = Date.parse(String((attemptSnap.data() as any)?.releasesAt || ''));
        const when = Number.isFinite(relMs) ? ` Results arrive at ${lagosClockFromIso(relMs)}.` : '';
        throw httpError(409, `This attempt is finished.${when}`);
      }
      const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(parsed.mockId).get();
      if (!paperSnap.exists) throw httpError(500, 'The frozen paper is missing. Contact your facility.');
      const paper = paperSnap.data() as any;
      // Batch 911: the paper carries only the subjects this attempt picked;
      // an attempt with no recorded selection (older attempts, resume) gets
      // the whole paper as before.
      const attemptRow = attemptSnap.data() as any;
      const picked = Array.isArray(attemptRow?.selectedSubjects) && attemptRow.selectedSubjects.length > 0
        ? (attemptRow.selectedSubjects as unknown[]).map((s: unknown) => normSubject(s))
        : null;
      const allQuestions = (paper.questions || []) as any[];
      const questions = picked ? allQuestions.filter((q: any) => picked.includes(normSubject(q?.subject))) : allQuestions;
      res.set('Cache-Control', 'no-store');
      res.json({
        ok: true,
        paper: {
          mockId: parsed.mockId,
          examType: paper.examType,
          durationMinutes: paper.durationMinutes,
          questionCount: questions.length,
          questions: questions.map((q: any) => ({
            id: q.id, subject: q.subject, topic: q.topic, year: q.year ?? null,
            text: q.text, options: q.options || [], imageLink: q.imageLink || '',
            // Batch 339: the optional data table and stem-group id ride the
            // served paper, so accounting questions can render their stem.
            table: q.table ?? null, stemGroup: String(q.stemGroup || ''),
          })),
        },
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] paper failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the paper.' });
    }
  });

  // -----------------------------------------------------------------------
  // POST save: a batch of changed answers and flags. Last write per question
  // wins by server receipt order; every entry keeps its client timestamp for
  // the offline merge. Ignored after the deadline.
  // -----------------------------------------------------------------------
  const saveHits = new Map<string, number[]>();
  app.post('/api/student/mock/save', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const raw = JSON.stringify(req.body || {});
      if (raw.length > SAVE_PAYLOAD_MAX) throw httpError(413, 'That batch is too large.');
      const changes = Array.isArray(req.body?.changes) ? req.body.changes : null;
      // Batch 316: the per-question clock rides with the batch (checked
      // below); a save may carry answers, the clock, or both.
      const pqRaw = req.body?.pq && typeof req.body.pq === 'object' ? req.body.pq : null;
      if ((!changes || changes.length < 1) && !pqRaw) throw httpError(400, 'No changes in the batch.');
      if (changes.length > SAVE_BATCH_MAX) throw httpError(400, `A batch holds at most ${SAVE_BATCH_MAX} answers.`);
      for (const c of changes) {
        if (!c || !QID_RE.test(String(c.qid || ''))) throw httpError(400, 'A question id in the batch looks wrong.');
        if (c.choice !== undefined && c.choice !== null && !(CHOICES as readonly string[]).includes(String(c.choice))) {
          throw httpError(400, 'An answer choice in the batch looks wrong.');
        }
        if (c.flag !== undefined && typeof c.flag !== 'boolean') throw httpError(400, 'A flag in the batch looks wrong.');
        // Batch 319: essays answer with text, not a choice. Empty clears the
        // answer; the cap matches what the marker reads.
        if (c.text !== undefined && (typeof c.text !== 'string' || c.text.length > 8000)) {
          throw httpError(400, 'An essay answer in the batch is too long.');
        }
      }
      // Batch 916: the exam screen sends its current question position with
      // every save, so a resume opens on the question the student was on.
      const rawPos = req.body?.currentIndex;
      let currentIndex: number | null = null;
      if (rawPos !== undefined && rawPos !== null) {
        const n = Number(rawPos);
        if (!Number.isInteger(n) || n < 0 || n > 100_000) throw httpError(400, 'The question position looks wrong.');
        currentIndex = n;
      }
      // In-instance throttle: free, and the payload cap carries the rest.
      const nowMs = Date.now();
      const hits = (saveHits.get(ctx.caller.uid) || []).filter((t) => nowMs - t < 60_000);
      if (hits.length >= SAVE_PER_MINUTE) throw httpError(429, 'Slow down a moment; your answers are still saving.');
      hits.push(nowMs);
      saveHits.set(ctx.caller.uid, hits);

      const today = lagosToday();
      // Batch 926: the attempt lives on the mock's own id, which now carries
      // the exam programme. The exam screen names its mock; without that,
      // the day's open attempt answers.
      const live = await openTodayAttempt(ctx.caller.uid, today, (req.body as any)?.mockId, (req.body as any)?.attemptId);
      if (!live) throw httpError(404, 'Start the mock first.');
      const attemptRef = adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocId(live.mockId, ctx.caller.uid, live.attemptNo));
      const attempt = live.attempt;
      const mockId = live.mockId;
      if (String(attempt.status) !== 'open') throw httpError(409, 'This mock is already submitted.');
      const deadline = Date.parse(String(attempt.deadline || ''));
      const serverNow = new Date().toISOString();
      if (Number.isFinite(deadline) && nowMs > deadline) {
        // Past the deadline nothing changes the paper. The release sweep
        // submits what was last saved.
        return res.json({ ok: true, ignored: true, reason: 'deadline', serverNow });
      }
      // Batch 316: the phone reports where the pointer sits and how much
      // time it left on the question; the server owns the clock, so the
      // new deadline is stamped from the server's own now, never the
      // phone's, and every field is bounded.
      let pqUpdate: Record<string, any> | null = null;
      if (pqRaw) {
        const pqSec = Number(attempt.pqSeconds || 0);
        if (pqSec <= 0) throw httpError(400, 'This mock has no per-question clock.');
        const idx = Number(pqRaw.index);
        if (!Number.isInteger(idx) || idx < 0 || idx > Math.max(0, Number(attempt.questionCount || 1) - 1)) throw httpError(400, 'That question position is out of range.');
        const capMs = pqSec * 1000 * (idx + 1) + 2000;
        const bankMs = Number(pqRaw.bankMs);
        if (!Number.isFinite(bankMs) || bankMs < 0 || bankMs > capMs) throw httpError(400, 'The per-question time looks wrong.');
        const totalMs = Number(pqRaw.bankTotalMs);
        if (!Number.isFinite(totalMs) || totalMs < pqSec * 1000 || totalMs > capMs) throw httpError(400, 'The per-question time looks wrong.');
        pqUpdate = {
          pqIndex: idx,
          pqBankMs: Math.round(bankMs),
          pqBankTotalMs: Math.round(totalMs),
          pqDeadline: new Date(nowMs + Math.round(bankMs)).toISOString(),
        };
      }
      // Batch 916: a stale screen never parks a position past the paper;
      // it clamps to the last question instead of erroring.
      if (currentIndex !== null) {
        const qc = Number(attempt.questionCount || 0);
        if (qc > 0 && currentIndex >= qc) currentIndex = Math.max(0, qc - 1);
      }
      const update: Record<string, any> = { lastSavedAt: serverNow };
      if (currentIndex !== null) update.currentIndex = currentIndex;
      for (const c of changes) {
        const key = `savedAnswers.${String(c.qid)}`;
        const prev = attempt.savedAnswers?.[String(c.qid)] || {};
        update[key] = {
          choice: c.choice === undefined ? (prev.choice ?? null) : c.choice,
          flag: c.flag === undefined ? Boolean(prev.flag) : Boolean(c.flag),
          ts: Number.isFinite(Number(c.ts)) ? Number(c.ts) : nowMs,
        };
        // Batch 319: the essay text rides the same saved row; sent only when
        // the change carries one, so MCQ batches never touch it.
        if (c.text !== undefined) update[key].text = String(c.text || '');
      }
      if (pqUpdate) Object.assign(update, pqUpdate);
      await attemptRef.update(update);
      void audit({ area: 'student-mock', action: 'save', mockId, studentId: ctx.studentId, changed: changes.length, by: ctx.caller.uid });
      cacheClearFor(ctx.caller.uid);
      res.json({ ok: true, saved: changes.length, serverNow });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] save failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save your answers.' });
    }
  });

  // -----------------------------------------------------------------------
  // POST submit: mark with the server-only key, bump the tally, return
  // nothing about the score. Idempotent; past the deadline it marks what was
  // last saved, as an auto-submit.
  // -----------------------------------------------------------------------
  app.post('/api/student/mock/submit', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const today = lagosToday();
      const nowMs = Date.now();
      // Batch 926: the attempt lives on the mock's own id, which now carries
      // the exam programme. The exam screen names its mock; without that,
      // the day's open attempt answers.
      const live = await openTodayAttempt(ctx.caller.uid, today, (req.body as any)?.mockId, (req.body as any)?.attemptId);
      if (!live) throw httpError(404, 'Start the mock first.');
      const attemptRef = adminDb.collection(MOCK_ATTEMPTS).doc(attemptDocId(live.mockId, ctx.caller.uid, live.attemptNo));
      const mockId = live.mockId;

      // Batch 405: an Immediate programme needs the mock's frozen schedule
      // to know it should release at once, so the mock rides along (one read).
      const mockSnap = await adminDb.collection(MOCKS).doc(mockId).get();
      const mock = mockSnap.exists ? (mockSnap.data() as any) : null;
      // Batch 982: the schedule is read before the submit transaction, so a
      // retake's release stamp can ride the same write.
      const submitSched = scheduleFromStored(mock?.schedule, 6, 0);

      const keySnap = await adminDb.collection(MOCK_KEYS).doc(mockId).get();
      if (!keySnap.exists) throw httpError(500, 'The marking key is missing. Contact your facility.');
      const keyItems = ((keySnap.data() as any)?.items || []) as KeyItem[];

      const receipt = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(attemptRef);
        if (!snap.exists) throw httpError(404, 'Start the mock first.');
        const attempt = snap.data() as any;
        if (String(attempt.status) === 'submitted') {
          return { already: true, submittedAt: attempt.submittedAt, autoSubmitted: Boolean(attempt.autoSubmitted), retake: Boolean(attempt.retake) };
        }
        const deadline = Date.parse(String(attempt.deadline || ''));
        const autoSubmitted = Number.isFinite(deadline) && nowMs > deadline;
        // Batch 911: only the subjects this attempt picked are marked, so a
        // subject the student did not take never counts against their score.
        const picked = Array.isArray(attempt.selectedSubjects) && attempt.selectedSubjects.length > 0
          ? (attempt.selectedSubjects as unknown[]).map((s: unknown) => normSubject(s))
          : null;
        const scopedKey = picked ? keyItems.filter((k: KeyItem) => picked.includes(normSubject(k.subject))) : keyItems;
        const mark = markWithKey(attempt.savedAnswers || {}, scopedKey, Number(attempt.scoreScale || 100));
        // Batch 319: the essay part rides the same paper. Until the AI marker
        // returns, the score stands on the MCQ marks over the full marks
        // total (essays carry their own totals, so a blank essay is already
        // its own zero); when marking lands the marks fold in.
        const essay = essayAttemptFields(scopedKey, attempt.savedAnswers || {});
        const mcqCount = scopedKey.length - essay.essayRows.length;
        const hasEssays = essay.essayRows.length > 0;
        const scale = Number(attempt.scoreScale || 100);
        const marksTotal = mcqCount + essay.essayTotal;
        const interimScaled = hasEssays ? Math.round((mark.correct / Math.max(1, marksTotal)) * scale) : mark.scoreScaled;
        const started = Date.parse(String(attempt.startedAt || '')) || nowMs;
        const submittedAt = new Date(nowMs).toISOString();
        const essayUpdate: Record<string, any> = {};
        if (hasEssays) {
          essayUpdate.mcqCount = mcqCount;
          essayUpdate.mcqScore = mark.correct;
          essayUpdate.weightMarks = marksTotal;
          essayUpdate.essayTotal = essay.essayTotal;
          essayUpdate.essayAnswered = essay.essayAnswered;
          essayUpdate.essayPending = essay.anyText;
          if (essay.anyText) {
            essayUpdate.essayMarking = 'pending';
            essayUpdate.essayMarked = false;
            essayUpdate.essayScore = 0;
            essayUpdate.essayGrades = [];
          } else {
            // Nothing typed anywhere: the essay part is its own zero, no AI
            // round trip needed.
            essayUpdate.essayMarking = 'done';
            essayUpdate.essayMarked = true;
            essayUpdate.essayMarkedAt = submittedAt;
            essayUpdate.essayScore = 0;
            essayUpdate.essayGrades = essay.zeroGrades;
          }
        }
        tx.update(attemptRef, {
          status: 'submitted',
          submittedAt,
          markedAt: submittedAt,
          autoSubmitted,
          score: { answered: mark.answered, correct: mark.correct },
          scoreCorrect: mark.correct,
          scoreScaled: interimScaled,
          perSubject: mark.perSubject,
          perTopic: mark.perTopic,
          // Time used, capped at the deadline: a late auto-submit never shows
          // more time spent than the student actually had.
          sortMs: Math.max(0, Math.min(nowMs - started, Number.isFinite(deadline) ? deadline - started : nowMs - started)),
          // Batch 982: an unfixed programme's retake opens its own result the
          // moment it is submitted; a fixed one waits for results time with
          // everything else.
          ...(Boolean(attempt.retake) && submitSched.resultsMode === 'unfixed' ? { releasesAt: submittedAt } : {}),
          ...essayUpdate,
        });
        return {
          already: false, submittedAt, autoSubmitted, retake: Boolean(attempt.retake),
          scoreCorrect: mark.correct, sortMs: Math.max(0, Math.min(nowMs - started, Number.isFinite(deadline) ? deadline - started : nowMs - started)),
          tallyShards: Number(attempt.tallyShards || 1), mockId,
          username: String(attempt.username || ''), mockTitle: String(attempt.mockTitle || 'Mock'),
          uid: String(attempt.uid || ''), centreId: String(attempt.centreId || ''),
          avatar: typeof attempt.avatar === 'string' ? attempt.avatar.slice(0, 2000) : '',
          groupId: attempt.groupId ? String(attempt.groupId) : '',
          essayPending: hasEssays && essay.anyText,
        };
      });
      cacheClearFor(ctx.caller.uid);
      if (!receipt.already && !receipt.retake) {
        await bumpMockTally(mockId, receipt.scoreCorrect, receipt.tallyShards);
        // Batch 405: an Immediate programme releases each student's own
        // result the moment they finish; the day's board takes the new score
        // right here. A fixed programme waits for its results time as
        // before. A failure here never fails the submit: the release sweep
        // rebuilds the board at the window close anyway.
        const sched = scheduleFromStored(mock?.schedule, 6, 0);
        if (sched.resultsMode === 'unfixed') {
          try {
            if (receipt.groupId) {
              // Batch 912: a cycle day's live release rebuilds the whole
              // cycle's accumulated board, so the running total (this day's
              // score added to every earlier day) is what the board shows.
              await releaseCycleLive(receipt.groupId, mockId, {
                examType: String(mock?.examType || '') || null,
                mockTitle: receipt.mockTitle,
                mockDate: today,
              });
            } else {
              await releaseAttemptLive(mockId, {
                ref: attemptRef,
                username: receipt.username,
                scoreCorrect: receipt.scoreCorrect,
                sortMs: receipt.sortMs,
                uid: receipt.uid,
                centreId: receipt.centreId,
                avatar: receipt.avatar,
                examType: String(mock?.examType || '') || null,
                mockTitle: receipt.mockTitle,
                mockDate: today,
              });
            }
          } catch (e: any) {
            console.error('[student-mock] immediate release failed:', e?.message || e);
          }
        }
        if (receipt.essayPending) {
          // The essay part marks in the background; the sweep retries it if
          // the AI round trip fails, so a result never hangs on one call.
          markMockEssayAttempt(mockId, ctx.caller.uid, attemptDocId(mockId, ctx.caller.uid, live.attemptNo)).catch((e: any) => {
            console.error(`[student-mock] essay marking failed for ${mockId}__${ctx.caller.uid}:`, e?.message || e);
          });
        }
        void audit({ area: 'student-mock', action: 'submit', mockId, studentId: ctx.studentId, autoSubmitted: receipt.autoSubmitted, correct: receipt.scoreCorrect, retake: receipt.retake, by: ctx.caller.uid });
      }
      // Batch 982: a retake is practice, never a record. No tally bump, no
      // board entry, no rank. Its own result opens when the programme
      // releases (unfixed: the moment it is submitted), and its essays mark
      // in the background like any attempt's.
      if (!receipt.already && receipt.retake) {
        if (receipt.essayPending) {
          markMockEssayAttempt(mockId, ctx.caller.uid, attemptDocId(mockId, ctx.caller.uid, live.attemptNo)).catch((e: any) => {
            console.error(`[student-mock] retake essay marking failed for ${mockId}__${ctx.caller.uid}:`, e?.message || e);
          });
        }
      }
      // Deliberately no score in the response: results stay hidden until release.
      res.json({ ok: true, serverNow: new Date().toISOString(), submittedAt: receipt.submittedAt, autoSubmitted: Boolean(receipt.autoSubmitted), already: Boolean(receipt.already) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] submit failed:', error?.message || error);
      res.status(500).json({ error: 'Could not submit the mock.' });
    }
  });


  // -------------------------------------------------------------------------
  // GET history: the student's own submitted attempts, newest first, for the
  // Past tab. Only what the rules allow the phone to see: score, rank and
  // the mock's public shape. Released comes from the attempt's releasesAt
  // stamp, so no mock reads are needed here.
  // -------------------------------------------------------------------------
  app.get('/api/student/mock/history', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const snap = await adminDb.collection(MOCK_ATTEMPTS)
        .where('uid', '==', ctx.caller.uid)
        .where('status', '==', 'submitted')
        .orderBy('startedAt', 'desc')
        .limit(50)
        .get();
      const nowMs = Date.now();
      const rows = snap.docs.map((d) => {
        const a = d.data() as any;
        return {
          mockId: String(a.mockId || ''),
          attemptNo: Number(a.attemptNo || 1),
          date: mockIdDateOf(String(a.mockId || '')),
          title: studentMockTitle(a.mockTitle || 'Mock'),
          examType: String(a.examType || ''),
          scoreCorrect: Number(a.scoreCorrect || 0),
          questionCount: Number(a.questionCount || 0),
          scoreScaled: a.scoreScaled == null ? null : Number(a.scoreScaled),
          scoreScale: Number(a.scoreScale || 0),
          rank: a.rankCorrect == null ? null : Number(a.rankCorrect),
          cycleDay: a.cycleDay == null ? null : Number(a.cycleDay),
          cycleDayCount: a.cycleDayCount == null ? null : Number(a.cycleDayCount),
          autoSubmitted: Boolean(a.autoSubmitted),
          // An attempt ranked at release time (rankCorrect written by the
          // release job) is released even if it predates the releasesAt stamp.
          released: (Boolean(a.releasesAt) && nowMs >= Date.parse(String(a.releasesAt))) || a.rankCorrect != null,
          resultSeenAt: a.resultSeenAt ? String(a.resultSeenAt) : null,
        };
      });
      res.json({ ok: true, rows });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] history failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load your past mocks.' });
    }
  });

  // -------------------------------------------------------------------------
  // GET leaderboard: one board shared by every centre. Usernames and scores
  // only; never uids, real names or centre names. rank = 1 + everyone who
  // scored higher, ties share a rank (the same math the release job used).
  // -------------------------------------------------------------------------
  app.get('/api/student/mock/leaderboard', async (req, res) => {
    try {
      await requireStudent(req);
      // Batch 922: the window pick. Daily keeps the day board; Weekly and
      // Monthly rebuild the window from the first attempts. With no date
      // given, Daily lands on the newest day whose results are released
      // for the programme asked for.
      const window = ['weekly', 'monthly'].includes(String(req.query.window || ''))
        ? (String(req.query.window) as 'weekly' | 'monthly')
        : 'daily';
      const programme = String(req.query.programme || '').slice(0, 120);
      if (window !== 'daily') {
        const win = await buildWindowBoard(window, { programme, meUid: String((req as any).caller.uid || '') });
        await fillWindowFaces(win);
        return res.json({
          ok: true, window,
          date: win.end, start: win.start, end: win.end,
          released: win.released,
          entries: win.entries, me: win.me, totalAttempts: win.totalAttempts,
        });
      }
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
        ? String(req.query.date)
        : (await latestReleasedBoardDay(programme)) || dateAddDays(lagosToday(), -1);
      // Batch 926: a date can carry one board per exam programme. The
      // programme asked for picks its own board; with none named, the day's
      // boards answer in exam-key order and the first board on file wins.
      const candidateIds = [`mock-${date}`];
      for (const m of (await mocksForDate(date)).slice().sort((a, b) => String(a.examType).localeCompare(String(b.examType)) || String(a.id).localeCompare(String(b.id)))) {
        const id = String(m.id);
        if (!candidateIds.includes(id)) candidateIds.push(id);
      }
      const boardSnaps = await adminDb.getAll(...candidateIds.map((id) => adminDb.collection(MOCK_LEADERBOARDS).doc(id)));
      let boardIdx = -1;
      for (let bi = 0; bi < boardSnaps.length; bi += 1) {
        const snap: any = boardSnaps[bi];
        if (!snap || !snap.exists) continue;
        const b = snap.data() as any;
        if (programme && !examMatchesProgramme(String(b.examType || ''), programme) && !examMatchesProgramme(programme, String(b.examType || ''))) continue;
        // Batch 972: the first matching board answers, but when no
        // programme was named and that board holds no names, the day's
        // next board with names wins instead of an empty one.
        if (boardIdx === -1) boardIdx = bi;
        if (Array.isArray(b.entries) && b.entries.length > 0) { boardIdx = bi; break; }
      }
      const mockId = boardIdx >= 0 ? candidateIds[boardIdx] : candidateIds[0];
      const boardSnap: any = boardIdx >= 0 ? boardSnaps[boardIdx] : { exists: false };
      if (!boardSnap.exists) {
        return res.json({ ok: true, date, released: false, entries: [], me: null, totalAttempts: 0 });
      }
      const board = boardSnap.data() as any;
      const counts: Record<string, number> = board.scoreCounts || {};
      const attemptSnap = await adminDb.collection(MOCK_ATTEMPTS).doc(`${mockId}__${(req as any).caller.uid}`).get();
      let me: any = null;
      if (attemptSnap.exists) {
        const a = attemptSnap.data() as any;
        // Batch 912: on a cycle board the standings are accumulated totals,
        // so the student's own row is their accumulated score across the
        // days of the cycle they have submitted, ranked against the same
        // histogram the board was built from.
        let myScore = Number(a.scoreCorrect || 0);
        if (a.groupId) {
          const sibSnap = await adminDb.collection(MOCK_ATTEMPTS)
            .where('groupId', '==', String(a.groupId))
            .where('uid', '==', (req as any).caller.uid)
            .get();
          myScore = accumulateStudentAttempts(
            sibSnap.docs.map((d) => d.data() as any).filter((x) => String(x.status || '') === 'submitted'),
          ).correct;
        }
        const higher = rankFromCounts(counts, myScore) - 1;
        me = { rank: higher + 1, score: myScore, username: String(a.username || '') };
      }
      // Batch 323: the student's own row past the top 100 carries their face
      // the same way every other row does.
      if (me) {
        try {
          const myDoc = await adminDb.collection('students').doc((req as any).caller.uid).get();
          const d = myDoc.data() as any;
          const myFace = typeof d?.avatar === 'string' ? String(d.avatar).slice(0, 2000) : '';
          if (myFace) me.avatar = myFace;
        } catch { /* the initials mark stands in */ }
      }
      const entries = ((board.entries || []) as any[]).slice(0, 100).map((e) => ({
        rank: Number(e.rank), username: String(e.username || ''), score: Number(e.score),
        // Batch 920: every name carries the student behind it, so the rows
        // show the profile picture and a tap opens the student's card.
        uid: String(e.uid || '').slice(0, 64) || undefined,
        centreId: String(e.centreId || '').slice(0, 64) || undefined,
        avatar: typeof e.avatar === 'string' && e.avatar ? e.avatar.slice(0, 2000) : undefined,
      }));
      // Batch 323: the picture sits on the leaderboard page itself, not only
      // the card behind a name. Boards stored before a photo was uploaded
      // (and entries saved without one) fill their face straight from the
      // students doc here, so a row never falls back to the initials mark
      // while the student owns a photo.
      const needFaces = [...new Set(entries.filter((e) => e.uid && !e.avatar).map((e) => e.uid as string))];
      if (needFaces.length > 0) {
        const faceSnaps = await Promise.all(needFaces.map((u) => adminDb.collection('students').doc(u).get()));
        const faces = new Map<string, string>();
        for (const s of faceSnaps) {
          const d = s.data() as any;
          const a = typeof d?.avatar === 'string' ? String(d.avatar) : '';
          if (a) faces.set(s.id, a.slice(0, 2000));
        }
        for (const e of entries) {
          if (!e.avatar && e.uid && faces.has(e.uid)) e.avatar = faces.get(e.uid);
        }
      }
      // Batch 921: boards written before the face ride stored neither the
      // picture nor the student key on a row, so the students record fills
      // the gaps by name too. The usernames ledger resolves each name the
      // same way the tapped card does, and the row then shows the same
      // picture the card behind the name shows. Reads only; nothing writes.
      const namedMissing = [...new Set(entries.filter((e) => !e.avatar && !e.uid && e.username).map((e) => String(e.username)))];
      if (namedMissing.length > 0) {
        const idByName = new Map<string, string>();
        for (const lower of [false, true]) {
          const want = [...new Set(namedMissing
            .filter((n) => !idByName.has(n.toLowerCase()))
            .map((n) => (lower ? n.toLowerCase() : n)))];
          for (let i = 0; i < want.length; i += 10) {
            const chunk = want.slice(i, i + 10);
            const unSnap = await adminDb.collection('usernames').where('username', 'in', chunk).get();
            unSnap.forEach((d) => {
              const u = d.data() as any;
              const name = String(u?.username || '').toLowerCase();
              const sid = String(u?.studentId || '');
              if (name && sid) idByName.set(name, sid);
            });
          }
        }
        const wantIds = [...new Set(idByName.values())];
        if (wantIds.length > 0) {
          const faceSnaps = await Promise.all(wantIds.map((sid) => adminDb.collection('students').doc(sid).get()));
          const faceById = new Map<string, string>();
          for (const s of faceSnaps) {
            const d = s.data() as any;
            const av = typeof d?.avatar === 'string' ? String(d.avatar).slice(0, 2000) : '';
            if (av) faceById.set(s.id, av);
          }
          for (const e of entries) {
            if (!e.avatar && !e.uid) {
              const sid = idByName.get(String(e.username).toLowerCase());
              if (sid && faceById.has(sid)) e.avatar = faceById.get(sid);
            }
          }
        }
      }
      res.json({
        ok: true, date, released: true, window: 'daily',
        mockTitle: String(board.mockTitle || 'Mock'),
        examType: String(board.examType || ''),
        totalAttempts: Number(board.totalAttempts || 0),
        entries, me,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] leaderboard failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the leaderboard.' });
    }
  });

  // -------------------------------------------------------------------------
  // Batch 920: GET leaderboard/student - the card behind a tapped name on
  // the leaderboard. It answers the student's own board facts (mocks taken
  // and their best score ever, first attempts only: a retake is practice
  // and never touches the record, with a cycle's days accumulated together
  // the same way the board ranks them) plus the friendship state, so the card
  // offers a friend request only when the two students sit in different
  // facilities. Reads only; nothing here writes.
  // -------------------------------------------------------------------------
  app.get('/api/student/mock/leaderboard/student', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const uid = String((req.query as any)?.uid || '').trim().slice(0, 64);
      const uname = String((req.query as any)?.username || '').trim().slice(0, 16);
      let targetUid = uid;
      if (!targetUid) {
        // Older boards' entries carry the username alone: resolve it the same
        // way the friend-request route does, so a tapped older name opens too.
        if (!uname) throw httpError(400, 'Which student?');
        let snap = await adminDb.collection('usernames').where('username', '==', uname).limit(1).get();
        if (snap.empty && uname.toLowerCase() !== uname) {
          snap = await adminDb.collection('usernames').where('username', '==', uname.toLowerCase()).limit(1).get();
        }
        targetUid = snap.empty ? '' : String(snap.docs[0].data()?.studentId || '');
        if (!targetUid) throw httpError(404, 'That student is not on the platform.');
      }
      const stuSnap = await adminDb.collection('students').doc(targetUid).get();
      if (!stuSnap.exists) throw httpError(404, 'That student is not on the platform.');
      const stu = stuSnap.data() as any;
      const avatar = typeof stu.avatar === 'string' ? stu.avatar.slice(0, 2000) : '';
      // Same facility or not: the caller's centre against the student's own
      // record. Same facility means the card carries no friend request at
      // all, exactly like the chat side's rule.
      const sameCentre = String(stu.centreId || '') === ctx.centreId;
      // The deterministic pair document settles friendship, the same record
      // the chat side reads, so the card never disagrees with the Friends
      // screen.
      let friendship = 'none';
      let requestId: string | null = null;
      if (targetUid === ctx.caller.uid) friendship = 'self';
      else {
        const fr = await adminDb.collection('chatFriendRequests').doc(friendPairId(ctx.caller.uid, targetUid)).get();
        if (fr.exists) {
          requestId = fr.id;
          const fd = fr.data() as any;
          if (String(fd.status || '') === 'accepted') friendship = 'friends';
          else if (String(fd.status || '') === 'pending' && String(fd.fromUid || '') === ctx.caller.uid) friendship = 'request_sent';
          else if (String(fd.status || '') === 'pending') friendship = 'request_received';
        }
      }
      // Their mock history, read once: the record comes from first
      // attempts only. A retake is practice, never a record, so it adds
      // no mock to the count and its score never becomes the best one;
      // firstAttemptRecord keeps each mock's earliest submitted attempt,
      // sums a cycle's days the same way the board ranks them, and leaves
      // standalone mocks alone. The 300-row window keeps the read bounded;
      // past it the count is a floor of the truth (one attempt per mock
      // day today, so exact up to 300 mocks sat).
      const atts = await adminDb.collection(MOCK_ATTEMPTS)
        .where('uid', '==', targetUid).where('status', '==', 'submitted').limit(300).get();
      const rec = firstAttemptRecord(atts.docs.map((d) => d.data()));
      const mocksTaken = rec.mocksTaken;
      const bestScore = rec.bestScore ?? 0;
      let username = uname;
      try {
        const un = await adminDb.collection('usernames').where('studentId', '==', targetUid).limit(1).get();
        if (!un.empty) username = String(un.docs[0].data()?.username || '') || uname;
      } catch { /* the tapped name stands */ }
      res.json({
        ok: true,
        student: { uid: targetUid, username, avatar },
        mocksTaken,
        bestScore: bestScore > 0 ? bestScore : null,
        friendship,
        sameCentre,
        requestId,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] leaderboard student failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load that student.' });
    }
  });

  // -------------------------------------------------------------------------
  // GET result: the student's own marked attempt with the full review, only
  // after release (the board exists exactly when the mock is released).
  // Explanations come from the server-only key and are handed out here and
  // nowhere else. Marks the result seen so the Today card clears.
  // -------------------------------------------------------------------------
  app.get('/api/student/mock/result', async (req, res) => {
    try {
      const ctx = await requireStudent(req);
      const mockId = String(req.query.mockId || '').trim();
      // Batch 982: the id accepts its programme suffix (mock-<date>-<examKey>).
      if (!/^mock-\d{4}-\d{2}-\d{2}(-[a-z0-9_]+)?$/.test(mockId)) throw httpError(400, 'That mock id looks wrong.');
      // Batch 982: attempt=2 or more reviews that retake's own answers.
      const attemptNo = Math.max(1, Math.min(10, Math.floor(Number(req.query.attempt) || 1)));
      const attemptDoc = attemptNo > 1 ? `${mockId}__${ctx.caller.uid}__r${attemptNo}` : `${mockId}__${ctx.caller.uid}`;
      const attemptSnap = await adminDb.collection(MOCK_ATTEMPTS).doc(attemptDoc).get();
      if (!attemptSnap.exists || String((attemptSnap.data() as any).status) !== 'submitted') {
        throw httpError(404, 'You have no submitted attempt for that mock.');
      }
      const attempt = attemptSnap.data() as any;
      const boardSnap = await adminDb.collection(MOCK_LEADERBOARDS).doc(mockId).get();
      // Batch 982: a retake's answers open with the day's results too. Its
      // releasesAt stamp (unfixed programmes stamp it at submit) opens it
      // alongside the board; the record keeps the board-only gate.
      if (!boardSnap.exists && !(attemptNo > 1 && attemptReleased(attempt, Date.now()))) {
        throw httpError(403, 'Results are not out yet. They drop the morning after the mock.');
      }
      const paperSnap = await adminDb.collection(MOCK_PAPERS).doc(mockId).get();
      const keySnap = await adminDb.collection(MOCK_KEYS).doc(mockId).get();
      // Batch 976: the result reviews the paper the student sat, not the
      // day's whole combination. selectedSubjects rides the attempt from
      // batch 911, so the review lists only those subjects' questions;
      // an older attempt without the list keeps the whole paper.
      const paperQuestions = ((paperSnap.data() as any)?.questions || []) as any[];
      const selNorm = new Set(
        (Array.isArray(attempt.selectedSubjects) ? (attempt.selectedSubjects as unknown[]) : [])
          .map((s) => normSubject(String(s ?? '')))
          .filter(Boolean),
      );
      const questions = selNorm.size > 0
        ? paperQuestions.filter((q) => selNorm.has(normSubject(String(q.subject || ''))))
        : paperQuestions;
      const keyById = new Map<string, any>(
        (((keySnap.data() as any)?.items || []) as any[]).map((k) => [String(k.id), k]),
      );
      const saved = attempt.savedAnswers || {};
      // Batch 319: the essay part rides the same review. Its grade rows come
      // from the attempt (empty until marking lands), and an essay never
      // shows choices: it shows the typed answer and the marks.
      const essayGradesById = new Map<string, any>(
        (Array.isArray(attempt.essayGrades) ? attempt.essayGrades : []).map((g: any) => [String(g.id), g]),
      );
      const essayTotalStored = Number(attempt.essayTotal || 0);
      const essayPending = essayTotalStored > 0 && !Boolean(attempt.essayMarked);
      const review = questions.map((q, i) => {
        const k = keyById.get(String(q.id));
        if (String(q.type || 'mcq') === 'essay') {
          const g = essayGradesById.get(String(q.id));
          return {
            n: i + 1,
            id: String(q.id),
            subject: String(q.subject || ''),
            topic: String(q.topic || ''),
            year: q.year ?? null,
            text: String(q.text || ''),
            options: [] as string[],
            imageLink: String(q.imageLink || ''),
            type: 'essay' as const,
            marks: Number(q.marks) > 0 ? Number(q.marks) : 20,
            yourAnswer: String(saved[q.id]?.text || ''),
            marksAwarded: g ? Number(g.marksAwarded) : null,
            feedback: g ? String(g.feedback || '') : '',
            missedPoints: g && Array.isArray(g.missedPoints) ? g.missedPoints.slice(0, 3) : [],
            yourChoice: null as string | null,
            correctChoice: '',
            // Full marks is the essay's "correct"; until marked it is neither.
            isCorrect: g ? Number(g.marksAwarded) >= (Number(q.marks) > 0 ? Number(q.marks) : 20) : null,
            explanation: '',
            flagged: Boolean(saved[q.id]?.flag),
          };
        }
        const your = saved[q.id] ? String(saved[q.id].choice || '') : null;
        const correct = k ? String(k.correct || '') : '';
        return {
          n: i + 1,
          id: String(q.id),
          subject: String(q.subject || ''),
          topic: String(q.topic || ''),
          year: q.year ?? null,
          text: String(q.text || ''),
          options: (q.options || []).map((o: any) => String(o)),
          imageLink: String(q.imageLink || ''),
          type: 'mcq' as const,
          marks: null as number | null,
          yourAnswer: '',
          marksAwarded: null as number | null,
          feedback: '',
          missedPoints: [] as string[],
          yourChoice: your,
          correctChoice: correct,
          isCorrect: your != null && your !== '' && your === correct,
          explanation: k ? String(k.explanation || '') : '',
          flagged: Boolean(saved[q.id]?.flag),
        };
      });
      // Batch 912: a cycle accumulates. For a multi-day mock the score block
      // is the student's running total across every day of the cycle they
      // have submitted (each day's subjects added to the previous days), and
      // it stops updating once the cycle is complete. The review below stays
      // the day being opened.
      const cycleGroupId = attempt.groupId ? String(attempt.groupId) : '';
      let acc: ReturnType<typeof accumulateStudentAttempts> | null = null;
      let cycleInfo: { dayIndex: number | null; dayCount: number | null; daysDone: number; complete: boolean } | null = null;
      if (cycleGroupId) {
        const sibSnap = await adminDb.collection(MOCK_ATTEMPTS)
          .where('groupId', '==', cycleGroupId)
          .where('uid', '==', ctx.caller.uid)
          .get();
        const mine = sibSnap.docs.map((d) => d.data() as any).filter((x) => String(x.status || '') === 'submitted');
        acc = accumulateStudentAttempts(mine);
        const dayCount = Number(attempt.cycleDayCount || 0) || 0;
        cycleInfo = {
          dayIndex: Number(attempt.cycleDay || 0) || null,
          dayCount: dayCount || null,
          daysDone: mine.length,
          complete: dayCount > 0 && mine.length >= dayCount,
        };
      }
      const counts: Record<string, number> = (boardSnap.data() as any).scoreCounts || {};
      const myScore = acc ? acc.correct : Number(attempt.scoreCorrect || 0);
      let higher = 0;
      for (const k of Object.keys(counts)) {
        const v = Number(k);
        if (v > myScore) higher += Number(counts[k] || 0);
      }
      // One small write, once per result: clears the Today reminder card.
      if (!attempt.resultSeenAt) void attemptSnap.ref.update({ resultSeenAt: new Date().toISOString() });
      res.json({
        ok: true,
        mockId,
        attemptNo,
        date: mockIdDateOf(mockId),
        title: studentMockTitle(attempt.mockTitle || 'Mock'),
        examType: String(attempt.examType || ''),
        score: acc ? {
          correct: acc.correct,
          questionCount: acc.questionCount,
          scaled: acc.scoreScaled,
          scale: acc.scoreScale || Number(attempt.scoreScale || 0),
        } : {
          correct: myScore,
          // Batch 319: a paper with essays is scored in marks (MCQs one mark
          // each, essays their own totals); the question count stays the
          // paper's question count for the exam screen.
          questionCount: review.length > 0 ? review.length : Number(attempt.weightMarks || attempt.questionCount || 0),
          scaled: attempt.scoreScaled == null ? null : Number(attempt.scoreScaled),
          scale: Number(attempt.scoreScale || 0),
        },
        rank: higher + 1,
        autoSubmitted: Boolean(attempt.autoSubmitted),
        timeSpentMs: Number(attempt.sortMs || 0),
        essay: essayTotalStored > 0 ? {
          total: essayTotalStored,
          score: Number(attempt.essayScore || 0),
          answered: Number(attempt.essayAnswered || 0),
          pending: essayPending,
        } : null,
        perSubject: acc ? acc.perSubject : (attempt.perSubject || []),
        perTopic: acc ? acc.perTopic : (attempt.perTopic || []),
        cycle: cycleInfo,
        review,
      });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student-mock] result failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load your result.' });
    }
  });

  // The tally collection name is exported for the release sweep's use; the
  // bump helper itself lives with the other mock code.
  void MOCK_TALLY;
}
