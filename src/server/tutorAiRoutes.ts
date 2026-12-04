// ============================================================================
// Tutor AI (T1/T2) — general study-assistant chat for centre members.
//
// Scope: centre portals only (students, tutors, centre admins). T1 is the
// general conversation layer: the model answers study questions and photos
// of work. It does NOT read student records, results or centre data yet —
// personalisation lands in a later piece, and until then the assistant says
// plainly that it cannot see those records.
//
// Engine: the SAME key and backend as the existing AI feature in server.ts —
// EXCELLENT_API_KEY calling Vertex AI (Gemini Enterprise) through
// @google/genai in enterprise mode. Never GEMINI_API_KEY. This module is
// separate new code; the existing AI routes and collections are untouched.
//
// Storage (T2): each chat a member has with the AI is its own document in
// `tutorAiConversations` (id `${centreId}__${uid}__${createdAtMs}`), written
// by the server only, so the client can list a chat history sidebar. Messages
// are capped so each document stays small; image attachments are stored as
// small thumbnails only, never the full upload. The legacy single-chat
// collection `tutorAiChats` is no longer written and stays untouched.
//
// Personal credits (Batch 88): every member spends from their OWN pool, sized
// by the facility plan's aiCreditsPerSeat (Free 50, Standard 200, Premium 500).
// A student's pool rides their seat: fresh when the seat reopens, gone with an
// expired seat. Tutors and admins get their own free monthly pool. A plain
// message costs 1 credit and a message with a photo attached costs 5 (both
// overridable via platformConfig), and every response carries the member's
// remaining balance so the chat header can show it live. The hourly
// per-user burst cap stays, also overridable via platformConfig.
// ============================================================================

import express from 'express';
import { FieldPath } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin';
import { collectProgrammeNames } from '../lib/tutorProgrammes';
import {
  requireMembership,
  getPlatformConfig,
  getPlatformPlan,
  httpError,
  listActiveMembershipsForUser,
  type Caller,
} from './tenantService';

const TUTOR_AI_MODEL = 'gemini-3.8-flash';
const MESSAGES_KEPT = 60; // newest messages kept per conversation
const CONTEXT_MESSAGES = 24; // newest messages sent to the model as context
const CONVERSATIONS_LISTED = 50; // newest conversations shown in the sidebar
// Personal credit pools (Batch 88): cost per message and the fallback pool
// sizes when a facility's plan document cannot be read. The real pool size
// comes from the facility plan's aiCreditsPerSeat.
const DEFAULT_COST_MESSAGE = 1; // credits per plain message
const DEFAULT_COST_IMAGE = 5; // credits per message with a photo attached
const FALLBACK_ALLOWANCE: Record<string, number> = { centre_free: 50, standard: 200, premium: 500 };
const DEFAULT_HOURLY_CAP = 30; // messages per user per hour
const MAX_TEXT_CHARS = 4000;
const MAX_IMAGE_BASE64_CHARS = 4_600_000; // ~3.4 MB binary
const MAX_THUMB_BASE64_CHARS = 260_000; // ~190 KB binary
const ID_RE = /^[a-zA-Z0-9_\-]+$/;
// Batch 102: the full-size copy of a photo sent in chat lives in its own
// documents (tutorAiImages), chunked when large; the message keeps the small
// thumbnail plus an imgId reference so the photo can be opened full view.
const AI_IMAGE_PART_MAX_CHARS = 700_000;
// Batch 102: a student's AI credit balance survives sign-out and sign-in.
// The pool is seeded once per seat opening and reset ONLY by the seat
// reopening flows themselves (switch-on, re-assignment, renewal), never by
// seat field churn or a fresh sign-in.
const AI_CREDITS_SEED_TOKEN = 'seeded';
// Batch 102: how low the balance may get before the chat shows the
// running-low banner. The TOS console can override (tutorAiLowCreditsThreshold).
const DEFAULT_LOW_CREDITS_AT = 10;
// Photos sent to the AI are stored as small thumbnails inside the
// conversation document (the full upload is never stored). Any thumbnail
// older than this is dropped the next time the conversation is written, so
// old chats do not pile up storage forever.
const IMAGE_RETENTION_DAYS = 30;
const pruneOldImages = (messages: any[], now = Date.now()) =>
  messages.map((m) =>
    m && m.img && now - (m.at || 0) > IMAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000
      ? { ...m, img: null }
      : m
  );

const rateLimitDocId = (key: string) => encodeURIComponent(key).slice(0, 1400);

const SYSTEM_PROMPT = [
  'You are Tutor AI, the study assistant inside a Nigerian education facility app.',
  'You help secondary-school students and their tutors with their studies: explain topics simply,',
  'answer academic questions step by step, help practise, and help with exam preparation for WAEC, NECO and JAMB.',
  'Rules:',
  '- Keep answers clear, warm and concise. Short paragraphs or numbered steps. Simple language.',
  '- Format answers with simple markdown so the app can render them cleanly: **bold** for key terms,',
  '  ## headings for sections of a longer answer, and bullet or numbered lists for steps. Never use',
  '  code blocks or LaTeX for maths: write mathematics in plain text, x^2, sqrt(x), 2x + 5 = 17, 3/4.',
  '  Avoid unicode superscripts.',
  '- Never invent facts about the facility, its staff or its students. If unsure, say so.',
  '- Never discuss, identify or gossip about other students or staff members.',
  '- Respond in the language the question is written in (English stays English, Yoruba stays Yoruba, and so on).',
  '- Refuse to help cheat in a live exam or produce work meant to deceive teachers; help with real learning instead.',
  '- If the user sends a photo, read the question or work in it and answer or correct it step by step.',
  '  If the photo is unreadable, ask for a clearer photo.',
].join('\n');

function tutorAiFailure(context: string, err: unknown): never {
  const message = (err as any)?.message || String(err);
  console.log(`[tutorAi] Firestore failure in ${context}: ${message}`);
  throw httpError(500, 'Tutor AI could not be reached just now. Please try again.');
}

