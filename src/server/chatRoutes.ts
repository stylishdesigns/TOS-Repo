import express from 'express';
import { ServerValue } from 'firebase-admin/database';
import { DocumentData, FieldPath, FieldValue, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb, adminRtdb } from './firebaseAdmin';
import { tickFor } from './chatTicks';
import { preSeedUnread } from './chatUnreadSeed';
import {
  Caller,
  getCentreEntitlements,
  getPlatformConfig,
  httpError,
  requireMembership,
} from './tenantService';
import { CentreChatSettings, ChatAccessRule, TosChatSettings, TosStatusSettings } from '../types';

// ============================================================================
// CH1 student chat, Step 2: the server engine.
//
// Groups, reports and mutes live in Firestore and are written ONLY here
// (the rules lock those collections to server access). Message streams live
// in the Realtime Database under chat/groups/{groupId}/... and are also read
// and written ONLY here, because the RTDB rules deny every direct client
// access. Every read and post re-verifies: identity, centre membership, the
// centre's chat entitlement, the rolling 7-day practice gate and the rate
// limit. Nothing is decided in a screen.
// ============================================================================

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_NAME_CHARS = 80;
const MAX_SUBJECT_CHARS = 80;
const MAX_REASON_CHARS = 500;
const MAX_EXCERPT_CHARS = 300;
const MAX_PAGE = 50;
const DEFAULT_PAGE = 20;
const MAX_PHOTO_URL_CHARS = 500;
const RETENTION_BATCH = 100;
const SEVEN_DAYS = 7;

// Starting values, used until the T2 and C3 screens save real ones. They are
// settings, not constants: every one is editable on its own screen and stored
// in the platform config document or the centre document.
const START_TOS_CHAT: TosChatSettings = {
  defaultGroupSubjects: [],
  mockPracticeChannelName: 'Mock and Practice',
  mockPracticeThresholdPercent: 0,
  mockPracticeMinSubjects: 0,
  photoMaxKb: 500,
  retentionDays: 30,
  messageMaxChars: 2000,
  postRateLimitPerDay: 30,
  globalPullOffMinutes: 0,
  autoPosts: { mockOpen: true, resultsOut: true, practicePublished: true },
  status: {
    enabled: true,
    allowText: true,
    allowPhoto: true,
    allowVideo: true,
    allowMusic: true,
    allowReplies: true,
    adminsCanRemove: true,
    lastsHours: 24,
    maxVideoSeconds: 60,
    maxVideoMb: 50,
    maxAudioMb: 10,
    statusesPerDay: 5,
    maxTextChars: 280,
  },
  updatedAt: null,
};

const START_CENTRE_CHAT: CentreChatSettings = {
  defaultThresholdPercent: 0,
  minAnswers: 10,
  // Facility groups gate on the facility's own assessments, not practice.
  assessmentThresholdPercent: 40,
  assessmentMinSubjects: 1,
  videosAllowed: false,
  tutorsCanRemove: true,
  paused: false,
  muteDayOptions: [1, 3, 7, 30],
  // The cap for generic chat attachments (video, PDF, anything a photo is
  // not). Stored, not hard-coded, like every other chat cap.
  filesMaxMb: 25,
  updatedAt: null,
};

const CHANNEL_AUDIENCES = ['students', 'tutors', 'centre_admins'] as const;
type ChannelAudience = (typeof CHANNEL_AUDIENCES)[number];

function channelAudienceOf(raw: unknown): ChannelAudience {
  const v = cleanStr(raw, 20);
  return (CHANNEL_AUDIENCES as readonly string[]).includes(v) ? (v as ChannelAudience) : 'students';
}

// Batch 989: facility groups (custom and announcements) carry an audience the
// admin picks at creation: students, tutors, or the whole facility. Groups
// created before the audience picker read as 'all'. This replaces the old
// optional subject tag, which was never optional in effect: it silently
// decided who saw the group.
const FACILITY_AUDIENCES = ['students', 'tutors', 'all'] as const;
type FacilityAudience = (typeof FACILITY_AUDIENCES)[number];

function groupAudienceOf(raw: unknown): FacilityAudience {
  const v = cleanStr(raw, 20);
  return (FACILITY_AUDIENCES as readonly string[]).includes(v) ? (v as FacilityAudience) : 'all';
}

interface GroupDoc {
  id: string;
  centreId: string | null;
  commentsEnabled?: boolean;
  // Batch 151: a channel can open posting to its members (posts in the
  // stream with comments underneath, Telegram-style) and set a pull-off:
  // the minimum gap a member must leave between their own posts, judged
  // on the server from the channel's message store, never the screen.
  allowStudentPosts?: boolean;
  pullOffMinutes?: number;
  name: string;
  kind: 'subject' | 'announcements' | 'custom' | 'tos_channel' | 'personal';
  audience?: ChannelAudience | FacilityAudience;
  subject: string | null;
  // Batch 146: a TOS subject channel (kind 'tos_channel' with a subject set)
  // carries the exams whose registry lists the subject, so the TOS admin can
  // browse them per exam and students only meet their own subjects' channels.
  examTypes?: string[];
  // Batch 148: the channel's profile picture. Subject channels get their
  // icon automatically; custom channels upload theirs in the console.
  photoUrl?: string | null;
  access: ChatAccessRule;
  createdBy: string;
  createdByRole: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
  members?: string[];
}

interface ChatStats {
  answered: number;
  correct: number;
  percent: number;
  /** Distinct subjects behind the numbers: subjects practiced in the window,
   *  or subjects the facility's own assessments covered. */
  subjects: number;
}

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