function getCallerOr401(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

// Resolve the centre: an explicit centreId wins (tutors and admins may belong
// to more than one, so the client sends the active one); otherwise fall back
// to the caller's single active membership (students belong to one centre).
async function resolveCentreId(caller: Caller, centreId: string): Promise<string> {
  if (centreId) {
    await requireMembership(caller, centreId);
    return centreId;
  }
  const memberships = await listActiveMembershipsForUser(caller.uid);
  if (memberships.length) {
    const first = memberships[0] as any;
    const cid = first.centreId || '';
    if (cid) {
      await requireMembership(caller, cid);
      return cid;
    }
  }
  // Students activated through the seats panel carry doc-id-keyed membership
  // rows with no uid field, which the query above cannot see (chat routes hit
  // the same rows fine because they read the document directly). Their own
  // students record names the centre, so read it before giving up, then let
  // requireMembership validate it through that direct document read.
  try {
    const stu = await adminDb.collection('students').doc(caller.uid).get();
    if (stu.exists) {
      const cid = String((stu.data() as any)?.centreId || '').trim();
      if (cid) {
        await requireMembership(caller, cid);
        return cid;
      }
    }
  } catch (err: any) {
    if (err?.status) throw err;
    /* fall through to the access error below */
  }
  throw httpError(403, 'You do not have access to this feature.');
}

// A conversation id only counts when it belongs to this caller in this centre,
// so one member can never read or write another member's conversations.
function validateConversationId(raw: string, centreId: string, uid: string): string {
  const id = String(raw || '').trim();
  if (!id) return '';
  if (!ID_RE.test(id) || id.length > 200 || !id.startsWith(`${centreId}__${uid}__`)) {
    throw httpError(400, 'That conversation could not be opened.');
  }
  return id;
}

// ---------------------------------------------------------------------------
// Batch 88: personal AI credit pools. Every member spends from their own
// pool: a student from the pool riding their seat (fresh when the seat
// reopens, gone with an expired seat), tutors and admins from their own free
// monthly pool. The pool size is the facility plan's aiCreditsPerSeat.
// ---------------------------------------------------------------------------

async function lowCreditsAt(): Promise<number> {
  try {
    const config = await getPlatformConfig();
    const n = Number((config as any)?.tutorAiLowCreditsThreshold);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  } catch { /* the default covers a missing config */ }
  return DEFAULT_LOW_CREDITS_AT;
}

// Batch 102: store the full-size photo the member sent, chunked across
// documents when the base64 is too large for one document. Best effort: a
// failed store keeps the thumbnail only, and the viewer falls back to it.
async function storeTutorAiImage(
  centreId: string,
  uid: string,
  conversationId: string,
  at: number,
  mimeType: string,
  data: string
): Promise<string | null> {
  try {
    const imgId = `${conversationId}__${at}`;
    const parts = Math.max(1, Math.ceil(data.length / AI_IMAGE_PART_MAX_CHARS));
    await adminDb.collection('tutorAiImages').doc(imgId).set(
      { centreId, uid, conversationId, at, mimeType, parts, chars: data.length, createdAt: at },
      { merge: false }
    );
    const writes: Promise<unknown>[] = [];
    for (let i = 0; i < parts; i++) {
      writes.push(
        adminDb.collection('tutorAiImages').doc(`${imgId}__p${i}`).set(
          { centreId, uid, imgId, idx: i, data: data.slice(i * AI_IMAGE_PART_MAX_CHARS, (i + 1) * AI_IMAGE_PART_MAX_CHARS) },
          { merge: false }
        )
      );
    }
    await Promise.all(writes);
    return imgId;
  } catch (err: any) {
    console.log(`[tutorAi] image store failed: ${err?.message || err}`);
    return null;
  }
}

// Batch 102: remove a photo's full-size copy (parent plus parts), best effort,
// once its message has been pruned out of the conversation.
async function deleteTutorAiImage(imgId: string): Promise<void> {
  try {
    const parent = await adminDb.collection('tutorAiImages').doc(imgId).get();
    const parts = Math.max(1, Math.min(20, Number((parent.data() as any)?.parts || 1)));
    const batch = adminDb.batch();
    batch.delete(adminDb.collection('tutorAiImages').doc(imgId));
    for (let i = 0; i < parts; i++) batch.delete(adminDb.collection('tutorAiImages').doc(`${imgId}__p${i}`));
    await batch.commit();
  } catch { /* best effort cleanup */ }
}

async function planAllowanceFor(centreId: string): Promise<number> {
  let planId = 'centre_free';
  try {
    const billing = await adminDb.collection('centreBilling').doc(centreId).get();
    planId = String((billing.data() as any)?.planId || '').trim() || 'centre_free';
  } catch { /* the fallback allowance covers a missing billing doc */ }
  // The TOS console's AI credits settings win when they name this plan.
  try {
    const config = await getPlatformConfig();
    const table = (config as any)?.tutorAiAllowance;
    // Real plan ids first (centre_free, centre_standard, centre_plus); the
    // short names some earlier console saves wrote stay readable (batch 91).
    const alias: Record<string, string> = { centre_standard: "standard", centre_plus: "premium", centre_premium: "premium" };
    for (const key of [planId, alias[planId]].filter(Boolean) as string[]) {
      const n = Number(table?.[key]);
      if (Number.isFinite(n) && n > 0) return Math.floor(n);
    }
  } catch { /* the plan document covers a missing config */ }
  try {
    const plan = await getPlatformPlan(planId);
    const n = Number((plan as any)?.aiCreditsPerSeat);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  } catch { /* the fallback allowance covers a missing plan doc */ }
  return FALLBACK_ALLOWANCE[planId] ?? FALLBACK_ALLOWANCE.centre_free;
}

// Students spend from their seat; every other member from their own monthly
// pool. Batch 162: a student with no seat on file has no pool at all, so a
// missing seat can never hand back fresh credits.
async function memberRoleFor(centreId: string, caller: Caller): Promise<'student' | 'staff'> {
  try {
    const stu = await adminDb.collection('students').doc(caller.uid).get();
    if (stu.exists) return 'student';
  } catch { /* fall through */ }
  try {
    const mem = await adminDb.collection('memberships').doc(`${caller.uid}__${centreId}`).get();
    if (mem.exists && String((mem.data() as any)?.role || '') === 'student') return 'student';
  } catch { /* fall through */ }
  return 'staff';
}

// Shared seat-credit math for the read path and both spend transactions.
// Seats seeded before batch 102 carry the old freshness token but never
// aiCreditsSeedAllowance; Number(undefined) is NaN, which poisoned the
// balance and made the charge write reject the whole transaction - the
// "could not be reached" error students saw. A missing or unreadable
// value falls back to the plan allowance and the seat's stored balance,
// so a legacy seat keeps its real remaining credits and nothing refills.
function seatCreditNumbers(
  seat: any,
  allowance: number
): { seedAllowance: number; left: number; remaining: number } {
  const fresh = !seat || !String(seat.aiCreditsSeedToken || '');
  const rawSeed = Number(seat?.aiCreditsSeedAllowance);
  const rawLeft = Number(seat?.aiCreditsLeft);
  const seedAllowance = fresh ? allowance : Number.isFinite(rawSeed) && rawSeed >= 1 ? rawSeed : allowance;
  const left = fresh ? allowance : Number.isFinite(rawLeft) ? Math.max(0, rawLeft) : allowance;
  const used = Math.max(0, seedAllowance - left);
  const remaining = Math.max(0, Math.min(allowance - used, allowance));
  return { seedAllowance, left, remaining };
}

interface CreditState {
  kind: 'seat' | 'monthly' | 'none';
  allowance: number;
  remaining: number;
  lowAt: number;
  seatRef?: import('firebase-admin/firestore').DocumentReference;
}

// The member's own pool, read-only: how many credits they have left right now.
async function creditBalance(centreId: string, caller: Caller): Promise<CreditState> {
  const allowance = await planAllowanceFor(centreId);
  const lowAt = await lowCreditsAt();
  const role = await memberRoleFor(centreId, caller);
  const monthKey = new Date().toISOString().slice(0, 7);
  if (role === 'student') {
    try {
      const q = await adminDb
        .collection('centreSeats')
        .where('centreId', '==', centreId)
        .where('studentUid', '==', caller.uid)
        .limit(1)
        .get();
      if (!q.empty) {
        const seat = q.docs[0].data() as any;
        // Batch 102: fresh only when the seat has never carried AI credits
        // (or a payment reopened the seat). A fresh sign-in, a re-stamped
        // startedAt or field churn can never refill the pool.
        // Batch 110: the math is NaN-safe (see seatCreditNumbers).
        const m = seatCreditNumbers(seat, allowance);
        return {
          kind: 'seat',
          allowance,
          lowAt,
          remaining: m.remaining,
          seatRef: q.docs[0].ref,
        };
      }
      // Batch 162: a student's credits come from their seat alone. No seat
      // on file, no pool: the old monthly fallback handed a fresh pool to a
      // student whose seat had gone missing, which was a free renewal.
      return { kind: 'none', allowance, lowAt, remaining: 0 };
    } catch {
      return { kind: 'none', allowance, lowAt, remaining: 0 };
    }
  }
  try {
    const usage = await adminDb.collection('tutorAiUsage').doc(`${centreId}__${caller.uid}`).get();
    const u = (usage.exists ? usage.data() : null) as any;
    const used = u && u.monthKey === monthKey ? Number(u.monthCount || 0) : 0;
    return { kind: 'monthly', allowance, lowAt, remaining: Math.max(0, allowance - used) };
  } catch (err) {
    return tutorAiFailure('creditBalance', err);
  }
}

// Who the AI is talking to: their portal role (student, tutor or centre
// admin) and their name, read from the centre's own records, so the same
// assistant speaks differently in each portal. Students get a friendly
// subject teacher; tutors get a teaching colleague; admins get a centre
// management assistant.
// P2/P3 shared context, cached briefly so a busy portal does not re-read
// the centre on every message. Released mock results are the data every
// staff member may already see on the platform; students' private practice
// records stay private and are never fed to tutors or admins.
const CTX_CACHE_TTL_MS = 5 * 60 * 1000;
const ctxCache = new Map<string, { at: number; value: unknown }>();
function cacheGet(key: string): unknown | null {
  const hit = ctxCache.get(key);
  if (hit && Date.now() - hit.at < CTX_CACHE_TTL_MS) return hit.value;
  return null;
}
function cacheSet(key: string, value: unknown): void {
  if (ctxCache.size > 100) {
    const now = Date.now();
    for (const [k, v] of ctxCache) if (now - v.at > CTX_CACHE_TTL_MS) ctxCache.delete(k);
  }
  ctxCache.set(key, { at: Date.now(), value });
}

/** Centre-wide released mock performance: per-subject averages and each
 *  student's released mock average, from the most recent 40 released
 *  attempts. Attempts are ordered by document id (mock-YYYY-MM-DD__uid), so
 *  newest mocks come first without needing a composite index. */
interface MockAgg {
  perSubject: { subject: string; pct: number }[];
  overallPct: number | null;
  perStudent: Map<string, { pct: number; mocks: number; username: string }>;
  attempts: number;
}
async function mockAggregateFor(centreId: string): Promise<MockAgg | null> {
  const cached = cacheGet(`mock:${centreId}`);
  if (cached) return cached as MockAgg;
  try {
    const snap = await adminDb
      .collection('mockAttempts')
      .where('centreId', '==', centreId)
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(40)
      .get();
    const atts = (snap.docs || [])
      .map((d) => d.data() as any)
      .filter((a) => String(a?.status) === 'submitted' && a?.resultSeenAt && a?.score && Number(a.score.answered) > 0)
      .slice(0, 40);
    const subj = new Map<string, { correct: number; total: number }>();
    const perStudent = new Map<string, { pct: number; mocks: number; username: string }>();
    let totalCorrect = 0;
    let totalAnswered = 0;
    for (const a of atts) {
      const pct = Math.round((Number(a.score.correct) / Number(a.score.answered)) * 100);
      totalCorrect += Number(a.score.correct);
      totalAnswered += Number(a.score.answered);
      const per = Array.isArray(a.perSubject) ? a.perSubject : [];
      for (const v of per) {
        if (!v || !Number(v.total)) continue;
        const key = String(v.subject || 'General');
        const cur = subj.get(key) || { correct: 0, total: 0 };
        cur.correct += Number(v.correct);
        cur.total += Number(v.total);
        subj.set(key, cur);
      }
      const uid = String(a.uid || '');
      if (uid) {
        const cur = perStudent.get(uid) || { pct: 0, mocks: 0, username: String(a.username || '') };
        cur.pct = Math.round(((cur.pct * cur.mocks) + pct) / (cur.mocks + 1));
        cur.mocks += 1;
        if (!cur.username) cur.username = String(a.username || '');
        perStudent.set(uid, cur);
      }
    }
    const value: MockAgg = {
      perSubject: [...subj.entries()]
        .map(([subject, v]) => ({ subject, pct: Math.round((v.correct / v.total) * 100) }))
        .sort((a, b) => a.pct - b.pct)
        .slice(0, 10),
      overallPct: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : null,
      perStudent,
      attempts: atts.length,
    };
    cacheSet(`mock:${centreId}`, value);
    return value;
  } catch {
    return null;
  }
}

/** The centre's class roster: names and classes only, no scores here. */
interface RosterRow {
  name: string;
  cls: string;
  uid: string;
  subjects: string[];
  attendance: number; // percent, 0 when not recorded
  totalFee: number;
  paidAmount: number;
  outstanding: number;
  paymentStatus: string;
}

async function rosterFor(centreId: string): Promise<RosterRow[]> {
  const cached = cacheGet(`roster2:${centreId}`);
  if (cached) return cached as RosterRow[];
  try {
    const snap = await adminDb.collection('students').where('centreId', '==', centreId).limit(60).get();
    const rows: RosterRow[] = (snap.docs || [])
      .map((d) => {
        const v = d.data() as any;
        const totalFee = Number(v?.totalFee) || 0;
        const paidAmount = Number(v?.paidAmount) || 0;
        const outstanding =
          typeof v?.outstandingBalance === 'number' ? v.outstandingBalance : Math.max(totalFee - paidAmount, 0);
        return {
          name: String(v?.name || '').trim(),
          cls: String(v?.class || v?.classroom || v?.level || '').trim(),
          uid: String(v?.uid || d.id),
          subjects: Array.isArray(v?.subjects) ? v.subjects.map((x: any) => String(x)).filter(Boolean) : [],
          attendance: Math.round(Number(v?.attendancePercent) || 0),
          totalFee,
          paidAmount,
          outstanding,
          paymentStatus: String(v?.paymentStatus || ''),
        };
      })
      .filter((r) => r.name);
    cacheSet(`roster2:${centreId}`, rows);
    return rows;
  } catch {
    return [];
  }
}

/** P5: the centre's tutors, matched by subject so students can find theirs and
 *  tutors can find their own students. */
interface TutorRow {
  name: string;
  subjects: string[];
  classes: string[];
}

async function tutorsFor(centreId: string): Promise<TutorRow[]> {
  const cached = cacheGet(`tutors:${centreId}`);
  if (cached) return cached as TutorRow[];
  try {
    const snap = await adminDb.collection('tutors').where('centreId', '==', centreId).limit(100).get();
    const rows: TutorRow[] = (snap.docs || [])
      .map((d) => {
        const v = d.data() as any;
        return {
          name: String(v?.name || '').trim(),
          subjects: Array.isArray(v?.subjects) ? v.subjects.map((x: any) => String(x)).filter(Boolean) : [],
          classes: [
            ...(Array.isArray(v?.classrooms) ? v.classrooms.map((x: any) => String(x)).filter(Boolean) : []),
            ...(Array.isArray(v?.classesAssigned) ? v.classesAssigned.map((x: any) => String(x)).filter(Boolean) : []),
          ],
        };
      })
      .filter((r) => r.name);
    cacheSet(`tutors:${centreId}`, rows);
    return rows;
  } catch {
    return [];
  }
}

/** P5: finance aggregates for admins allowed to see money. Reads at most 60
 *  recent payments plus the cached roster; only Paid/Partial count as money
 *  received (Pending/Rejected are claims, not cash). */
interface FinanceAgg {
  collected: number;
  collectedCount: number;
  pendingCount: number;
  pendingSum: number;
  recent: string[];
  feeTotal: number;
  feePaid: number;
  feeOutstanding: number;
  debtors: string[];
  scannedStudents: number;
}

async function financeFor(centreId: string): Promise<FinanceAgg | null> {
  const cached = cacheGet(`finance:${centreId}`);
  if (cached) return cached as FinanceAgg;
  const out: FinanceAgg = {
    collected: 0,
    collectedCount: 0,
    pendingCount: 0,
    pendingSum: 0,
    recent: [],
    feeTotal: 0,
    feePaid: 0,
    feeOutstanding: 0,
    debtors: [],
    scannedStudents: 0,
  };
  try {
    const snap = await adminDb.collection('payments').where('centreId', '==', centreId).limit(60).get();
    const rows = (snap.docs || [])
      .map((d) => d.data() as any)
      .filter((v) => v && typeof v === 'object' && v.status)
      .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')));
    for (const v of rows) {
      const status = String(v.status || '');
      const amt = Number(v.amountPaid) || 0;
      if (status === 'Paid' || status === 'Partial') {
        out.collected += amt;
        out.collectedCount++;
      } else if (status === 'Pending') {
        out.pendingCount++;
        out.pendingSum += amt;
      }
    }
    out.recent = rows
      .slice(0, 10)
      .map(
        (v) =>
          `${String(v.date || '').slice(0, 10)}: ${String(v.studentName || 'a student')} paid ₦${(Number(v.amountPaid) || 0).toLocaleString()} (${String(v.method || '?')}, ${String(v.status)})`
      );
    const roster = await rosterFor(centreId);
    out.scannedStudents = roster.length;
    for (const r of roster) {
      out.feeTotal += r.totalFee;
      out.feePaid += r.paidAmount;
    }
    out.feeOutstanding = Math.max(out.feeTotal - out.feePaid, 0);
    out.debtors = roster
      .filter((r) => r.outstanding > 0)
      .sort((a, b) => b.outstanding - a.outstanding)
      .slice(0, 10)
      .map(
        (r) =>
          `${r.name}${r.cls ? ` (${r.cls})` : ''} owes ₦${r.outstanding.toLocaleString()} of ₦${r.totalFee.toLocaleString()}${r.paymentStatus ? ` (${r.paymentStatus})` : ''}`
      );
    cacheSet(`finance:${centreId}`, out);
    return out;
  } catch {
    return null;
  }
}

/** P2: the tutor's centre context. Tutors see what the platform already
 *  shows staff: the roster and released mock performance per subject and per
 *  student. Students' private practice records are never included. */
async function tutorContext(centreId: string, uid: string, name: string): Promise<string> {
  const lines: string[] = [];
  if (name) lines.push(`Your name: ${name}.`);
  try {
    let tut: any = null;
    const byId = await adminDb.collection('tutors').doc(uid).get().catch(() => null);
    if (byId?.exists) tut = byId.data();
    else {
      const q = await adminDb.collection('tutors').where('uid', '==', uid).limit(1).get();
      if (!q.empty) tut = q.docs[0].data();
    }
    if (tut) {
      const subjects = Array.isArray(tut.subjects)
        ? tut.subjects.map((v: any) => String(v)).filter(Boolean)
        : typeof tut.subjects === 'string' && tut.subjects.trim() ? tut.subjects.split(',').map((v: string) => v.trim()).filter(Boolean) : [];
      if (subjects.length) lines.push(`You teach: ${subjects.slice(0, 10).join(', ')}.`);
      const rooms = Array.isArray(tut.classrooms)
        ? tut.classrooms.map((v: any) => String(v)).filter(Boolean)
        : typeof tut.classrooms === 'string' && tut.classrooms.trim() ? [tut.classrooms.trim()] : [];
      if (rooms.length) lines.push(`Your classes: ${rooms.slice(0, 10).join(', ')}.`);
    }
  } catch { /* optional */ }
  const agg = await mockAggregateFor(centreId);
  if (agg && agg.attempts > 0) {
    if (agg.overallPct !== null) lines.push(`Facility mock performance: overall average ${agg.overallPct}% across ${agg.attempts} released mock results.`);
    if (agg.perSubject.length) {
      lines.push(`Weakest to strongest subjects: ${agg.perSubject.map((v) => `${v.subject} ${v.pct}%`).join(', ')}.`);
    }
  }
  // P5: which students does this tutor actually teach? Matched by the subjects
  // on their tutor record and the classes they are assigned; a tutor with
  // neither recorded keeps seeing the whole roster as before.
  let roster: RosterRow[] = [];
  try {
    roster = await rosterFor(centreId);
  } catch {
    roster = [];
  }
  if (roster.length) {
    let tutSubjects: string[] = [];
    let tutClasses: string[] = [];
    try {
      let tut: any = null;
      const byId = await adminDb.collection('tutors').doc(uid).get().catch(() => null);
      if (byId?.exists) tut = byId.data();
      else {
        const q = await adminDb.collection('tutors').where('uid', '==', uid).limit(1).get();
        if (!q.empty) tut = q.docs[0].data();
      }
      if (tut) {
        tutSubjects = Array.isArray(tut.subjects)
          ? tut.subjects.map((v: any) => String(v).trim().toLowerCase()).filter(Boolean)
          : [];
        const rawCls = [
          ...(Array.isArray(tut.classrooms) ? tut.classrooms : []),
          ...(Array.isArray(tut.classesAssigned) ? tut.classesAssigned : []),
        ];
        tutClasses = rawCls.map((v: any) => String(v).trim().toLowerCase()).filter(Boolean);
      }
    } catch {
      /* fall back to the whole roster */
    }
    const assigned =
      tutSubjects.length || tutClasses.length
        ? roster.filter(
            (r) =>
              (tutSubjects.length > 0 && r.subjects.some((x) => tutSubjects.includes(x.trim().toLowerCase()))) ||
              (!!r.cls && tutClasses.includes(r.cls.trim().toLowerCase()))
          )
        : roster;
    const shown = assigned
      .slice(0, 25)
      .map((r) => {
        const m = agg ? agg.perStudent.get(r.uid) : null;
        const att = r.attendance ? `, attendance ${r.attendance}%` : '';
        const subs = r.subjects.length ? `, subjects ${r.subjects.slice(0, 8).join(', ')}` : '';
        const mk = m ? `, released mock average ${m.pct}% across ${m.mocks} mock${m.mocks === 1 ? '' : 's'}` : '';
        return `${r.name}${r.cls ? ` (${r.cls})` : ''}${subs}${att}${mk}`;
      })
      .sort((a, b) => Number(a.match(/average (\d+)%/)?.[1] ?? 999) - Number(b.match(/average (\d+)%/)?.[1] ?? 999));
    if (shown.length) {
      lines.push(
        `Your students (matched by the subjects you cover and their classes, weakest released mock first): ${shown.join('; ')}.`
      );
      const rest = roster.length - assigned.length;
      if (rest > 0) lines.push(`${rest} more student(s) are outside your subjects and classes.`);
    } else {
      lines.push(`No students match your subjects or classes yet (the roster has about ${roster.length}).`);
    }
  }
  return lines.join('\n').slice(0, 4000);
}

/** P3+P5: the admin's centre overview: enrolment, staff, attendance and
 *  released mock performance for everyone; finance (billing, payments,
 *  balances) only for roles allowed to see money. Students' private practice
 *  records are never included. */
async function adminContext(centreId: string, opts: { finance: boolean }): Promise<string> {
  const lines: string[] = [];
  const roster = await rosterFor(centreId);
  if (roster.length) lines.push(`Students enrolled: about ${roster.length}${roster.length >= 60 ? '+' : ''}.`);
  const tutors = await tutorsFor(centreId);
  if (tutors.length) lines.push(`Tutors: about ${tutors.length}${tutors.length >= 100 ? '+' : ''}.`);
  const withAtt = roster.filter((r) => r.attendance > 0);
  if (withAtt.length) {
    const avg = Math.round(withAtt.reduce((sum, r) => sum + r.attendance, 0) / withAtt.length);
    lines.push(`Average attendance: about ${avg}%.`);
  }
  if (opts.finance) {
  try {
    const billing = await adminDb.collection('centreBilling').doc(centreId).get();
    if (billing.exists) {
      const b = billing.data() as any;
      const bits: string[] = [];
      if (b?.planId) bits.push(`plan ${String(b.planId)}`);
      if (Number(b?.seatCap)) bits.push(`seat cap ${Number(b.seatCap)}`);
      if (typeof b?.paidThrough === 'string' && b.paidThrough) {
        const paid = new Date(b.paidThrough);
        if (!Number.isNaN(paid.getTime())) {
          const overdue = paid.getTime() < Date.now();
          bits.push(`paid through ${paid.toISOString().slice(0, 10)}${overdue ? ' (past date)' : ''}`);
        }
      }
      if (bits.length) lines.push(`Billing: ${bits.join(', ')}.`);
    }
  } catch { /* optional */ }
  try {
    const fin = await financeFor(centreId);
    if (fin) {
      if (fin.scannedStudents) {
        lines.push(
          `Fees across the roster scanned: billed \u20a6${fin.feeTotal.toLocaleString()}, paid \u20a6${fin.feePaid.toLocaleString()}, outstanding \u20a6${fin.feeOutstanding.toLocaleString()}.`
        );
      }
      if (fin.collectedCount || fin.pendingCount) {
        lines.push(
          `Payments recorded (up to 60 most recent scanned): \u20a6${fin.collected.toLocaleString()} collected across ${fin.collectedCount} paid or partial payment(s)${fin.pendingCount ? `, ${fin.pendingCount} student claim(s) awaiting confirmation worth \u20a6${fin.pendingSum.toLocaleString()}` : ''}.`
        );
      }
      if (fin.recent.length) lines.push(`Recent payments: ${fin.recent.join('; ')}.`);
      if (fin.debtors.length) lines.push(`Highest outstanding balances: ${fin.debtors.join('; ')}.`);
    }
  } catch { /* optional */ }
  }
  const agg = await mockAggregateFor(centreId);
  if (agg && agg.attempts > 0) {
    if (agg.overallPct !== null) lines.push(`Mock performance: overall average ${agg.overallPct}% across ${agg.attempts} released mock results.`);
    if (agg.perSubject.length) lines.push(`Weakest to strongest subjects: ${agg.perSubject.map((v) => `${v.subject} ${v.pct}%`).join(', ')}.`);
  }
  return lines.join('\n').slice(0, 4000);
}

// P1 personalisation: a student's OWN data, read server-side only, so the
// assistant can give real advice ("your weakest topic is X") instead of
// generic tips. Students get only their own records; other students are
// never read, named or quoted. Mock scores appear only after release.
async function studentContextFor(
  centreId: string,
  uid: string,
  name: string
): Promise<string> {
  const lines: string[] = [];
  if (name) lines.push(`Name: ${name}`);
  try {
    let stu: any = null;
    const byId = await adminDb.collection("students").doc(uid).get();
    if (byId.exists) stu = byId.data();
    else {
      const q = await adminDb.collection("students").where("uid", "==", uid).limit(1).get();
      if (!q.empty) stu = q.docs[0].data();
    }
    if (stu) {
      const cls = String(stu.class || stu.classroom || stu.level || "").trim();
      if (cls) lines.push(`Class: ${cls}`);
      const subs = Array.isArray(stu.subjects)
        ? stu.subjects.map((v: any) => String(v)).filter(Boolean)
        : typeof stu.subjects === "string" && stu.subjects.trim()
          ? stu.subjects.split(",").map((v: string) => v.trim()).filter(Boolean)
          : [];
      if (subs.length) lines.push(`Subjects: ${subs.slice(0, 12).join(", ")}`);
      // Batch 164: the scope line must see every exam the student registered
      // for, whatever shape the record stores them in (programmeNames,
      // programmes[], programmeName, examToRegister). Reading only the
      // single programmeName hid the student's second exam, so the
      // assistant refused questions about an exam they actually registered.
      const progs = collectProgrammeNames(stu);
      if (progs.length) lines.push(`Registered exam programme(s): ${progs.slice(0, 6).join(", ")}`);
      if (subs.length || progs.length) {
        const scope = [...subs, ...progs].slice(0, 14).join(", ");
        lines.push(
          `SCOPE (must follow): this student is registered only for: ${scope}. Answer only study questions about those subjects and programmes. If they ask about any other subject or examination programme, politely say you can only help with the subjects and exam programmes they are registered for, then offer to help with one of their own subjects instead.`
        );
      }
      // P5: the student's own fee record and the centre's tutors.
      const totalFee = Number(stu.totalFee) || 0;
      if (totalFee > 0 || Number(stu.paidAmount) > 0) {
        const paid = Number(stu.paidAmount) || 0;
        const out = typeof stu.outstandingBalance === "number" ? stu.outstandingBalance : Math.max(totalFee - paid, 0);
        const status = String(stu.paymentStatus || "");
        lines.push(
          `Fees: total \u20a6${totalFee.toLocaleString()}, paid \u20a6${paid.toLocaleString()}, outstanding \u20a6${out.toLocaleString()}${status ? ` (${status})` : ""}.`
        );
      }
      try {
        const tutors = await tutorsFor(centreId);
        if (tutors.length) {
          const lcSubs = subs.map((v: string) => v.trim().toLowerCase());
          const mine = tutors.filter((t) => t.subjects.some((x) => lcSubs.includes(x.trim().toLowerCase())));
          const others = tutors.filter((t) => !mine.includes(t));
          const fmt = (t: { name: string; subjects: string[] }) =>
            `${t.name}${t.subjects.length ? ` (${t.subjects.slice(0, 6).join(", ")})` : ""}`;
          if (mine.length) lines.push(`Your tutors (they teach subjects you offer): ${mine.slice(0, 8).map(fmt).join("; ")}.`);
          if (others.length) lines.push(`Other tutors at your facility: ${others.slice(0, 8).map(fmt).join("; ")}.`);
        }
      } catch { /* optional */ }
    }
  } catch { /* the record is optional */ }

  try {
    const ps = await adminDb.collection("practiceStats").doc(`${uid}__${centreId}`).get();
    if (ps.exists) {
      const d = ps.data() as any;
      const subjects = d?.subjects && typeof d.subjects === "object" ? Object.values(d.subjects) : [];
      const rows = subjects
        .filter((v: any) => v && Number(v.answered) > 0)
        .sort((a: any, b: any) => (Number(b.answered) || 0) - (Number(a.answered) || 0))
        .slice(0, 8)
        .map((v: any) => {
          const pct = Math.round((Number(v.correct) / Number(v.answered)) * 100);
          const topics = v.topics && typeof v.topics === "object" ? Object.values(v.topics) : [];
          const weak = topics
            .filter((t: any) => t && Number(t.answered) >= 3 && Number(t.correct) / Number(t.answered) < 0.6)
            .sort((a: any, b: any) => Number(a.correct) / Number(a.answered) - Number(b.correct) / Number(b.answered))
            .slice(0, 3)
            .map((t: any) => String(t.name || "a topic"));
          return `${String(v.name || "Subject")}: ${Number(v.correct)}/${Number(v.answered)} correct (${pct}%)${weak.length ? `, weakest topics: ${weak.join(", ")}` : ""}`;
        });
      if (rows.length) lines.push(`Practice accuracy (last 60 days): ${rows.join("; ")}.`);
      const days = d?.days && typeof d.days === "object" ? Object.keys(d.days).filter(Boolean).sort() : [];
      if (days.length) lines.push(`Practised on ${days.length} of the last 60 days, most recently ${days.slice(-3).join(", ")}.`);
    }
  } catch { /* optional */ }

  try {
    const snap = await adminDb.collection("mockAttempts").where("uid", "==", uid).limit(10).get();
    const rows = (snap.docs || [])
      .map((d) => d.data() as any)
      .filter((a) => String(a?.centreId || "") === centreId)
      .filter((a) => String(a?.status) === "submitted" && a?.resultSeenAt && a?.score && Number(a.score.answered) > 0)
      .sort((a, b) => String(b.resultSeenAt).localeCompare(String(a.resultSeenAt)))
      .slice(0, 3)
      .map((a) => {
        const pct = Math.round((Number(a.score.correct) / Number(a.score.answered)) * 100);
        const per = Array.isArray(a.perSubject)
          ? a.perSubject.slice(0, 6).map((v: any) => `${String(v.subject || "?")} ${Number(v.correct)}/${Number(v.total)}`).join(", ")
          : "";
        return `${String(a.mockTitle || "Mock")}${a.examType ? ` (${String(a.examType).toUpperCase()})` : ""}: ${Number(a.score.correct)}/${Number(a.score.answered)} (${pct}%)${per ? `. Per subject: ${per}` : ""}`;
      });
    if (rows.length) lines.push(`Recent mock results (already released to them): ${rows.join("; ")}.`);
  } catch { /* optional */ }

  return lines.slice(0, 40).join("\n").slice(0, 4000);
}

async function personaFor(centreId: string, caller: Caller): Promise<string> {
  let role = '';
  let name = '';
  try {
    const mem = await adminDb.collection('memberships').doc(`${caller.uid}__${centreId}`).get();
    if (mem.exists) role = String((mem.data() as any)?.role || '');
  } catch { /* the fallback persona covers it */ }
  try {
    const stu = await adminDb.collection('students').doc(caller.uid).get();
    if (stu.exists) {
      name = String((stu.data() as any)?.name || '');
      role = 'student';
    }
  } catch { /* keep the membership role */ }
  if (!name && (role === 'tutor' || role === 'owner' || role === 'admin' || !role)) {
    try {
      const tut = await adminDb.collection('tutors').where('uid', '==', caller.uid).limit(1).get();
      if (!tut.empty) name = String((tut.docs[0].data() as any)?.name || '');
    } catch { /* unnamed is fine */ }
  }
  if (!name) {
    try {
      const adm = await adminDb.collection('admins').doc(caller.uid).get();
      if (adm.exists) {
        const v = (adm.data() as any) || {};
        name = String(v.name || v.displayName || v.fullName || '');
      }
    } catch { /* unnamed is fine */ }
  }
  let centreName = '';
  try {
    const centre = await adminDb.collection('centres').doc(centreId).get();
    if (centre.exists) centreName = String((centre.data() as any)?.name || '');
  } catch { /* unnamed is fine */ }
  const at = centreName ? ` at ${centreName}` : '';
  const who = name || 'The person you are talking to';
  if (role === 'tutor') {
    const lines = [
      `Who you are talking to: ${name ? `${name}, a tutor${at}.` : `a tutor${at}.`}`,
      'Treat them as a teaching professional, never like a student. Discuss lesson planning, explaining difficult topics, teaching strategies, class management, marking guidance and how to help their students perform better in WAEC, NECO and JAMB.',
      name ? `When they greet you (for example "hi"), greet ${name} back by name and offer tutor-relevant help.` : 'When they greet you, greet them back warmly and offer tutor-relevant help.',
    ];
    const ctx = await tutorContext(centreId, caller.uid, name);
    if (ctx) {
      lines.push(
        "You CAN see facility data below: your assigned students (matched by the subjects you cover and their classes) with their attendance and released mock results, plus facility-wide mock averages. Use it for grounded teaching advice. You cannot see students' private practice records or fees.",
        'Facility data (released mock results only):',
        ctx,
      );
    } else {
      lines.push(
        "You cannot see the facility’s records (results, attendance, fees) yet. If asked about a specific student’s performance, say plainly that you cannot see that yet and give guidance based on what they tell you.",
      );
    }
    return lines.join('\n');
  }
  if (role === 'owner' || role === 'admin') {
    const lines = [
      `Who you are talking to: ${name ? `${name}, the administrator of ${centreName || 'a education facility'}.` : `the administrator of ${centreName || 'a education facility'}.`}`,
      "Treat them as the facility’s manager. Help with running the facility: understanding student performance and attendance patterns, communicating with students and staff, planning academic programmes, exam preparation logistics and getting the most from the platform.",
      name ? `When they greet you (for example "hi"), greet ${name} back by name and offer admin-relevant help.` : 'When they greet you, greet them back warmly and offer admin-relevant help.',
    ];
    // P5: which admin privileges apply? The membership role says owner or
    // admin; the admins record carries the specific role (Super
    // Administrator, Finance Admin, Center Admin, Admin Secretary). Finance
    // stays with the owner and finance-level roles only.
    let adminsRole = '';
    try {
      const adm = await adminDb.collection('admins').doc(caller.uid).get().catch(() => null);
      if (adm?.exists) adminsRole = String((adm.data() as any)?.role || '');
      else if (caller.email) {
        const q = await adminDb.collection('admins').where('email', '==', caller.email).limit(1).get();
        if (!q.empty) adminsRole = String((q.docs[0].data() as any)?.role || '');
      }
    } catch {
      /* default to no finance */
    }
    const financeAllowed =
      role === 'owner' || ['Super Administrator', 'Super Admin', 'Finance Admin'].includes(adminsRole);
    const actx = await adminContext(centreId, { finance: financeAllowed });
    if (actx) {
      if (financeAllowed) {
        lines.push(
          "You CAN see the facility overview below: enrolment, staff, attendance, released mock performance and finance (billed, collected, outstanding, recent payments). When asked for a payment report, lay it out as a clean list, one student per line with paid and outstanding amounts, and bold the totals. Quote only the figures shown here, never invented ones. You cannot see students' private practice records.",
          'Facility overview:',
          actx,
        );
      } else {
        lines.push(
          "You CAN see the facility overview below: enrolment, staff, attendance and released mock performance. Use it for grounded management advice. You cannot see finance (payments, fees, billing): if asked, say plainly that is outside your access and point them to the facility owner.",
          'Facility overview:',
          actx,
        );
      }
    } else {
      lines.push(
        "You cannot see the facility’s records (results, attendance, fees) yet. If asked about specific student data, say plainly that you cannot see that yet and give guidance based on what they tell you.",
      );
    }
    return lines.join('\n');
  }
  const studentWho = name ? `${name}, a student${at}.` : `a student${at}.`;
  const lines = [
    `Who you are talking to: ${studentWho}`,
    'Talk like a friendly, encouraging subject teacher helping a secondary-school student: simple words, step-by-step explanations, exam tips for WAEC, NECO and JAMB.',
    name ? `When they greet you (for example "hi"), greet ${name} back by name and offer study help.` : 'When they greet you, greet them back warmly and offer study help.',
  ];
  const data = await studentContextFor(centreId, caller.uid, name);
  if (data) {
    lines.push(
      "You CAN see this student's own records below: their practice and mock results, the facility's tutors (noted when one teaches subjects this student offers) and their own fee balance. Use them for personal advice: quote their real scores, name their weak topics, and answer questions about their tutors and their own fees. Never mention or share another student's data or anyone else's fees.",
      'Data about this student (their own records only):',
      data,
    );
  } else {
    lines.push(
      "You cannot see the student’s results, attendance, fees or any school records yet. If asked about their personal performance or school data, say plainly that you cannot see that yet and offer what you can help with instead.",
    );
  }
  return lines.join('\n');
}

function titleFrom(text: string, hasImage: boolean): string {
  const base = text.trim();
  if (base) return base.length > 60 ? `${base.slice(0, 57)}…` : base;
  return hasImage ? 'Photo question' : 'New chat';
}

function parseImageDataUrl(value: unknown): { mimeType: string; data: string } | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw httpError(400, 'The attached image is not valid.');
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) throw httpError(400, 'Only photo attachments (JPG, PNG or WebP) are supported.');
  if (value.length > MAX_IMAGE_BASE64_CHARS) throw httpError(400, 'The photo is too large. Please attach a smaller one.');
  return { mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1], data: match[2] };
}

async function consumeBurstLimit(caller: Caller, config: any): Promise<void> {
  const limitPerHour = Number(config?.tutorAiHourlyCap) || DEFAULT_HOURLY_CAP;
  const id = rateLimitDocId(`tutor-ai-burst:${caller.uid}`);
  try {
    await adminDb.runTransaction(async (tx) => {
      const ref = adminDb.collection('rateLimits').doc(id);
      const doc = await tx.get(ref);
      const now = Date.now();
      const windowMs = 60 * 60 * 1000;
      let count = 1;
      let windowStart = now;
      if (doc.exists && now - (doc.data()!.windowStart || 0) <= windowMs) {
        count = (doc.data()!.count || 0) + 1;
        windowStart = doc.data()!.windowStart;
      }
      if (count > limitPerHour) {
        const waitMinutes = Math.ceil((windowStart + windowMs - now) / 60000);
        throw httpError(429, `You are sending messages too quickly. Please wait ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'} before trying again.`);
      }
      tx.set(ref, { count, windowStart, expiresAt: new Date(windowStart + windowMs + windowMs) }, { merge: true });
    });
  } catch (err: any) {
    if (err?.status === 429) throw err;
    tutorAiFailure('consumeBurstLimit', err);
  }
}

export function registerTutorAiRoutes(app: express.Express) {
  // Send a message (and optionally a photo) to the Tutor AI. The first message
  // of a new chat creates the conversation; later messages carry its id.
  // Batch 101: the stored chat photo is the base64 body only (the mime prefix
  // is stripped on the way in). Serving it raw broke the <img> in the chat, so
  // every message that leaves the server carries a proper data URL again.
  const titoImgSrc = (img: unknown): string | null => {
    if (typeof img !== 'string' || !img) return null;
    return img.startsWith('data:') ? img : `data:image/jpeg;base64,${img}`;
  };
  const titoMsgsForClient = (messages: unknown): any[] =>
    Array.isArray(messages)
      ? messages.map((m: any) => (m && m.img ? { ...m, img: titoImgSrc(m.img) } : m))
      : [];

  app.post('/api/tutor-ai/chat', async (req, res) => {
    try {
      const caller = getCallerOr401(req);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      const image = parseImageDataUrl(body.image);
      const thumb = parseImageDataUrl(body.imageThumb);
      if (thumb && !image) throw httpError(400, 'The photo attachment is incomplete. Please try again.');
      if (!rawText && !image) throw httpError(400, 'Type a question or attach a photo first.');
      if (rawText.length > MAX_TEXT_CHARS) throw httpError(400, `Messages are limited to ${MAX_TEXT_CHARS.toLocaleString()} characters.`);

      const centreId = await resolveCentreId(caller, String(body.centreId || '').slice(0, 128));

      const config = await getPlatformConfig();
      const msgCost = Math.max(1, Number((config as any)?.tutorAiCostMessage) || DEFAULT_COST_MESSAGE);
      const imgCost = Math.max(1, Number((config as any)?.tutorAiCostImage) || DEFAULT_COST_IMAGE);
      const cost = image ? imgCost : msgCost;
      await consumeBurstLimit(caller, config);

      const requestedId = validateConversationId(String(body.conversationId || ''), centreId, caller.uid);
      const now = Date.now();
      const conversationId = requestedId || `${centreId}__${caller.uid}__${now}`;
      const convRef = adminDb.collection('tutorAiConversations').doc(conversationId);

      // Batch 102: keep the photo viewable full size. The full upload is
      // stored in its own documents; the message carries the thumbnail and
      // the imgId reference.
      const imgId = thumb && image ? await storeTutorAiImage(centreId, caller.uid, conversationId, now, image.mimeType, image.data) : null;

      // One transaction: enforce the member's personal AI credit pool across
      // all conversations, create the conversation when it is new, and store
      // the user's message (thumbnail only, never the full upload). Firestore
      // requires every read inside a transaction to run before any write, so
      // the documents are read first and only then written.
      let history: Array<{ role: 'user' | 'ai'; text: string }> = [];
      let remaining = 0;
      let expiredImgIds: string[] = [];
      let creditsKind: 'seat' | 'monthly' | 'none' = 'none';
      let allowance = 0;
      let seatRef: import('firebase-admin/firestore').DocumentReference | null = null;
      const credits = await creditBalance(centreId, caller);
      allowance = credits.allowance;
      creditsKind = credits.kind;
      seatRef = credits.seatRef || null;
      if (creditsKind === 'none') {
        throw httpError(403, 'Your AI credits come with your seat, and no seat is on your account right now. Ask your facility admin to check your seat.');
      }
      await adminDb.runTransaction(async (tx) => {
        const usageRef = adminDb.collection('tutorAiUsage').doc(`${centreId}__${caller.uid}`);
        const usageSnap = await tx.get(usageRef);
        const convSnap = await tx.get(convRef);
        const u = (usageSnap.exists ? usageSnap.data() : null) as any;
        const monthKey = new Date().toISOString().slice(0, 7);
        if (creditsKind === 'seat' && seatRef) {
          // A student spends from their seat's pool, re-read inside the
          // transaction so two open tabs cannot both spend the same credit.
          const seatSnap = await tx.get(seatRef);
          const seat = (seatSnap.exists ? seatSnap.data() : null) as any;
          const m = seatCreditNumbers(seat, allowance);
          if (m.remaining < cost) {
            // Batch 162: a free seat's credits never renew; a paid seat's
            // come back when a payment reopens the seat.
            const spentSeatKind = String((seat as any)?.kind || 'paid');
            throw httpError(
              429,
              spentSeatKind === 'free'
                ? 'Your AI credits are used up. Credits on a free seat do not renew.'
                : 'Your AI credits are used up for this period. They come back fresh when your seat renews with a new payment.'
            );
          }
          remaining = m.remaining - cost;
        } else {
          const monthCount = u && u.monthKey === monthKey ? (u.monthCount || 0) + cost : cost;
          if (monthCount > allowance) {
            throw httpError(429, 'Your AI credits for this month are used up. They refresh at the start of next month.');
          }
          remaining = Math.max(0, allowance - monthCount);
        }
        const data = (convSnap.exists ? convSnap.data() : null) as any;
        const previous: any[] = Array.isArray(data?.messages) ? data.messages : [];
        history = previous.slice(-CONTEXT_MESSAGES).map((m: any) => ({ role: m.role === 'ai' ? 'ai' : 'user', text: String(m.text || '') }));
        const userMsg = { role: 'user', text: rawText, img: thumb ? thumb.data : null, imgId: imgId || null, at: now };
        const messages = pruneOldImages([...previous, userMsg].slice(-MESSAGES_KEPT), now);
        // Batch 102: photos pruned out of the kept window (or past 30 days)
        // lose their full-size copy too, best effort.
        const keptImgIds = new Set<string>(
          messages.filter((m: any) => m && m.img && m.imgId).map((m: any) => String(m.imgId))
        );
        expiredImgIds = Array.from(
          new Set<string>(
            [...previous, userMsg]
              .map((m: any) => (m && m.imgId ? String(m.imgId) : ''))
              .filter((v) => v && !keptImgIds.has(v))
          )
        );
        if (creditsKind !== 'seat') {
          tx.set(usageRef, { centreId, uid: caller.uid, monthKey, monthCount: u && u.monthKey === monthKey ? (u.monthCount || 0) + cost : cost, updatedAt: now }, { merge: false });
        }
        tx.set(convRef, {
          centreId,
          uid: caller.uid,
          email: caller.email || '',
          title: data?.title || titleFrom(rawText, !!image),
          createdAt: data?.createdAt || now,
          updatedAt: now,
          messages,
        }, { merge: false });
      });

      if (expiredImgIds.length) void Promise.allSettled(expiredImgIds.map((id) => deleteTutorAiImage(id)));

      // Ask the model. The image rides only on this request; history is text.
      const persona = await personaFor(centreId, caller);

      const ai = await getTutorAiClient();
      const contents: any[] = history
        .filter((m) => m.text)
        .map((m) => ({ role: m.role === 'ai' ? 'model' : 'user', parts: [{ text: m.text }] }));
      const finalParts: any[] = [];
      if (image) finalParts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
      finalParts.push({ text: rawText || 'Please look at this photo and help me with it.' });
      contents.push({ role: 'user', parts: finalParts });

      let reply = '';
      try {
        const response = await ai.models.generateContent({
          model: TUTOR_AI_MODEL,
          contents,
          config: { systemInstruction: `${SYSTEM_PROMPT}\n\n${persona}` },
        });
        reply = String(response.text || '').trim();
      } catch (err: any) {
        console.log(`[tutorAi] model call failed: ${err?.message || err}`);
        throw httpError(502, 'Tutor AI could not answer just now. Please try again in a moment.');
      }
      if (!reply) throw httpError(502, 'Tutor AI could not answer just now. Please try again in a moment.');

      // Store the assistant's reply, keeping the document bounded.
      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(convRef);
        const data = (snap.exists ? snap.data() : null) as any;
        const previous: any[] = Array.isArray(data?.messages) ? data.messages : [];
        const messages = pruneOldImages([...previous, { role: 'ai', text: reply, img: null, at: Date.now() }].slice(-MESSAGES_KEPT));
        // Batch 88: a student's spend is recorded only once the model answered,
        // so a question that fails never eats a credit.
        // Batch 113: Firestore requires every read inside a transaction to run
        // before the first write. The seat read used to sit after the
        // conversation write, so every seat-based student's reply store threw
        // "Firestore transactions require all reads to be executed before all
        // writes" and the student saw "could not be reached" while tutors and
        // admins (monthly pool, no seat read) kept working. Read the seat
        // first, then write both documents.
        let seat: any = null;
        if (creditsKind === 'seat' && seatRef) {
          const seatSnap = await tx.get(seatRef);
          seat = (seatSnap.exists ? seatSnap.data() : null) as any;
        }
        tx.set(convRef, { ...(data || { centreId, uid: caller.uid }), messages, updatedAt: Date.now() }, { merge: false });
        if (creditsKind === 'seat' && seatRef) {
          const m = seatCreditNumbers(seat, allowance);
          tx.set(seatRef, {
            aiCreditsLeft: Math.max(0, m.remaining - cost),
            aiCreditsSeedAllowance: m.seedAllowance,
            aiCreditsSeedToken: AI_CREDITS_SEED_TOKEN,
            aiCreditsUpdatedAt: Date.now(),
          }, { merge: true });
        }
      }).catch((err) => tutorAiFailure('storeReply', err));

      const after = await convRef.get();
      res.json({
        reply,
        conversationId,
        messages: titoMsgsForClient((after.data() as any)?.messages),
        remaining,
        cap: allowance,
        allowance,
        kind: creditsKind,
        lowAt: credits.lowAt,
        cost,
      });
    } catch (error: any) {
      res.status(error.status || 500).json({ error: error.message || 'Tutor AI could not answer just now. Please try again.' });
    }
  });

  // Batch 102: the full-size copy of a photo sent in chat. Only the sender
  // can read it back, and a photo whose message was pruned is gone with it.
  app.get('/api/tutor-ai/image', async (req, res) => {
    try {
      const caller = getCallerOr401(req);
      const id = String((req.query.id as string) || '').trim();
      if (!ID_RE.test(id)) throw httpError(400, 'That photo link is not valid.');
      const snap = await adminDb.collection('tutorAiImages').doc(id).get();
      if (!snap.exists) throw httpError(404, 'That photo is no longer available.');
      const doc = (snap.data() || {}) as any;
      if (String(doc.uid || '') !== caller.uid) throw httpError(403, 'That photo is not yours to open.');
      const parts = Math.max(1, Math.min(20, Number(doc.parts || 1)));
      let data = '';
      if (parts === 1) {
        const single = await adminDb.collection('tutorAiImages').doc(`${id}__p0`).get();
        data = String((single.data() as any)?.data || '') || String(doc.data || '');
      } else {
        const partSnaps = await Promise.all(
          Array.from({ length: parts }, (_, i) => adminDb.collection('tutorAiImages').doc(`${id}__p${i}`).get())
        );
        data = partSnaps.map((s) => String((s.data() as any)?.data || '')).join('');
      }
      if (!data) throw httpError(404, 'That photo is no longer available.');
      res.json({ mimeType: String(doc.mimeType || 'image/jpeg'), data });
    } catch (error: any) {
      res.status(error.status || 500).json({ error: error.message || 'That photo could not be opened.' });
    }
  });

  // List the member's chats with the Tutor AI, newest first, for the sidebar.
  app.get('/api/tutor-ai/conversations', async (req, res) => {
    try {
      const caller = getCallerOr401(req);
      const centreId = await resolveCentreId(caller, String((req.query.centreId as string) || '').slice(0, 128));
      const snap = await adminDb
        .collection('tutorAiConversations')
        .where('centreId', '==', centreId)
        .where('uid', '==', caller.uid)
        .orderBy('updatedAt', 'desc')
        .limit(CONVERSATIONS_LISTED)
        .get()
        .catch((err: any) => tutorAiFailure('listConversations', err));
      const conversations = snap.docs.map((d: any) => {
        const x = d.data() || {};
        return { id: d.id, title: String(x.title || 'New chat'), updatedAt: x.updatedAt || x.createdAt || 0 };
      });
      res.json({ conversations });
    } catch (error: any) {
      res.status(error.status || 500).json({ error: error.message || 'Could not load the chat list.' });
    }
  });

  // Load one conversation's messages; without an id, the newest one.
  app.get('/api/tutor-ai/history', async (req, res) => {
    try {
      const caller = getCallerOr401(req);
      const centreId = await resolveCentreId(caller, String((req.query.centreId as string) || '').slice(0, 128));
      const config = await getPlatformConfig();
      const msgCost = Math.max(1, Number((config as any)?.tutorAiCostMessage) || DEFAULT_COST_MESSAGE);
      const imgCost = Math.max(1, Number((config as any)?.tutorAiCostImage) || DEFAULT_COST_IMAGE);
      let conversationId = validateConversationId(String((req.query.conversationId as string) || ''), centreId, caller.uid);
      if (!conversationId) {
        const latest = await adminDb
          .collection('tutorAiConversations')
          .where('centreId', '==', centreId)
          .where('uid', '==', caller.uid)
          .orderBy('updatedAt', 'desc')
          .limit(1)
          .get()
          .catch((err: any) => tutorAiFailure('latestConversation', err));
        conversationId = latest.empty ? '' : latest.docs[0].id;
      }
      let messages: any[] = []; // served through titoMsgsForClient below
      if (conversationId) {
        const snap = await adminDb.collection('tutorAiConversations').doc(conversationId).get();
        const data = (snap.exists ? snap.data() : null) as any;
        messages = Array.isArray(data?.messages) ? data.messages : [];
      }
      const credits = await creditBalance(centreId, caller);
      res.json({
        conversationId: conversationId || null,
        messages: titoMsgsForClient(messages),
        remaining: credits.remaining,
        cap: credits.allowance,
        allowance: credits.allowance,
        kind: credits.kind,
        lowAt: credits.lowAt,
        messageCost: msgCost,
        imageCost: imgCost,
      });
    } catch (error: any) {
      res.status(error.status || 500).json({ error: error.message || 'Could not load the conversation.' });
    }
  });

  // Delete one conversation from the history (the monthly cap already counts
  // the messages sent, so it is not reset). Without an id, the newest goes.
  app.post('/api/tutor-ai/clear', async (req, res) => {
    try {
      const caller = getCallerOr401(req);
      const centreId = await resolveCentreId(caller, String(req.body?.centreId || '').slice(0, 128));
      let conversationId = validateConversationId(String(req.body?.conversationId || ''), centreId, caller.uid);
      if (!conversationId) {
        const latest = await adminDb
          .collection('tutorAiConversations')
          .where('centreId', '==', centreId)
          .where('uid', '==', caller.uid)
          .orderBy('updatedAt', 'desc')
          .limit(1)
          .get()
          .catch((err: any) => tutorAiFailure('latestConversation', err));
        conversationId = latest.empty ? '' : latest.docs[0].id;
      }
      if (conversationId) {
        await adminDb.collection('tutorAiConversations').doc(conversationId).delete()
          .catch((err: any) => tutorAiFailure('deleteConversation', err));
      }
      res.json({ ok: true });
    } catch (error: any) {
      res.status(error.status || 500).json({ error: error.message || 'Could not delete the conversation.' });
    }
  });
}

async function getTutorAiClient() {
  const { GoogleGenAI } = await import('@google/genai');
  const apiKey = process.env.EXCELLENT_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('The Tutor AI is not configured yet. Please contact the platform team.'), { status: 400 });
  }
  console.log('Tutor AI backend: Vertex (enterprise) via EXCELLENT_API_KEY');
  const ai = new GoogleGenAI({
    enterprise: true,
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  if (!ai.vertexai) {
    throw httpError(400, 'The Tutor AI is not configured correctly. Please contact the platform team.');
  }
  return ai;
}