function cleanStr(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function mergeTosChat(raw: any): TosChatSettings {
  const s: TosChatSettings = {
    ...START_TOS_CHAT,
    autoPosts: { ...START_TOS_CHAT.autoPosts },
    status: { ...START_TOS_CHAT.status },
  };
  if (!raw || typeof raw !== 'object') return s;
  if (Array.isArray(raw.defaultGroupSubjects)) {
    s.defaultGroupSubjects = raw.defaultGroupSubjects
      .map((x: unknown) => cleanStr(x, MAX_SUBJECT_CHARS))
      .filter(Boolean)
      .slice(0, 25);
  }
  if (typeof raw.mockPracticeChannelName === 'string' && raw.mockPracticeChannelName.trim()) {
    s.mockPracticeChannelName = cleanStr(raw.mockPracticeChannelName, MAX_NAME_CHARS);
  }
  s.mockPracticeThresholdPercent = clampInt(raw.mockPracticeThresholdPercent, 0, 100, s.mockPracticeThresholdPercent);
  s.mockPracticeMinSubjects = clampInt(raw.mockPracticeMinSubjects, 0, 10, s.mockPracticeMinSubjects);
  s.photoMaxKb = clampInt(raw.photoMaxKb, 10, 10240, s.photoMaxKb);
  s.retentionDays = clampInt(raw.retentionDays, 1, 365, s.retentionDays);
  s.messageMaxChars = clampInt(raw.messageMaxChars, 100, 8000, s.messageMaxChars);
  s.postRateLimitPerDay = clampInt(raw.postRateLimitPerDay, 1, 1000, s.postRateLimitPerDay);
  s.globalPullOffMinutes = clampInt(raw.globalPullOffMinutes, 0, 1440, s.globalPullOffMinutes ?? 0);
  if (raw.autoPosts && typeof raw.autoPosts === 'object') {
    s.autoPosts = {
      mockOpen: raw.autoPosts.mockOpen !== false,
      resultsOut: raw.autoPosts.resultsOut !== false,
      practicePublished: raw.autoPosts.practicePublished !== false,
    };
  }
  if (raw.status && typeof raw.status === 'object') {
    const w = raw.status;
    s.status = {
      enabled: w.enabled !== false,
      allowText: w.allowText !== false,
      allowPhoto: w.allowPhoto !== false,
      allowVideo: w.allowVideo !== false,
      allowMusic: w.allowMusic !== false,
      allowReplies: w.allowReplies !== false,
      adminsCanRemove: w.adminsCanRemove !== false,
      lastsHours: clampInt(w.lastsHours, 1, 720, s.status.lastsHours),
      // The 30s cap predates the 60s default and no screen ever let an
      // admin change it, so a stored 30 is the old default, not a choice:
      // it lifts to the new default of 60.
      maxVideoSeconds: clampInt(Number(w.maxVideoSeconds) === 30 ? 60 : w.maxVideoSeconds, 5, 600, s.status.maxVideoSeconds),
      maxVideoMb: clampInt(w.maxVideoMb, 1, 500, s.status.maxVideoMb),
      maxAudioMb: clampInt(w.maxAudioMb, 1, 50, s.status.maxAudioMb),
      statusesPerDay: clampInt(w.statusesPerDay, 1, 20, s.status.statusesPerDay),
      maxTextChars: clampInt(w.maxTextChars, 20, 1000, s.status.maxTextChars),
    };
  }
  if (typeof raw.updatedAt === 'string') s.updatedAt = raw.updatedAt;
  return s;
}

function mergeCentreChat(raw: any): CentreChatSettings {
  const s: CentreChatSettings = { ...START_CENTRE_CHAT, muteDayOptions: [...START_CENTRE_CHAT.muteDayOptions] };
  if (!raw || typeof raw !== 'object') return s;
  s.defaultThresholdPercent = clampInt(raw.defaultThresholdPercent, 0, 100, s.defaultThresholdPercent);
  s.minAnswers = clampInt(raw.minAnswers, 1, 1000, s.minAnswers);
  s.assessmentThresholdPercent = clampInt(raw.assessmentThresholdPercent, 0, 100, s.assessmentThresholdPercent);
  s.assessmentMinSubjects = clampInt(raw.assessmentMinSubjects, 0, 10, s.assessmentMinSubjects);
  s.videosAllowed = raw.videosAllowed === true;
  s.tutorsCanRemove = raw.tutorsCanRemove !== false;
  s.paused = raw.paused === true;
  s.filesMaxMb = clampInt(raw.filesMaxMb, 1, 200, s.filesMaxMb);
  if (Array.isArray(raw.muteDayOptions)) {
    const rawList: number[] = raw.muteDayOptions.map((x: unknown) => clampInt(x, 1, 365, 0));
    const opts: number[] = Array.from(new Set<number>(rawList.filter((n: number) => n > 0))).sort((a: number, b: number) => a - b);
    if (opts.length > 0) s.muteDayOptions = opts.slice(0, 5);
    // Batch 160: every facility mutes with 30 days on the table by default,
    // including ones that saved their options before 30 existed. The admin
    // can still change the list in chat settings.
    if (!s.muteDayOptions.includes(30)) {
      const kept = s.muteDayOptions.slice(0, 4);
      s.muteDayOptions = [...kept, 30].sort((x, y) => x - y);
    }
  }
  if (typeof raw.updatedAt === 'string') s.updatedAt = raw.updatedAt;
  return s;
}

export async function getTosChat(): Promise<TosChatSettings> {
  try {
    const cfg = await getPlatformConfig();
    return mergeTosChat((cfg as any)?.chat);
  } catch {
    return mergeTosChat(null);
  }
}

async function getCentreChat(centreId: string): Promise<CentreChatSettings> {
  try {
    const doc = await adminDb.collection('centres').doc(centreId).get();
    const raw = doc.exists ? (doc.data() as any)?.chat : null;
    // One-time migration (Dec 2026): photos stopped being a setting (every
    // facility can share photos now), the stored slot became the video toggle
    // (off by default), and subject groups turned on for every facility. A
    // stored photosAllowed field marks a pre-migration document; the first
    // read migrates it, so no facility is left behind.
    if (raw && typeof raw === 'object' && 'photosAllowed' in raw) {
      await adminDb.collection('centres').doc(centreId).set(
        { chat: { videosAllowed: false, photosAllowed: FieldValue.delete() } },
        { merge: true },
      );
      raw.videosAllowed = false;
      delete raw.photosAllowed;
    }
    return mergeCentreChat(raw);
  } catch (err: any) {
    if (err?.status) throw err;
    console.error('[chat] facility settings read failed:', err?.message || err);
    throw httpError(500, 'A server error occurred. Please try again.');
  }
}

async function loadGroup(groupId: string): Promise<GroupDoc> {
  const snap = await adminDb.collection('chatGroups').doc(groupId).get();
  if (!snap.exists) throw httpError(404, 'Group not found.');
  const d = snap.data() as any;
  if (d.active === false) throw httpError(404, 'Group not found.');
  return {
    id: snap.id,
    centreId: d.centreId ?? null,
    name: cleanStr(d.name, MAX_NAME_CHARS),
    kind: d.kind,
    subject: d.subject ? cleanStr(d.subject, MAX_SUBJECT_CHARS) : null,
    photoUrl: typeof d.photoUrl === 'string' && d.photoUrl ? d.photoUrl.slice(0, 2000) : null,
    access: d.access && typeof d.access === 'object' ? d.access : { mode: 'centre_default' },
    commentsEnabled: d.commentsEnabled === true,
    allowStudentPosts: d.allowStudentPosts === true,
    pullOffMinutes: channelPullOff(d.pullOffMinutes),
    audience: channelAudienceOf(d.audience),
    createdBy: cleanStr(d.createdBy, 64),
    createdByRole: cleanStr(d.createdByRole, 20),
    createdAt: cleanStr(d.createdAt, 40),
    updatedAt: cleanStr(d.updatedAt, 40),
    active: true,
    members: Array.isArray(d.members) ? d.members.map((x: any) => cleanStr(String(x), 64)).filter(Boolean) : [],
  };
}

interface ChatGate {
  useGate: boolean;
  thresholdPercent: number;
  minSubjects: number;
  /** 'practice' gates on TOS practice stats; 'assessment' on the facility's
   *  own assessment results; 'none' never locks. */
  source: 'practice' | 'assessment' | 'none';
}

function gateFor(group: GroupDoc, centreChat: CentreChatSettings, tosChat: TosChatSettings): ChatGate {
  if (group.kind === 'personal') return { useGate: false, thresholdPercent: 0, minSubjects: 0, source: 'none' };
  if (group.kind === 'tos_channel') {
    // Batch 153: TOS channels gate on practice, now with a minimum number of
    // distinct subjects alongside the average. New students are locked too.
    const t = clampInt(tosChat.mockPracticeThresholdPercent, 0, 100, 0);
    const m = clampInt(tosChat.mockPracticeMinSubjects, 0, 10, 0);
    return { useGate: t > 0 || m > 0, thresholdPercent: t, minSubjects: m, source: 'practice' };
  }
  // Facility groups gate on the facility's own assessments (the results the
  // tutor CBT writes), never on TOS practice.
  const mode = group.access?.mode || 'centre_default';
  if (mode === 'none') return { useGate: false, thresholdPercent: 0, minSubjects: 0, source: 'none' };
  const m = clampInt(centreChat.assessmentMinSubjects, 0, 10, 1);
  if (mode === 'custom') {
    const t = clampInt(group.access?.thresholdPercent, 0, 100, 0);
    return { useGate: t > 0 || m > 0, thresholdPercent: t, minSubjects: m, source: 'assessment' };
  }
  const t = clampInt(centreChat.assessmentThresholdPercent, 0, 100, 40);
  return { useGate: t > 0 || m > 0, thresholdPercent: t, minSubjects: m, source: 'assessment' };
}

/** Rolling 7-day answered/correct from the practice stats document's `daily`
 *  map, which the summary write maintains in the same transaction. The
 *  `dailySubjects` map (same transaction, batch 153) counts the distinct
 *  subjects practiced inside the same window. */
async function sevenDayStats(uid: string, centreId: string): Promise<ChatStats> {
  try {
    const doc = await adminDb.collection('practiceStats').doc(`${uid}__${centreId}`).get();
    const daily = (doc.data() as any)?.daily;
    const dailySubjects = (doc.data() as any)?.dailySubjects;
    const keys = new Set<string>();
    const now = new Date();
    for (let i = 0; i < SEVEN_DAYS; i++) {
      const d = new Date(now.getTime() - i * DAY_MS);
      keys.add(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`);
    }
    let answered = 0;
    let correct = 0;
    const practicedSubjects = new Set<string>();
    if (daily && typeof daily === 'object') {
      keys.forEach((k) => {
        const e = (daily as any)[k];
        if (e && typeof e === 'object') {
          answered += Number(e.answered) || 0;
          correct += Number(e.correct) || 0;
        }
      });
    }
    if (dailySubjects && typeof dailySubjects === 'object') {
      keys.forEach((k) => {
        const row = (dailySubjects as any)[k];
        if (row && typeof row === 'object') {
          Object.keys(row).forEach((sk) => {
            const e = row[sk];
            if (e && (Number(e.answered) || 0) > 0) practicedSubjects.add(sk);
          });
        }
      });
    }
    return { answered, correct, percent: answered > 0 ? Math.round((correct * 100) / answered) : 0, subjects: practicedSubjects.size };
  } catch (err: any) {
    if (err?.status) throw err;
    console.error('[chat] practice stats read failed:', err?.message || err);
    throw httpError(500, 'A server error occurred. Please try again.');
  }
}

/** The facility's own assessments decide who may post in a facility group:
 *  the distinct subjects a student has been assessed in (the results the
 *  tutor CBT writes) and their average percentage across those results.
 *  Practice stats never feed this. Results are keyed by the student's auth
 *  uid, so a single-field query finds them all; a result carrying another
 *  centre's id is skipped, and the read is capped at 200 results. */
async function assessmentStats(uid: string, centreId: string): Promise<ChatStats> {
  try {
    const snap = await adminDb.collection('results').where('studentId', '==', uid).limit(200).get();
    const percents: number[] = [];
    const subjects = new Set<string>();
    snap.forEach((d) => {
      const v = d.data() as any;
      if (v?.centreId && typeof v.centreId === 'string' && v.centreId && v.centreId !== centreId) return;
      const p = Number(v?.averagePercent);
      if (Number.isFinite(p) && p >= 0 && p <= 100) percents.push(p);
      if (Array.isArray(v?.subjects)) {
        (v.subjects as unknown[]).forEach((s) => {
          const n = String(s ?? '').trim().toLowerCase();
          if (n) subjects.add(n);
        });
      }
    });
    const percent = percents.length > 0 ? Math.round(percents.reduce((a: number, b: number) => a + b, 0) / percents.length) : 0;
    return { answered: percents.length, correct: 0, percent, subjects: subjects.size };
  } catch (err: any) {
    if (err?.status) throw err;
    console.error('[chat] assessment stats read failed:', err?.message || err);
    throw httpError(500, 'A server error occurred. Please try again.');
  }
}

interface LockState {
  locked: boolean;
  useGate: boolean;
  thresholdPercent: number;
  minSubjects: number;
  myPercent: number;
  mySubjects: number;
}

function lockState(gate: ChatGate, stats: ChatStats): LockState {
  const base: LockState = {
    locked: false,
    useGate: gate.useGate,
    thresholdPercent: gate.thresholdPercent,
    minSubjects: gate.minSubjects,
    myPercent: stats.percent,
    mySubjects: stats.subjects,
  };
  if (!gate.useGate) return base;
  // Batch 153: a student stays locked until they have practiced (or been
  // assessed in) at least the required number of subjects AND their average
  // reaches the threshold. New students with no record are locked too; the
  // old minimum-answers floor that treated them as open is gone.
  const subjectShort = gate.minSubjects > 0 && stats.subjects < gate.minSubjects;
  const percentShort = gate.thresholdPercent > 0 && stats.percent < gate.thresholdPercent;
  return { ...base, locked: subjectShort || percentShort };
}

/** The student's own record answers everything membership needs: subject
 *  groups match on the subjects array, everything else is centre-wide, and
 *  the TOS channel is platform-wide for entitled students. */
function studentInGroup(studentSubjects: unknown, group: GroupDoc): boolean {
  if (group.kind === 'tos_channel') {
    // Batch 146: a TOS subject channel shows only to students enrolled in
    // that subject (case-insensitive); plain TOS channels stay visible to
    // every student. A facility with no exam programmes therefore shows its
    // students no subject channels at all.
    if (group.subject) {
      const wanted = group.subject.trim().toUpperCase();
      return Array.isArray(studentSubjects) && (studentSubjects as unknown[]).some((s) => String(s ?? '').trim().toUpperCase() === wanted);
    }
    return true;
  }
  // Batch 989: a facility group carries an audience the admin chooses at
  // creation (students, tutors, or the whole facility). Students see the
  // groups meant for students and everyone, never the tutors-only ones.
  // Batch 987 had opened every facility group to every student because the
  // old optional subject tag was a hidden visibility filter that hid a group
  // from everyone whenever an admin typed anything that was not a subject
  // ("Say Hi To Everyone"). That tag is now the audience picker: a real
  // choice, never a filter. TOS subject channels keep their own gate above.
  return groupAudienceOf(group.audience) !== 'tutors';
}

// ============================================================================
// Personal chats (one-to-one) and friend requests.
//
// The rules the platform enforces here: inside one centre, every member can
// message every other member with no request of any kind. A one-to-one chat
// across two centres exists only between two students who have accepted each
// other as friends, so friend requests are only ever needed across centres.
// Staff (admins and tutors) never chat across centres, and students only
// discover students from other centres through the leaderboard and the TOS
// channels, so a friend request starts from a leaderboard username.
// ============================================================================

const MAX_FRIENDS_PAGE = 100;

/** Deterministic ids for a pair of people, so both sides and every repeated
 *  attempt land on the same chat document and the same friend-request record. */
function pairId(prefix: string, a: string, b: string): string {
  const pair = [cleanStr(a, 64), cleanStr(b, 64)].sort();
  return `${prefix}-${pair[0]}__${pair[1]}`;
}

/** The two members of a personal chat, read fresh from its document. */
async function personalMembersOf(chatId: string): Promise<string[]> {
  const snap = await adminDb.collection('chatGroups').doc(chatId).get();
  if (!snap.exists) return [];
  const d = snap.data() as any;
  if (d.kind !== 'personal' || d.active === false) return [];
  const members = Array.isArray(d.members)
    ? d.members.map((x: unknown) => cleanStr(x, 64)).filter(Boolean)
    : [];
  return members.length === 2 ? members : [];
}

/** Two students are friends when their friend-request document says accepted.
 *  A declined or missing record means not friends. */
async function friendshipAccepted(a: string, b: string): Promise<boolean> {
  const snap = await adminDb.collection('chatFriendRequests').doc(pairId('fr', a, b)).get();
  return snap.exists && (snap.data() as any)?.status === 'accepted';
}

/** Who a chat target is: their student record when they are a student, plus
 *  every centre they hold a staff membership in. Memberships stay the source
 *  of truth for staff centres, exactly like the rest of the platform. */
async function chatTargetInfo(uid: string): Promise<{ uid: string; isStudent: boolean; centres: string[]; name: string; username: string } | null> {
  const id = cleanStr(uid, 64);
  if (!id) return null;
  const centres = new Set<string>();
  let name = '';
  let isStudent = false;
  const stuSnap = await adminDb.collection('students').doc(id).get();
  if (stuSnap.exists) {
    const v = stuSnap.data() as any;
    const c = cleanStr(v?.centreId, 120);
    if (c) centres.add(c);
    name = cleanStr(v?.name, MAX_NAME_CHARS);
    isStudent = true;
  }
  const memSnap = await adminDb.collection('memberships').where('uid', '==', id).limit(10).get();
  memSnap.forEach((d) => {
    const v = d.data() as any;
    const role = cleanStr(v?.role, 20);
    const c = cleanStr(v?.centreId, 120);
    if (c && ['owner', 'admin', 'tutor'].includes(role)) centres.add(c);
  });
  // A tutor may live only in the tutors collection (no membership doc), so
  // the tutors row unions in both the centre and the name for every target.
  try {
    const tut = await adminDb.collection('tutors').where('uid', '==', id).limit(1).get();
    if (!tut.empty) {
      const v = tut.docs[0].data() as any;
      const c = cleanStr(v?.centreId, 120);
      if (c) centres.add(c);
      name = cleanStr(v?.name, MAX_NAME_CHARS) || name;
    }
  } catch { /* keep what we have */ }
  if (centres.size === 0 && !isStudent) return null;
  try {
    const adm = await adminDb.collection('admins').doc(id).get();
    if (adm.exists) {
      const v = adm.data() as any;
      name = cleanStr(v?.name || v?.displayName || v?.fullName, MAX_NAME_CHARS) || name;
    }
  } catch { /* the student name stands */ }
  const username = await usernameFor(id);
  return { uid: id, isStudent, centres: [...centres], name, username };
}

/** The chat name of a person follows the platform rule: students show their
 *  username, staff show their staff name. */
function personDisplayName(p: { isStudent: boolean; name: string; username: string }): string {
  return p.isStudent ? (p.username || p.name) : (p.name || 'Staff');
}

async function centreNamesFor(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of Array.from(new Set(ids.filter(Boolean))).slice(0, 10)) {
    try {
      const snap = await adminDb.collection('centres').doc(id).get();
      out.set(id, snap.exists ? (cleanStr((snap.data() as any)?.name, 120) || id) : id);
    } catch { out.set(id, id); }
  }
  return out;
}

/** Shared student preconditions for the personal-chat and friend routes. */
async function studentChatBase(caller: Caller): Promise<{ student: any; centreId: string }> {
  const stuSnap = await getStudentDoc(caller.uid);
  if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
  const student = stuSnap.data() as any;
  const centreId = cleanStr(student.centreId, 120);
  if (!centreId) throw httpError(403, 'No facility is linked to this account.');
  await requireMembership(caller, centreId);
  const entitlements = await getCentreEntitlements(centreId);
  if (entitlements.chat !== true) {
    throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
  }
  return { student, centreId };
}

/** Open (or return) the one-to-one chat between the caller and one target.
 *  Same centre: open to everyone unless the target closed their messages
 *  (batch 157); staff members can always reach a student of their own
 *  facility. Across centres: students only, and only when an accepted friend
 *  request links them. Staff callers never reach past their own centre. */
/** ---------------------------------------------------------------------------
 * Personal chat privacy settings (the Friends and privacy screen). Batch 157:
 * one doc per MEMBER in the chatSettings collection, students, tutors and
 * admins alike, each person carrying their own two choices. The server reads
 * them wherever a friend request is sent or a one-to-one chat is opened, so
 * the choices are enforced here, never only in the screens.
 *
 * The choices narrowed to Everyone or Nobody. Stored values from the older
 * wider set migrate on read: the centre/class friend-request choices tighten
 * to Nobody, and the friends-only messaging choices open to Everyone (a
 * cross-centre chat still needs an accepted friendship, so nothing that was
 * gated opens up). autoAccept is retired: every request is answered by hand.
 * ------------------------------------------------------------------------- */
const CHAT_SETTINGS_DEFAULTS = { friendRequests: 'everyone', messages: 'everyone' };
const CHAT_FRIEND_REQUEST_CHOICES = ['everyone', 'nobody'];
const CHAT_MESSAGE_CHOICES = ['everyone', 'nobody'];

type ChatSettings = { friendRequests: string; messages: string };

async function chatSettingsFor(uid: string): Promise<ChatSettings> {
  try {
    const snap = await adminDb.collection('chatSettings').doc(cleanStr(uid, 64)).get();
    const v = (snap.data() || {}) as any;
    const fr = cleanStr(v.friendRequests, 16);
    const ms = cleanStr(v.messages, 16);
    const frNext = fr === 'centre' || fr === 'class' ? 'nobody'
      : CHAT_FRIEND_REQUEST_CHOICES.includes(fr) ? fr : CHAT_SETTINGS_DEFAULTS.friendRequests;
    const msNext = ms === 'friends' || ms === 'friends_class' ? 'everyone'
      : CHAT_MESSAGE_CHOICES.includes(ms) ? ms : CHAT_SETTINGS_DEFAULTS.messages;
    return { friendRequests: frNext, messages: msNext };
  } catch {
    return { ...CHAT_SETTINGS_DEFAULTS };
  }
}

/** Batch 157: which of these members chose "Nobody" for messaging. Reads only
 *  the chatSettings docs that exist, in Firestore's 10-key chunks, so a
 *  facility where nobody saved a choice costs no reads at all. A failed
 *  lookup never locks anyone; the open route still re-checks in full. */
async function chatNobodySet(uids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < uids.length; i += 10) {
    const chunk = uids.slice(i, i + 10);
    try {
      const snap = await adminDb.collection('chatSettings')
        .where(FieldPath.documentId(), 'in', chunk).get();
      snap.forEach((d) => {
        if (cleanStr((d.data() as any)?.messages, 16) === 'nobody') out.add(d.id);
      });
    } catch { /* a failed lookup never locks anyone */ }
  }
  return out;
}

async function openPersonalCore(caller: Caller, opts: { role: 'student' | 'staff'; centreId: string; targetUid: string }): Promise<Record<string, unknown>> {
  const targetUid = cleanStr(opts.targetUid, 64);
  if (!targetUid) throw httpError(400, 'Choose who you want to chat with.');
  if (targetUid === caller.uid) throw httpError(400, 'You cannot start a chat with yourself.');
  const target = await chatTargetInfo(targetUid);
  if (!target) throw httpError(404, 'No member was found for that chat.');

  const staffRole = opts.role === 'staff';
  const sameCentre = target.centres.includes(opts.centreId);
  if (!sameCentre) {
    if (staffRole || !target.isStudent) {
      throw httpError(403, 'Staff can only chat with people in their own facility.');
    }
    if (!(await friendshipAccepted(caller.uid, targetUid))) {
      throw httpError(403, 'You can only chat with students from other facilities after you become friends. Send a friend request from the leaderboard.');
    }
  }

  const chatId = pairId('dm', caller.uid, targetUid);
  const snap = await adminDb.collection('chatGroups').doc(chatId).get();

  // Batch 157 + 161: the target's own "Who can message me" choice closes NEW
  // one-to-one chats with everyone, except staff members reaching a student
  // of their own facility (an admin or tutor can always message a student).
  // A conversation that already exists always opens: the choice locks the
  // door to new chats, never one already going, so anyone who has chatted
  // the student before keeps chatting them.
  const targetSettings = await chatSettingsFor(targetUid);
  if (!snap.exists && !(staffRole && target.isStudent) && targetSettings.messages === 'nobody') {
    throw httpError(403, `${target.username} is not opening new chats right now.`);
  }
  const now = new Date().toISOString();
  const memberCentres: Record<string, string> = { [caller.uid]: opts.centreId };
  memberCentres[targetUid] = sameCentre ? opts.centreId : (target.centres.find((c) => c !== opts.centreId) || '');
  await adminDb.collection('chatGroups').doc(chatId).set({
    kind: 'personal',
    centreId: sameCentre ? opts.centreId : null,
    crossCentre: !sameCentre,
    members: [caller.uid, targetUid].sort(),
    memberCentres,
    access: { mode: 'none' },
    createdBy: snap.exists ? cleanStr((snap.data() as any)?.createdBy, 64) || caller.uid : caller.uid,
    createdByRole: snap.exists ? cleanStr((snap.data() as any)?.createdByRole, 20) || (staffRole ? 'centre_admin' : 'student') : (staffRole ? 'centre_admin' : 'student'),
    createdAt: snap.exists ? cleanStr((snap.data() as any)?.createdAt, 40) || now : now,
    updatedAt: now,
    active: true,
  }, { merge: true });
  return {
    ok: true,
    chatId,
    created: !snap.exists,
    name: personDisplayName(target),
    username: target.username,
    crossCentre: !sameCentre,
  };
}

/** Batch 209: a recorded staff payment carries an automated personal-chat
 *  message to the person who was paid, sent as the recording admin. It
 *  reuses the exact personal-thread shape and the shared message writer, so
 *  the bubble reads like a hand-typed one on every portal. Chat off the
 *  plan, a paused chat, or a member outside the facility skips the message
 *  with a reason; nothing here throws into the payment recording. */
export async function postStaffPaymentDM(opts: {
  centreId: string;
  fromUid: string;
  toUid: string;
  text: string;
}): Promise<{ ok: boolean; chatId?: string; skipped?: string }> {
  try {
    const fromUid = cleanStr(opts.fromUid, 64);
    const toUid = cleanStr(opts.toUid, 64);
    if (!fromUid || !toUid || fromUid === toUid) return { ok: false, skipped: 'missing chat participants' };
    const entitlements = await getCentreEntitlements(opts.centreId);
    if (entitlements.chat !== true) return { ok: false, skipped: 'chat is not on this facility\u2019s plan' };
    const centreChat = await getCentreChat(opts.centreId);
    if (centreChat.paused) return { ok: false, skipped: 'chat is paused for this facility' };
    const target = await chatTargetInfo(toUid);
    if (!target) return { ok: false, skipped: 'paid member not found' };
    if (!target.centres.includes(opts.centreId)) return { ok: false, skipped: 'paid member outside the facility' };
    const sender = await chatTargetInfo(fromUid);
    const chatId = pairId('dm', fromUid, toUid);
    const now = new Date().toISOString();
    await adminDb.collection('chatGroups').doc(chatId).set({
      kind: 'personal',
      centreId: opts.centreId,
      crossCentre: false,
      members: [fromUid, toUid].sort(),
      memberCentres: { [fromUid]: opts.centreId, [toUid]: opts.centreId },
      access: { mode: 'none' },
      createdBy: fromUid,
      createdByRole: 'centre_admin',
      createdAt: now,
      updatedAt: now,
      active: true,
    }, { merge: true });
    // BATCH 999: the automated message must count as unread for the person
    // receiving it. Pre-seed a receiver with no read marker at the count
    // BEFORE this message, so exactly this message shows as their badge
    // instead of being absorbed by the first-view seed.
    await preSeedUnread(chatId, [toUid]);
    await writeMessage({ id: chatId } as unknown as GroupDoc, {
      uid: fromUid,
      username: personDisplayName(sender || target),
      role: 'staff',
    }, String(opts.text || '').slice(0, 900), null);
    return { ok: true, chatId };
  } catch (e) {
    return { ok: false, skipped: (e as Error).message || 'chat message failed' };
  }
}

/** The pending and accepted friend requests of one student. */
async function friendsListFor(caller: Caller): Promise<Record<string, unknown>> {
  const { centreId } = await studentChatBase(caller);
  const [outSnap, inSnap] = await Promise.all([
    adminDb.collection('chatFriendRequests').where('fromUid', '==', caller.uid).limit(MAX_FRIENDS_PAGE).get(),
    adminDb.collection('chatFriendRequests').where('toUid', '==', caller.uid).limit(MAX_FRIENDS_PAGE).get(),
  ]);
  const centreIds: string[] = [centreId];
  const incoming: any[] = [];
  const outgoing: any[] = [];
  const friends: any[] = [];
  const seen = new Set<string>();
  const handle = (doc: QueryDocumentSnapshot<DocumentData>) => {
    const d = doc.data() as any;
    const status = cleanStr(d?.status, 12);
    const fromUid = cleanStr(d?.fromUid, 64);
    const toUid = cleanStr(d?.toUid, 64);
    if (!fromUid || !toUid) return;
    const iAmFrom = fromUid === caller.uid;
    const otherUid = iAmFrom ? toUid : fromUid;
    if (!otherUid || otherUid === caller.uid) return;
    const entry = {
      id: doc.id,
      uid: otherUid,
      username: cleanStr(iAmFrom ? d?.toUsername : d?.fromUsername, 16),
      centreId: cleanStr(iAmFrom ? d?.toCentreId : d?.fromCentreId, 120),
      at: cleanStr(d?.createdAt, 40),
    };
    if (entry.centreId) centreIds.push(entry.centreId);
    if (status === 'pending') {
      (iAmFrom ? outgoing : incoming).push(entry);
    } else if (status === 'accepted' && !seen.has(otherUid)) {
      seen.add(otherUid);
      friends.push({ ...entry, chatId: pairId('dm', caller.uid, otherUid) });
    }
  };
  outSnap.forEach(handle);
  inSnap.forEach(handle);
  const centreNames = await centreNamesFor(centreIds);
  const withCentre = (x: any) => ({ ...x, centreName: centreNames.get(x.centreId) || x.centreId });
  // Batch 157: a friend who closed their messages shows a locked Chat button;
  // the open route re-checks anyway.
  const friendNobody = await chatNobodySet(friends.map((f) => f.uid));
  const lockedFriends = friends.map((f) => (friendNobody.has(f.uid) ? { ...f, chatLocked: true } : f));
  return { ok: true, incoming: incoming.map(withCentre), outgoing: outgoing.map(withCentre), friends: lockedFriends.map(withCentre) };
}

/** Batch 155: the small profile card the student app opens when a name is
 *  tapped in a channel or group. Info only: the chat name, the facility, the
 *  best mock percentage when the facility runs mocks, and how the caller
 *  relates to this person so the card can offer the right buttons. Every
 *  rule is enforced again by the request and personal-chat routes when a
 *  button is pressed; this card only previews them, so a facility that never
 *  runs mocks or rates tutors simply shows no extra row and nothing breaks. */
async function memberProfileFor(caller: Caller, rawUid: string): Promise<Record<string, unknown>> {
  const { centreId } = await studentChatBase(caller);
  const id = cleanStr(rawUid, 64);
  if (!id) throw httpError(400, 'Which member?');
  const target = await chatTargetInfo(id);
  if (!target) throw httpError(404, 'That member is not on the platform.');
  const sameCentre = target.centres.includes(centreId);
  let role = 'student';
  try {
    const adm = await adminDb.collection('admins').doc(id).get();
    if (adm.exists) role = 'admin';
  } catch { /* the student role stands */ }
  if (role === 'student') {
    try {
      const tut = await adminDb.collection('tutors').where('uid', '==', id).limit(1).get();
      if (!tut.empty) role = 'tutor';
    } catch { /* the student role stands */ }
  }
  const centreName = (await centreNamesFor([target.centres[0] || ''])).get(target.centres[0] || '') || '';
  // The deterministic pair document settles friendship. Pending from me:
  // I asked first. Pending from them: they asked, so the card offers the
  // answer straight from here.
  let relation = 'none';
  let requestId: string | null = null;
  if (id === caller.uid) relation = 'self';
  else if (sameCentre) relation = 'same_centre';
  else {
    const fr = await adminDb.collection('chatFriendRequests').doc(pairId('fr', caller.uid, id)).get();
    requestId = fr.exists ? fr.id : null;
    const fd = fr.exists ? (fr.data() as any) : null;
    if (fd?.status === 'accepted') relation = 'friends';
    else if (fd?.status === 'pending' && cleanStr(fd.fromUid, 64) === caller.uid) relation = 'request_sent';
    else if (fd?.status === 'pending') relation = 'request_received';
  }
  // The student's photo lives on their students record; staff keep the
  // initials tile in the card.
  let photoUrl = '';
  if (role === 'student') {
    try {
      const stu = await adminDb.collection('students').doc(id).get();
      if (stu.exists) {
        const v = stu.data() as any;
        photoUrl = cleanStr(v?.avatar, 2000) || cleanStr(v?.photoUrl, 2000) || '';
      }
    } catch { /* the initials tile stands */ }
  }
  // Best mock percentage: the highest scaled score across this student's
  // submitted mock attempts. A facility that never runs mocks returns null
  // and the card shows no row.
  let bestMockPercent: number | null = null;
  if (role === 'student') {
    try {
      const atts = await adminDb.collection('mockAttempts')
        .where('uid', '==', id).where('status', '==', 'submitted').limit(50).get();
      for (const d of atts.docs) {
        const v = Number((d.data() as any)?.scoreScaled);
        if (Number.isFinite(v) && (bestMockPercent === null || v > bestMockPercent)) bestMockPercent = Math.round(v * 10) / 10;
      }
    } catch { /* no row when the facility never runs mocks */ }
  }
  const targetSettings = await chatSettingsFor(id);
  // Requests only ever run across centres, so only "everyone" accepts one;
  // the retired centre/class choices migrated to "nobody" on read.
  const acceptsRequests = role === 'student' && !sameCentre && targetSettings.friendRequests === 'everyone';
  // Batch 157: the target's messaging choice governs new same-centre chats
  // too. The caller on this route is always a student, so the staff pass
  // never applies here; the card only previews what the open route will
  // enforce again.
  const canChat = id === caller.uid ? false
    : sameCentre ? targetSettings.messages !== 'nobody'
    : relation === 'friends' && target.isStudent && targetSettings.messages !== 'nobody';
  return {
    ok: true, uid: id, role, displayName: personDisplayName(target),
    username: target.username || '', centreName, photoUrl, bestMockPercent,
    relation, requestId, acceptsRequests, canChat,
  };
}

async function readMeta(groupId: string): Promise<{ msgCount: number; pruned: number }> {
  const snap = await adminRtdb.ref(`chat/groups/${groupId}/meta`).get();
  const v = snap.val() || {};
  return { msgCount: Number(v.msgCount) || 0, pruned: Number(v.pruned) || 0 };
}

async function lastReadCount(groupId: string, uid: string): Promise<number> {
  const snap = await adminRtdb.ref(`chat/groups/${groupId}/counters/${uid}/lastReadCount`).get();
  return Number(snap.val()) || 0;
}

async function unreadFor(groupId: string, uid: string, opts?: { seedIfNew?: boolean }): Promise<number> {
  const meta = await readMeta(groupId);
  const counterRef = adminRtdb.ref(`chat/groups/${groupId}/counters/${uid}`);
  const snap = await counterRef.get();
  if (!snap.exists()) {
    // A student seeing this chat for the first time never "joined before":
    // everything already posted is history they can open and read, not an
    // unread notification. Seed their read marker at the current message
    // count so only messages posted from now on count as unread.
    if (opts?.seedIfNew) {
      const base = Math.max(0, meta.msgCount - meta.pruned);
      await counterRef.set({ lastReadCount: base, seededAt: Date.now() });
      return 0;
    }
    return Math.max(0, meta.msgCount - meta.pruned);
  }
  const read = Number(snap.val()?.lastReadCount) || 0;
  return Math.max(0, meta.msgCount - meta.pruned - read);
}

// Batch 934: one number for the unread badges: the caller's unread across
// their personal chats only. Groups, subject rooms and channels never count.
// The same personal-list rule the chat home and the staff bootstrap use
// drives it: kind 'personal', active, exactly two members including caller.
async function personalUnreadTotal(callerUid: string): Promise<number> {
  const snap = await adminDb.collection('chatGroups')
    .where('members', 'array-contains', callerUid).limit(100).get();
  const ids: string[] = [];
  snap.forEach((d) => {
    const v = d.data() as any;
    if (v.kind !== 'personal' || v.active === false) return;
    const members = Array.isArray(v.members) ? v.members.map((x: any) => cleanStr(x, 64)).filter(Boolean) : [];
    if (members.length !== 2 || !members.includes(callerUid)) return;
    ids.push(d.id);
  });
  const unreadList = await Promise.all(ids.map((id) => unreadFor(id, callerUid, { seedIfNew: true })));
  return unreadList.reduce((sum, n) => sum + Math.max(0, n), 0);
}

async function mutedUntil(uid: string, centreId: string): Promise<number | null> {
  const snap = await adminDb.collection('chatMutes').doc(`${centreId}__${uid}`).get();
  if (!snap.exists) return null;
  const until = Number((snap.data() as any)?.until) || 0;
  return until > Date.now() ? until : null;
}

async function usernameFor(uid: string): Promise<string> {
  // Batch 107: the register is read by the account's uid, the one field every
  // writer sets (self-signup reservations, profile claims, enrolment claims).
  // The old studentId-only query missed self-signup reservations, which carry
  // no studentId field, and manually enrolled students had no register doc at
  // all. The student record is the last fallback: every enrolment path saves
  // the chosen username on it.
  const reg = await adminDb.collection('usernames').where('uid', '==', uid).limit(1).get();
  if (!reg.empty) return cleanStr(reg.docs[0].data().username, 16);
  const stu = await adminDb.collection('students').where('uid', '==', uid).limit(1).get().catch(() => null);
  if (stu && !stu.empty) return cleanStr((stu.docs[0].data() as any).username, 16);
  return '';
}

// Batch 155: a channel's pull-off can also be -1 ("no pull-off in this
// channel", an explicit exemption from the TOS-wide setting) or 0 ("follow
// the TOS-wide setting"). Every other value clamps to 0..1440 minutes.
function channelPullOff(value: unknown): number {
  const n = Math.round(Number(value) || 0);
  return n === -1 ? -1 : Math.max(0, Math.min(1440, n));
}

async function writeMessage(group: GroupDoc, sender: { uid: string; username: string; role: string }, text: string, photoUrl: string | null, extras?: Record<string, unknown>): Promise<{ id: string; at: number }> {
  const msgRef = adminRtdb.ref(`chat/groups/${group.id}/messages`).push();
  const at = Date.now();
  await msgRef.set({
    uid: sender.uid,
    username: sender.username,
    role: sender.role,
    text,
    photoUrl: photoUrl || null,
    at,
    removed: null,
    ...(extras || {}),
  });
  const metaRef = adminRtdb.ref(`chat/groups/${group.id}/meta`);
  const bumped = await metaRef.transaction((m: any) => ({ ...(m || {}), msgCount: (Number(m?.msgCount) || 0) + 1 }));
  // Batch 998: the sender has read their own message by definition, so their
  // unread marker moves with it and their badge never counts their own sends.
  const after: any = bumped?.snapshot && typeof bumped.snapshot.val === 'function' ? bumped.snapshot.val() : null;
  if (after) {
    const readable = Math.max(0, (Number(after.msgCount) || 0) - (Number(after.pruned) || 0));
    await adminRtdb.ref(`chat/groups/${group.id}/counters/${sender.uid}/lastReadCount`).set(readable);
  }
  return { id: msgRef.key as string, at };
}

/** Read receipts: per group, the platform records when each member's app
 *  pulled the thread (delivered) and when their room was open on screen
 *  (seen). Senders read these back as the ticks on their own messages. */
async function markReadState(gid: string, uid: string, level: 'delivered' | 'seen'): Promise<void> {
  if (!gid || !uid) return;
  const now = Date.now();
  try {
    if (level === 'seen') await adminRtdb.ref(`chat/groups/${gid}/readState/${uid}`).update({ deliveredAt: now, seenAt: now });
    else await adminRtdb.ref(`chat/groups/${gid}/readState/${uid}`).update({ deliveredAt: now });
  } catch { /* a missed receipt only means the tick waits for the next sync */ }
}

async function loadReadStates(gid: string): Promise<Record<string, { deliveredAt?: number; seenAt?: number }>> {
  try {
    const snap = await adminRtdb.ref(`chat/groups/${gid}/readState`).get();
    return (snap.val() || {}) as Record<string, { deliveredAt?: number; seenAt?: number }>;
  } catch { return {}; }
}

// Batch 278: tickFor moved to src/server/chatTicks.ts (floors added).

/** Batch 930: chat reference cards. A staff or console message can carry a
 *  reference to a study material instead of a raw upload. The caller sends
 *  only the material's id; the server reads the material itself and writes a
 *  compact snapshot into the message, so the card in the thread always shows
 *  what the material still is and no client payload can ride along. */
const cleanRefStr = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const cleanRefUrl = (v: unknown): string => {
  const u = cleanRefStr(v, 2048);
  return u.startsWith('https://') ? u : '';
};
function materialRefPayload(id: string, d: any, source: 'centre' | 'tos') {
  const files = Array.isArray(d?.files)
    ? d.files.slice(0, 20).map((f: any) => ({ url: cleanRefUrl(f?.url), name: cleanRefStr(f?.name, 120) })).filter((f: { url: string }) => f.url)
    : [];
  const uploadedAt = typeof d?.uploadedAt === 'string' ? d.uploadedAt.slice(0, 64)
    : d?.uploadedAt && typeof d.uploadedAt.toDate === 'function' ? d.uploadedAt.toDate().toISOString() : '';
  return {
    id: id.slice(0, 128),
    title: cleanRefStr(d?.title, 200) || 'Study material',
    subject: cleanRefStr(d?.subject, 80) || 'General',
    topic: cleanRefStr(d?.topic, 120) || '',
    description: cleanRefStr(d?.description, 600) || '',
    type: cleanRefStr(d?.type, 20) || '',
    videoUrl: cleanRefUrl(d?.videoUrl) || '',
    downloadUrl: cleanRefUrl(d?.downloadUrl) || '',
    fileName: cleanRefStr(d?.fileName, 120) || '',
    files,
    uploadedAt,
    source,
  };
}
function readMaterialRefValue(v: any) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const id = cleanRefStr(v.id, 128);
  if (!id) return null;
  return {
    id,
    title: cleanRefStr(v.title, 200) || 'Study material',
    subject: cleanRefStr(v.subject, 80) || 'General',
    topic: cleanRefStr(v.topic, 120) || '',
    description: cleanRefStr(v.description, 600) || '',
    type: cleanRefStr(v.type, 20) || '',
    videoUrl: cleanRefUrl(v.videoUrl) || '',
    downloadUrl: cleanRefUrl(v.downloadUrl) || '',
    fileName: cleanRefStr(v.fileName, 120) || '',
    files: Array.isArray(v.files) ? v.files.slice(0, 20).map((f: any) => ({ url: cleanRefUrl(f?.url), name: cleanRefStr(f?.name, 120) })).filter((f: { url: string }) => f.url) : [],
    uploadedAt: cleanRefStr(v.uploadedAt, 64) || '',
    source: v.source === 'tos' ? 'tos' as const : 'centre' as const,
  };
}
/** Batch 932: an assessment reference snapshot. Only ids travel; the server
 *  reads the facility's assessment itself, so a card always shows the real
 *  thing and no client payload can ride along. */
function assessmentRefPayload(id: string, d: any) {
  const subjects = Array.isArray(d?.subjects)
    ? d.subjects.slice(0, 8).map((x: any) => cleanRefStr(x, 80)).filter(Boolean)
    : [];
  const num = (v: any) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : undefined);
  const iso = (v: any) => (typeof v === 'string' ? v.slice(0, 64) : v && typeof v.toDate === 'function' ? v.toDate().toISOString() : '');
  return {
    id: id.slice(0, 128),
    title: cleanRefStr(d?.title, 200) || 'Assessment',
    subjects,
    questionCount: num(d?.questionCount),
    durationMinutes: num(d?.durationMinutes),
    mode: cleanRefStr(d?.mode, 20) || '',
    status: cleanRefStr(d?.status, 20) || '',
    startTime: iso(d?.startTime),
    endTime: iso(d?.endTime),
    tutorName: cleanRefStr(d?.tutorName, 80) || '',
    createdAt: iso(d?.createdAt),
  };
}
function readAssessmentRefValue(v: any) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const id = cleanRefStr(v.id, 128);
  if (!id) return null;
  const subjects = Array.isArray(v.subjects)
    ? v.subjects.slice(0, 8).map((x: any) => cleanRefStr(x, 80)).filter(Boolean)
    : [];
  return {
    id,
    title: cleanRefStr(v.title, 200) || 'Assessment',
    subjects,
    questionCount: Number.isFinite(Number(v.questionCount)) ? Math.max(0, Math.round(Number(v.questionCount))) : undefined,
    durationMinutes: Number.isFinite(Number(v.durationMinutes)) ? Math.max(0, Math.round(Number(v.durationMinutes))) : undefined,
    mode: cleanRefStr(v.mode, 20) || '',
    status: cleanRefStr(v.status, 20) || '',
    startTime: cleanRefStr(v.startTime, 64) || '',
    endTime: cleanRefStr(v.endTime, 64) || '',
    tutorName: cleanRefStr(v.tutorName, 80) || '',
    createdAt: cleanRefStr(v.createdAt, 64) || '',
  };
}

/** Batch 932: a timetable class reference snapshot, the same rule: the id
 *  travels, the server reads the facility's class itself. */
function timetableRefPayload(id: string, d: any) {
  return {
    id: id.slice(0, 128),
    subject: cleanRefStr(d?.subject, 80) || 'Class',
    day: cleanRefStr(d?.day, 12) || '',
    date: cleanRefStr(d?.date, 32) || '',
    time: cleanRefStr(d?.time, 40) || '',
    tutorName: cleanRefStr(d?.tutorName, 80) || '',
    programmeName: cleanRefStr(d?.programmeName, 80) || '',
    room: cleanRefStr(d?.room, 80) || '',
    topic: cleanRefStr(d?.topic, 120) || '',
    status: cleanRefStr(d?.status, 32) || '',
  };
}
function readTimetableRefValue(v: any) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const id = cleanRefStr(v.id, 128);
  if (!id) return null;
  return {
    id,
    subject: cleanRefStr(v.subject, 80) || 'Class',
    day: cleanRefStr(v.day, 12) || '',
    date: cleanRefStr(v.date, 32) || '',
    time: cleanRefStr(v.time, 40) || '',
    tutorName: cleanRefStr(v.tutorName, 80) || '',
    programmeName: cleanRefStr(v.programmeName, 80) || '',
    room: cleanRefStr(v.room, 80) || '',
    topic: cleanRefStr(v.topic, 120) || '',
    status: cleanRefStr(v.status, 32) || '',
  };
}


/** Messages stored before file kinds existed still read as videos when the
 *  URL itself is one. */
const VIDEO_URL_RE = /\.(mp4|mov|webm|m4v|3gp|avi|mkv)(\?|#|$)/i;
function effectiveFileKind(kind: unknown, url: unknown): string | null {
  const k = typeof kind === 'string' && kind.trim() ? kind.trim().slice(0, 20) : null;
  if (k) return k;
  if (typeof url === 'string' && VIDEO_URL_RE.test(url)) return 'video';
  return null;
}

/** Retention: messages past the setting are deleted in small batches on group
 *  opens, and the pruned count keeps unread badges honest. */
async function pruneOld(group: GroupDoc, retentionDays: number): Promise<void> {
  if (!(retentionDays > 0)) return;
  const cutoff = Date.now() - retentionDays * DAY_MS;
  const snap = await adminRtdb
    .ref(`chat/groups/${group.id}/messages`)
    .orderByChild('at')
    .endBefore(cutoff)
    .limitToFirst(RETENTION_BATCH)
    .get();
  const keys: string[] = [];
  snap.forEach((c) => { if (c.key) keys.push(c.key); });
  if (keys.length === 0) return;
  const updates: Record<string, null> = {};
  keys.forEach((k) => { updates[k] = null; });
  await adminRtdb.ref(`chat/groups/${group.id}/messages`).update(updates);
  const metaRef = adminRtdb.ref(`chat/groups/${group.id}/meta`);
  await metaRef.transaction((m: any) => ({ ...(m || {}), pruned: (Number(m?.pruned) || 0) + keys.length }));
}

/** Reactions may only be emoji: one short emoji string, nothing else. */
const EMOJI_OK = /^(?:[\u{1F000}-\u{1FAFF}]|[\u{2600}-\u{27BF}]|[\u{2B00}-\u{2BFF}]|[\u{1F1E6}-\u{1F1FF}]|[\u{00A9}\u{00AE}\u{203C}\u{2049}\u{2122}]|[\u{FE0F}\u{200D}\u{20E3}])+$/u;
function sanitizeEmoji(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim();
  if (!e || e.length > 16) return null;
  return EMOJI_OK.test(e) ? e : null;
}

/** Only real emoji strings survive a read, keyed by the reacting user's id. */
function sanitizeReactions(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object') return null;
  const out: Record<string, string> = {};
  Object.entries(v as Record<string, unknown>).forEach(([k, val]) => {
    if (typeof val === 'string' && val && val.length <= 16) out[cleanStr(k, 64)] = val;
  });
  return Object.keys(out).length ? out : null;
}

/** One message straight off the RTDB node, for actions that act on it. */
async function loadMessage(groupId: string, msgId: string): Promise<Record<string, any>> {
  const snap = await adminRtdb.ref(`chat/groups/${groupId}/messages/${cleanStr(msgId, 128)}`).get();
  const v = snap.val();
  if (!v) throw httpError(404, 'That message is no longer available.');
  return v as Record<string, any>;
}

/** Reactions: one emoji per person per message; sending the same emoji again
 *  takes it back off. The reactions live on the message node itself. */
async function toggleReaction(groupId: string, msgId: string, uid: string, emoji: string): Promise<void> {
  const ref = adminRtdb.ref(`chat/groups/${groupId}/messages/${cleanStr(msgId, 128)}`);
  const v = await loadMessage(groupId, msgId);
  const reactions: Record<string, string> = {};
  const existing = (v.reactions && typeof v.reactions === 'object') ? v.reactions : {};
  Object.entries(existing).forEach(([k, val]) => {
    if (typeof val === 'string' && val && val.length <= 16) reactions[cleanStr(k, 64)] = val;
  });
  if (reactions[uid] === emoji) delete reactions[uid];
  else reactions[uid] = emoji;
  await ref.child('reactions').set(Object.keys(reactions).length ? reactions : null);
}

/** Reply context: a short quote of the message being replied to, built on the
 *  server so a reply always matches the real message it points at. */
async function buildReplyTo(groupId: string, msgId: unknown): Promise<Record<string, string> | null> {
  if (typeof msgId !== 'string' || !msgId.trim()) return null;
  const id = msgId.trim().slice(0, 128);
  const v = await loadMessage(groupId, id);
  if (v.removed) throw httpError(404, 'The message you replied to is no longer available.');
  return {
    id,
    username: cleanStr(v.username, 16) || 'Member',
    excerpt: v.text ? String(v.text).slice(0, 120) : '[Photo]',
  };
}

async function getStudentDoc(uid: string) {
  const snap = await adminDb.collection('students').where('uid', '==', uid).limit(1).get();
  if (snap.empty) return null;
  return snap.docs[0];
}

/** Shared student-side preconditions for one group: entitlement, group
 *  existence, centre match, pause, membership, gate. Returns everything the
 *  routes need afterwards. */
async function studentGroupContext(caller: Caller, groupId: string, forPost: boolean) {
  const stuSnap = await getStudentDoc(caller.uid);
  if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
  const student = stuSnap.data() as any;
  const centreId = cleanStr(student.centreId, 120);
  if (!centreId) throw httpError(403, 'No facility is linked to this account.');
  await requireMembership(caller, centreId);
  const entitlements = await getCentreEntitlements(centreId);
  if (entitlements.chat !== true) {
    throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
  }
  const group = await loadGroup(groupId);
  const isTosChannel = group.kind === 'tos_channel';
  const isPersonal = group.kind === 'personal';
  if (isPersonal) {
    // A one-to-one chat is open only to its two members, whatever centres
    // they belong to; the friend rules were already checked when it opened.
    if (!(await personalMembersOf(groupId)).includes(caller.uid)) throw httpError(404, 'Group not found.');
  } else {
    if (!isTosChannel && group.centreId !== centreId) throw httpError(404, 'Group not found.');
    if (isTosChannel && group.centreId) throw httpError(404, 'Group not found.');
    if (isTosChannel && group.audience !== 'students') throw httpError(404, 'Group not found.');
  }
  const centreChat = isTosChannel || isPersonal ? await getCentreChat(centreId) : await getCentreChat(group.centreId as string);
  if (!isTosChannel && centreChat.paused) {
    throw httpError(503, 'Chat is paused for your facility right now.');
  }
  const gate = gateFor(group, centreChat, await getTosChat());
  const stats = gate.source === 'assessment' ? await assessmentStats(caller.uid, centreId) : await sevenDayStats(caller.uid, centreId);
  const lock = lockState(gate, stats);
  if (lock.locked) {
    if (forPost) {
      throw httpError(403, JSON.stringify({ locked: true, myPercent: lock.myPercent, thresholdPercent: lock.thresholdPercent, mySubjects: lock.mySubjects, minSubjects: lock.minSubjects }));
    }
  }
  if (!isPersonal && !studentInGroup(student.subjects, group)) throw httpError(403, 'You are not a member of this group.');
  return { student, centreId, group, centreChat, lock, isTosChannel };
}

/** One chat photo upload: a data URL in, a hosted URL out. Photos ride the
 *  same unsigned Cloudinary preset the platform already uses, and the centre's
 *  own photo size setting decides the cap. */
async function uploadChatPhoto(dataUrl: string, photoMaxKb: number): Promise<string> {
  const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw httpError(400, 'That file is not a photo this chat can send.');
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > photoMaxKb * 1024) throw httpError(413, `Photos can be up to ${photoMaxKb} KB after compression.`);
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
  if (!cloud || !preset) throw httpError(500, 'Photo hosting is not configured on this deployment.');
  const form = new FormData();
  form.append('upload_preset', preset);
  form.append('folder', 'tos/chat');
  form.append('file', dataUrl);
  const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
  const data: any = await resp.json().catch(() => null);
  const url = data && typeof data.secure_url === 'string' ? data.secure_url : '';
  if (!resp.ok || !url) throw httpError(502, 'The photo could not be uploaded. Try again.');
  return url;
}

// Status media upload. The same unsigned Cloudinary preset the chat photo
// route uses; video and music files go through the video endpoint, which is
// where Cloudinary takes audio too. Each kind is capped by its own stored
// setting, checked here before anything leaves the server.
async function uploadStatusMedia(kind: 'photo' | 'video' | 'music', dataUrl: string, st: TosStatusSettings, photoMaxKb: number): Promise<string> {
  const pattern = kind === 'photo'
    ? /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/
    : kind === 'video'
      ? /^data:(video\/(?:mp4|webm|quicktime|x-m4v|3gpp|ogg));base64,([A-Za-z0-9+/=]+)$/
      : /^data:(audio\/(?:mpeg|mp3|ogg|wav|x-m4a|m4a|aac|flac|webm));base64,([A-Za-z0-9+/=]+)$/;
  const m = pattern.exec(dataUrl);
  if (!m) {
    const what = kind === 'photo' ? 'photo' : kind === 'video' ? 'video' : 'music file';
    throw httpError(400, `That file is not a ${what} this status can use.`);
  }
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (kind === 'photo' && bytes > photoMaxKb * 1024) {
    throw httpError(413, 'That photo could not be shared. Try another.');
  }
  if (kind === 'video' && bytes > st.maxVideoMb * 1024 * 1024) {
    throw httpError(413, 'That video could not be shared. Try a shorter one.');
  }
  if (kind === 'music' && bytes > st.maxAudioMb * 1024 * 1024) {
    throw httpError(413, 'That music file could not be shared. Try a smaller one.');
  }
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
  if (!cloud || !preset) throw httpError(500, 'Media hosting is not configured on this deployment.');
  const endpoint = kind === 'photo' ? 'image' : 'video';
  const form = new FormData();
  form.append('upload_preset', preset);
  form.append('folder', 'tos/status');
  form.append('file', dataUrl);
  const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`, { method: 'POST', body: form });
  const data: any = await resp.json().catch(() => null);
  const url = data && typeof data.secure_url === 'string' ? data.secure_url : '';
  if (!resp.ok || !url) throw httpError(502, 'The upload could not be completed. Try again.');
  return url;
}

// ============================================================================
// Student routes
// ============================================================================

// ---------------------------------------------------------------------------
// Batch 148: subject channels get a picture automatically so they never sit
// blank. A small icon tile per subject: a colour block with the subject's
// emoji, drawn as a tiny inline SVG so no hosting or upload is involved.
// ---------------------------------------------------------------------------
const SUBJECT_EMOJI: [RegExp, string][] = [
  [/christian|crs\b/i, '\u271d\ufe0f'],
  [/islamic|irs\b|arabic/i, '\ud83d\udd4c'],
  [/math|further|additional/i, '\ud83e\uddee'],
  [/english|language/i, '\ud83d\udcd6'],
  [/physic/i, '\u269b\ufe0f'],
  [/chemis/i, '\ud83e\uddea'],
  [/biolog/i, '\ud83e\uddec'],
  [/econom/i, '\ud83d\udcca'],
  [/government|civic|political|law/i, '\ud83c\udfdb\ufe0f'],
  [/geograph/i, '\ud83c\udf0d'],
  [/literat/i, '\ud83d\udcda'],
  [/commerce|business|market|entrepreneur|office/i, '\ud83d\udcbc'],
  [/account|finance|bookkeep|commerce/i, '\ud83e\uddfe'],
  [/computer|data process|ict|informat/i, '\ud83d\udcbb'],
  [/french|yoruba|hausa|igbo/i, '\ud83d\udde3\ufe0f'],
  [/histor/i, '\ud83c\udffa'],
  [/home econ|food|cater|nutrition|hospital/i, '\ud83c\udf73'],
  [/agric|plant|crop|fisher|animal/i, '\ud83c\udf31'],
  [/music/i, '\ud83c\udfb5'],
  [/art|design|paint|draft/i, '\ud83c\udfa8'],
  [/technical|wood|metal|machine/i, '\ud83d\ude9c'],
  [/physical|health|sport|pest/i, '\ud83c\udfc3'],
  [/pharmac/i, '\ud83d\udc8a'],
];
/** The subject channel's profile picture: a WHITE tile with the subject's
 *  icon (batch 154: one uniform white background for every subject icon), as
 *  an inline SVG data URI. Deterministic per subject name; the emoji keeps its
 *  own colours so it stays visible on the white. */
export function subjectPhotoFor(name: string): string {
  const subject = String(name || '');
  const emoji = SUBJECT_EMOJI.find(([re]) => re.test(subject))?.[1] || '\ud83c\udf93';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect x="2" y="2" width="92" height="92" rx="18" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="4"/><text x="48" y="63" font-size="44" text-anchor="middle">${emoji}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// ---------------------------------------------------------------------------
// Batch 146: TOS-owned subject channels. ONE channel per unique subject name
// across every exam programme; the channel carries the list of exams whose
// registry lists the subject, so adding a subject to a second exam extends
// the existing channel instead of creating a duplicate. Students meet only
// the channels for the subjects they are enrolled in, which also keeps
// programmes without the common subjects (A-level, distance learning,
// professional centres) free of irrelevant channels.
// ---------------------------------------------------------------------------

/** One channel per unique subject name across the registry. Names match
 *  case-insensitively; the exam key joins the channel's exam list. */
export async function ensureSubjectChannelsForExam(examId: string, names: unknown): Promise<{ created: number; extended: number }> {
  const examKey = String(examId || '').replace(/^exam-/, '').trim().slice(0, 40);
  if (!examKey) return { created: 0, extended: 0 };
  const wanted = Array.isArray(names)
    ? Array.from(new Set(names.map((n: unknown) => cleanStr(typeof n === 'object' && n ? (n as Record<string, unknown>).name : n, 60)).filter(Boolean)))
    : [];
  if (wanted.length === 0) return { created: 0, extended: 0 };
  const snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(300).get();
  const bySubject = new Map<string, { id: string; examTypes: string[]; hasPhoto: boolean }>();
  snap.forEach((d) => {
    const v = d.data() as Record<string, unknown>;
    const subj = cleanStr(v?.subject, 60);
    if (!subj) return;
    bySubject.set(subj.toUpperCase(), {
      id: d.id,
      examTypes: Array.isArray(v.examTypes) ? (v.examTypes as unknown[]).map((x) => cleanStr(x, 40)) : [],
      hasPhoto: typeof v.photoUrl === 'string' && v.photoUrl.length > 0,
    });
  });
  const now = new Date().toISOString();
  let created = 0;
  let extended = 0;
  for (const name of wanted) {
    const hit = bySubject.get(name.toUpperCase());
    if (hit) {
      const patch: Record<string, unknown> = {};
      if (!hit.examTypes.includes(examKey)) {
        patch.examTypes = [...hit.examTypes, examKey];
        hit.examTypes.push(examKey);
        extended++;
      }
      // Batch 148: subject channels created before channel photos existed
      // pick up their subject icon the next time the registry touches them.
      if (!hit.hasPhoto) patch.photoUrl = subjectPhotoFor(name);
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = now;
        await adminDb.collection('chatGroups').doc(hit.id).update(patch);
      }
    } else {
      const ref = await adminDb.collection('chatGroups').add({
        centreId: null,
        name,
        kind: 'tos_channel',
        audience: 'students' as ChannelAudience,
        commentsEnabled: true,
        subject: name,
        photoUrl: subjectPhotoFor(name),
        examTypes: [examKey],
        access: { mode: 'centre_default', thresholdPercent: null },
        createdBy: 'system',
        createdByRole: 'tos',
        createdAt: now,
        updatedAt: now,
        active: true,
      });
      bySubject.set(name.toUpperCase(), { id: ref.id, examTypes: [examKey], hasPhoto: true });
      created++;
    }
  }
  return { created, extended };
}

/** What creating subject channels from the TOS registry would do right now.
 *  Shared by the console preview (dry run) and the backfill, so the console
 *  button always shows exactly what will happen before anything is written. */
async function subjectChannelPlan(): Promise<{ toCreate: { subject: string; exams: string[] }[]; toExtend: { id: string; subject: string; exams: string[] }[] }> {
  const examsSnap = await adminDb.collection('examTypes').get();
  const channelsSnap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(300).get();
  const existing = new Map<string, { id: string; exams: Set<string> }>();
  channelsSnap.forEach((d) => {
    const v = d.data() as Record<string, unknown>;
    const subj = cleanStr(v?.subject, 60);
    if (!subj) return;
    existing.set(subj.toUpperCase(), { id: d.id, exams: new Set(Array.isArray(v.examTypes) ? (v.examTypes as unknown[]).map((x) => cleanStr(x, 40)) : []) });
  });
  const toCreate: { subject: string; exams: string[] }[] = [];
  const toExtend: { id: string; subject: string; exams: string[] }[] = [];
  examsSnap.forEach((d) => {
    const examKey = d.id.replace(/^exam-/, '');
    const raw = (d.data() as Record<string, unknown>)?.subjects;
    if (!Array.isArray(raw)) return;
    const names = Array.from(new Set(raw.map((s: unknown) => cleanStr(typeof s === 'object' && s ? (s as Record<string, unknown>).name : s, 60)).filter(Boolean)));
    for (const name of names) {
      const hit = existing.get(name.toUpperCase());
      if (!hit) {
        const entry = toCreate.find((c) => c.subject.toUpperCase() === name.toUpperCase());
        if (entry) entry.exams.push(examKey);
        else toCreate.push({ subject: name, exams: [examKey] });
      } else if (!hit.exams.has(examKey)) {
        hit.exams.add(examKey);
        const entry = toExtend.find((c) => c.id === hit.id);
        if (entry) entry.exams.push(examKey);
        else toExtend.push({ id: hit.id, subject: name, exams: [examKey] });
      }
    }
  });
  return { toCreate, toExtend };
}

export function registerChatRoutes(app: express.Express): void {
  // The chat home: the student's groups with unread counts and lock states.
  app.get('/api/student/chat/overview', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      const [centreChat, tosChat] = await Promise.all([getCentreChat(centreId), getTosChat()]);
      const stats = await sevenDayStats(caller.uid, centreId);
      let assess: ChatStats | null = null;
      const username = await usernameFor(caller.uid);

      const centreGroupsSnap = await adminDb.collection('chatGroups').where('centreId', '==', centreId).limit(50).get();
      const tosChannelSnap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(300).get();
      const docs = [...centreGroupsSnap.docs, ...tosChannelSnap.docs];

      const groups: any[] = [];
      for (const g of docs) {
        const group = loadGroupFromDoc(g);
        if (group.kind === 'tos_channel' && group.audience !== 'students') continue;
        // Personal chats are added by the personal loop below with the other
        // person's real name and photo; the centre-groups loop would add them
        // a second time with no name (personal docs carry no name), which
        // showed as the '?' circle in the chat list.
        if (group.kind === 'personal') continue;
        if (!studentInGroup(student.subjects, group)) continue;
        const gate = gateFor(group, centreChat, tosChat);
        // Batch 153: locked students still see their rooms, so unread and the
        // last message load the same way for everyone. Facility groups read
        // their one assessment-stats document lazily, shared across groups.
        const statsForGroup = gate.source === 'assessment'
          ? (assess || (assess = await assessmentStats(caller.uid, centreId)))
          : stats;
        const lock = lockState(gate, statsForGroup);
        const unread = await unreadFor(group.id, caller.uid, { seedIfNew: true });
        let last: any = null;
        const snap = await adminRtdb.ref(`chat/groups/${group.id}/messages`).limitToLast(1).get();
        snap.forEach((c) => {
          const v = c.val() || {};
          last = { text: cleanStr(v.text, 120), at: Number(v.at) || 0, removed: Boolean(v.removed), role: cleanStr(v.role, 20), fileKind: effectiveFileKind(v.fileKind, v.fileUrl) || (readMaterialRefValue(v.materialRef) ? 'material' : null) || (readAssessmentRefValue(v.assessmentRef) ? 'assessment' : null) || (readTimetableRefValue(v.timetableRef) ? 'timetable' : null) };
        });
        groups.push({
          id: group.id,
          name: group.name,
          kind: group.kind,
          subject: group.subject,
          photoUrl: group.photoUrl || null,
          unread,
          locked: lock.locked,
          thresholdPercent: lock.thresholdPercent,
          minSubjects: lock.minSubjects,
          myPercent: lock.myPercent,
          mySubjects: lock.mySubjects,
          lastMessage: last,
          canPost: group.kind !== 'announcements' && group.kind !== 'tos_channel',
        });
      }
      // One-to-one chats: every personal chat this student is in, named after
      // the other person by the platform's chat-name rule. Personal chats are
      // never gated, so their lock is always open.
      const personalSnap = await adminDb.collection('chatGroups')
        .where('members', 'array-contains', caller.uid).limit(100).get();
      const personalDocs: { id: string; other: string }[] = [];
      const otherUids: string[] = [];
      personalSnap.forEach((d) => {
        const v = d.data() as any;
        if (v.kind !== 'personal' || v.active === false) return;
        const members = Array.isArray(v.members) ? v.members.map((x: any) => cleanStr(x, 64)).filter(Boolean) : [];
        if (members.length !== 2 || !members.includes(caller.uid)) return;
        const other = members.find((m) => m !== caller.uid) as string;
        personalDocs.push({ id: d.id, other });
        otherUids.push(other);
      });
      const personalNames = await statusNamesFor(otherUids);
      for (const p of personalDocs) {
        const info = personalNames.get(p.other);
        const displayName = info ? (info.username || info.name || 'Chat') : 'Chat';
        const unread = await unreadFor(p.id, caller.uid, { seedIfNew: true });
        let last: any = null;
        const snap = await adminRtdb.ref(`chat/groups/${p.id}/messages`).limitToLast(1).get();
        snap.forEach((c) => {
          const v = c.val() || {};
          last = { text: cleanStr(v.text, 120), at: Number(v.at) || 0, removed: Boolean(v.removed), role: cleanStr(v.role, 20), fileKind: effectiveFileKind(v.fileKind, v.fileUrl) || (readMaterialRefValue(v.materialRef) ? 'material' : null) || (readAssessmentRefValue(v.assessmentRef) ? 'assessment' : null) || (readTimetableRefValue(v.timetableRef) ? 'timetable' : null) };
        });
        groups.push({
          id: p.id,
          name: displayName,
          kind: 'personal',
          subject: null,
          unread,
          locked: false,
          thresholdPercent: 0,
          minSubjects: 0,
          myPercent: stats.percent,
          mySubjects: stats.subjects,
          lastMessage: last,
          canPost: true,
          peerUid: p.other,
          peerUsername: info?.username || '',
          peerName: info?.name || '',
          peerAvatar: info?.avatar || '',
          peerRole: info?.role || '',
        });
      }
      // Everything with a recent message counts as delivered now: the
      // caller's app just pulled this list, so their senders see the double
      // tick the moment their app is open.
      const recentCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const deliverIds = groups.filter((g: any) => g.lastMessage && g.lastMessage.at >= recentCutoff).slice(0, 25).map((g: any) => g.id);
      await Promise.all(deliverIds.map((id: string) => markReadState(id, caller.uid, 'delivered')));

      groups.sort((a, b) => {
        const rank = (k: string) => (k === 'announcements' ? 0 : k === 'tos_channel' ? 1 : 2);
        const r = rank(a.kind) - rank(b.kind);
        if (r !== 0) return r;
        const at = a.lastMessage?.at || 0;
        const bt = b.lastMessage?.at || 0;
        if (at !== bt) return bt - at;
        return a.name.localeCompare(b.name);
      });

      res.json({
        ok: true,
        username,
        videosAllowed: centreChat.videosAllowed,
        paused: centreChat.paused,
        messageMaxChars: tosChat.messageMaxChars,
        myPercent: stats.percent,
        mySubjects: stats.subjects,
        minSubjects: tosChat.mockPracticeMinSubjects,
        groups,
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] overview failed');
    }
  });

  // Status home, piece 1 (read-only): the centre's active status updates,
  // split into new and already-seen for this viewer. Status data lives in the
  // Realtime Database under chat/status/{centreId}/{uid}/{statusId} and is
  // read ONLY here, like every other chat path. A status is active until its
  // stored expiresAt, which the poster's write sets from the lasts-hours
  // setting that was in force when it was posted: settings apply going
  // forward, nothing is rewritten in old statuses. The seen index lives at
  // chat/statusViews/{centreId}/{viewerUid}/{statusId} and is written by the
  // viewer route in a later piece, so until then nothing counts as seen.
  app.get('/api/student/chat/status/overview', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      // Every centre this student belongs to, not just the one they joined
      // first; statuses from all of them (plus TOS's own feed) make up the
      // overview. A centre whose plan has no chat contributes nothing.
      const memSnap = await adminDb.collection('memberships').where('uid', '==', caller.uid).limit(10).get();
      const centreIds: string[] = [];
      memSnap.forEach((d) => {
        const v = d.data() as any;
        const cid = cleanStr(v?.centreId, 120);
        const role = cleanStr(v?.role, 20);
        if (cid && ['student', ''].includes(role) && !centreIds.includes(cid)) centreIds.push(cid);
      });
      const activeCentreIds: string[] = [];
      for (const cid of centreIds) {
        const ent = await getCentreEntitlements(cid);
        if (ent.chat === true) activeCentreIds.push(cid);
      }
      if (!activeCentreIds.length) {
        return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      res.json(await statusOverviewCore(caller, activeCentreIds, { name: cleanStr(student.name, MAX_NAME_CHARS), username: await usernameFor(caller.uid), avatar: cleanStr(student.avatar, 400) }, { includeTos: true }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status overview failed');
    }
  });

  // Piece 2: posting a text status. The same preconditions as the overview,
  // then the stored settings decide everything: whether status is on at all,
  // whether text updates are allowed, how long the status lives (expiresAt is
  // fixed at post time from the setting in force then) and how many statuses
  // one student may post in a rolling 24 hours. Nothing is decided in a
  // screen and no cap lives in code.
  app.post('/api/student/chat/status', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) throw httpError(403, 'No facility is linked to this account.');
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      res.json(await statusPostCore(caller, centreId, body));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status post failed');
    }
  });

  // Piece 4: media uploads for statuses. Same preconditions as posting; the
  // kind's stored setting decides the cap, and the video length is checked
  // against maxVideoSeconds before anything is stored. The upload returns a
  // Cloudinary URL that the status POST then verifies belongs to this app.
  app.post('/api/student/chat/status/upload', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) throw httpError(403, 'No facility is linked to this account.');
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      res.json(await statusUploadCore(caller, centreId, body));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status upload failed');
    }
  });

  // Upload authorization for the direct browser-to-hosting upload the media
  // composer uses; the stored settings decide every cap, checked here.
  app.post('/api/student/chat/status/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) throw httpError(403, 'No facility is linked to this account.');
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      res.json(await statusUploadConfigCore(caller, centreId, body));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status upload config failed');
    }
  });

  // Piece 3: viewing statuses. One endpoint returns one person's active
  // statuses; the viewer marks them seen (POST seen) and may reply (POST
  // reply). Every route re-checks membership, the chat entitlement and the
  // stored status settings; nothing is decided in a screen.
  app.get('/api/student/chat/status/user/:uid', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      let centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      // A status may live in any centre the caller belongs to, or in TOS's
      // own feed; the request names the centre it came from.
      const requestedCentre = cleanStr(String((req.query || {}).centreId || ''), 120);
      if (requestedCentre && requestedCentre !== centreId) {
        if (requestedCentre !== TOS_STATUS_CENTRE) {
          await requireMembership(caller, requestedCentre);
          const otherEnt = await getCentreEntitlements(requestedCentre);
          if (otherEnt.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
        }
        centreId = requestedCentre;
      } else {
        await requireMembership(caller, centreId);
        const entitlements = await getCentreEntitlements(centreId);
        if (entitlements.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      const ownerUid = cleanStr(req.params?.uid, 64);
      if (!ownerUid) return res.status(400).json({ error: 'Which status is this?' });
      res.json(await statusUserCore(caller, centreId, ownerUid, cleanStr(student.name, MAX_NAME_CHARS), await usernameFor(caller.uid)));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status user failed');
    }
  });

  // Marking a status seen. Idempotent per viewer: the first view writes the
  // seen index and bumps the owner's seen counter, later ones change nothing.
  app.post('/api/student/chat/status/seen', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      let centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      // A status may live in any centre the caller belongs to, or in TOS's
      // own feed; the request names the centre it came from.
      const requestedCentre = cleanStr(String((req.query || {}).centreId || ''), 120);
      if (requestedCentre && requestedCentre !== centreId) {
        if (requestedCentre !== TOS_STATUS_CENTRE) {
          await requireMembership(caller, requestedCentre);
          const otherEnt = await getCentreEntitlements(requestedCentre);
          if (otherEnt.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
        }
        centreId = requestedCentre;
      } else {
        await requireMembership(caller, centreId);
        const entitlements = await getCentreEntitlements(centreId);
        if (entitlements.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      res.json(await statusSeenCore(caller, centreId, body, { name: cleanStr(student.name, MAX_NAME_CHARS), username: await usernameFor(caller.uid) }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status seen failed');
    }
  });

  // Replying to a status. Replies live with the status, and only the owner
  // reads them back, so the reply rides the same preconditions as viewing:
  // membership, entitlement, and the stored allowReplies setting in force
  // right now. The reply length uses the chat message cap, and posting
  // shares the chat rate limit so replies cannot be used to flood.
  app.post('/api/student/chat/status/reply', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      let centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      // A status may live in any centre the caller belongs to, or in TOS's
      // own feed; the request names the centre it came from.
      const requestedCentre = cleanStr(String((req.query || {}).centreId || ''), 120);
      if (requestedCentre && requestedCentre !== centreId) {
        if (requestedCentre !== TOS_STATUS_CENTRE) {
          await requireMembership(caller, requestedCentre);
          const otherEnt = await getCentreEntitlements(requestedCentre);
          if (otherEnt.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
        }
        centreId = requestedCentre;
      } else {
        await requireMembership(caller, centreId);
        const entitlements = await getCentreEntitlements(centreId);
        if (entitlements.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      res.json(await statusReplyCore(caller, centreId, body, { name: cleanStr(student.name, MAX_NAME_CHARS), username: await usernameFor(caller.uid), role: 'student' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status reply failed');
    }
  });

  // Loving a status: one tap on, one tap off, stored per person with the
  // status so the owner sees who loved it.
  app.post('/api/student/chat/status/love', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      let centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      const requestedCentre = cleanStr(String((req.query || {}).centreId || ''), 120);
      if (requestedCentre && requestedCentre !== centreId) {
        if (requestedCentre !== TOS_STATUS_CENTRE) {
          await requireMembership(caller, requestedCentre);
          const otherEnt = await getCentreEntitlements(requestedCentre);
          if (otherEnt.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
        }
        centreId = requestedCentre;
      } else {
        await requireMembership(caller, centreId);
        const entitlements = await getCentreEntitlements(centreId);
        if (entitlements.chat !== true) return res.status(403).json({ error: 'Chat is not part of your facility\u2019s plan yet.' });
      }
      res.json(await statusLoveCore(caller, centreId, body, { name: cleanStr(student.name, MAX_NAME_CHARS), username: await usernameFor(caller.uid) }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] status love failed');
    }
  });

  // ---------------------------------------------------------------------------
  // TOS status: the platform's own feed. It lives in the same status engine
  // under the reserved centre id '__tos__', so the stored settings, the
  // limits and expiry all apply unchanged. Only TOS staff may post here;
  // every student's overview merges this feed into their centre feeds.
  // ---------------------------------------------------------------------------

  app.get('/api/tos/chat/status/overview', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusOverviewCore(caller, [TOS_STATUS_CENTRE], { name: 'TOS', username: '' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status overview failed');
    }
  });

  app.post('/api/tos/chat/status', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusPostCore(caller, TOS_STATUS_CENTRE, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status post failed');
    }
  });

  app.post('/api/tos/chat/status/upload', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusUploadCore(caller, TOS_STATUS_CENTRE, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status upload failed');
    }
  });

  app.post('/api/tos/chat/status/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusUploadConfigCore(caller, TOS_STATUS_CENTRE, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status upload config failed');
    }
  });

  app.get('/api/tos/chat/status/user/:uid', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      const ownerUid = cleanStr(req.params?.uid, 64);
      if (!ownerUid) throw httpError(400, 'Which status is this?');
      res.json(await statusUserCore(caller, TOS_STATUS_CENTRE, ownerUid, 'TOS', ''));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status user failed');
    }
  });

  app.post('/api/tos/chat/status/seen', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusSeenCore(caller, TOS_STATUS_CENTRE, req.body || {}, { name: 'TOS', username: '' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status seen failed');
    }
  });

  app.post('/api/tos/chat/status/reply', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusReplyCore(caller, TOS_STATUS_CENTRE, req.body || {}, { name: 'TOS', username: '' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status reply failed');
    }
  });

  app.post('/api/tos/chat/status/love', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      res.json(await statusLoveCore(caller, TOS_STATUS_CENTRE, req.body || {}, { name: 'TOS', username: '' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status love failed');
    }
  });

  app.post('/api/tos/chat/status/delete', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'TOS staff only.');
      const statusId = cleanStr(String((req.body || {}).statusId || ''), 64);
      if (!statusId) throw httpError(400, 'Which status is this?');
      await adminRtdb.ref(`chat/status/${TOS_STATUS_CENTRE}/${caller.uid}/${statusId}`).remove();
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos status delete failed');
    }
  });

  // ---------------------------------------------------------------------------
  // Staff status (ST1): admins and tutors post to their centre's status and
  // view students' updates under the same stored settings and the same limits
  // students have. Their updates land in the same centre-wide list students
  // see, and the shared status engine keeps every rule in one place.
  // ---------------------------------------------------------------------------

  app.get('/api/centre/chat/status/overview', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      res.json(await statusOverviewCore(caller, [centreId], await staffDisplayProfile(caller)));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status overview failed');
    }
  });

  app.post('/api/centre/chat/status', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      res.json(await statusPostCore(caller, centreId, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status post failed');
    }
  });

  app.post('/api/centre/chat/status/upload', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      res.json(await statusUploadCore(caller, centreId, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status upload failed');
    }
  });

  app.post('/api/centre/chat/status/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      res.json(await statusUploadConfigCore(caller, centreId, req.body || {}));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status upload config failed');
    }
  });

  app.get('/api/centre/chat/status/user/:uid', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      const ownerUid = cleanStr(req.params?.uid, 64);
      if (!ownerUid) throw httpError(400, 'Which status is this?');
      res.json(await statusUserCore(caller, centreId, ownerUid, await staffDisplayName(caller), '', { callerIsStaff: true }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status user failed');
    }
  });

  app.post('/api/centre/chat/status/seen', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await staffStatusContext(caller, centreId);
      res.json(await statusSeenCore(caller, centreId, req.body || {}, { name: await staffDisplayName(caller), username: '' }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status seen failed');
    }
  });

  app.post('/api/centre/chat/status/reply', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const staffCtx = await staffStatusContext(caller, centreId);
      res.json(await statusReplyCore(caller, centreId, req.body || {}, { name: await staffDisplayName(caller), username: '', role: staffCtx.role }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status reply failed');
    }
  });

  app.post('/api/centre/chat/status/love', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const staffCtx = await staffStatusContext(caller, centreId);
      res.json(await statusLoveCore(caller, centreId, req.body || {}, { name: await staffDisplayName(caller), username: '', role: staffCtx.role }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff status love failed');
    }
  });

  // Paged history for one group. Batch 153: a locked student still reads the
  // room; the lock rides in the response and the client locks the composer
  // and opens the lock splash from the comment button.
  // ---------------------------------------------------------------------------
  // Personal chats and friend requests. Opening a one-to-one chat enforces the
  // platform rules: inside one centre everyone can chat with everyone, with no
  // request of any kind; across centres it is students only, and only with an
  // accepted friend request; staff never chat across centres. Friend requests
  // start from a leaderboard username, which is the one place students see
  // students from other centres outside the TOS channels.
  // ---------------------------------------------------------------------------
  app.post('/api/student/chat/personal', async (req, res) => {
    try {
      const caller = getCaller(req);
      const { centreId } = await studentChatBase(caller);
      const centreChat = await getCentreChat(centreId);
      if (centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      res.json(await openPersonalCore(caller, { role: 'student', centreId, targetUid: String((req.body || {}).uid || '') }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] personal open failed');
    }
  });

  app.post('/api/centre/chat/personal', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      }
      const centreChat = await getCentreChat(centreId);
      if (centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      res.json(await openPersonalCore(caller, { role: 'staff', centreId, targetUid: String(body.uid || '') }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff personal open failed');
    }
  });

  app.get('/api/student/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      await studentChatBase(caller);
      res.json({ ok: true, settings: await chatSettingsFor(caller.uid) });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] settings read failed');
    }
  });

  app.post('/api/student/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      await studentChatBase(caller);
      const body = req.body || {};
      const friendRequests = cleanStr(body.friendRequests, 16);
      const messages = cleanStr(body.messages, 16);
      if (friendRequests && !CHAT_FRIEND_REQUEST_CHOICES.includes(friendRequests)) {
        throw httpError(400, 'That friend-request choice is not one of the options.');
      }
      if (messages && !CHAT_MESSAGE_CHOICES.includes(messages)) {
        throw httpError(400, 'That messaging choice is not one of the options.');
      }
      const current = await chatSettingsFor(caller.uid);
      const next: ChatSettings = {
        friendRequests: friendRequests || current.friendRequests,
        messages: messages || current.messages,
      };
      await adminDb.collection('chatSettings').doc(caller.uid).set({ ...next, updatedAt: new Date().toISOString() }, { merge: true });
      res.json({ ok: true, settings: next });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] settings save failed');
    }
  });

  // Batch 157: staff members (facility admins and tutors) carry the same two
  // personal chat choices as students, stored on their own record in the same
  // chatSettings collection, so each person's choice is theirs alone. Their
  // choices govern who may open a chat WITH them; the pass that lets staff
  // message their facility's students is a separate rule, not a setting.
  app.get('/api/staff/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      }
      res.json({ ok: true, settings: await chatSettingsFor(caller.uid) });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff settings read failed');
    }
  });

  app.post('/api/staff/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      }
      const friendRequests = cleanStr(body.friendRequests, 16);
      const messages = cleanStr(body.messages, 16);
      if (friendRequests && !CHAT_FRIEND_REQUEST_CHOICES.includes(friendRequests)) {
        throw httpError(400, 'That friend-request choice is not one of the options.');
      }
      if (messages && !CHAT_MESSAGE_CHOICES.includes(messages)) {
        throw httpError(400, 'That messaging choice is not one of the options.');
      }
      const current = await chatSettingsFor(caller.uid);
      const next: ChatSettings = {
        friendRequests: friendRequests || current.friendRequests,
        messages: messages || current.messages,
      };
      await adminDb.collection('chatSettings').doc(caller.uid).set({ ...next, updatedAt: new Date().toISOString() }, { merge: true });
      res.json({ ok: true, settings: next });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff settings save failed');
    }
  });

  app.post('/api/student/chat/friends/request', async (req, res) => {
    try {
      const caller = getCaller(req);
      const { centreId } = await studentChatBase(caller);
      const uname = cleanStr((req.body || {}).username, 16);
      if (!uname) throw httpError(400, 'Type the username to add.');
      let snap = await adminDb.collection('usernames').where('username', '==', uname).limit(1).get();
      if (snap.empty && uname.toLowerCase() !== uname) {
        snap = await adminDb.collection('usernames').where('username', '==', uname.toLowerCase()).limit(1).get();
      }
      if (snap.empty) throw httpError(404, 'No student uses that username on the leaderboard.');
      const targetUid = cleanStr(snap.docs[0].data()?.studentId, 64);
      if (!targetUid || targetUid === caller.uid) throw httpError(404, 'No student uses that username on the leaderboard.');
      const target = await chatTargetInfo(targetUid);
      if (!target || !target.isStudent) throw httpError(404, 'No student uses that username on the leaderboard.');
      const targetCentre = target.centres[0] || '';
      if (!targetCentre || targetCentre === centreId) {
        throw httpError(400, 'You can already chat with students in your facility. Start a chat with them instead.');
      }
      // The target's own privacy choice decides whether this request may
      // even be sent, checked here on the server. Batch 157: only "everyone"
      // accepts a request; the retired centre/class choices migrated to
      // "nobody" on read, so this one check covers every stored value.
      const targetSettings = await chatSettingsFor(targetUid);
      if (targetSettings.friendRequests === 'nobody') {
        throw httpError(403, `${target.username} is not accepting friend requests right now.`);
      }
      const docRef = adminDb.collection('chatFriendRequests').doc(pairId('fr', caller.uid, targetUid));
      const existing = await docRef.get();
      if (existing.exists) {
        const d = existing.data() as any;
        if (d?.status === 'accepted') throw httpError(409, 'You are already friends.');
        if (d?.status === 'pending' && cleanStr(d?.fromUid, 64) === caller.uid) {
          return res.json({ ok: true, status: 'pending', already: true });
        }
        if (d?.status === 'pending' && cleanStr(d?.toUid, 64) === caller.uid) {
          // They asked first, so this request answers theirs.
          await docRef.set({ status: 'accepted', respondedAt: new Date().toISOString() }, { merge: true });
          return res.json({ ok: true, status: 'accepted' });
        }
      }
      const now = new Date().toISOString();
      await docRef.set({
        fromUid: caller.uid,
        fromCentreId: centreId,
        fromUsername: await usernameFor(caller.uid),
        toUid: targetUid,
        toCentreId: targetCentre,
        toUsername: target.username,
        status: 'pending',
        createdAt: existing.exists ? cleanStr((existing.data() as any)?.createdAt, 40) || now : now,
        respondedAt: null,
      }, { merge: true });
      res.json({ ok: true, status: 'pending' });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] friend request failed');
    }
  });

  app.post('/api/student/chat/friends/respond', async (req, res) => {
    try {
      const caller = getCaller(req);
      await studentChatBase(caller);
      const body = req.body || {};
      const requestId = cleanStr(body.requestId, 80);
      const action = body.action === 'accept' ? 'accept' : body.action === 'decline' ? 'decline' : '';
      if (!requestId || !action) throw httpError(400, 'Choose a request and what to do with it.');
      const ref = adminDb.collection('chatFriendRequests').doc(requestId);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That request is not there anymore.');
      const d = snap.data() as any;
      if (cleanStr(d?.toUid, 64) !== caller.uid) throw httpError(403, 'Only the person who received this request can respond.');
      if (d?.status !== 'pending') throw httpError(409, 'That request has already been answered.');
      await ref.set({ status: action === 'accept' ? 'accepted' : 'declined', respondedAt: new Date().toISOString() }, { merge: true });
      res.json({ ok: true, status: action === 'accept' ? 'accepted' : 'declined' });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] friend response failed');
    }
  });

  app.get('/api/student/chat/friends', async (req, res) => {
    try {
      const caller = getCaller(req);
      res.json(await friendsListFor(caller));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] friends list failed');
    }
  });

  // Batch 155: the profile card behind a tapped name in a channel or group.
  app.get('/api/student/chat/member-profile', async (req, res) => {
    try {
      const caller = getCaller(req);
      res.json(await memberProfileFor(caller, String((req.query || {}).uid || '')));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] member profile failed');
    }
  });

  app.get('/api/student/chat/directory', async (req, res) => {
    try {
      const caller = getCaller(req);
      const { centreId } = await studentChatBase(caller);
      const dir = await chatDirectoryFor(centreId, caller.uid);
      res.json(dir);
    } catch (error: any) {
      handleRouteError(res, error, '[chat] student directory failed');
    }
  });

  // The Cloudinary upload config for staff chat attachments. Same folder and
  // caps as the student route; the entitlements and membership checks apply.
  app.get('/api/centre/chat/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      }
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(503, 'File sharing is not configured yet.');
      res.json({ ok: true, cloud, preset, folder: 'tos/chat' });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff upload config failed');
    }
  });

  app.get('/api/centre/chat/directory', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) {
        throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      }
      res.json(await chatDirectoryFor(centreId, caller.uid, { staffCaller: true }));
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff directory failed');
    }
  });

  app.get('/api/student/chat/groups/:id/messages', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), false);
      // Batch 161: the live head check. One read of the room's meta node
      // tells the app whether anything changed, so a new message lands in
      // about two seconds without re-reading every message on each tick.
      if (req.query.headOnly === '1') {
        const meta = await readMeta(ctx.group.id);
        return res.json({ ok: true, head: meta.msgCount + ':' + meta.pruned });
      }
      const tosChat = await getTosChat();
      const limit = clampInt(req.query.limit, 1, MAX_PAGE, DEFAULT_PAGE);
      const before = Math.floor(Number(req.query.before) || 0);
      await pruneOld(ctx.group, tosChat.retentionDays);
      let q = adminRtdb.ref(`chat/groups/${ctx.group.id}/messages`).orderByChild('at');
      if (before > 0) q = q.endBefore(before);
      const snap = await q.limitToLast(limit).get();
      const messages: any[] = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        messages.push({
          id: c.key,
          uid: cleanStr(v.uid, 64),
          username: cleanStr(v.username, 16),
          role: cleanStr(v.role, 20),
          text: String(v.text ?? '').slice(0, tosChat.messageMaxChars),
          photoUrl: typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileUrl: typeof v.fileUrl === 'string' ? v.fileUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileName: typeof v.fileName === 'string' ? cleanStr(v.fileName, 120) : null,
          fileKind: typeof v.fileKind === 'string' ? cleanStr(v.fileKind, 20) : null,
          fileSize: Math.max(0, Math.round(Number(v.fileSize) || 0)) || null,
          at: Number(v.at) || 0,
          removed: Boolean(v.removed),
          forwardedFrom: typeof v.forwardedFrom === 'string' ? cleanStr(v.forwardedFrom, 80) : null,
          replyTo: v.replyTo && typeof v.replyTo === 'object' ? { id: cleanStr(v.replyTo.id, 128), username: cleanStr(v.replyTo.username, 16), excerpt: String(v.replyTo.excerpt ?? '').slice(0, 140) } : null,
          // Batch 260: a mirrored status reply carries the status it answers
          // through to the app, so the thread can quote it at the head of
          // the message.
          statusReply: v.statusReply && typeof v.statusReply === 'object' ? {
            ownerName: cleanStr(v.statusReply.ownerName, MAX_NAME_CHARS),
            ownerUsername: cleanStr(v.statusReply.ownerUsername, 16),
            kind: cleanStr(v.statusReply.kind, 10) || 'text',
            text: String(v.statusReply.text ?? '').slice(0, 120),
            bg: typeof v.statusReply.bg === 'string' ? v.statusReply.bg.slice(0, 9) : '',
            photoUrl: typeof v.statusReply.photoUrl === 'string' ? v.statusReply.photoUrl.slice(0, 2000) : null,
            videoUrl: typeof v.statusReply.videoUrl === 'string' ? v.statusReply.videoUrl.slice(0, 2000) : null,
            // Batch 278: the ids the chat needs to open the status this
            // reply answers.
            statusId: cleanStr(v.statusReply.statusId, 64),
            ownerUid: cleanStr(v.statusReply.ownerUid, 64),
          } : null,
          // Batch 930: a study material reference rides with its snapshot.
          materialRef: readMaterialRefValue(v.materialRef),
          // Batch 932: assessment and timetable references ride the same way.
          assessmentRef: readAssessmentRefValue(v.assessmentRef),
          timetableRef: readTimetableRefValue(v.timetableRef),
          reactions: sanitizeReactions(v.reactions),
          mine: v.uid === caller.uid,
        });
      });
      messages.reverse(); // oldest first for a chat timeline
      // The room was open on screen: record the caller's receipts, then
      // read everyone's back so their own messages carry live ticks.
      await markReadState(ctx.group.id, caller.uid, 'seen');
      const readStates = await loadReadStates(ctx.group.id);
      const otherUids = (ctx.group.members || []).filter((u: string) => u !== caller.uid);
      // Batch 278: a member's messages in the loaded window prove the room
      // was open by then, so old conversations tick from the reply history
      // instead of freezing at the lone grey tick. Batch 280: every message
      // of theirs counts, not just their first, so the later turns of a
      // back-and-forth chat tick too.
      const memberMsgAts: Record<string, number[]> = {};
      messages.forEach((m) => { if (!m.mine && m.uid && m.at > 0) { const arr = memberMsgAts[m.uid]; if (arr) arr.push(m.at); else memberMsgAts[m.uid] = [m.at]; } });
      messages.forEach((m) => { if (m.mine) m.status = tickFor(m.at, readStates, caller.uid, otherUids, memberMsgAts); });
      // Channel posts show a Comments button with a live count, so count the
      // stored comments per post in one read.
      if (ctx.group.kind === 'tos_channel') {
        try {
          const all = await adminRtdb.ref(`chat/channelComments/${ctx.group.id}`).get();
          const counts = new Map<string, number>();
          all.forEach((post) => {
            let n = 0;
            post.forEach(() => { n += 1; });
            counts.set(post.key as string, n);
          });
          for (const m of messages) (m as any).commentCount = counts.get(m.id) || 0;
        } catch { /* counts stay blank rather than breaking the read */ }
      }
      const meta = await readMeta(ctx.group.id);
      const read = await lastReadCount(ctx.group.id, caller.uid);
      res.json({
        ok: true,
        head: meta.msgCount + ':' + meta.pruned,
        locked: ctx.lock.locked,
        useGate: ctx.lock.useGate,
        thresholdPercent: ctx.lock.thresholdPercent,
        minSubjects: ctx.lock.minSubjects,
        myPercent: ctx.lock.myPercent,
        mySubjects: ctx.lock.mySubjects,
        groupName: ctx.group.name,
        kind: ctx.group.kind,
        canPost: ctx.group.kind !== 'announcements' && (ctx.group.kind !== 'tos_channel' || ctx.group.allowStudentPosts === true),
        videosAllowed: ctx.isTosChannel ? false : ctx.centreChat.videosAllowed,
        photoMaxKb: tosChat.photoMaxKb,
        filesMaxMb: ctx.isTosChannel ? 0 : ctx.centreChat.filesMaxMb,
        commentsEnabled: ctx.isTosChannel ? (ctx.group as any).commentsEnabled === true : false,
        messageMaxChars: tosChat.messageMaxChars,
        messages,
        unread: Math.max(0, meta.msgCount - meta.pruned - read),
        meta,
        myLastReadCount: read,
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] messages read failed');
    }
  });

  // Posting. Announcements groups and the TOS channel are read-only for
  // students; mutes, the gate and the rate limit all re-check here.
  app.post('/api/student/chat/groups/:id/messages', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), true);
      if (ctx.group.kind === 'announcements') throw httpError(403, 'Only your facility can post in Announcements.');
      // Batch 151: a channel opens posting to its members only when TOS
      // turned the switch on; announcement-only channels stay shut.
      if (ctx.group.kind === 'tos_channel' && ctx.group.allowStudentPosts !== true) throw httpError(403, 'You cannot post in this channel.');
      if (ctx.lock.locked) {
        throw httpError(403, JSON.stringify({ locked: true, myPercent: ctx.lock.myPercent, thresholdPercent: ctx.lock.thresholdPercent, mySubjects: ctx.lock.mySubjects, minSubjects: ctx.lock.minSubjects }));
      }
      if (ctx.centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const mute = await mutedUntil(caller.uid, ctx.centreId);
      if (mute) {
        const days = Math.max(1, Math.ceil((mute - Date.now()) / DAY_MS));
        throw httpError(403, `You have been muted from this facility's chats for ${days} more day${days === 1 ? '' : 's'}.`);
      }
      const username = await usernameFor(caller.uid);
      if (!username) throw httpError(403, 'Set your username in your profile before using chat.');
      const tosChat = await getTosChat();
      const body = req.body || {};
      const text = String(body.text ?? '').replace(/\s+$/g, '');
      const photoUrl = typeof body.photoUrl === 'string' && body.photoUrl.trim()
        ? body.photoUrl.trim().slice(0, MAX_PHOTO_URL_CHARS)
        : null;
      // A generic attachment (video, PDF, anything a photo is not). It is
      // uploaded straight to hosting by the browser; the server checks where
      // the URL points and its real size before the message goes out.
      let fileUrl: string | null = null;
      let fileName: string | null = null;
      let fileKind: string | null = null;
      let fileSize: number | null = null;
      if (typeof body.fileUrl === 'string' && body.fileUrl.trim()) {
        const url = body.fileUrl.trim().slice(0, MAX_PHOTO_URL_CHARS);
        const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
        if (!cloud || !url.startsWith(`https://res.cloudinary.com/${cloud}/`)) throw httpError(400, 'Upload the file through this app first.');
        await verifyChatFileSize(url, ctx.centreChat.filesMaxMb);
        fileUrl = url;
        fileName = cleanStr(String(body.fileName ?? ''), 120) || 'File';
        fileKind = cleanStr(String(body.fileKind ?? ''), 20) || 'file';
        fileSize = Math.max(0, Math.round(Number(body.fileSize) || 0)) || null;
      }
      // Video is the one media a facility gates: off until they turn it on.
      if (fileUrl && (fileKind === 'video' || VIDEO_URL_RE.test(fileUrl)) && !ctx.centreChat.videosAllowed) {
        throw httpError(403, 'Your facility has turned video sharing off.');
      }
      if (!text && !photoUrl && !fileUrl) throw httpError(400, 'Write a message first.');
      if (text.length > tosChat.messageMaxChars) throw httpError(400, `Messages can be up to ${tosChat.messageMaxChars} characters.`);
      // Batch 151: pull-off. On a channel with a pull-off window, a member
      // must leave that gap between their own posts. The clock reads this
      // channel's message store right here, so no screen setting can dodge it.
      // Batch 155: the pull-off that governs is the channel's own when it set
      // one, the TOS-wide one when the channel follows the global setting, and
      // none at all when the channel is explicitly exempt.
      const rawPull = channelPullOff(ctx.group.pullOffMinutes);
      const effectivePull = rawPull === -1 ? 0 : (rawPull > 0 ? rawPull : Math.max(0, Math.round(Number(tosChat.globalPullOffMinutes) || 0)));
      if (ctx.group.kind === 'tos_channel' && effectivePull > 0) {
        const lastSnap = await adminRtdb.ref(`chat/groups/${ctx.group.id}/messages`).orderByChild('uid').equalTo(caller.uid).limitToLast(1).get();
        let lastAt = 0;
        lastSnap.forEach((c) => { lastAt = Math.max(lastAt, Number((c.val() || {}).at) || 0); });
        const waitMs = effectivePull * 60000 - (Date.now() - lastAt);
        if (lastAt > 0 && waitMs > 0) {
          const mins = Math.ceil(waitMs / 60000);
          const wait = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} minute${mins === 1 ? '' : 's'}`;
          throw httpError(429, `Pull-off is on in this channel: wait ${wait} before posting here again.`);
        }
      }
      const replyTo = await buildReplyTo(ctx.group.id, body.replyTo);
      const extras = replyTo ? { replyTo } : undefined;
      const fileExtras = fileUrl ? { fileUrl, fileName, fileKind, fileSize } : {};
      const saved = await writeMessage(ctx.group, { uid: caller.uid, username, role: 'student' }, text.slice(0, tosChat.messageMaxChars), photoUrl, { ...(extras || {}), ...fileExtras });
      const meta = await readMeta(ctx.group.id);
      // Batch 160: the saved message rides back with its real tick, so the
      // composer never paints a double tick for a message nobody has received
      // yet. An offline reader stays single-tick from the first paint.
      const savedStates = await loadReadStates(ctx.group.id);
      const savedOthers = (ctx.group.members || []).filter((u: string) => u && u !== caller.uid);
      const savedStatus = tickFor(saved.at, savedStates, caller.uid, savedOthers);
      // Batch 109: the saved message rides back with the response, so the
      // composer swaps its optimistic copy for the real one instead of
      // re-merging the page with the optimistic copy still in the list
      // (that re-merge is what made sent messages read as duplicated).
      res.json({
        ok: true,
        meta,
        message: {
          id: saved.id,
          uid: caller.uid,
          username,
          role: 'student',
          text: text.slice(0, tosChat.messageMaxChars),
          photoUrl: photoUrl || null,
          fileUrl: fileUrl || null,
          fileName: fileName || null,
          fileKind: fileKind || null,
          fileSize: fileSize || null,
          at: saved.at,
          removed: false,
          mine: true,
          status: savedStatus,
        },
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] post failed');
    }
  });

  // Marking a group read. The counter can only move up to the current count.
  app.post('/api/student/chat/groups/:id/read', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), false);
      const meta = await readMeta(ctx.group.id);
      const max = Math.max(0, meta.msgCount - meta.pruned);
      const value = clampInt(req.body?.lastReadCount, 0, max, 0);
      await adminRtdb.ref(`chat/groups/${ctx.group.id}/counters/${caller.uid}`).set({ lastReadCount: value, at: ServerValue.TIMESTAMP });
      res.json({ ok: true, lastReadCount: value });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] read marker failed');
    }
  });

  // A student reports a message. The report goes to the centre only; the
  // reporter gets a confirmation and nothing about what happens next.
  // Reactions inside a group: one emoji per person per message.
  app.post('/api/student/chat/groups/:id/messages/:msgId/react', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), false);
      if (ctx.lock.locked) throw httpError(403, JSON.stringify({ locked: true, myPercent: ctx.lock.myPercent, thresholdPercent: ctx.lock.thresholdPercent, mySubjects: ctx.lock.mySubjects, minSubjects: ctx.lock.minSubjects }));
      const emoji = sanitizeEmoji(req.body?.emoji);
      if (!emoji) throw httpError(400, 'Pick a reaction from the list.');
      await toggleReaction(ctx.group.id, String(req.params.msgId || ''), caller.uid, emoji);
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] react failed');
    }
  });

  // Starred messages: a private copy per student, so a favourite keeps its text
  // even after the group's retention window removes the original.
  app.get('/api/student/chat/starred', async (req, res) => {
    try {
      const caller = getCaller(req);
      const snap = await adminRtdb.ref(`chat/starred/${caller.uid}`).get();
      const items: any[] = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        items.push({
          key: c.key,
          groupId: cleanStr(v.groupId, 120),
          groupName: cleanStr(v.groupName, 80),
          msgId: cleanStr(v.msgId, 128),
          username: cleanStr(v.username, 16),
          role: cleanStr(v.role, 20),
          text: String(v.text ?? '').slice(0, 2000),
          photoUrl: typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          at: Number(v.at) || 0,
          starredAt: Number(v.starredAt) || 0,
        });
      });
      items.sort((a, b) => b.starredAt - a.starredAt);
      res.json({ ok: true, items });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] starred read failed');
    }
  });

  app.post('/api/student/chat/starred', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const groupId = cleanStr(body.groupId, 120);
      const msgId = cleanStr(body.msgId, 128);
      if (!groupId || !msgId) throw httpError(400, 'Which message should be saved?');
      const ctx = await studentGroupContext(caller, groupId, false);
      const v = await loadMessage(ctx.group.id, msgId);
      if (v.removed) throw httpError(404, 'That message is no longer available.');
      const key = `${ctx.group.id}__${msgId}`;
      await adminRtdb.ref(`chat/starred/${caller.uid}/${key}`).set({
        groupId: ctx.group.id,
        groupName: cleanStr(ctx.group.name, 80),
        msgId,
        username: cleanStr(v.username, 16),
        role: cleanStr(v.role, 20),
        text: String(v.text ?? '').slice(0, 2000),
        photoUrl: typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
        at: Number(v.at) || 0,
        starredAt: ServerValue.TIMESTAMP,
      });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] star failed');
    }
  });

  app.post('/api/student/chat/starred/unstar', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const groupId = cleanStr(body.groupId, 120);
      const msgId = cleanStr(body.msgId, 128);
      if (!groupId || !msgId) throw httpError(400, 'Which message should be removed from favourites?');
      await adminRtdb.ref(`chat/starred/${caller.uid}/${groupId}__${msgId}`).set(null);
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] unstar failed');
    }
  });

  // Forwarding: a fresh copy of one message into another group the student can
  // post in. Every check a normal post goes through applies here too, and the
  // rate limit counts it like any other message.
  app.post('/api/student/chat/forward', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const fromId = cleanStr(body.fromGroupId, 120);
      const toId = cleanStr(body.toGroupId, 120);
      const msgId = cleanStr(body.msgId, 128);
      if (!fromId || !toId || !msgId) throw httpError(400, 'Choose a message and a group to forward it to.');
      const fromCtx = await studentGroupContext(caller, fromId, false);
      const v = await loadMessage(fromCtx.group.id, msgId);
      if (v.removed) throw httpError(404, 'That message is no longer available.');
      const toCtx = await studentGroupContext(caller, toId, true);
      if (toCtx.group.kind === 'announcements') throw httpError(403, 'Only your facility can post in Announcements.');
      if (toCtx.group.kind === 'tos_channel') throw httpError(403, 'You cannot post in this channel.');
      if (toCtx.centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const mute = await mutedUntil(caller.uid, toCtx.centreId);
      if (mute) {
        const days = Math.max(1, Math.ceil((mute - Date.now()) / DAY_MS));
        throw httpError(403, `You have been muted from this facility's chats for ${days} more day${days === 1 ? '' : 's'}.`);
      }
      const username = await usernameFor(caller.uid);
      if (!username) throw httpError(403, 'Set your username in your profile before using chat.');
      const tosChat = await getTosChat();
      const text = String(v.text ?? '').slice(0, tosChat.messageMaxChars);
      const photoUrl = typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null;
      if (!text && !photoUrl) throw httpError(400, 'Nothing to forward.');
      await writeMessage(toCtx.group, { uid: caller.uid, username, role: 'student' }, text, photoUrl, {
        forwardedFrom: cleanStr(fromCtx.group.name, 80),
      });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] forward failed');
    }
  });

  // Deleting your own message from a group.
  app.post('/api/student/chat/groups/:id/messages/:msgId/remove', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), false);
      if (ctx.lock.locked) throw httpError(403, 'Open the group to manage your messages.');
      const msgRef = adminRtdb.ref(`chat/groups/${ctx.group.id}/messages/${cleanStr(String(req.params.msgId || ''), 128)}`);
      const snap = await msgRef.get();
      const v = snap.val();
      if (!v) throw httpError(404, 'That message is no longer available.');
      if (v.uid !== caller.uid) throw httpError(403, 'You can only delete your own messages.');
      if (v.removed) return res.json({ ok: true });
      // Total removal: the message disappears for everyone, sender and
      // receivers alike, instead of leaving a "removed" placeholder.
      await msgRef.remove();
      const metaRef = adminRtdb.ref(`chat/groups/${ctx.group.id}/meta`);
      await metaRef.transaction((m: any) => ({ ...(m || {}), msgCount: Math.max(0, (Number(m?.msgCount) || 0) - 1) }));
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] student remove failed');
    }
  });

  app.post('/api/student/chat/groups/:id/report', async (req, res) => {
    try {
      const caller = getCaller(req);
      const ctx = await studentGroupContext(caller, String(req.params.id || ''), false);
      const messageId = cleanStr(req.body?.messageId, 200);
      if (!messageId) throw httpError(400, 'Which message are you reporting?');
      const snap = await adminRtdb.ref(`chat/groups/${ctx.group.id}/messages/${messageId}`).get();
      const msg = snap.val();
      if (!msg || msg.removed) throw httpError(404, 'That message is no longer available.');
      if (msg.uid === caller.uid) throw httpError(400, 'You cannot report your own message.');
      const reporterUsername = await usernameFor(caller.uid);
      await adminDb.collection('chatReports').add({
        centreId: ctx.group.centreId,
        groupId: ctx.group.id,
        messageId,
        offenderUid: cleanStr(msg.uid, 64),
        offenderUsername: cleanStr(msg.username, 16),
        offenderRole: cleanStr(msg.role, 20),
        messageExcerpt: String(msg.text ?? '').slice(0, MAX_EXCERPT_CHARS),
        reporterUid: caller.uid,
        reporterUsername,
        reason: cleanStr(req.body?.reason, MAX_REASON_CHARS) || 'No reason given',
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] report failed');
    }
  });

  // ------------------------------------------------------------------
  // Centre admin routes (C1-C4 screens)
  // ------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Centre staff chat (Step 7): admins and tutors read and post in their own
// centre's groups. Every check stays server-side; the same limits students
// have (length, rate limit, photos setting, pause) apply to staff posts, and
// each message records the sender's role ('admin' or 'tutor').
// ---------------------------------------------------------------------------

async function staffGroupContext(caller: Caller, centreId: string, groupId: string) {
  if (!centreId) throw httpError(400, 'No facility is selected.');
  const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
  const entitlements = await getCentreEntitlements(centreId);
  if (entitlements.chat !== true) {
    throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
  }
  const group = await loadGroup(groupId);
  const isPersonal = group.kind === 'personal';
  if (group.kind === 'tos_channel') {
    // Each channel reaches one audience. TOS reads everything; a tutor sees
    // tutor channels and a centre admin sees centre-admin channels. Other
    // audiences' channels are simply not there for this caller.
    const wanted: ChannelAudience = membership.role === 'tutor' ? 'tutors' : 'centre_admins';
    if (group.audience !== wanted) throw httpError(404, 'Group not found.');
  } else if (!isPersonal && group.centreId !== centreId) throw httpError(404, 'Group not found.');
  if (isPersonal && !(await personalMembersOf(groupId)).includes(caller.uid)) throw httpError(404, 'Group not found.');
  const centreChat = await getCentreChat(centreId);
  return { membership, group, centreChat };
}

/** Staff display name: their centre staff record's name, else the email prefix. */
// The staff caller's display name AND their own profile picture, read from
// the admins record the same way staffDisplayName finds it. The overview
// passes both, so a staff member's own status cards show their picture like
// every other poster's do.
async function staffDisplayProfile(caller: Caller): Promise<{ name: string; username: string; avatar: string }> {
  try {
    let snap = await adminDb.collection('admins').where('uid', '==', caller.uid).limit(1).get();
    if (snap.empty && cleanStr(caller.email, 120)) {
      snap = await adminDb.collection('admins').where('email', '==', cleanStr(caller.email, 120).toLowerCase()).limit(1).get();
    }
    if (!snap.empty) {
      const d = snap.docs[0].data() as any;
      const nm = cleanStr(d.name || d.displayName || d.fullName, 40);
      const av = cleanStr(d.avatar || d.photoUrl, 400);
      if (nm || av) {
        return {
          name: nm || (cleanStr(caller.email, 120).split('@')[0] || 'Staff').slice(0, 40),
          username: '',
          avatar: av,
        };
      }
    }
    // Batch 236: a tutor is not in the admins collection, so their own
    // profile picture never reached their status tab and the row fell back
    // to initials. Look in the tutors collection the same way the chat
    // directory does, by uid first and then by email.
    if (snap.empty) {
      let tut = await adminDb.collection('tutors').where('uid', '==', caller.uid).limit(1).get();
      if (tut.empty && cleanStr(caller.email, 120)) {
        tut = await adminDb.collection('tutors').where('email', '==', cleanStr(caller.email, 120).toLowerCase()).limit(1).get();
      }
      if (!tut.empty) {
        const d = tut.docs[0].data() as any;
        const nm = cleanStr(d.name || d.displayName || d.fullName, 40);
        const av = cleanStr(d.avatar || d.photoUrl, 400);
        if (nm || av) {
          return {
            name: nm || (cleanStr(caller.email, 120).split('@')[0] || 'Staff').slice(0, 40),
            username: '',
            avatar: av,
          };
        }
      }
    }
  } catch { /* fall through to the email prefix */ }
  const prefix = cleanStr(caller.email, 120).split('@')[0] || '';
  return { name: cleanStr(prefix, 40) || 'Staff', username: '', avatar: '' };
}

async function staffDisplayName(caller: Caller): Promise<string> {
  try {
    let snap = await adminDb.collection('admins').where('uid', '==', caller.uid).limit(1).get();
    if (snap.empty && cleanStr(caller.email, 120)) {
      snap = await adminDb.collection('admins').where('email', '==', cleanStr(caller.email, 120).toLowerCase()).limit(1).get();
    }
    if (!snap.empty) {
      const d = snap.docs[0].data() as any;
      const nm = cleanStr(d.name || d.displayName || d.fullName, 40);
      if (nm) return nm;
    }
  } catch { /* fall through to the email prefix */ }
  const prefix = cleanStr(caller.email, 120).split('@')[0] || '';
  return cleanStr(prefix, 40) || 'Staff';
}

/** Resolve the display name for one status owner: their student record first,
 *  then their admin or tutor record. Used so a staff member's status shows a
 *  real name in every list, students' and staff's alike. */
async function statusOwnerName(ownerUid: string): Promise<string> {
  const uid = cleanStr(ownerUid, 64);
  if (!uid) return '';
  try {
    const stu = await adminDb.collection('students').where('uid', '==', uid).limit(1).get();
    const stuName = cleanStr(stu.docs[0]?.data()?.name, MAX_NAME_CHARS);
    if (stuName) return stuName;
  } catch { /* keep looking */ }
  for (const col of ['admins', 'tutors'] as const) {
    try {
      const snap = await adminDb.collection(col).where('uid', '==', uid).limit(1).get();
      const nm = cleanStr(snap.docs[0]?.data()?.name || snap.docs[0]?.data()?.displayName || snap.docs[0]?.data()?.fullName, MAX_NAME_CHARS);
      if (nm) return nm;
      // Staff docs are usually keyed by uid as the document id.
      const byId = await adminDb.collection(col).doc(uid).get();
      if (byId.exists) {
        const nm2 = cleanStr((byId.data() as any)?.name || (byId.data() as any)?.displayName || (byId.data() as any)?.fullName, MAX_NAME_CHARS);
        if (nm2) return nm2;
      }
    } catch { /* keep looking */ }
  }
  return '';
}

/** Name and handle maps for a batch of status owners. Students get their
 *  stored name plus their chat handle; admins and tutors get their staff
 *  record's name with no handle (staff are shown by name, like their chat
 *  messages are). Batched the same way the overview did, 10 uids per query. */
function emailPrefixOf(email: unknown): string {
  const raw = cleanStr(email, 120).toLowerCase();
  return cleanStr(raw.split('@')[0], 40);
}

/** Names and usernames for a batch of uids, from the students, admins and
 *  tutors collections. When a staff record carries no name, the email
 *  prefix travels along so screens never fall back to a generic label. */
async function statusNamesFor(uids: string[]): Promise<Map<string, { name: string; username: string; emailPrefix: string; avatar?: string; role?: string }>> {
  const out = new Map<string, { name: string; username: string; emailPrefix: string; avatar?: string; role?: string }>();
  const unresolved = new Set<string>(uids.map((u) => cleanStr(u, 64)).filter(Boolean));
  // Batch 109: the students record's own username is the last fallback when
  // the username register has no doc for an account.
  const stuUsername = new Map<string, string>();
  const chunks: string[][] = [];
  const all = [...unresolved];
  for (let i = 0; i < all.length; i += 10) chunks.push(all.slice(i, i + 10));
  for (const part of chunks) {
    const stuList = await adminDb.collection('students').where('uid', 'in', part).get();
    stuList.forEach((d) => {
      const v = d.data() as any;
      const uid = cleanStr(v.uid, 64);
      if (uid) {
        out.set(uid, { name: cleanStr(v.name, MAX_NAME_CHARS), username: '', emailPrefix: '', avatar: cleanStr(v.avatar, 400), role: 'student' });
        unresolved.delete(uid);
        const su = cleanStr(v.username, 16);
        if (su) stuUsername.set(uid, su);
      }
    });
    // Batch 109: the register is read by the account's uid too, the field
    // every writer sets; the studentId field only exists on some register docs.
    const byUid = await adminDb.collection('usernames').where('uid', 'in', part).get();
    byUid.forEach((d) => {
      const v = d.data() as any;
      const ru = cleanStr(v.uid, 64);
      const cur = out.get(ru);
      if (cur && !cur.username) cur.username = cleanStr(v.username, 16);
    });
    const userList = await adminDb.collection('usernames').where('studentId', 'in', part).get();
    userList.forEach((d) => {
      const v = d.data() as any;
      const sid = cleanStr(v.studentId, 64);
      const cur = out.get(sid);
      if (cur && !cur.username) cur.username = cleanStr(v.username, 16);
    });
  }
  // Batch 109: a register miss falls back to the students record's username.
  out.forEach((v, uid) => { if (!v.username) v.username = stuUsername.get(uid) || ''; });
  const staffChunks: string[][] = [];
  const rest = [...unresolved];
  for (let i = 0; i < rest.length; i += 10) staffChunks.push(rest.slice(i, i + 10));
  for (const part of staffChunks) {
    const admList = await adminDb.collection('admins').where('uid', 'in', part).get();
    admList.forEach((d) => {
      const v = d.data() as any;
      const uid = cleanStr(v.uid, 64) || cleanStr(d.id, 64);
      if (uid) {
        out.set(uid, { name: cleanStr(v.name || v.displayName || v.fullName, MAX_NAME_CHARS), username: '', emailPrefix: emailPrefixOf(v.email), avatar: cleanStr(v.avatar || v.photoUrl, 400), role: 'admin' });
        unresolved.delete(uid);
      }
    });
    // Most admin documents are keyed by uid as the document id, so the id
    // lookup is the reliable path; the field query above catches the rest.
    for (const uid of part) {
      if (!unresolved.has(uid)) continue;
      try {
        const doc = await adminDb.collection('admins').doc(uid).get();
        if (doc.exists) {
          const v = doc.data() as any;
          out.set(uid, { name: cleanStr(v?.name || v?.displayName || v?.fullName, MAX_NAME_CHARS), username: '', emailPrefix: emailPrefixOf(v?.email), avatar: cleanStr(v?.avatar || v?.photoUrl, 400), role: 'admin' });
          unresolved.delete(uid);
        }
      } catch { /* keep looking */ }
    }
  }
  const rest2 = [...unresolved];
  if (rest2.length) {
    const tutList = await adminDb.collection('tutors').where('uid', 'in', rest2).get();
    tutList.forEach((d) => {
      const v = d.data() as any;
      const uid = cleanStr(v.uid, 64) || cleanStr(d.id, 64);
      if (uid) {
        out.set(uid, { name: cleanStr(v.name || v.displayName || v.fullName, MAX_NAME_CHARS), username: '', emailPrefix: emailPrefixOf(v.email), avatar: cleanStr(v.avatar || v.photoUrl, 400), role: 'tutor' });
        unresolved.delete(uid);
      }
    });
    for (const uid of rest2) {
      if (!unresolved.has(uid)) continue;
      try {
        const doc = await adminDb.collection('tutors').doc(uid).get();
        if (doc.exists) {
          const v = doc.data() as any;
          out.set(uid, { name: cleanStr(v?.name || v?.displayName || v?.fullName, MAX_NAME_CHARS), username: '', emailPrefix: emailPrefixOf(v?.email), avatar: cleanStr(v?.avatar || v?.photoUrl, 400), role: 'tutor' });
          unresolved.delete(uid);
        }
      } catch { /* keep looking */ }
    }
  }
  return out;
}

/** ---------------------------------------------------------------------------
 * Shared status engine. Once a caller's own gate has run (student or staff),
 * every status route uses the same stored settings, the same RTDB paths and
 * the same limits, so staff and students get identical behaviour from one
 * implementation. Nothing here knows who called: identity arrives as plain
 * name and handle values from the route's own gate.
 * ------------------------------------------------------------------------- */

/** One centre's chat directory: students by username, staff by staff name.
 *  This is what a new-chat picker lists, so the platform's chat-name rule
 *  holds there too. */
async function chatDirectoryFor(centreId: string, excludeUid: string, opts?: { staffCaller?: boolean }): Promise<Record<string, unknown>> {
  const stuSnap = await adminDb.collection('students').where('centreId', '==', centreId).limit(200).get();
  const uids: string[] = [];
  stuSnap.forEach((d) => {
    const u = cleanStr((d.data() as any)?.uid, 64);
    if (u) uids.push(u);
  });
  const studentMap = await statusNamesFor(uids);
  const students = uids
    // Batch 109: every student of the facility shows in the new-chat picker,
    // username or not; the name comes from the students record either way.
    .filter((u) => u !== excludeUid)
    .map((u) => {
      const info = studentMap.get(u) as { name: string; username: string; avatar?: string };
      const real = cleanStr(info.name, MAX_NAME_CHARS);
      return { uid: u, name: real || info.username, username: info.username, avatar: info.avatar || '', role: 'student' };
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 100);
  const memSnap = await adminDb.collection('memberships').where('centreId', '==', centreId).limit(200).get();
  const staffUids: string[] = [];
  const staffRoles = new Map<string, string>();
  memSnap.forEach((d) => {
    const v = d.data() as any;
    const u = cleanStr(v?.uid, 64);
    const role = cleanStr(v?.role, 20);
    if (u && u !== excludeUid && ['owner', 'admin', 'tutor'].includes(role) && !staffUids.includes(u)) {
      staffUids.push(u);
      staffRoles.set(u, role === 'tutor' ? 'tutor' : 'admin');
    }
  });
  // Tutors also live in the tutors collection; union it in so every tutor of
  // this centre is reachable even without a membership document.
  const tutSnap = await adminDb.collection('tutors').where('centreId', '==', centreId).limit(200).get();
  tutSnap.forEach((d) => {
    const u = cleanStr((d.data() as any)?.uid, 64);
    if (u && u !== excludeUid && !staffUids.includes(u)) {
      staffUids.push(u);
      staffRoles.set(u, 'tutor');
    }
  });
  // Batch 109: admins also live in the admins collection; union it in so
  // every admin of this centre is reachable even without a membership doc.
  const admSnap = await adminDb.collection('admins').where('centreId', '==', centreId).limit(200).get();
  admSnap.forEach((d) => {
    const u = cleanStr((d.data() as any)?.uid, 64);
    if (u && u !== excludeUid && !staffUids.includes(u)) {
      staffUids.push(u);
      staffRoles.set(u, 'admin');
    }
  });
  const staffMap = await statusNamesFor(staffUids);
  const staff = staffUids
    .map((u) => ({
      uid: u,
      name: personDisplayName({ isStudent: false, name: staffMap.get(u)?.name || staffMap.get(u)?.emailPrefix || '', username: '' }),
      role: staffRoles.get(u) || 'tutor',
      avatar: staffMap.get(u)?.avatar || '',
    }))
    // A person is shown by their real name; never a bare 'Staff'.
    .map((x) => (x.name === 'Staff' ? { ...x, name: 'Staff member' } : x))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 50);
  // Batch 157: members who chose "Nobody" for messaging show a locked Chat
  // button in the pickers. For a staff caller the pass covers their own
  // facility's students, so only staff targets stay locked there.
  const nobodySet = await chatNobodySet([...students.map((x) => x.uid), ...staff.map((x) => x.uid)]);
  const staffCaller = !!opts?.staffCaller;
  // Batch 161: a person the caller already shares a personal chat with is
  // never locked in the pickers, whatever their choice says; the choice
  // closes only NEW chats, and their existing conversation keeps working
  // both ways.
  const mineChatSnap = await adminDb.collection('chatGroups').where('members', 'array-contains', excludeUid).limit(200).get();
  const chatPartners = new Set<string>();
  mineChatSnap.forEach((d) => {
    const v = d.data() as any;
    if (cleanStr(v?.kind, 12) !== 'personal') return;
    const members: any[] = Array.isArray(v?.members) ? v.members : [];
    members.forEach((m) => {
      const u = cleanStr(m, 64);
      if (u && u !== excludeUid) chatPartners.add(u);
    });
  });
  const withLock = (x: { uid: string; role?: string }) =>
    nobodySet.has(x.uid) && !chatPartners.has(x.uid) && !(staffCaller && x.role === 'student') ? { ...x, chatLocked: true } : x;
  return { ok: true, students: students.map(withLock), staff: staff.map(withLock) };
}

// Reserved centre id for the platform's own status feed. TOS staff post
// statuses here through /api/tos/chat/status/*; every student's overview
// merges this feed in, so platform-wide updates reach everyone.
const TOS_STATUS_CENTRE = '__tos__';

async function statusOverviewCore(caller: Caller, centreIds: string[], me: { name: string; username: string; avatar?: string }, opts?: { includeTos?: boolean }): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) return { ok: true, enabled: false };

  const ids = [...centreIds];
  if (opts?.includeTos && !ids.includes(TOS_STATUS_CENTRE)) ids.push(TOS_STATUS_CENTRE);

  const now = Date.now();
  interface One { centreId: string; uid: string; statusId: string; kind: string; at: number; expiresAt: number; text: string; bg: string; photoUrl: string; videoUrl: string; audioUrl: string; durationSeconds: number; }
  const latestByUid = new Map<string, One>();
  // Batch 238: the overview carries EVERY live update each person has up,
  // not only their latest one, so a viewer picks its WhatsApp-style start
  // (first unseen, or the first one for a replay) the moment it is tapped,
  // with the whole list in hand and no jump afterwards.
  const othersAll: One[] = [];
  // Every live update the caller themself posted, across all their feeds;
  // the overview lists each one separately for the owner.
  const mineAll: One[] = [];
  // Seen marks are stored per centre, so keys carry the centre too and two
  // feeds can never collapse one status into another.
  const seenKeys = new Set<string>();
  // How many live updates each person has up in this feed, so a row can
  // show that more than one update is waiting behind the latest one.
  const counts = new Map<string, number>();
  for (const centreId of ids) {
    const centreSnap = await adminRtdb.ref(`chat/status/${centreId}`).get();
    centreSnap.forEach((c) => {
      const uid = cleanStr(c.key as string, 64);
      if (!uid) return;
      c.forEach((s) => {
        const v = s.val() || {};
        const expiresAt = Number(v.expiresAt) || 0;
        if (expiresAt <= now) return; // expired statuses vanish everywhere.
        const item: One = {
          centreId,
          uid,
          statusId: cleanStr(s.key as string, 64),
          kind: cleanStr(v.kind, 10) || 'text',
          at: Number(v.at) || 0,
          expiresAt,
          text: cleanStr(v.text, 300),
          bg: cleanStr(v.bg, 9),
          photoUrl: cleanStr(v.photoUrl, 400),
          videoUrl: cleanStr(v.videoUrl, 400),
          audioUrl: cleanStr(v.audioUrl, 400),
          durationSeconds: Number(v.durationSeconds) || 0,
        };
        const ck = `${centreId}:${uid}`;
        counts.set(ck, (counts.get(ck) || 0) + 1);
        if (uid === caller.uid) mineAll.push(item);
        else othersAll.push(item);
        const prev = latestByUid.get(uid);
        if (!prev || item.at > prev.at) latestByUid.set(uid, item);
      });
    });
    const seenSnap = await adminRtdb.ref(`chat/statusViews/${centreId}/${caller.uid}`).get();
    seenSnap.forEach((c) => {
      if (c.val() !== null && c.val() !== undefined) seenKeys.add(`${centreId}:${String(c.key)}`);
    });
  }

  const myLatest = latestByUid.get(caller.uid) || null;
  const others = [...othersAll].sort((a, b) => b.at - a.at);

  const names = await statusNamesFor([...new Set(others.map((o) => o.uid))]);
  // The owner tracks their own latest update: how many people have seen it
  // and how many replies it has collected.
  let myViews = 0;
  let myReplyCount = 0;
  if (myLatest) {
    const [vc, rc] = await Promise.all([
      adminRtdb.ref(`chat/statusSeenCount/${myLatest.centreId}/${myLatest.statusId}`).get(),
      adminRtdb.ref(`chat/statusReplies/${myLatest.centreId}/${myLatest.statusId}`).get(),
    ]);
    myViews = Number(vc.val()) || 0;
    rc.forEach(() => { myReplyCount += 1; });
  }

  // Whether the caller has loved each update, baked into the lists so the
  // heart is right the moment a viewer opens instead of flipping later.
  const lovedSet = new Set<string>();
  await Promise.all([...others, ...mineAll].map(async (o) => {
    try {
      const s = await adminRtdb.ref(`chat/statusLoves/${o.centreId}/${o.statusId}/${caller.uid}`).get();
      if (s.exists()) lovedSet.add(`${o.centreId}:${o.statusId}`);
    } catch { /* a missed check only delays the heart a moment */ }
  }));
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const presetName = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
  const settingsOut: Record<string, unknown> = {
    allowText: st.allowText,
    allowPhoto: st.allowPhoto,
    allowVideo: st.allowVideo,
    allowMusic: st.allowMusic,
    allowReplies: st.allowReplies,
    lastsHours: st.lastsHours,
    statusesPerDay: st.statusesPerDay,
    maxTextChars: st.maxTextChars,
    maxVideoSeconds: st.maxVideoSeconds,
    maxVideoMb: st.maxVideoMb,
    maxAudioMb: st.maxAudioMb,
    photoMaxKb: tosChat.photoMaxKb,
  };
  // The unsigned upload details ride with the overview so the composer can
  // start an upload the moment Share is tapped instead of waiting on a
  // second server round trip. Entitlement is still enforced at post time.
  if ((st.allowPhoto || st.allowVideo || st.allowMusic) && cloudName && presetName) {
    settingsOut.upload = { cloud: cloudName, preset: presetName, folder: 'tos/status' };
  }

  // The owner's own live updates, oldest first, each carrying its own seen
  // and reply counts. Those counts live in permanent server records keyed by
  // the status id, so a view never disappears: it stays on the exact update
  // it belongs to for as long as that update is up.
  const mineOut: Record<string, unknown>[] = [];
  mineAll.sort((a, b) => a.at - b.at);
  // All of the owner's counts are read in one parallel sweep, so a feed with
  // several updates up answers as fast as one.
  const mineCounts = await Promise.all(mineAll.map(async (o) => {
    const vc = await adminRtdb.ref(`chat/statusSeenCount/${o.centreId}/${o.statusId}`).get();
    const rc = await adminRtdb.ref(`chat/statusReplies/${o.centreId}/${o.statusId}`).get();
    let replyCount = 0;
    rc.forEach(() => { replyCount += 1; });
    return { o, views: Number(vc.val()) || 0, replyCount };
  }));
  for (const { o, views, replyCount } of mineCounts) {
    mineOut.push({
      centreId: o.centreId,
      statusId: o.statusId, kind: o.kind, at: o.at, expiresAt: o.expiresAt,
      text: o.text, bg: o.bg, photoUrl: o.photoUrl, videoUrl: o.videoUrl,
      audioUrl: o.audioUrl, durationSeconds: o.durationSeconds,
      views, replyCount,
      lovedByMe: lovedSet.has(`${o.centreId}:${o.statusId}`),
      avatar: me.avatar || '',
    });
  }

  const shape = (o: One) => ({
    centreId: o.centreId,
    uid: o.uid,
    name: o.centreId === TOS_STATUS_CENTRE ? 'TOS' : (names.get(o.uid)?.name || names.get(o.uid)?.emailPrefix || ''),
    username: o.centreId === TOS_STATUS_CENTRE ? '' : (names.get(o.uid)?.username || ''),
    avatar: o.centreId === TOS_STATUS_CENTRE ? '' : (names.get(o.uid)?.avatar || ''),
    statusId: o.statusId,
    kind: o.kind,
    at: o.at,
    expiresAt: o.expiresAt,
    text: o.text,
    bg: o.bg,
    photoUrl: o.photoUrl,
    videoUrl: o.videoUrl,
    audioUrl: o.audioUrl,
    durationSeconds: o.durationSeconds,
    count: counts.get(`${o.centreId}:${o.uid}`) || 0,
    lovedByMe: lovedSet.has(`${o.centreId}:${o.statusId}`),
  });

  return {
    ok: true,
    enabled: true,
    settings: settingsOut,
    mine: mineOut,
    me: {
      name: me.name,
      username: me.username,
      avatar: me.avatar || '',
      latest: myLatest
        ? {
            centreId: myLatest.centreId,
            statusId: myLatest.statusId, kind: myLatest.kind, at: myLatest.at, expiresAt: myLatest.expiresAt,
            text: myLatest.text, bg: myLatest.bg, photoUrl: myLatest.photoUrl, videoUrl: myLatest.videoUrl,
            audioUrl: myLatest.audioUrl, durationSeconds: myLatest.durationSeconds,
            views: myViews, replyCount: myReplyCount,
          }
        : null,
    },
    recent: others.filter((o) => !seenKeys.has(`${o.centreId}:${o.statusId}`)).map(shape),
    viewed: others.filter((o) => seenKeys.has(`${o.centreId}:${o.statusId}`)).map(shape),
  };
}

async function statusUserCore(caller: Caller, centreId: string, ownerUid: string, ownName: string, ownUsername: string, opts?: { callerIsStaff?: boolean }): Promise<Record<string, unknown>> {
  const st = (await getTosChat()).status;
  if (!st.enabled) return { ok: true, enabled: false, statuses: [] };

  const now = Date.now();
  const mine = await adminRtdb.ref(`chat/status/${centreId}/${ownerUid}`).get();
  const statuses: any[] = [];
  mine.forEach((s) => {
    const v = s.val() || {};
    const expiresAt = Number(v.expiresAt) || 0;
    if (expiresAt <= now) return;
    statuses.push({
      statusId: cleanStr(s.key as string, 64),
      kind: cleanStr(v.kind, 10) || 'text',
      at: Number(v.at) || 0,
      expiresAt,
      text: cleanStr(v.text, 300),
      bg: cleanStr(v.bg, 9),
      photoUrl: cleanStr(v.photoUrl, 400),
      videoUrl: cleanStr(v.videoUrl, 400),
      audioUrl: cleanStr(v.audioUrl, 400),
      durationSeconds: Number(v.durationSeconds) || 0,
    });
  });
  statuses.sort((a, b) => a.at - b.at);

  if (ownerUid === caller.uid) {
    for (const s of statuses) {
      const [viewsSnap, seenBySnap, repliesSnap, lovesSnap] = await Promise.all([
        adminRtdb.ref(`chat/statusSeenCount/${centreId}/${s.statusId}`).get(),
        adminRtdb.ref(`chat/statusSeenBy/${centreId}/${s.statusId}`).get(),
        adminRtdb.ref(`chat/statusReplies/${centreId}/${s.statusId}`).get(),
        adminRtdb.ref(`chat/statusLoves/${centreId}/${s.statusId}`).get(),
      ]);
      s.views = Number(viewsSnap.val()) || 0;
      const seenBy: any[] = [];
      seenBySnap.forEach((c) => {
        const v = c.val() || {};
        seenBy.push({
          uid: cleanStr(c.key as string, 64),
          name: cleanStr(v.name, MAX_NAME_CHARS),
          username: cleanStr(v.username, 16),
          at: Number(v.at) || 0,
        });
      });
      seenBy.sort((a, b) => b.at - a.at);
      s.viewers = seenBy.slice(0, 100);
      const replies: any[] = [];
      repliesSnap.forEach((c) => {
        const v = c.val() || {};
        replies.push({
          uid: cleanStr(v.uid, 64),
          name: cleanStr(v.name, MAX_NAME_CHARS),
          username: cleanStr(v.username, 16),
          text: cleanStr(v.text, 2000),
          at: Number(v.at) || 0,
        });
      });
      replies.sort((a, b) => b.at - a.at);
      s.replies = replies.slice(0, 50);
      const loves: any[] = [];
      lovesSnap.forEach((c) => {
        const v = c.val() || {};
        loves.push({
          uid: cleanStr(c.key as string, 64),
          name: cleanStr(v.name, MAX_NAME_CHARS),
          username: cleanStr(v.username, 16),
          at: Number(v.at) || 0,
        });
      });
      loves.sort((a, b) => b.at - a.at);
      s.loves = loves.slice(0, 100);
    }
    // Batch 231: every person listed on the owner's updates carries their
    // profile picture, so the seen-by and replies sheets paint photos, not
    // just initials.
    const people = new Set<string>();
    for (const s of statuses) {
      (s.viewers || []).forEach((v: any) => people.add(v.uid));
      (s.replies || []).forEach((r: any) => people.add(r.uid));
      (s.loves || []).forEach((l: any) => people.add(l.uid));
    }
    if (people.size) {
      const names = await statusNamesFor([...people]);
      for (const s of statuses) {
        (s.viewers || []).forEach((v: any) => { v.avatar = names.get(v.uid)?.avatar || ''; });
        (s.replies || []).forEach((r: any) => { r.avatar = names.get(r.uid)?.avatar || ''; });
        (s.loves || []).forEach((l: any) => { l.avatar = names.get(l.uid)?.avatar || ''; });
      }
    }
  } else {
    for (const s of statuses) {
      const loved = await adminRtdb.ref(`chat/statusLoves/${centreId}/${s.statusId}/${caller.uid}`).get();
      if (loved.exists()) s.lovedByMe = true;
    }
  }

  // Batch 161: the payload says whether the owner's messaging choice has
  // replies switched off, so the viewer can lock its reply box without a
  // second read. The owner's own viewer is never locked.
  let repliesLocked = false;
  if (centreId !== TOS_STATUS_CENTRE && ownerUid !== caller.uid) {
    const ownerSettings = await chatSettingsFor(ownerUid);
    if (ownerSettings.messages === 'nobody') {
      const owner = await chatTargetInfo(ownerUid);
      const staffPass = !!owner && owner.isStudent && !!opts?.callerIsStaff;
      repliesLocked = !staffPass;
    }
  }

  const ownerName = ownerUid === caller.uid ? ownName : (await statusOwnerName(ownerUid)) || '';
  return {
    ok: true,
    owner: { uid: ownerUid, name: cleanStr(ownerName, MAX_NAME_CHARS), username: ownerUid === caller.uid ? ownUsername : await usernameFor(ownerUid) },
    repliesLocked,
    statuses,
  };
}

async function statusPostCore(caller: Caller, centreId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) throw httpError(403, 'Status is not turned on.');
  const kind = cleanStr(body.kind, 10) || 'text';
  const text = cleanStr(body.text, st.maxTextChars);

  if (kind === 'text') {
    if (!st.allowText) throw httpError(403, 'Text updates are turned off.');
    if (!text) throw httpError(400, 'Type your update first.');
  } else if (kind === 'music') {
    throw httpError(403, 'Music updates are no longer available.');
  } else if (kind === 'photo' || kind === 'video') {
    if (kind === 'photo' && !st.allowPhoto) throw httpError(403, 'Photo updates are turned off.');
    if (kind === 'video' && !st.allowVideo) throw httpError(403, 'Video updates are turned off.');
    if (kind === 'video') {
      const dur = Math.round(Number(body.durationSeconds) || 0);
      if (dur <= 0 || dur > st.maxVideoSeconds) {
        throw httpError(400, 'That video is too long to share here.');
      }
    }
  } else {
    throw httpError(400, 'That kind of update is not open yet.');
  }

  const now = Date.now();
  let inWindow = 0;
  const mine = await adminRtdb.ref(`chat/status/${centreId}/${caller.uid}`).get();
  mine.forEach((c) => {
    const v = c.val() || {};
    if ((Number(v.at) || 0) > now - DAY_MS) inWindow += 1;
  });
  if (inWindow >= st.statusesPerDay) {
    throw httpError(429, 'You have reached the status limit for today. Try again later.');
  }

  const expiresAt = now + st.lastsHours * 60 * 60 * 1000;
  const ref = adminRtdb.ref(`chat/status/${centreId}/${caller.uid}`).push();
  let status: Record<string, unknown>;
  if (kind === 'text') {
    const bg = cleanStr(body.bg, 9);
    if (!/^#[0-9a-fA-F]{6}$/.test(bg)) throw httpError(400, 'Pick a background colour for the update.');
    status = { kind: 'text', text, bg, at: now, expiresAt };
  } else {
    // Media updates only accept files this app uploaded itself: the URL
    // must point at this deployment's Cloudinary cloud, so a client
    // cannot post an arbitrary link as its own photo or video.
    const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
    const prefix = `https://res.cloudinary.com/${cloud}/${kind === 'photo' ? 'image' : 'video'}/upload/`;
    const url = cleanStr(body.url, 400);
    if (!cloud || !url.startsWith(prefix)) throw httpError(400, 'Upload the file through this app first.');
    await verifyStatusMediaSize(kind, url, st, tosChat.photoMaxKb);
    status = { kind, at: now, expiresAt };
    if (text) status.text = text;
    if (kind === 'photo') status.photoUrl = url;
    if (kind === 'video') {
      status.videoUrl = url;
      status.durationSeconds = Math.round(Number(body.durationSeconds) || 0);
    }
  }
  await ref.set(status);
  return {
    ok: true,
    status: { statusId: ref.key, ...status },
    remainingToday: Math.max(0, st.statusesPerDay - (inWindow + 1)),
  };
}

async function statusUploadCore(caller: Caller, centreId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) throw httpError(403, 'Status is not turned on.');
  const kind = cleanStr(body.kind, 10);
  if (kind === 'music') throw httpError(403, 'Music updates are no longer available.');
  if (kind !== 'photo' && kind !== 'video') throw httpError(400, 'Which kind of update is this?');
  if (kind === 'photo' && !st.allowPhoto) throw httpError(403, 'Photo updates are turned off.');
  if (kind === 'video' && !st.allowVideo) throw httpError(403, 'Video updates are turned off.');
  if (kind === 'video') {
    const dur = Math.round(Number(body.durationSeconds) || 0);
    if (dur <= 0 || dur > st.maxVideoSeconds) {
      throw httpError(400, 'That video is too long to share here.');
    }
  }
  const url = await uploadStatusMedia(kind, String(body.dataUrl || ''), st, tosChat.photoMaxKb);
  return { ok: true, url };
}

// Upload authorization for direct browser-to-hosting uploads. The server
// checks the same preconditions and stored caps the /upload route checks,
// then hands the browser the unsigned preset details so a video or music
// file can upload straight to the media host instead of riding through the
// server as base64 (the serverless function's request cap is far below a
// video's stored size cap). The stored URL is still verified at post time to
// belong to this app's media host and to sit within the stored size cap.
async function statusUploadConfigCore(caller: Caller, centreId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) throw httpError(403, 'Status is not turned on.');
  const kind = cleanStr(body.kind, 10);
  if (kind === 'music') throw httpError(403, 'Music updates are no longer available.');
  if (kind !== 'photo' && kind !== 'video') throw httpError(400, 'Which kind of update is this?');
  if (kind === 'photo' && !st.allowPhoto) throw httpError(403, 'Photo updates are turned off.');
  if (kind === 'video' && !st.allowVideo) throw httpError(403, 'Video updates are turned off.');
  const sizeBytes = Math.floor(Number(body.sizeBytes) || 0);
  if (sizeBytes <= 0) throw httpError(400, 'Choose the file first.');
  if (kind === 'photo' && sizeBytes > Math.max(10, tosChat.photoMaxKb) * 1024) {
    throw httpError(413, 'That photo could not be shared. Try another.');
  }
  if (kind === 'video') {
    if (sizeBytes > st.maxVideoMb * 1024 * 1024) throw httpError(413, 'That video could not be shared. Try a shorter one.');
    const dur = Math.round(Number(body.durationSeconds) || 0);
    if (dur <= 0 || dur > st.maxVideoSeconds) {
      throw httpError(400, 'That video is too long to share here.');
    }
  }
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
  if (!cloud || !preset) throw httpError(500, 'Media hosting is not configured on this deployment.');
  return { ok: true, cloud, preset, folder: 'tos/status', endpoint: kind === 'photo' ? 'image' : 'video' };
}

// Server-side size enforcement for media statuses: the URL a status points at
// must hold a file no bigger than that kind's stored cap. A HEAD request reads
// the file's size from the media host without downloading it; when the size
// cannot be read, the URL-origin check in statusPostCore still holds.
async function verifyStatusMediaSize(kind: 'photo' | 'video' | 'music', url: string, st: TosStatusSettings, photoMaxKb: number): Promise<void> {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    const len = Number(head.headers.get('content-length') || 0);
    if (!head.ok || !len) return;
    const cap = kind === 'photo'
      ? Math.max(10, photoMaxKb) * 1024
      : kind === 'video'
        ? st.maxVideoMb * 1024 * 1024
        : st.maxAudioMb * 1024 * 1024;
    if (len > cap) {
      const what = kind === 'photo'
        ? 'That photo could not be shared. Try another.'
        : kind === 'video'
          ? 'That video could not be shared. Try a shorter one.'
          : 'That music file could not be shared. Try a smaller one.';
      throw httpError(413, what);
    }
  } catch (e: any) {
    if (e && typeof e.status === 'number') throw e; // our own limit error
    // A network hiccup reading the size must not block a legitimate post.
  }
}

// Server-side size enforcement for chat attachments: the URL a message
// points at is HEADed and checked against the centre's stored file cap.
async function verifyChatFileSize(url: string, filesMaxMb: number): Promise<void> {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    const len = Number(head.headers.get('content-length') || 0);
    if (!head.ok || !len) return;
    if (len > filesMaxMb * 1024 * 1024) {
      throw httpError(413, `Files can be up to ${filesMaxMb} MB.`);
    }
  } catch (e: any) {
    if (e && typeof e.status === 'number') throw e; // our own limit error
    // A network hiccup reading the size must not block a legitimate message.
  }
}

async function statusSeenCore(caller: Caller, centreId: string, body: Record<string, unknown>, identity?: { name: string; username: string }): Promise<Record<string, unknown>> {
  const st = (await getTosChat()).status;
  if (!st.enabled) return { ok: true };

  const ownerUid = cleanStr(body.ownerUid, 64);
  const statusId = cleanStr(body.statusId, 64);
  if (!ownerUid || !statusId) throw httpError(400, 'Which status is this?');
  if (ownerUid === caller.uid) return { ok: true }; // Own views never count as seen.

  const now = Date.now();
  const statusSnap = await adminRtdb.ref(`chat/status/${centreId}/${ownerUid}/${statusId}`).get();
  const sv = statusSnap.val() || {};
  if (!statusSnap.exists() || (Number(sv.expiresAt) || 0) <= now) {
    throw httpError(404, 'That status is gone.');
  }

  const seenRef = adminRtdb.ref(`chat/statusViews/${centreId}/${caller.uid}/${statusId}`);
  const already = await seenRef.get();
  if (!already.exists()) {
    await seenRef.set({ at: now });
    const countRef = adminRtdb.ref(`chat/statusSeenCount/${centreId}/${statusId}`);
    await countRef.set(ServerValue.increment(1));
    if (identity) {
      // The owner's viewer lists people by name, so remember the viewer's
      // name alongside the count. Statuses expire in a day, so this node
      // goes with them.
      await adminRtdb.ref(`chat/statusSeenBy/${centreId}/${statusId}/${caller.uid}`).set({
        at: now,
        name: cleanStr(identity.name, MAX_NAME_CHARS),
        username: cleanStr(identity.username, 16),
      });
    }
  }
  return { ok: true };
}

async function statusReplyCore(caller: Caller, centreId: string, body: Record<string, unknown>, identity: { name: string; username: string; role?: string }): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) throw httpError(403, 'Status is not turned on.');
  if (!st.allowReplies) throw httpError(403, 'Status replies are turned off.');

  const ownerUid = cleanStr(body.ownerUid, 64);
  const statusId = cleanStr(body.statusId, 64);
  const text = String(body.text ?? '').trim();
  if (!ownerUid || !statusId || !text) throw httpError(400, 'Type your reply first.');
  if (ownerUid === caller.uid) throw httpError(400, 'You cannot reply to your own status.');
  if (text.length > tosChat.messageMaxChars) {
    throw httpError(400, `Replies can be up to ${tosChat.messageMaxChars} characters.`);
  }
  const now = Date.now();
  const statusSnap = await adminRtdb.ref(`chat/status/${centreId}/${ownerUid}/${statusId}`).get();
  const sv = statusSnap.val() || {};
  if (!statusSnap.exists() || (Number(sv.expiresAt) || 0) <= now) {
    throw httpError(404, 'That status is gone.');
  }

  // Batch 161: a member who locked messaging to Nobody closes replies on
  // their statuses too, so the choice means the same thing everywhere.
  // Loves and likes stay open. Staff keep the same pass as chats: an admin
  // or tutor replying a student of their own facility still gets through.
  // The platform's own feed has no member owner, so it is never locked.
  if (centreId !== TOS_STATUS_CENTRE) {
    const ownerSettings = await chatSettingsFor(ownerUid);
    if (ownerSettings.messages === 'nobody') {
      const owner = await chatTargetInfo(ownerUid);
      const staffPass = !!owner && owner.isStudent && cleanStr(identity.role, 20) !== 'student';
      if (!staffPass) {
        throw httpError(403, owner && owner.username
          ? `Replies to ${owner.username}'s statuses are switched off.`
          : 'Replies are switched off on this status.');
      }
    }
  }

  const ref = adminRtdb.ref(`chat/statusReplies/${centreId}/${statusId}`).push();
  const reply = {
    uid: caller.uid,
    name: cleanStr(identity.name, MAX_NAME_CHARS),
    username: cleanStr(identity.username, 16),
    text: text.slice(0, tosChat.messageMaxChars),
    at: now,
  };
  await ref.set(reply);

  // Mirror the reply into the personal chat between the replier and the
  // status owner, students included, so a status reply reads like a DM the
  // moment it is sent instead of living only in the status viewer. The
  // viewer still shows the reply either way, and a mirror problem must
  // never block the reply.
  if (centreId !== TOS_STATUS_CENTRE) {
    try {
      const ownerMem = await adminDb.collection('memberships').where('uid', '==', ownerUid).limit(20).get();
      let ownerRole = '';
      ownerMem.forEach((d) => {
        const v = d.data() as any;
        if (cleanStr(v?.centreId, 120) === centreId) ownerRole = cleanStr(v?.role, 20);
      });
      // Batch 254: every facility member's status reply reaches their DM,
      // not only staff owners'.
      if (ownerRole) {
        const chatId = pairId('dm', caller.uid, ownerUid);
        const gSnap = await adminDb.collection('chatGroups').doc(chatId).get();
        const prev = (gSnap.data() || {}) as any;
        const doc = {
          kind: 'personal',
          centreId,
          crossCentre: false,
          members: [caller.uid, ownerUid].sort(),
          memberCentres: { [caller.uid]: centreId, [ownerUid]: centreId },
          access: { mode: 'none' },
          createdBy: cleanStr(prev.createdBy, 64) || caller.uid,
          createdByRole: cleanStr(prev.createdByRole, 20) || (cleanStr(identity.role, 20) === 'student' ? 'student' : 'centre_admin'),
          createdAt: cleanStr(prev.createdAt, 40) || new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
          active: true,
        };
        await adminDb.collection('chatGroups').doc(chatId).set(doc, { merge: true });
        // Batch 255: the mirrored reply carries the status it answers, so
        // the thread shows that context at the head of the reply.
        const ownerInfo = await chatTargetInfo(ownerUid);
        const statusReply = {
          ownerName: cleanStr(ownerInfo?.name, MAX_NAME_CHARS),
          ownerUsername: cleanStr(ownerInfo?.username, 16),
          kind: cleanStr(sv.kind, 10) || 'text',
          text: cleanStr(sv.text, 120),
          bg: cleanStr(sv.bg, 9),
          photoUrl: cleanStr(sv.photoUrl, 2000),
          videoUrl: cleanStr(sv.videoUrl, 2000),
          // Batch 278: the quote in the chat carries the exact status it
          // answers, so tapping it opens that status in the viewer.
          statusId: cleanStr(statusId, 64),
          ownerUid: cleanStr(ownerUid, 64),
        };
        await writeMessage(
          { id: chatId } as any,
          { uid: caller.uid, username: cleanStr(identity.username, 16), role: cleanStr(identity.role, 20) || 'student' },
          text.slice(0, tosChat.messageMaxChars),
          null,
          { statusReply },
        );
      }
    } catch {
      // mirroring is best-effort
    }
  }
  return { ok: true, reply: { ...reply, replyId: ref.key } };
}

/** Loving a status: one toggle per person, stored with the status. The
 *  owner reads the lovers back with names so replies and loves show
 *  together in their viewer. */
async function statusLoveCore(caller: Caller, centreId: string, body: Record<string, unknown>, identity: { name: string; username: string; role?: string }): Promise<Record<string, unknown>> {
  const tosChat = await getTosChat();
  const st = tosChat.status;
  if (!st.enabled) throw httpError(403, 'Status is not turned on.');

  const ownerUid = cleanStr(body.ownerUid, 64);
  const statusId = cleanStr(body.statusId, 64);
  if (!ownerUid || !statusId) throw httpError(400, 'Which status is this?');
  if (ownerUid === caller.uid) throw httpError(400, 'You cannot love your own status.');

  const now = Date.now();
  const statusSnap = await adminRtdb.ref(`chat/status/${centreId}/${ownerUid}/${statusId}`).get();
  const sv = statusSnap.val() || {};
  if (!statusSnap.exists() || (Number(sv.expiresAt) || 0) <= now) {
    throw httpError(404, 'That status is gone.');
  }

  const loveRef = adminRtdb.ref(`chat/statusLoves/${centreId}/${statusId}/${caller.uid}`);
  const already = await loveRef.get();
  if (already.exists()) {
    await loveRef.remove();
    return { ok: true, loved: false };
  }
  await loveRef.set({
    at: now,
    name: cleanStr(identity.name, MAX_NAME_CHARS),
    username: cleanStr(identity.username, 16),
  });
  return { ok: true, loved: true };
}

/** Staff status gate: a centre membership with a staff role plus the chat
 *  entitlement. Same bar the centre staff chat routes use. */
async function staffStatusContext(caller: Caller, centreId: string) {
  if (!centreId) throw httpError(400, 'No facility is selected.');
  const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
  const entitlements = await getCentreEntitlements(centreId);
  if (entitlements.chat !== true) {
    throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
  }
  return membership;
}


  // Staff thread read. Owner/admin/tutor of the group's centre; same shape as
  // the student read minus the student gate.
  // Staff flag: admins and tutors report a message from their own portal.
  // Same chatReports shape as the student report, so one review list serves
  // both, with the reporter's real name recorded.
  app.post('/api/centre/chat/groups/:id/report', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const ctx = await staffGroupContext(caller, centreId, String(req.params.id || ''));
      const messageId = cleanStr(req.body?.messageId, 200);
      if (!messageId) throw httpError(400, 'Which message are you flagging?');
      const snap = await adminRtdb.ref(`chat/groups/${ctx.group.id}/messages/${messageId}`).get();
      const msg = snap.val();
      if (!msg || msg.removed) throw httpError(404, 'That message is no longer available.');
      if (msg.uid === caller.uid) throw httpError(400, 'You cannot flag your own message.');
      const reporterUsername = await staffDisplayName(caller);
      const mem = await requireMembership(caller, centreId);
      await adminDb.collection('chatReports').add({
        centreId: ctx.group.centreId,
        groupId: ctx.group.id,
        messageId,
        offenderUid: cleanStr(msg.uid, 64),
        offenderUsername: cleanStr(msg.username, 16),
        offenderRole: cleanStr(msg.role, 20),
        messageExcerpt: String(msg.text ?? '').slice(0, MAX_EXCERPT_CHARS),
        reporterUid: caller.uid,
        reporterUsername,
        reporterRole: cleanStr(mem?.role, 20),
        reason: cleanStr(req.body?.reason, MAX_REASON_CHARS) || 'No reason given',
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff flag failed');
    }
  });

  app.get('/api/centre/chat/groups/:id/messages', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const ctx = await staffGroupContext(caller, centreId, String(req.params.id || ''));
      // Batch 161: the live head check, same one-read shape as the student room.
      if (req.query.headOnly === '1') {
        const meta = await readMeta(ctx.group.id);
        return res.json({ ok: true, head: meta.msgCount + ':' + meta.pruned });
      }
      const tosChat = await getTosChat();
      const limit = clampInt(req.query.limit, 1, MAX_PAGE, DEFAULT_PAGE);
      const before = Math.floor(Number(req.query.before) || 0);
      await pruneOld(ctx.group, tosChat.retentionDays);
      let q = adminRtdb.ref(`chat/groups/${ctx.group.id}/messages`).orderByChild('at');
      if (before > 0) q = q.endBefore(before);
      const snap = await q.limitToLast(limit).get();
      const messages: any[] = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        messages.push({
          id: c.key,
          uid: cleanStr(v.uid, 64),
          username: cleanStr(v.username, 16),
          role: cleanStr(v.role, 20),
          text: String(v.text ?? '').slice(0, tosChat.messageMaxChars),
          photoUrl: typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileUrl: typeof v.fileUrl === 'string' ? v.fileUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileName: typeof v.fileName === 'string' ? cleanStr(v.fileName, 120) : null,
          fileKind: typeof v.fileKind === 'string' ? cleanStr(v.fileKind, 20) : null,
          fileSize: Math.max(0, Math.round(Number(v.fileSize) || 0)) || null,
          at: Number(v.at) || 0,
          removed: Boolean(v.removed),
          forwardedFrom: typeof v.forwardedFrom === 'string' ? cleanStr(v.forwardedFrom, 80) : null,
          replyTo: v.replyTo && typeof v.replyTo === 'object' ? { id: cleanStr(v.replyTo.id, 128), username: cleanStr(v.replyTo.username, 16), excerpt: String(v.replyTo.excerpt ?? '').slice(0, 140) } : null,
          // Batch 260: a mirrored status reply carries the status it answers
          // through to the app, so the thread can quote it at the head of
          // the message.
          statusReply: v.statusReply && typeof v.statusReply === 'object' ? {
            ownerName: cleanStr(v.statusReply.ownerName, MAX_NAME_CHARS),
            ownerUsername: cleanStr(v.statusReply.ownerUsername, 16),
            kind: cleanStr(v.statusReply.kind, 10) || 'text',
            text: String(v.statusReply.text ?? '').slice(0, 120),
            bg: typeof v.statusReply.bg === 'string' ? v.statusReply.bg.slice(0, 9) : '',
            photoUrl: typeof v.statusReply.photoUrl === 'string' ? v.statusReply.photoUrl.slice(0, 2000) : null,
            videoUrl: typeof v.statusReply.videoUrl === 'string' ? v.statusReply.videoUrl.slice(0, 2000) : null,
            // Batch 278: the ids the chat needs to open the status this
            // reply answers.
            statusId: cleanStr(v.statusReply.statusId, 64),
            ownerUid: cleanStr(v.statusReply.ownerUid, 64),
          } : null,
          // Batch 930: a study material reference rides with its snapshot.
          materialRef: readMaterialRefValue(v.materialRef),
          // Batch 932: assessment and timetable references ride the same way.
          assessmentRef: readAssessmentRefValue(v.assessmentRef),
          timetableRef: readTimetableRefValue(v.timetableRef),
          reactions: sanitizeReactions(v.reactions),
          mine: v.uid === caller.uid,
        });
      });
      messages.reverse(); // oldest first for a chat timeline
      // The room was open on screen: record the caller's receipts, then
      // read everyone's back so their own messages carry live ticks.
      await markReadState(ctx.group.id, caller.uid, 'seen');
      // Batch 998: an open room is a read room. The sidebar badge counts only
      // what this member has not seen, so loading the thread advances their
      // read marker to everything visible now.
      try {
        const metaNow = await readMeta(ctx.group.id);
        await adminRtdb.ref(`chat/groups/${ctx.group.id}/counters/${caller.uid}/lastReadCount`).set(Math.max(0, metaNow.msgCount - metaNow.pruned));
      } catch { /* a missed marker waits for the next open */ }
      const readStates = await loadReadStates(ctx.group.id);
      const otherUids = (ctx.group.members || []).filter((u: string) => u !== caller.uid);
      // Batch 278: a member's messages in the loaded window prove the room
      // was open by then, so old conversations tick from the reply history
      // instead of freezing at the lone grey tick. Batch 280: every message
      // of theirs counts, not just their first, so the later turns of a
      // back-and-forth chat tick too.
      const memberMsgAts: Record<string, number[]> = {};
      messages.forEach((m) => { if (!m.mine && m.uid && m.at > 0) { const arr = memberMsgAts[m.uid]; if (arr) arr.push(m.at); else memberMsgAts[m.uid] = [m.at]; } });
      messages.forEach((m) => { if (m.mine) m.status = tickFor(m.at, readStates, caller.uid, otherUids, memberMsgAts); });
      const isChannel = ctx.group.kind === 'tos_channel';
      const meta = await readMeta(ctx.group.id);
      res.json({
        ok: true,
        head: meta.msgCount + ':' + meta.pruned,
        groupName: ctx.group.name,
        kind: ctx.group.kind,
        role: ctx.membership.role,
        canPost: !isChannel,
        videosAllowed: isChannel ? false : ctx.centreChat.videosAllowed,
        photoMaxKb: tosChat.photoMaxKb,
        filesMaxMb: isChannel ? 0 : ctx.centreChat.filesMaxMb,
        messageMaxChars: tosChat.messageMaxChars,
        messages,
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff read failed');
    }
  });

  // Staff posting. Announcements groups are centre-posted, so staff can write
  // there; the pause, mutes, length and rate limit all re-check here.
  app.post('/api/centre/chat/groups/:id/messages', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const ctx = await staffGroupContext(caller, centreId, String(req.params.id || ''));
      if (ctx.group.kind === 'tos_channel') throw httpError(403, 'You cannot post in this channel.');
      if (ctx.centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const mute = await mutedUntil(caller.uid, centreId);
      if (mute) {
        const days = Math.max(1, Math.ceil((mute - Date.now()) / DAY_MS));
        throw httpError(403, `You have been muted from this facility's chats for ${days} more day${days === 1 ? '' : 's'}.`);
      }
      const tosChat = await getTosChat();
      const body = req.body || {};
      const text = String(body.text ?? '').replace(/\s+$/g, '');
      const photoUrl = typeof body.photoUrl === 'string' && body.photoUrl.trim()
        ? body.photoUrl.trim().slice(0, MAX_PHOTO_URL_CHARS)
        : null;
      // A generic attachment (video, document, anything a photo is not), the
      // same checks the student post route applies.
      let fileUrl: string | null = null;
      let fileName: string | null = null;
      let fileKind: string | null = null;
      let fileSize: number | null = null;
      if (typeof body.fileUrl === 'string' && body.fileUrl.trim()) {
        const url = body.fileUrl.trim().slice(0, MAX_PHOTO_URL_CHARS);
        const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
        if (!cloud || !url.startsWith(`https://res.cloudinary.com/${cloud}/`)) throw httpError(400, 'Upload the file through this app first.');
        await verifyChatFileSize(url, ctx.centreChat.filesMaxMb);
        fileUrl = url;
        fileName = cleanStr(String(body.fileName ?? ''), 120) || 'File';
        fileKind = cleanStr(String(body.fileKind ?? ''), 20) || 'file';
        fileSize = Math.max(0, Math.round(Number(body.fileSize) || 0)) || null;
      }
      // Video is the one media a facility gates: off until they turn it on.
      if (fileUrl && (fileKind === 'video' || VIDEO_URL_RE.test(fileUrl)) && !ctx.centreChat.videosAllowed) {
        throw httpError(403, 'Your facility has turned video sharing off.');
      }
      // Batch 930: a study material referenced from the plus menu. The
      // caller sends the id; the server reads the facility's own material
      // and writes the snapshot itself, so a card in the thread always
      // shows the real thing and only their facility's materials pass.
      let materialRef: Record<string, unknown> | null = null;
      const wantedMaterial = cleanRefStr(body.materialId ?? '', 128);
      if (wantedMaterial) {
        const doc = await adminDb.collection('studyMaterials').doc(wantedMaterial).get();
        if (!doc.exists) throw httpError(404, "That study material is not in your facility's materials anymore.");
        const d = doc.data() as any;
        if (cleanRefStr(d?.centreId, 120) !== centreId) throw httpError(403, "That study material belongs to another facility.");
        materialRef = materialRefPayload(wantedMaterial, d, 'centre');
      }
      // Batch 932: an assessment referenced from the plus menu. Same
      // snapshot rule: the server reads the facility's assessment, checks
      // it belongs to the poster's facility and is not a draft, so a card
      // always shows the real thing.
      let assessmentRef: Record<string, unknown> | null = null;
      const wantedAssessment = cleanRefStr(body.assessmentId ?? '', 128);
      if (wantedAssessment) {
        const doc = await adminDb.collection('cbt_exams').doc(wantedAssessment).get();
        if (!doc.exists) throw httpError(404, "That assessment is not in your facility's assessments anymore.");
        const d = doc.data() as any;
        if (cleanRefStr(d?.centreId, 120) !== centreId) throw httpError(403, "That assessment belongs to another facility.");
        if (cleanRefStr(d?.status, 20) === 'Draft') throw httpError(403, 'Draft assessments cannot be shared yet.');
        assessmentRef = assessmentRefPayload(wantedAssessment, d);
      }
      // Batch 932: an upcoming timetable class referenced from the plus
      // menu. Only active classes can be shared, and only from the poster's
      // facility.
      let timetableRef: Record<string, unknown> | null = null;
      const wantedSlot = cleanRefStr(body.timetableId ?? '', 128);
      if (wantedSlot) {
        const doc = await adminDb.collection('timetable').doc(wantedSlot).get();
        if (!doc.exists) throw httpError(404, "That class is not on your facility's timetable anymore.");
        const d = doc.data() as any;
        if (cleanRefStr(d?.centreId, 120) !== centreId) throw httpError(403, "That class belongs to another facility.");
        if (cleanRefStr(d?.status, 32) !== 'active') throw httpError(403, 'Only active classes can be shared.');
        timetableRef = timetableRefPayload(wantedSlot, d);
      }
      if (!text && !photoUrl && !fileUrl && !materialRef && !assessmentRef && !timetableRef) throw httpError(400, 'Write a message first.');
      if (text.length > tosChat.messageMaxChars) throw httpError(400, `Messages can be up to ${tosChat.messageMaxChars} characters.`);
      const username = (await staffDisplayName(caller)).slice(0, 16);
      const role = ctx.membership.role === 'tutor' ? 'tutor' : 'admin';
      const replyTo = await buildReplyTo(ctx.group.id, body.replyTo);
      const fileExtras = fileUrl ? { fileUrl, fileName, fileKind, fileSize } : {};
      await writeMessage(ctx.group, { uid: caller.uid, username, role }, text.slice(0, tosChat.messageMaxChars), photoUrl, { ...(replyTo ? { replyTo } : {}), ...fileExtras, ...(materialRef ? { materialRef } : {}), ...(assessmentRef ? { assessmentRef } : {}), ...(timetableRef ? { timetableRef } : {}) });
      const meta = await readMeta(ctx.group.id);
      res.json({ ok: true, meta });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff post failed');
    }
  });

  // Staff reactions and removals inside their centre's groups.
  app.post('/api/centre/chat/groups/:id/messages/:msgId/react', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const ctx = await staffGroupContext(caller, centreId, String(req.params.id || ''));
      const emoji = sanitizeEmoji(req.body?.emoji);
      if (!emoji) throw httpError(400, 'Pick a reaction from the list.');
      await toggleReaction(ctx.group.id, String(req.params.msgId || ''), caller.uid, emoji);
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff react failed');
    }
  });

  app.post('/api/centre/chat/groups/:id/messages/:msgId/remove', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      const ctx = await staffGroupContext(caller, centreId, String(req.params.id || ''));
      if (ctx.group.kind === 'tos_channel') throw httpError(403, 'You cannot manage this channel.');
      const msgRef = adminRtdb.ref(`chat/groups/${ctx.group.id}/messages/${cleanStr(String(req.params.msgId || ''), 128)}`);
      const snap = await msgRef.get();
      const v = snap.val();
      if (!v) throw httpError(404, 'That message is no longer available.');
      if (v.removed) return res.json({ ok: true });
      // Total removal for everyone, not a placeholder.
      await msgRef.remove();
      const metaRef = adminRtdb.ref(`chat/groups/${ctx.group.id}/meta`);
      await metaRef.transaction((m: any) => ({ ...(m || {}), msgCount: Math.max(0, (Number(m?.msgCount) || 0) - 1) }));
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff remove failed');
    }
  });

  // Forwarding for staff: a fresh copy of one message into another chat in
  // their own centre. The same checks a normal staff post goes through apply
  // here, and the rate limit counts it like any other message.
  app.post('/api/centre/chat/forward', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      const fromId = cleanStr(body.fromGroupId, 120);
      const toId = cleanStr(body.toGroupId, 120);
      const msgId = cleanStr(body.msgId, 128);
      if (!centreId) throw httpError(400, 'No facility is selected.');
      if (!fromId || !toId || !msgId) throw httpError(400, 'Choose a message and a chat to forward it to.');
      const fromCtx = await staffGroupContext(caller, centreId, fromId);
      const v = await loadMessage(fromCtx.group.id, msgId);
      if (v.removed) throw httpError(404, 'That message is no longer available.');
      const toCtx = await staffGroupContext(caller, centreId, toId);
      if (toCtx.group.kind === 'announcements') throw httpError(403, 'Only your facility can post in Announcements.');
      if (toCtx.group.kind === 'tos_channel') throw httpError(403, 'You cannot post in this channel.');
      if (toCtx.centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const mute = await mutedUntil(caller.uid, centreId);
      if (mute) {
        const days = Math.max(1, Math.ceil((mute - Date.now()) / DAY_MS));
        throw httpError(403, `You have been muted from this facility's chats for ${days} more day${days === 1 ? '' : 's'}.`);
      }
      const tosChat = await getTosChat();
      const text = String(v.text ?? '').slice(0, tosChat.messageMaxChars);
      const photoUrl = typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null;
      if (!text && !photoUrl) throw httpError(400, 'Nothing to forward.');
      const username = (await staffDisplayName(caller)).slice(0, 16);
      const role = toCtx.membership.role === 'tutor' ? 'tutor' : 'admin';
      await writeMessage(toCtx.group, { uid: caller.uid, username, role }, text, photoUrl, {
        forwardedFrom: cleanStr(fromCtx.group.name, 80),
      });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff forward failed');
    }
  });

  // Photo upload for student posts. The centre's own photo settings decide
  // whether photos are allowed at all and how big one may be.
  // Comments on TOS channel posts. Read: any member who can open the channel.
  // Write: students (and staff through their own portal), only when the
  // channel's comments toggle is on.
  app.get('/api/student/chat/channel-comments', async (req, res) => {
    try {
      const caller = getCaller(req);
      const groupId = cleanStr(String((req.query || {}).groupId || ''), 64);
      const messageId = cleanStr(String((req.query || {}).messageId || ''), 128);
      if (!groupId || !messageId) throw httpError(400, 'Which post?');
      const ctx = await studentGroupContext(caller, groupId, false);
      if (ctx.group.kind !== 'tos_channel') throw httpError(403, 'Comments live on channels only.');
      const snap = await adminRtdb.ref(`chat/channelComments/${groupId}/${messageId}`).limitToLast(200).get();
      const comments: Record<string, unknown>[] = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        comments.push({
          id: c.key,
          uid: cleanStr(v.uid, 64),
          name: cleanStr(v.name, 60),
          role: cleanStr(v.role, 20),
          text: String(v.text ?? '').slice(0, 500),
          at: Number(v.at) || 0,
          mine: v.uid === caller.uid,
        });
      });
      res.json({ ok: true, comments });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] comments read failed');
    }
  });

  app.post('/api/student/chat/channel-comments', async (req, res) => {
    try {
      const caller = getCaller(req);
      const groupId = cleanStr(String(req.body?.groupId ?? ''), 64);
      const messageId = cleanStr(String(req.body?.messageId ?? ''), 128);
      if (!groupId || !messageId) throw httpError(400, 'Which post?');
      const ctx = await studentGroupContext(caller, groupId, false);
      if (ctx.group.kind !== 'tos_channel') throw httpError(403, 'Comments live on channels only.');
      if (ctx.group.commentsEnabled !== true) throw httpError(403, 'Comments are turned off in this channel.');
      // Batch 152: the practice gate decides who may comment too, not just
      // who may post; the same locked payload the posting route returns.
      if (ctx.lock.locked) {
        throw httpError(403, JSON.stringify({ locked: true, myPercent: ctx.lock.myPercent, thresholdPercent: ctx.lock.thresholdPercent, mySubjects: ctx.lock.mySubjects, minSubjects: ctx.lock.minSubjects }));
      }
      const tosChat = await getTosChat();
      const text = String(req.body?.text ?? '').replace(/\s+$/g, '');
      if (!text) throw httpError(400, 'Type a comment first.');
      if (text.length > 500) throw httpError(400, 'Comments can be up to 500 characters.');
      // Who is talking: students by their chat handle, staff by their name.
      let name = await usernameFor(caller.uid);
      let role = 'student';
      if (!name) {
        name = await staffDisplayName(caller);
        if (name) {
          const adm = await adminDb.collection('admins').doc(caller.uid).get().catch(() => null);
          role = adm && adm.exists && (adm.data() as any)?.role === 'tutor' ? 'tutor' : 'centre_admin';
          if (!adm || !adm.exists) {
            const tut = await adminDb.collection('tutors').doc(caller.uid).get().catch(() => null);
            if (tut && tut.exists) role = 'tutor';
          }
        }
      }
      if (!name) throw httpError(403, 'Set your username in your profile before commenting.');
      const ref = adminRtdb.ref(`chat/channelComments/${groupId}/${messageId}`).push();
      await ref.set({ uid: caller.uid, name: cleanStr(name, 60), role, text, at: ServerValue.TIMESTAMP });
      const countSnap = await adminRtdb.ref(`chat/channelComments/${groupId}/${messageId}`).get();
      res.json({ ok: true, commentId: ref.key, count: countSnap.numChildren() });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] comment failed');
    }
  });

  // Direct-upload details for chat attachments: the browser uploads to
  // hosting itself (any file type) and the message route checks the URL.
  app.get('/api/student/chat/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      await studentChatBase(caller);
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(500, 'File hosting is not configured on this deployment.');
      res.json({ ok: true, cloud, preset, folder: 'tos/chat' });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] upload config failed');
    }
  });

  app.post('/api/student/chat/photo', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) throw httpError(403, 'No student record is linked to this account.');
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) throw httpError(403, 'No facility is linked to this account.');
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      const centreChat = await getCentreChat(centreId);
      if (centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const url = await uploadChatPhoto(String(req.body?.dataUrl || ''), (await getTosChat()).photoMaxKb);
      res.json({ ok: true, url });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] student photo failed');
    }
  });

  app.post('/api/centre/chat/photo', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(String(req.query.centreId || ''), 120);
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) throw httpError(403, 'Chat is not part of your facility\u2019s plan yet.');
      const centreChat = await getCentreChat(centreId);
      if (centreChat.paused) throw httpError(503, 'Chat is paused for your facility right now.');
      const url = await uploadChatPhoto(String(req.body?.dataUrl || ''), (await getTosChat()).photoMaxKb);
      res.json({ ok: true, url });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff photo failed');
    }
  });

  app.get('/api/centre/chat/bootstrap', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const centreChat = await getCentreChat(centreId);
      const tosChat = await getTosChat();
      const groupsSnap = await adminDb.collection('chatGroups').where('centreId', '==', centreId).limit(100).get();
      const groups = groupsSnap.docs
        .map((g) => loadGroupFromDoc(g))
        // Batch 989: a facility group's audience decides who sees it on the
        // staff side too: tutors see the tutor and everyone groups, while
        // admins and the owner see everything.
        .filter((g) => g.active && g.kind !== 'personal' && (membership.role !== 'tutor' || groupAudienceOf(g.audience) !== 'students'))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => ({ id: g.id, name: g.name, kind: g.kind, subject: g.subject, photoUrl: g.photoUrl || null, access: g.access, createdAt: g.createdAt, audience: groupAudienceOf(g.audience) } as any));
      // TOS channels for this role's audience: tutors get tutor channels,
      // centre admins get centre-admin channels, always read-only.
      const wantedAudience: ChannelAudience = membership.role === 'tutor' ? 'tutors' : 'centre_admins';
      const tosChannelSnap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(25).get();
      tosChannelSnap.docs
        .map((g) => loadGroupFromDoc(g))
        .filter((g) => g.active && g.audience === wantedAudience)
        .forEach((g) => groups.push({ id: g.id, name: g.name, kind: 'tos_channel', subject: null, photoUrl: g.photoUrl || null, access: g.access, createdAt: g.createdAt, audience: g.audience } as any));
      // One-to-one chats this staff member is part of, same-centre only by
      // the rules that guard opening one.
      const staffPersonalSnap = await adminDb.collection('chatGroups')
        .where('members', 'array-contains', caller.uid).limit(100).get();
      const staffPersonalDocs: { id: string; other: string }[] = [];
      const staffOtherUids: string[] = [];
      staffPersonalSnap.forEach((d) => {
        const v = d.data() as any;
        if (v.kind !== 'personal' || v.active === false) return;
        const members = Array.isArray(v.members) ? v.members.map((x: any) => cleanStr(x, 64)).filter(Boolean) : [];
        if (members.length !== 2 || !members.includes(caller.uid)) return;
        const other = members.find((m) => m !== caller.uid) as string;
        staffPersonalDocs.push({ id: d.id, other });
        staffOtherUids.push(other);
      });
      const staffPersonalNames = await statusNamesFor(staffOtherUids);
      for (const p of staffPersonalDocs) {
        const info = staffPersonalNames.get(p.other);
        groups.push({
          id: p.id,
          name: info ? (info.username || info.name || 'Chat') : 'Chat',
          kind: 'personal',
          subject: null,
          access: { mode: 'none' },
          createdAt: '',
          peerUid: p.other,
          peerUsername: info?.username || '',
          peerName: info?.name || '',
          peerAvatar: info?.avatar || '',
          peerRole: info?.role || '',
        } as any);
      }
      // Last message previews for the chat list rows, read in one parallel
      // sweep, then delivered receipts for anything recent so senders see
      // the double tick once this member's app has pulled the list.
            // BATCH 999: every row also carries its own unread count, so the list
      // shows WHICH chat holds the unread messages, not just the total on
      // the sidebar icon. Same rule everywhere: unreadFor seeds a member who
      // has never seen the chat at the current count (history is not an
      // unread notification) and counts everything posted after their marker.
      const lastResults = await Promise.all(groups.map(async (g: any) => {
        let last: any = null;
        try {
          const s = await adminRtdb.ref(`chat/groups/${g.id}/messages`).limitToLast(1).get();
          s.forEach((c) => {
            const v = c.val() || {};
            last = { text: cleanStr(v.text, 120), at: Number(v.at) || 0, removed: Boolean(v.removed), role: cleanStr(v.role, 20), fileKind: effectiveFileKind(v.fileKind, v.fileUrl) || (readMaterialRefValue(v.materialRef) ? 'material' : null) || (readAssessmentRefValue(v.assessmentRef) ? 'assessment' : null) || (readTimetableRefValue(v.timetableRef) ? 'timetable' : null) };
          });
        } catch { last = null; }
        let unread = 0;
        try { unread = await unreadFor(g.id, caller.uid, { seedIfNew: true }); } catch { unread = 0; }
        return { last, unread };
      }));
      groups.forEach((g: any, i: number) => { g.lastMessage = lastResults[i].last; g.unread = lastResults[i].unread; });
      const recentCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const deliverIds = groups.filter((g: any) => g.lastMessage && g.lastMessage.at >= recentCutoff).slice(0, 25).map((g: any) => g.id);
      await Promise.all(deliverIds.map((id: string) => markReadState(id, caller.uid, 'delivered')));
      const reportsSnap = await adminDb.collection('chatReports')
        .where('centreId', '==', centreId).orderBy('createdAt', 'desc').limit(50).get();
      const reports = reportsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      res.json({
        ok: true,
        role: membership.role,
        settings: centreChat,
        platform: {
          mockPracticeChannelName: tosChat.mockPracticeChannelName,
          mockPracticeThresholdPercent: tosChat.mockPracticeThresholdPercent,
          defaultGroupSubjects: tosChat.defaultGroupSubjects,
          photoMaxKb: tosChat.photoMaxKb,
          retentionDays: tosChat.retentionDays,
          messageMaxChars: tosChat.messageMaxChars,
          postRateLimitPerDay: tosChat.postRateLimitPerDay,
          autoPosts: tosChat.autoPosts,
        },
        groups,
        reports,
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] facility bootstrap failed');
    }
  });

  // Batch 934: the live badge behind the student's chat orb. One number, the
  // unread total across the student's PERSONAL chats only (groups, subject
  // rooms and channels never count), cheap enough for the hub to poll every
  // few seconds without ever opening the chat screen.
  app.get('/api/student/chat/unread-badge', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stuSnap = await getStudentDoc(caller.uid);
      if (!stuSnap) return res.status(403).json({ error: 'No student record is linked to this account.' });
      const student = stuSnap.data() as any;
      const centreId = cleanStr(student.centreId, 120);
      if (!centreId) return res.status(403).json({ error: 'No facility is linked to this account.' });
      await requireMembership(caller, centreId);
      const entitlements = await getCentreEntitlements(centreId);
      if (entitlements.chat !== true) return res.json({ ok: true, unread: 0 });
      const unread = await personalUnreadTotal(caller.uid);
      res.json({ ok: true, unread });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] student unread badge failed');
    }
  });

  // The same badge for the facility side: admins see it beside Chat in the
  // sidebar, tutors on the chat button in their bottom navigation. Personal
  // chats only, the same rule the chat lists themselves use.
  app.get('/api/centre/chat/unread-badge', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const unread = await personalUnreadTotal(caller.uid);
      res.json({ ok: true, unread });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] staff unread badge failed');
    }
  });

  app.post('/api/centre/chat/groups', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const name = cleanStr(body.name, MAX_NAME_CHARS);
      if (!name) throw httpError(400, 'Give the group a name.');
      const kind = body.kind === 'announcements' ? 'announcements' : 'custom';
      const subject = kind === 'custom' && typeof body.subject === 'string' && body.subject.trim()
        ? cleanStr(body.subject, MAX_SUBJECT_CHARS) : null;
      // Batch 989: the audience picker replaces the old optional subject tag.
      const audience = groupAudienceOf(body.audience);
      const access = validateAccess(body.access);
      const now = new Date().toISOString();
      const ref = await adminDb.collection('chatGroups').add({
        centreId,
        name,
        kind,
        subject,
        audience,
        access,
        createdBy: caller.uid,
        createdByRole: 'centre_admin',
        createdAt: now,
        updatedAt: now,
        active: true,
      });
      res.json({ ok: true, groupId: ref.id });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] group create failed');
    }
  });

  app.put('/api/centre/chat/groups/:id', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const group = await loadGroup(String(req.params.id || ''));
      if (group.kind === 'tos_channel' || group.centreId !== centreId) throw httpError(404, 'Group not found.');
      const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (typeof body.name === 'string' && body.name.trim()) update.name = cleanStr(body.name, MAX_NAME_CHARS);
      if (body.access && typeof body.access === 'object') update.access = validateAccess(body.access);
      if (body.audience !== undefined) update.audience = groupAudienceOf(body.audience);
      await adminDb.collection('chatGroups').doc(group.id).update(update);
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] group update failed');
    }
  });

  app.get('/api/centre/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      res.json({ ok: true, settings: await getCentreChat(centreId) });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] facility settings read failed');
    }
  });

  app.put('/api/centre/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const merged = mergeCentreChat(body.settings);
      await adminDb.collection('centres').doc(centreId).set(
        { chat: { ...merged, updatedAt: new Date().toISOString() } },
        { merge: true },
      );
      res.json({ ok: true, settings: await getCentreChat(centreId) });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] facility settings save failed');
    }
  });

  app.get('/api/centre/chat/reports', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = cleanStr(req.query.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const status = cleanStr(req.query.status, 20);
      let query = adminDb.collection('chatReports').where('centreId', '==', centreId).orderBy('createdAt', 'desc');
      if (status === 'pending') query = query.where('status', '==', 'pending').limit(50) as any;
      else query = query.limit(100);
      const snap = await query.get();
      res.json({ ok: true, reports: snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] facility reports read failed');
    }
  });

  // One action per report: remove the message, mute the student, dismiss, or
  // escalate to TOS. Mute days come from the centre's own muteDayOptions.
  app.post('/api/centre/chat/reports/:id/action', async (req, res) => {
    try {
      const caller = getCaller(req);
      const body = req.body || {};
      const centreId = cleanStr(body.centreId, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const isTutor = membership.role === 'tutor';
      const reportRef = adminDb.collection('chatReports').doc(String(req.params.id || ''));
      const reportSnap = await reportRef.get();
      if (!reportSnap.exists) throw httpError(404, 'Report not found.');
      const report = reportSnap.data() as any;
      if (report.centreId !== centreId) throw httpError(404, 'Report not found.');
      const action = cleanStr(body.action, 20);
      if (isTutor && action !== 'remove') throw httpError(403, 'Only facility admins can do that.');
      if (isTutor) {
        const cc = await getCentreChat(centreId);
        if (!cc.tutorsCanRemove) throw httpError(403, 'Tutors cannot remove messages in your facility.');
      }
      const now = new Date().toISOString();
      const resolve = (resolution: string) => reportRef.set({
        status: 'resolved', resolution, handledBy: caller.uid, handledByRole: membership.role, resolvedAt: now,
      }, { merge: true });

      if (action === 'remove') {
        const msgRef = adminRtdb.ref(`chat/groups/${report.groupId}/messages/${report.messageId}`);
        const msgSnap = await msgRef.get();
        const msg = msgSnap.val();
        if (!msg) throw httpError(404, 'That message is no longer available.');
        if (msg.role === 'tos') throw httpError(403, 'Facility admins cannot remove TOS posts.');
        if (msg.role === 'tutor' && membership.role === 'tutor') throw httpError(403, 'Tutors cannot remove tutor messages.');
        await msgRef.set({ ...msg, removed: { by: caller.uid, byRole: membership.role, at: ServerValue.TIMESTAMP } });
        await resolve('message_removed');
      } else if (action === 'mute') {
        const centreChat = await getCentreChat(centreId);
        const days = clampInt(body.days, 0, 365, 0);
        if (!centreChat.muteDayOptions.includes(days)) throw httpError(400, 'Choose a mute length from your saved options.');
        await adminDb.collection('chatMutes').doc(`${centreId}__${report.offenderUid}`).set({
          centreId, uid: report.offenderUid, until: Date.now() + days * DAY_MS, by: caller.uid, createdAt: now,
        }, { merge: true });
        await resolve('muted');
      } else if (action === 'dismiss') {
        await resolve('dismissed');
      } else if (action === 'escalate') {
        await reportRef.set({ status: 'escalated', escalatedAt: now, escalatedBy: caller.uid }, { merge: true });
      } else {
        throw httpError(400, 'Unknown action.');
      }
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] report action failed');
    }
  });

  // ------------------------------------------------------------------
  // TOS routes (T1-T3 screens)
  // ------------------------------------------------------------------

  app.get('/api/tos/chat/settings', async (req, res) => {
    try {
      getCaller(req);
      res.json({ ok: true, settings: await getTosChat() });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos settings read failed');
    }
  });

  app.put('/api/tos/chat/settings', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const merged = mergeTosChat(req.body?.settings);
      await adminDb.collection('platformConfig').doc('global').set(
        { chat: { ...merged, updatedAt: new Date().toISOString() } },
        { merge: true },
      );
      res.json({ ok: true, settings: await getTosChat() });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos settings save failed');
    }
  });

  // Batch 146: the TOS console's subject-channel tools. The preview is a dry
  // run; the backfill only runs when the console sends it after showing the
  // plan, and the old per-facility subject groups are removed only behind a
  // typed DELETE confirm after the same dry run.
  app.get('/api/tos/chat/subject-channels/preview', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const plan = await subjectChannelPlan();
      res.json({ ok: true, toCreate: plan.toCreate, toExtend: plan.toExtend });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] subject channel preview failed');
    }
  });

  app.post('/api/tos/chat/subject-channels/backfill', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const examsSnap = await adminDb.collection('examTypes').get();
      let created = 0;
      let extended = 0;
      for (const d of examsSnap.docs) {
        const raw = (d.data() as Record<string, unknown>)?.subjects;
        if (!Array.isArray(raw) || raw.length === 0) continue;
        const r = await ensureSubjectChannelsForExam(d.id, raw);
        created += r.created;
        extended += r.extended;
      }
      res.json({ ok: true, created, extended });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] subject channel backfill failed');
    }
  });

  app.get('/api/tos/chat/subject-groups/preview', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const snap = await adminDb.collection('chatGroups').where('kind', '==', 'subject').limit(300).get();
      const centreIds = Array.from(new Set(snap.docs.map((d) => cleanStr((d.data() as Record<string, unknown>)?.centreId, 120)).filter(Boolean)));
      const centreNames = new Map<string, string>();
      await Promise.all(centreIds.map(async (cid) => {
        try {
          const cd = await adminDb.collection('centres').doc(cid).get();
          if (cd.exists) centreNames.set(cid, cleanStr((cd.data() as Record<string, unknown>)?.name, 120) || cid);
        } catch { /* the facility name is display only */ }
      }));
      const groups: { id: string; name: string; centreName: string; createdAt: string }[] = [];
      snap.forEach((d) => {
        const v = d.data() as Record<string, unknown>;
        const cid = cleanStr(v?.centreId, 120);
        groups.push({ id: d.id, name: cleanStr(v?.name, 60), centreName: centreNames.get(cid) || cid || 'Unknown facility', createdAt: cleanStr(v?.createdAt, 40) });
      });
      res.json({ ok: true, count: groups.length, groups });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] subject group preview failed');
    }
  });

  app.post('/api/tos/chat/subject-groups/delete', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      if (String(req.body?.confirm || '') !== 'DELETE') throw httpError(400, 'Type DELETE to confirm the removal.');
      const snap = await adminDb.collection('chatGroups').where('kind', '==', 'subject').limit(300).get();
      let deleted = 0;
      for (const d of snap.docs) {
        try { await adminRtdb.ref(`chat/groups/${d.id}`).remove(); } catch { /* already gone */ }
        await adminDb.collection('chatGroups').doc(d.id).delete();
        deleted++;
      }
      res.json({ ok: true, deleted });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] subject group removal failed');
    }
  });

  // Batch 148: the console uploads a channel's profile picture through
  // here (same unsigned Cloudinary preset and size cap as chat photos), so
  // the create and update routes only ever store a hosted https URL.
  app.get('/api/tos/chat/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(500, 'File hosting is not configured on this deployment.');
      res.json({ ok: true, cloud, preset, folder: 'tos/chat' });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos upload config failed');
    }
  });

  app.post('/api/tos/chat/channel-photo', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const url = await uploadChatPhoto(String(req.body?.dataUrl || ''), (await getTosChat()).photoMaxKb);
      res.json({ ok: true, url });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] channel photo upload failed');
    }
  });

  // The TOS-owned cross-centre channel (Mock and Practice). Created once,
  // explicitly, by TOS; centre admins can never edit or remove it.
  app.post('/api/tos/chat/channel/create', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const name = cleanStr(String(req.body?.name ?? ''), 60);
      if (!name) throw httpError(400, 'Name the channel first.');
      const commentsEnabled = req.body?.commentsEnabled === true;
      // Batch 151: posting can be opened to members, with a server-enforced
      // pull-off gap between their posts (0 = off).
      const allowStudentPosts = req.body?.allowStudentPosts === true;
      const pullOffMinutes = channelPullOff(req.body?.pullOffMinutes);
      // Batch 148: an optional profile picture (uploaded through the
      // channel-photo route first, so only a hosted https URL is stored) and
      // the exam programmes the channel belongs to.
      const photoUrl = typeof req.body?.photoUrl === 'string' && req.body.photoUrl.startsWith('https://') ? req.body.photoUrl.trim().slice(0, 2000) : '';
      const examTypes = Array.isArray(req.body?.examTypes)
        ? Array.from(new Set((req.body.examTypes as unknown[]).map((k) => cleanStr(k, 40)).filter((k) => /^[a-z0-9-]+$/.test(k)))).slice(0, 12)
        : [];
      const now = new Date().toISOString();
      const ref = await adminDb.collection('chatGroups').add({
        centreId: null,
        name,
        kind: 'tos_channel',
        // One audience per channel: students, tutors or centre admins.
        audience: channelAudienceOf(req.body?.audience),
        // Announcement-only by default; TOS opts a channel into comments.
        commentsEnabled,
        allowStudentPosts,
        pullOffMinutes,
        subject: null,
        photoUrl: photoUrl || null,
        examTypes,
        access: { mode: 'centre_default', thresholdPercent: null },
        createdBy: caller.uid,
        createdByRole: 'tos',
        createdAt: now,
        updatedAt: now,
        active: true,
      });
      res.json({ ok: true, groupId: ref.id });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] channel create failed');
    }
  });

  // TOS channel management: rename an existing channel or flip its comments
  // toggle (announcement-only versus open to comments).
  app.post('/api/tos/chat/channel/update', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const channelId = cleanStr(String(req.body?.channelId ?? ''), 64);
      if (!channelId) throw httpError(400, 'Which channel?');
      const ref = adminDb.collection('chatGroups').doc(channelId);
      const doc = await ref.get();
      if (!doc.exists || (doc.data() as any)?.kind !== 'tos_channel') throw httpError(404, 'Channel not found.');
      const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (typeof req.body?.name === 'string' && cleanStr(req.body.name, 60)) patch.name = cleanStr(req.body.name, 60);
      if (req.body?.commentsEnabled !== undefined) patch.commentsEnabled = req.body.commentsEnabled === true;
      if (req.body?.allowStudentPosts !== undefined) patch.allowStudentPosts = req.body.allowStudentPosts === true;
      if (req.body?.pullOffMinutes !== undefined) patch.pullOffMinutes = channelPullOff(req.body.pullOffMinutes);
      if (req.body?.audience !== undefined) patch.audience = channelAudienceOf(req.body.audience);
      // Batch 148: the profile picture (an empty string clears it) and the
      // exam programmes. A subject channel's exam list belongs to the
      // registry, so the exam picker only applies to custom channels.
      if (typeof req.body?.photoUrl === 'string') patch.photoUrl = req.body.photoUrl.startsWith('https://') ? req.body.photoUrl.trim().slice(0, 2000) : null;
      if (Array.isArray(req.body?.examTypes) && (doc.data() as Record<string, unknown>)?.subject == null) {
        patch.examTypes = Array.from(new Set((req.body.examTypes as unknown[]).map((k) => cleanStr(k, 40)).filter((k) => /^[a-z0-9-]+$/.test(k)))).slice(0, 12);
      }
      await ref.set(patch, { merge: true });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] channel update failed');
    }
  });

  app.get('/api/tos/chat/channel/list', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').orderBy('createdAt', 'desc').limit(100).get();
      const channels: Record<string, unknown>[] = [];
      snap.forEach((d) => {
        const v = d.data() as any;
        channels.push({ id: d.id, name: cleanStr(v?.name, 60), createdAt: cleanStr(v?.createdAt, 40), commentsEnabled: v?.commentsEnabled === true, allowStudentPosts: v?.allowStudentPosts === true, pullOffMinutes: channelPullOff(v?.pullOffMinutes), audience: channelAudienceOf(v?.audience), subject: v?.subject ? cleanStr(v.subject, 60) : null, photoUrl: typeof v?.photoUrl === 'string' && v.photoUrl ? v.photoUrl.slice(0, 2000) : null, examTypes: Array.isArray(v?.examTypes) ? (v.examTypes as unknown[]).map((x) => cleanStr(x, 40)) : [] });
      });
      res.json({ ok: true, channels });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] channel list failed');
    }
  });

  app.get('/api/tos/chat/channel', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const wanted = cleanStr(String((req.query || {}).channelId || ''), 64);
      let snap: { empty: boolean; docs: { id: string; data: () => unknown }[] };
      if (wanted) {
        const doc = await adminDb.collection('chatGroups').doc(wanted).get();
        if (!doc.exists || (doc.data() as any)?.kind !== 'tos_channel') throw httpError(404, 'Channel not found.');
        snap = { empty: false, docs: [doc as unknown as { id: string; data: () => unknown }] };
      } else {
        snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').orderBy('createdAt', 'desc').limit(1).get() as unknown as { empty: boolean; docs: { id: string; data: () => unknown }[] };
      }
      if (snap.empty) return res.json({ ok: true, channel: null, messages: [] });
      const group = loadGroupFromDoc(snap.docs[0] as any);
      // Batch 161: the live head check for the console view.
      if (req.query.headOnly === '1') {
        const meta = await readMeta(group.id);
        return res.json({ ok: true, head: meta.msgCount + ':' + meta.pruned });
      }
      const tosChat = await getTosChat();
      const limit = clampInt(req.query.limit, 1, MAX_PAGE, MAX_PAGE);
      await pruneOld(group, tosChat.retentionDays);
      const messagesSnap = await adminRtdb.ref(`chat/groups/${group.id}/messages`).orderByChild('at').limitToLast(limit).get();
      const messages: any[] = [];
      messagesSnap.forEach((c) => {
        const v = c.val() || {};
        messages.push({
          id: c.key,
          uid: cleanStr(v.uid, 64),
          username: cleanStr(v.username, 16),
          role: cleanStr(v.role, 20),
          text: String(v.text ?? '').slice(0, tosChat.messageMaxChars),
          photoUrl: typeof v.photoUrl === 'string' ? v.photoUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileUrl: typeof v.fileUrl === 'string' ? v.fileUrl.slice(0, MAX_PHOTO_URL_CHARS) : null,
          fileName: typeof v.fileName === 'string' ? cleanStr(v.fileName, 120) : null,
          fileKind: typeof v.fileKind === 'string' ? cleanStr(v.fileKind, 20) : null,
          fileSize: Math.max(0, Math.round(Number(v.fileSize) || 0)) || null,
          at: Number(v.at) || 0,
          removed: Boolean(v.removed),
          forwardedFrom: typeof v.forwardedFrom === 'string' ? cleanStr(v.forwardedFrom, 80) : null,
          replyTo: v.replyTo && typeof v.replyTo === 'object' ? { id: cleanStr(v.replyTo.id, 128), username: cleanStr(v.replyTo.username, 16), excerpt: String(v.replyTo.excerpt ?? '').slice(0, 140) } : null,
          // Batch 260: a mirrored status reply carries the status it answers
          // through to the app, so the thread can quote it at the head of
          // the message.
          statusReply: v.statusReply && typeof v.statusReply === 'object' ? {
            ownerName: cleanStr(v.statusReply.ownerName, MAX_NAME_CHARS),
            ownerUsername: cleanStr(v.statusReply.ownerUsername, 16),
            kind: cleanStr(v.statusReply.kind, 10) || 'text',
            text: String(v.statusReply.text ?? '').slice(0, 120),
            bg: typeof v.statusReply.bg === 'string' ? v.statusReply.bg.slice(0, 9) : '',
            photoUrl: typeof v.statusReply.photoUrl === 'string' ? v.statusReply.photoUrl.slice(0, 2000) : null,
            videoUrl: typeof v.statusReply.videoUrl === 'string' ? v.statusReply.videoUrl.slice(0, 2000) : null,
            // Batch 278: the ids the chat needs to open the status this
            // reply answers.
            statusId: cleanStr(v.statusReply.statusId, 64),
            ownerUid: cleanStr(v.statusReply.ownerUid, 64),
          } : null,
          // Batch 930: a study material reference rides with its snapshot.
          materialRef: readMaterialRefValue(v.materialRef),
          // Batch 932: assessment and timetable references ride the same way.
          assessmentRef: readAssessmentRefValue(v.assessmentRef),
          timetableRef: readTimetableRefValue(v.timetableRef),
          reactions: sanitizeReactions(v.reactions),
          mine: v.uid === caller.uid,
        });
      });
      const meta = await readMeta(group.id);
      res.json({ ok: true, channel: group, messages: messages.reverse(), meta, head: meta.msgCount + ':' + meta.pruned });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] channel read failed');
    }
  });

  app.post('/api/tos/chat/channel/messages', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const wantedId = cleanStr(String(req.body?.channelId ?? ''), 64);
      let group;
      if (wantedId) {
        const doc = await adminDb.collection('chatGroups').doc(wantedId).get();
        if (!doc.exists || (doc.data() as any)?.kind !== 'tos_channel') throw httpError(404, 'Channel not found.');
        group = loadGroupFromDoc(doc as Parameters<typeof loadGroupFromDoc>[0]);
      } else {
        const snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').orderBy('createdAt', 'desc').limit(1).get();
        if (snap.empty) throw httpError(404, 'Create the channel first.');
        group = loadGroupFromDoc(snap.docs[0]);
      }
      const tosChat = await getTosChat();
      const body = req.body || {};
      const text = String(body.text ?? '').replace(/\s+$/g, '');
      // Batch 161: the console can attach a photo, a video or any file to a
      // channel post. The browser uploads the file itself and posts the
      // hosted URL, so the server only checks where it points and its size.
      const photoUrl = typeof body.photoUrl === 'string' && body.photoUrl.trim()
        ? body.photoUrl.trim().slice(0, MAX_PHOTO_URL_CHARS)
        : null;
      if (photoUrl && !photoUrl.startsWith('https://res.cloudinary.com/' + String(process.env.CLOUDINARY_CLOUD_NAME || '') + '/')) throw httpError(400, 'Upload the picture through this app first.');
      let fileUrl: string | null = null;
      let fileName: string | null = null;
      let fileKind: string | null = null;
      let fileSize: number | null = null;
      if (typeof body.fileUrl === 'string' && body.fileUrl.trim()) {
        const url = body.fileUrl.trim().slice(0, MAX_PHOTO_URL_CHARS);
        const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
        if (!cloud || !url.startsWith('https://res.cloudinary.com/' + cloud + '/')) throw httpError(400, 'Upload the file through this app first.');
        await verifyChatFileSize(url, 25);
        fileUrl = url;
        fileName = cleanStr(String(body.fileName ?? ''), 120) || 'File';
        fileKind = cleanStr(String(body.fileKind ?? ''), 20) || 'file';
        fileSize = Math.max(0, Math.round(Number(body.fileSize) || 0)) || null;
      }
      // Batch 930: the console can reference a Library study material in a
      // channel post. Same snapshot rule: the server reads the material
      // itself and writes the compact payload.
      let materialRef: Record<string, unknown> | null = null;
      const wantedMaterial = cleanRefStr(body.materialId ?? '', 128);
      if (wantedMaterial) {
        const doc = await adminDb.collection('tosMaterials').doc(wantedMaterial).get();
        if (!doc.exists) throw httpError(404, 'That study material is no longer in the Library.');
        materialRef = materialRefPayload(wantedMaterial, doc.data() as any, 'tos');
      }
      if (!text && !photoUrl && !fileUrl && !materialRef) throw httpError(400, 'Write a message first.');
      if (text.length > tosChat.messageMaxChars) throw httpError(400, `Messages can be up to ${tosChat.messageMaxChars} characters.`);
      const replyTo = await buildReplyTo(group.id, body.replyTo);
      const fileExtras = fileUrl ? { fileUrl, fileName, fileKind, fileSize } : {};
      await writeMessage(group, { uid: caller.uid, username: 'Admin', role: 'tos' }, text.slice(0, tosChat.messageMaxChars), photoUrl, { ...(replyTo ? { replyTo } : {}), ...fileExtras, ...(materialRef ? { materialRef } : {}) });
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos post failed');
    }
  });

  // TOS reactions and removals inside the platform channel.
  app.post('/api/tos/chat/channel/messages/:msgId/react', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(1).get();
      if (snap.empty) throw httpError(404, 'Create the channel first.');
      const group = loadGroupFromDoc(snap.docs[0]);
      const emoji = sanitizeEmoji(req.body?.emoji);
      if (!emoji) throw httpError(400, 'Pick a reaction from the list.');
      await toggleReaction(group.id, String(req.params.msgId || ''), caller.uid, emoji);
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos react failed');
    }
  });

  app.post('/api/tos/chat/channel/messages/:msgId/remove', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const snap = await adminDb.collection('chatGroups').where('kind', '==', 'tos_channel').limit(1).get();
      if (snap.empty) throw httpError(404, 'Create the channel first.');
      const group = loadGroupFromDoc(snap.docs[0]);
      const msgRef = adminRtdb.ref(`chat/groups/${group.id}/messages/${cleanStr(String(req.params.msgId || ''), 128)}`);
      const m = await msgRef.get();
      const v = m.val();
      if (!v) throw httpError(404, 'That message is no longer available.');
      if (v.removed) return res.json({ ok: true });
      // Total removal for everyone, not a placeholder.
      await msgRef.remove();
      const metaRef = adminRtdb.ref(`chat/groups/${group.id}/meta`);
      await metaRef.transaction((m: any) => ({ ...(m || {}), msgCount: Math.max(0, (Number(m?.msgCount) || 0) - 1) }));
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos remove failed');
    }
  });

  app.get('/api/tos/chat/overview', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const [tosChat, centresSnap, groupsSnap, escalatedSnap] = await Promise.all([
        getTosChat(),
        adminDb.collection('centres').limit(100).get(),
        adminDb.collection('chatGroups').limit(200).get(),
        adminDb.collection('chatReports').where('status', '==', 'escalated').limit(100).get(),
      ]);
      const centres = centresSnap.docs.map((d) => ({ id: d.id, name: cleanStr((d.data() as any).name, 120) }));
      const byCentre: Record<string, { groups: number; channel: boolean }> = {};
      groupsSnap.docs.forEach((g) => {
        const v = g.data() as any;
        if (v.active === false) return;
        const cid = cleanStr(v.centreId, 120) || '';
        if (!cid) return;
        byCentre[cid] = byCentre[cid] || { groups: 0, channel: false };
        byCentre[cid].groups += 1;
      });
      const escalatedCentreIds = new Set(escalatedSnap.docs.map((d) => cleanStr((d.data() as any).centreId, 120)));
      res.json({
        ok: true,
        settings: tosChat,
        centres: centres.map((c) => ({
          id: c.id,
          name: c.name,
          groups: (byCentre[c.id] || { groups: 0, channel: false }).groups,
          escalatedReports: escalatedCentreIds.has(c.id),
        })),
        totals: { groups: groupsSnap.docs.filter((g) => (g.data() as any).active !== false).length, escalated: escalatedSnap.size },
      });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos overview failed');
    }
  });

  // TOS sees only escalated reports, each with the centre name beside it.
  app.get('/api/tos/chat/reports', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const snap = await adminDb.collection('chatReports').where('status', '==', 'escalated').limit(100).get();
      const centres = await adminDb.collection('centres').limit(100).get();
      const nameById = new Map<string, string>();
      centres.docs.forEach((d) => nameById.set(d.id, cleanStr((d.data() as any).name, 120)));
      const reports = snap.docs.map((d) => {
        const v = d.data() as any;
        return { id: d.id, ...v, centreName: nameById.get(cleanStr(v.centreId, 120)) || '' };
      });
      res.json({ ok: true, reports });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos reports read failed');
    }
  });

  app.post('/api/tos/chat/reports/:id/action', async (req, res) => {
    try {
      const caller = getCaller(req);
      if (!caller.tos) throw httpError(403, 'Not allowed.');
      const reportRef = adminDb.collection('chatReports').doc(String(req.params.id || ''));
      const reportSnap = await reportRef.get();
      if (!reportSnap.exists) throw httpError(404, 'Report not found.');
      const report = reportSnap.data() as any;
      if (report.status !== 'escalated') throw httpError(400, 'Only escalated reports come to TOS.');
      const action = cleanStr(req.body?.action, 20);
      const now = new Date().toISOString();
      if (action === 'remove') {
        const msgRef = adminRtdb.ref(`chat/groups/${report.groupId}/messages/${report.messageId}`);
        const msgSnap = await msgRef.get();
        const msg = msgSnap.val();
        if (!msg) throw httpError(404, 'That message is no longer available.');
        await msgRef.set({ ...msg, removed: { by: caller.uid, byRole: 'tos', at: ServerValue.TIMESTAMP } });
        await reportRef.set({ status: 'resolved', resolution: 'removed_by_tos', handledBy: caller.uid, resolvedAt: now }, { merge: true });
      } else if (action === 'dismiss') {
        await reportRef.set({ status: 'resolved', resolution: 'dismissed_by_tos', handledBy: caller.uid, resolvedAt: now }, { merge: true });
      } else {
        throw httpError(400, 'Unknown action.');
      }
      res.json({ ok: true });
    } catch (error: any) {
      handleRouteError(res, error, '[chat] tos report action failed');
    }
  });
}

// ---------------------------------------------------------------------------
// Shared helpers kept after the routes for readability.
// ---------------------------------------------------------------------------

function loadGroupFromDoc(doc: QueryDocumentSnapshot<DocumentData>): GroupDoc {
  const d = doc.data() as any;
  return {
    id: doc.id,
    centreId: d.centreId ?? null,
    name: cleanStr(d.name, MAX_NAME_CHARS),
    kind: d.kind,
    subject: d.subject ? cleanStr(d.subject, MAX_SUBJECT_CHARS) : null,
    // Batch 158: the channel's profile picture travels with every read, so
    // the student and staff lists and room headers can show the photo that
    // was uploaded instead of falling back to the icon.
    photoUrl: typeof d.photoUrl === 'string' && d.photoUrl.startsWith('https://') ? d.photoUrl.slice(0, 2000) : null,
    access: d.access && typeof d.access === 'object' ? d.access : { mode: 'centre_default' },
    audience: channelAudienceOf(d.audience),
    createdBy: cleanStr(d.createdBy, 64),
    createdByRole: cleanStr(d.createdByRole, 20),
    createdAt: cleanStr(d.createdAt, 40),
    updatedAt: cleanStr(d.updatedAt, 40),
    active: d.active !== false,
    members: Array.isArray(d.members) ? d.members.map((x: any) => cleanStr(String(x), 64)).filter(Boolean) : [],
  };
}

function validateAccess(raw: any): ChatAccessRule {
  const mode = raw?.mode === 'custom' ? 'custom' : raw?.mode === 'none' ? 'none' : 'centre_default';
  if (mode !== 'custom') return { mode, thresholdPercent: null };
  return { mode, thresholdPercent: clampInt(raw.thresholdPercent, 0, 100, 0) };
}

function handleRouteError(res: express.Response, error: any, context: string): void {
  const done = (code: number, body: unknown) => { res.status(code).json(body); };
  if (error?.status) {
    // Locked students get their real numbers back inside the 403 body.
    if (error.status === 403 && error.message.startsWith('{')) {
      try {
        const payload = JSON.parse(error.message);
        done(403, { ok: false, ...payload });
        return;
      } catch { /* fall through to the plain error below */ }
    }
    done(error.status, { error: error.message });
    return;
  }
  console.error(`${context}:`, error?.message || error);
  done(500, { error: 'A server error occurred. Please try again.' });
}
