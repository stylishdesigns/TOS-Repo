import express from 'express';
import * as crypto from 'crypto';
import { STARTING_CONFIG } from './platformDefaults';
import { MATH_STARTER_PACK, MATH_STARTER_PACK_SUBJECT, MATH_VIDEO_DURATIONS } from './data/mathStarterPack';
import { SCIENCE_STARTER_PACKS, SCIENCE_VIDEO_DURATIONS } from './data/scienceStarterPack';
import { COMMERCIAL_STARTER_PACKS, COMMERCIAL_VIDEO_DURATIONS } from './data/commercialStarterPack';
import { ART_STARTER_PACKS, ART_VIDEO_DURATIONS } from './data/artStarterPack';
import { ENGLISH_STARTER_PACKS } from './data/englishStarterPack';
import { CIVIC_STARTER_PACKS } from './data/civicStarterPack';
import { canonicalVideoSubjectName, familyLabelOf, subjectKey } from '../lib/subjectFamilies';
import { adminAuth, adminDb, projectId } from './firebaseAdmin';
import { MATERIALS_CACHE_TTL_MS, REGISTRY_CACHE_TTL_MS, readCacheDrop, readCacheGet, readCacheGetPayload, readCacheSet, readCacheSetPayload } from './readCache';
import { applyVideoBeacon, clampWatchPct, computeVideoScore, humanViews, rankCompare, videoRankConfigFrom, videoStatKey, VIDEO_RANK_DEFAULTS, type VideoRankConfig } from './videoRanking';
import { checkMarkingRate, markEssays, validateMarkingBody } from './essayMarking';
import { ensureSubjectChannelsForExam } from './chatRoutes';
import { GoogleAuth } from 'google-auth-library';
import { runStaffPayReminderSweep } from './staffPayReminders';
import { provisionSeats, getSeatPool, facilityTier, countPaidSeatsForCentre, addSeatsForCentre, enforceSeatConfigAcrossFacilities } from './seatDays';
import { runSeatPolicySweep } from './seatSweep';
import { payAccount, paidSeatStats, createUpgradeRequest, attachReceiptToUpgradeRequest, listUpgradeRequests, decideUpgradeRequest, listSeatPayments, notifySeatPaymentRegistered } from './seatUpgrades';
import { fileCustomExamRequests } from './examRequests';
import {
  Caller,
  countActiveStudents,
  effectiveStatus,
  getPlatformConfig,
  getPlatformPlan,
  httpError,
  requireMembership,
  seatCapFor,
  setSeatSwitchService,
} from './tenantService';
import {
  buildStaffInviteEmail,
  buildStudentInviteEmail,
  buildVerificationEmail,
  emailProviderConfigured,
  sendEmail,
  sendOtpEmail,
  sendPasswordResetOtpEmail,
  sendStudentPasswordResetOtpEmail,
  sendAccountPasswordResetOtpEmail,
} from './email';
import { validateStudentInvite, buildStudentInviteDoc, studentInviteFirstLoginClaims } from './studentInvite';
import { normalizeExamSubjects, defaultSubjectsForExam } from '../lib/examSubjects';
import {
  beginStaffFirstLogin,
  completeFirstLogin,
  normalizeEmail,
  provisionCentre,
  regenerateAccessCode,
  resendCredentials,
  repairTrialLeftovers,
  runBillingSweep, resendLoginDetails } from './provisioning';
import { deleteCentreCascade, loadBillingMap, registerTosRoutes2 } from './tosRoutes2';
import { registerChatRoutes, postStaffPaymentDM } from './chatRoutes';
import { pushNotification } from './notificationRoutes';
import { sendPushNow } from './pushSender';
import { registerQuestionBankRoutes } from './questionBankRoutes';
import { registerProposalRoutes } from './proposalPage';
import { registerProposalApiRoutes } from './proposalRoutes';
import { adminRoleOf, requireAdminRole } from './adminRoles';
import { resolveStudentFee, resolveStudentPaid, studentProgrammeSet } from '../lib/fees';

/**
 * Prompt C routes: public lead capture and verification, the TOS platform
 * console API, owner access-code management, first-login completion, and the
 * billing sweep (manual TOS trigger + secret-protected internal trigger).
 * Registered from server.ts BEFORE the static/SPA fallback so no GET route is
 * ever swallowed by it.
 *
 * Enforcement lives here (Express + Admin SDK) and in Firestore rules, never
 * only in the UI. The /api/public/* and /api/internal/* prefixes are
 * unauthenticated by design; /public/leads/verify is gated by a one-time
 * token and /internal/* by the INTERNAL_API_SECRET header (checked by the
 * global middleware in server.ts). Everything else requires a verified
 * Firebase ID token, and TOS routes additionally require the `tos` claim.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Pulls the 11-character video id out of any normal YouTube URL shape
 *  (watch?v=, youtu.be/, shorts/, embed/, live/). Returns null for anything
 *  that is not a single YouTube video, so a playlist or channel link is
 *  refused with a clear message instead of embedded broken. */
function parseYoutubeId(raw: string): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const idOk = (v: string) => /^[A-Za-z0-9_-]{11}$/.test(v);
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return idOk(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && idOk(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (m) return m[1];
  }
  return null;
}

/** Short-lived in-memory cache for the public question-bank pointer. */
const qbPointerCache = new Map<string, { at: number; value: unknown }>();
const QB_POINTER_TTL_MS = 60 * 1000;

function cleanStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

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

/** Human one-liner for a user-agent: "Chrome on Windows" style. */
function describeDevice(ua: string): string {
  const u = ua || '';
  const browser = /Edg\//.test(u) ? 'Edge'
    : /OPR\//.test(u) ? 'Opera'
    : /SamsungBrowser/.test(u) ? 'Samsung Internet'
    : /Firefox\//.test(u) ? 'Firefox'
    : /CriOS\//.test(u) ? 'Chrome'
    : /FxiOS/.test(u) ? 'Firefox'
    : /Chrome\//.test(u) ? 'Chrome'
    : /Safari\//.test(u) ? 'Safari'
    : 'Browser';
  const os = /Windows/.test(u) ? 'Windows'
    : /Android/.test(u) ? 'Android'
    : /iPhone|iPad|iPod/.test(u) ? 'iOS'
    : /Mac OS X/.test(u) ? 'macOS'
    : /Linux/.test(u) ? 'Linux'
    : 'Unknown OS';
  return `${browser} on ${os}`;
}

function baseUrl(req: express.Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  const host = req.headers.host || 'localhost';
  return `https://${host}`;
}

/** Count-based sliding-window rate limit, shared across server instances. */
async function countRateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const ref = adminDb.collection('rateLimits').doc(`lead:${key}`);
  const allowed = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    const data = (snap.data() || {}) as { count?: number; windowStart?: number };
    const windowStart = typeof data.windowStart === 'number' ? data.windowStart : 0;
    const count = typeof data.count === 'number' ? data.count : 0;
    if (now - windowStart > windowMs) {
      tx.set(ref, { count: 1, windowStart: now, lockedUntil: null, expiresAt: new Date(now + windowMs) });
      return true;
    }
    if (count >= max) return false;
    tx.set(ref, { count: count + 1, windowStart, lockedUntil: null, expiresAt: new Date(now + windowMs) }, { merge: true });
    return true;
  });
  return allowed;
}

function clientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  return (first || req.ip || 'unknown').trim();
}

function audit(entry: Record<string, any>): Promise<unknown> {
  return adminDb
    .collection('auditLogs')
    .add({ ...entry, at: entry.at || new Date().toISOString() })
    .catch((err) => console.error('[extendedRoutes] audit write failed:', err?.message || err));
}

function validateLeadBody(body: any): Record<string, any> | string {
  if (!body || typeof body !== 'object') return 'Invalid request.';
  if (typeof body.website === 'string' && body.website.trim() !== '') return 'Request rejected.'; // honeypot
  if (body.consent !== true) return 'Consent is required.';
  const fullName = String(body.fullName || '').trim();
  const businessName = String(body.businessName || '').trim();
  const email = normalizeEmail(String(body.email || ''));
  const phoneRaw = String(body.phone || '');
  const state = String(body.state || '').trim();
  const city = String(body.city || '').trim();
  const studentCountRaw = body.studentCount;
  const studentCount = typeof studentCountRaw === 'number' && Number.isInteger(studentCountRaw) && studentCountRaw >= 1 && studentCountRaw <= 10000
    ? studentCountRaw
    : (typeof studentCountRaw === 'string' && studentCountRaw.trim().length >= 1 && studentCountRaw.trim().length <= 20 ? studentCountRaw.trim() : null);
  const examTypes = Array.isArray(body.examTypes)
    ? body.examTypes.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 10)
    : [];
  const skipTrial = body.skipTrial === true;
  // Optional accent colour the owner picked in the signup form (Nov 16).
  const accentRaw = String(body.accentColor || '').trim();
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(accentRaw) ? accentRaw.toUpperCase() : '';
  const phoneDigits = phoneRaw.replace(/\D/g, '');
  if (fullName.length < 2 || fullName.length > 100) return 'Please give your full name.';
  if (businessName.length < 2 || businessName.length > 120) return 'Please give your facility name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'That email address does not look right.';
  if (phoneDigits.length < 7 || phoneDigits.length > 15) return 'That phone number does not look right.';
  if (!studentCount) return 'How many students does your facility have?';
  if (!state || state.length > 60) return 'Please choose a state.';
  if (city.length > 60) return 'Please tell us your city.';
  if (!examTypes.length) return 'Pick at least one exam type you teach.';
  return { fullName, businessName, email, phone: phoneDigits, state, city, studentCount, examTypes, skipTrial, accentColor };
}

async function verifyCaptcha(token: any): Promise<boolean> {
  const secret = process.env.CAPTCHA_SECRET;
  if (!secret) return true; // not configured: no captcha challenge
  if (!token || typeof token !== 'string') return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
    });
    const data: any = await res.json();
    return !!data.success;
  } catch {
    return false;
  }
}

export function registerExtendedRoutes(app: express.Express): void {
/**
 * Batch 84: Firestore rules publishing from the TOS console. The rules text
 * goes to Firebase's Rules API, which validates the file first; the live
 * release only moves to the new ruleset after Firebase accepts it, so a bad
 * file is refused and the live rules are never touched. TOS staff only.
 */
app.post('/api/tos/firestore-rules/publish', async (req, res) => {
  try { requireTos(req); } catch (e: any) { return res.status(e?.status || 403).json({ error: e?.message || 'TOS staff only.' }); }
  const rules = typeof req.body?.rules === 'string' ? req.body.rules : '';
  if (!rules.trim()) return res.status(400).json({ error: 'Paste the rules file to publish.' });
  if (rules.length > 200000) return res.status(400).json({ error: 'The rules file is too large (over 200,000 characters).' });
  if (!/service\s+cloud\.firestore/.test(rules)) return res.status(400).json({ error: 'That does not look like a Firestore rules file.' });
  try {
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    const client = await auth.getClient();
    const tokenRes: any = await client.getAccessToken();
    const token = typeof tokenRes === 'string' ? tokenRes : (tokenRes?.token || null);
    if (!token) return res.status(500).json({ error: 'The server could not get a Google access token.' });
    const pid = projectId || (await auth.getProjectId());
    const base = 'https://firebaserules.googleapis.com/v1';
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } as Record<string, string>;
    const createRes = await fetch(`${base}/projects/${pid}/rulesets`, {
      method: 'POST', headers,
      body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: rules }] } }),
    });
    const created: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok) {
      return res.status(400).json({
        error: created?.error?.message || `Firebase refused the rules file (HTTP ${createRes.status}). The live rules were not changed.`,
        details: created?.error?.details ?? undefined,
      });
    }
    const releaseRes = await fetch(`${base}/projects/${pid}/releases/cloud.firestore?update_mask=ruleset_name`, {
      method: 'PATCH', headers,
      body: JSON.stringify({ name: `projects/${pid}/releases/cloud.firestore`, rulesetName: created.name }),
    });
    const released: any = await releaseRes.json().catch(() => ({}));
    if (!releaseRes.ok) {
      return res.status(500).json({
        error: released?.error?.message || `The ruleset was created but switching the live release failed (HTTP ${releaseRes.status}). Ruleset: ${created.name}`,
        rulesetName: created.name,
      });
    }
    return res.json({ ok: true, rulesetName: created.name, release: released?.name || `projects/${pid}/releases/cloud.firestore` });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'Publishing the rules failed.' });
  }
});


  // ==========================================================================
  // PUBLIC: lead capture (Prompt C Part B)
  // ==========================================================================
  // Batch 83: the portal asks the server what this admin's role may open.
  // The answer comes from the staff record itself, so a client cannot widen
  // its own access. src/lib/roleAccess.ts is the shared source of truth; the
  // client keeps a copy of the same map as its offline fallback.
  app.get('/api/admin/permissions', async (req, res) => {
    const caller = (req as any).caller;
    if (!caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const info = await adminRoleOf(caller.uid, caller.email, !!caller.tos);
      if (!info.role) {
        res.status(403).json({ error: 'No staff record found. Ask the facility owner.' });
        return;
      }
      res.json(info);
    } catch {
      res.status(500).json({ error: 'Could not read your role.' });
    }
  });

  app.post('/api/public/leads', async (req, res) => {
    try {
      const ip = clientIp(req);
      if (!(await countRateLimit(`ip-${ip.replace(/\W/g, '')}`, 20, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      }
      const checked = validateLeadBody(req.body);
      if (typeof checked === 'string') return res.status(400).json({ error: checked });
      if (!(await verifyCaptcha(req.body.captchaToken))) {
        return res.status(400).json({ error: 'Captcha verification failed. Please try again.' });
      }
      if (!(await countRateLimit(`email-${checked.email.replace(/\W/g, '')}`, 5, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests for this email. Please try again later.' });
      }

      const token = crypto.randomBytes(24).toString('hex');
      const leadRef = await adminDb.collection('leads').add({
        ...checked,
        status: 'unverified',
        verifyToken: token,
        verifyExpiresAt: new Date(Date.now() + 2 * DAY_MS).toISOString(),
        createdAt: new Date().toISOString(),
      });

      const verifyUrl = `${baseUrl(req)}/api/public/leads/verify?token=${token}`;
      const emailRes = await sendEmail(
        buildVerificationEmail({ to: checked.email, fullName: checked.fullName, businessName: checked.businessName, verifyUrl })
      );
      if (!emailRes.delivered) {
        // The link itself is not a secret and never carries credentials, so
        // logging it is safe and keeps the flow recoverable.
        console.log(`[leads] email not configured; verification link for lead ${leadRef.id}: ${verifyUrl}`);
        await leadRef.update({ emailNotDelivered: true });
      }
      await audit({ actorUid: 'public:lead-form', action: 'LEAD_CREATED', after: { leadId: leadRef.id, email: checked.email, businessName: checked.businessName } });
      res.json({ success: true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[leads] create failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save your request. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: facility-name availability for the signup pages. The facility
  // page checks live while the owner types their facility name, so the
  // address they will get (tutorialos.com/<facility-name>) is known before
  // they continue. The WHOLE name is used with every space and symbol
  // removed ("Peace Academy" -> peaceacademy) and is never shortened.
  // Taken means a centre already carries that name.
  // ==========================================================================
  const slugifyName = (raw: string) =>
    String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  // Batch 1050: the launch lookup matches more than today's name. A facility
  // app's address is fixed when the app is installed (it carries the name
  // slug from that day), so a facility that is renamed later must still
  // resolve for the apps already holding the old slug, and an address can
  // also carry the facility's own id form. Match the name slug exactly, then
  // the facility's own id, then an id that begins with the requested slug
  // (every centre id is the creation name's slug plus a number, so a
  // pre-rename slug is always a prefix of it). Without this the launch
  // lookup answered Facility not found and the app fell through to the
  // Tutorial OS landing after sign-out. The join-by-name lookup keeps its
  // exact matching on purpose: a half-typed name must never resolve to
  // another facility.
  const findCentreForSlug = (snap: { docs: any[] }, slug: string) =>
    snap.docs.find((d: any) => slugifyName(String((d.data() as any)?.name || '')) === slug)
    || snap.docs.find((d: any) => slugifyName(String(d.id || '')) === slug)
    || (slug.length >= 8
      ? snap.docs.find((d: any) => slugifyName(String(d.id || '')).startsWith(slug))
      : undefined);
  app.get('/api/public/name-check', async (req, res) => {
    try {
      const raw = String(req.query.name || '').trim();
      if (raw.length < 2) return res.json({ ok: false, reason: 'too-short' });
      if (raw.length > 120) return res.status(400).json({ error: 'Name is too long.' });
      const slug = slugifyName(raw);
      if (!slug) return res.json({ ok: false, reason: 'too-short' });
      const snap = await adminDb.collection('centres').limit(200).get();
      const taken = snap.docs.some((d) => slugifyName(String((d.data() as any)?.name || '')) === slug);
      res.json({ ok: true, slug, domain: `tutorialos.com/${slug}`, taken });
    } catch (error: any) {
      console.error('[name-check] failed:', error?.message || error);
      res.status(500).json({ error: 'Name check failed. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: per-facility PWA manifest. When a device is tied to a facility
  // (?centre=<slug>), the install popup shows that facility's own name and
  // logo, and the installed app opens on the access-code page, never the
  // platform landing page.
  // ==========================================================================
  // PUBLIC: resolve a facility by its name slug, the value each installed
  // app's manifest start_url carries (?centre=<slug>). The app binds itself
  // to THIS facility at boot, so on a phone where every facility app shares
  // one address (and therefore one login session), each app only ever shows
  // its own facility: a signed-in account that does not belong to the bound
  // facility is signed out, and the app opens on its own welcome screen.
  app.get('/api/public/centre-by-slug', async (req, res) => {
    try {
      const slug = slugifyName(String(req.query.centre || '').trim());
      if (!slug) return res.status(400).json({ error: 'Missing facility.' });
      // Batch 1038: the launch colour lookup is served from the server's
      // 60-second read cache. The pre-1038 handler read up to 200 centre
      // documents on every launch just to find one slug, which is what held
      // the splash white for a full second and burned the month's Firestore
      // reads. The cache returns the identical payload, every brand write
      // drops the prefix below, and nothing is stored on the device, so the
      // boot still never paints a stale remembered colour.
      const cachedCentre = readCacheGetPayload(`centre-by-slug:${slug}`, 60_000);
      if (cachedCentre) {
        res.set('Cache-Control', 'public, max-age=30');
        return res.json(cachedCentre);
      }
      const snap = await adminDb.collection('centres').limit(200).get();
      const doc = findCentreForSlug(snap, slug);
      if (!doc) return res.status(404).json({ error: 'Facility not found.' });
      const data = doc.data() as any;
      // Batch 66: every tier gets the payload. The batch-26 lead-tier lock
      // on this lookup is gone at the user's direction: a facility's own
      // page and app open for every facility, paid or not.
      const rawAccent = String(data.accentColor || '').trim();
      const centreBody = {
        centreId: doc.id,
        centreName: String(data.name || '').slice(0, 60),
        // Batch 1052: the facility's current slug rides along, so the app can
        // rewrite its own address to the facility's current name at launch.
        slug: slugifyName(String(data.name || '')),
        accent: /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '',
        logoUrl: String(data.logoUrl || ''),
        // Batch 76: the facility's welcome image rides along, so the app's
        // welcome screen shows the uploaded image instead of the default.
        welcomeImageUrl: typeof data.welcomeImageUrl === 'string' ? data.welcomeImageUrl : '',
        // Batch 44: a facility that switched its access code off tells the
        // app here, so the gate never shows and sign-in follows the splash.
        accessCodeRequired: data.accessCodeRequired === true,
      };
      readCacheSetPayload(`centre-by-slug:${slug}`, centreBody);
      res.set('Cache-Control', 'public, max-age=30');
      res.json(centreBody);
    } catch (error: any) {
      console.error('[centre-by-slug] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not look up that facility. Please try again.' });
    }
  });

  // ==========================================================================
  // Batch 22: seat policy for the facility itself. Plan choice (the chosen
  // plan bills every seat the facility creates) and an on-demand run of the
  // seat-policy sweep, for testing and for a "run now" button later.
  // ==========================================================================
  app.get('/api/centre/seats/plan', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const bDoc = await adminDb.collection('centreBilling').doc(centreId).get();
      const billing = (bDoc.data() || {}) as any;
      const plansSnap = await adminDb.collection('platformPlans').get();
      const plans = plansSnap.docs
        .map((d) => ({ id: d.id, name: String((d.data() as any).name || d.id), price: Number((d.data() as any).price || 0) }))
        .sort((a, b) => a.price - b.price);
      // Batch 27: everything the upgrade flow needs in one read: the paid-seat
      // minimum and how many active paid seats the facility holds (so the
      // student-count dropdown can start at the smallest valid purchase), the
      // cap, and the account facilities pay into.
      const cfg = await getPlatformConfig();
      const stats = await paidSeatStats(centreId);
      const account = await payAccount();
      // The facility's pending upgrade request, if any, drives the
      // "payment under confirmation" banner on the admin dashboard.
      let pendingUpgrade: any = null;
      try {
        const prSnap = await adminDb.collection('centreUpgradeRequests')
          .where('centreId', '==', centreId)
          .where('status', '==', 'pending')
          .get();
        const pendingDocs = prSnap.docs.sort((a, b) =>
          String((b.data() as any).createdAt || '').localeCompare(String((a.data() as any).createdAt || '')));
        if (pendingDocs.length) {
          const p = pendingDocs[0].data() as any;
          pendingUpgrade = {
            planName: String(p.planName || ''),
            seats: Number(p.seats || 0),
            total: Number(p.total || 0),
            receiptUploaded: !!p.receiptUrl,
            createdAt: String(p.createdAt || ''),
          };
        }
      } catch { /* the banner simply hides when this read fails */ }
      const cap = (cfg as any).paidSeatsUnlimited === true ? null : Math.max(1, Math.floor(Number((cfg as any).paidMaxSeats ?? 50)));
      return res.json({
        planId: String(billing.planId || ''),
        plans,
        paidSeatMinimum: Math.max(0, Math.floor(Number((cfg as any).paidSeatMinimum ?? 5))),
        activePaidSeats: stats.active,
        paidSeatsHeld: stats.total,
        paidMaxSeats: cap,
        payAccount: { name: account.name, number: account.number, bank: account.bank },
        whatsappNumber: account.whatsappNumber,
        pendingUpgrade,
      });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not load plans.' });
    }
  });

  app.post('/api/centre/seats/plan', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const planId = String(req.body?.planId || '');
      await getPlatformPlan(planId); // validates the plan exists
      await adminDb.collection('centreBilling').doc(centreId).set(
        { planId, planChosenAt: new Date().toISOString() },
        { merge: true }
      );
      await adminDb.collection('auditLogs').add({
        actorUid: caller.uid,
        centreId,
        action: 'PLAN_CHOSEN',
        after: { planId },
        at: new Date().toISOString(),
      });
      return res.json({ success: true, planId });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not save the plan.' });
    }
  });

  // Batch 23: the facility creates its own paid seat from the control room.
  // One seat per call; the cap and plan rules are the same ones payments use.
  app.post('/api/centre/seats/add', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const count = Math.floor(Number(req.body?.count ?? 1));
      if (!Number.isFinite(count) || count < 1 || count > 200) throw httpError(400, 'count must be between 1 and 200.');
      const result = await addSeatsForCentre(centreId, count);
      if (result.planRequired) return res.status(400).json({ error: result.message });
      if (result.underMinimum) {
        return res.status(409).json({ error: result.message, underMinimum: true, needed: result.needed, minimum: result.minimum, paidHeld: result.paidHeld });
      }
      if (result.capped) return res.status(409).json({ error: result.message });
      return res.json(result);
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not create the seats.' });
    }
  });

  // ==========================================================================
  // Batch 27: the upgrade flow. A facility on Free buys seats by picking a
  // plan, choosing how many students, paying by bank transfer and uploading
  // its receipt; a TOS admin confirms and the seats auto-populate. The
  // paid-seat minimum and cap are checked here and again on approval.
  // ==========================================================================
  app.post('/api/centre/seats/upgrade-request', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const centreDoc = await adminDb.collection('centres').doc(centreId).get();
      const centreName = String((centreDoc.data() as any)?.name || '');
      // The receipt comes with the request, always: a payment without proof
      // can never exist, so nothing is ever filed "awaiting confirmation"
      // before the facility uploads its receipt.
      const dataUrl = String(req.body?.receiptData || '');
      const m = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!m) return res.status(400).json({ error: 'Upload your receipt as a PNG, JPG or WebP image, or a PDF.' });
      const bytes = Math.floor((m[2].length * 3) / 4);
      if (bytes > 4 * 1024 * 1024) return res.status(413).json({ error: 'The receipt can be up to 4 MB.' });
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) return res.status(500).json({ error: 'Receipt hosting is not configured on this deployment.' });
      const endpoint = m[1] === 'application/pdf' ? 'raw' : 'image';
      const form = new FormData();
      form.append('upload_preset', preset);
      form.append('folder', 'tos/receipts');
      form.append('file', dataUrl);
      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`, { method: 'POST', body: form });
      const cd: any = await resp.json().catch(() => null);
      const receiptUrl = cd && typeof cd.secure_url === 'string' ? cd.secure_url : '';
      if (!resp.ok || !receiptUrl) return res.status(502).json({ error: 'The receipt could not be uploaded. Please try again.' });
      const result = await createUpgradeRequest({
        centreId,
        centreName,
        planId: String(req.body?.planId || ''),
        seats: Number(req.body?.seats || 0),
        receiptUrl,
        requestedByUid: caller.uid,
      });
      if (!result.ok) {
        return res.status(409).json({ error: result.error, needed: result.needed, minimum: result.minimum, active: result.active });
      }
      return res.json({ success: true, request: result.request });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not file the upgrade request.' });
    }
  });

  // The payment receipt: a PNG/JPG/WebP image or a PDF, up to 4 MB. It uploads
  // straight into the request and lands on the TOS admin console.
  app.post('/api/centre/seats/upgrade-request/receipt', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      const requestId = String(req.body?.requestId || '').trim().slice(0, 120);
      if (!centreId || !requestId) throw httpError(400, 'A facility and a request are required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const rSnap = await adminDb.collection('centreUpgradeRequests').doc(requestId).get();
      if (!rSnap.exists) throw httpError(404, 'That upgrade request no longer exists.');
      const reqDoc = (rSnap.data() || {}) as any;
      if (String(reqDoc.centreId || '') !== centreId) throw httpError(403, 'That request belongs to another facility.');
      if (String(reqDoc.status || '') !== 'pending') throw httpError(409, 'That request was already handled.');
      const dataUrl = String(req.body?.data || '');
      const m = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!m) return res.status(400).json({ error: 'Upload the receipt as a PNG, JPG or WebP image, or a PDF.' });
      const bytes = Math.floor((m[2].length * 3) / 4);
      if (bytes > 4 * 1024 * 1024) return res.status(413).json({ error: 'The receipt can be up to 4 MB.' });
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) return res.status(500).json({ error: 'Receipt hosting is not configured on this deployment.' });
      const endpoint = m[1] === 'application/pdf' ? 'raw' : 'image';
      const form = new FormData();
      form.append('upload_preset', preset);
      form.append('folder', 'tos/receipts');
      form.append('file', dataUrl);
      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`, { method: 'POST', body: form });
      const data: any = await resp.json().catch(() => null);
      const url = data && typeof data.secure_url === 'string' ? data.secure_url : '';
      if (!resp.ok || !url) return res.status(502).json({ error: 'The receipt could not be uploaded. Please try again.' });
      await attachReceiptToUpgradeRequest(requestId, url, caller.uid);
      return res.json({ ok: true, url });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'The receipt could not be uploaded.' });
    }
  });

  // Seat payment history for a facility: every seat payment made, with the
  // receipt, when it was paid and when Tutorial OS confirmed it.
  app.get('/api/centre/seats/payment-history', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const payments = await listSeatPayments(centreId);
      return res.json({ success: true, payments });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not load the seat payment history.' });
    }
  });

  app.get('/api/tos/upgrade-requests', async (req, res) => {
    try {
      requireTos(req);
      const requests = await listUpgradeRequests();
      return res.json({ requests });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not load the upgrade requests.' });
    }
  });

  app.post('/api/tos/upgrade-requests/decide', async (req, res) => {
    try {
      const caller = requireTos(req);
      const requestId = String(req.body?.requestId || '').trim().slice(0, 120);
      if (!requestId) throw httpError(400, 'requestId is required.');
      const action = String(req.body?.action || '') === 'approve' ? 'approve' : 'decline';
      const result = await decideUpgradeRequest({
        requestId,
        action,
        actorUid: caller.uid,
        declineReason: String(req.body?.declineReason || ''),
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      if (error?.message && !/server error/i.test(error.message)) {
        return res.status(409).json({ error: error.message });
      }
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not record the decision.' });
    }
  });

  app.post('/api/centre/seats/sweep', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const result = await runSeatPolicySweep({ centreId });
      return res.json({ success: true, result });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error.message || 'Could not run the seat sweep.' });
    }
  });

  app.get('/api/public/pwa-manifest', async (req, res) => {
    try {
      const slug = slugifyName(String(req.query.centre || '').trim());
      if (!slug) return res.status(400).json({ error: 'Missing facility.' });
      const snap = await adminDb.collection('centres').limit(200).get();
      const doc = findCentreForSlug(snap, slug);
      if (!doc) return res.status(404).json({ error: 'Facility not found.' });
      const name = String((doc.data() as any)?.name || 'Tutorial OS').slice(0, 60);
      const logoUrl = String((doc.data() as any)?.logoUrl || '');
      const rawAccent = String((doc.data() as any)?.accentColor || '').trim();
      const accent = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '';
      const icon = (size: number, purpose: string) => {
        const m = logoUrl.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/);
        if (m) return { src: `${m[1]}w_${size},h_${size},c_pad,b_white,f_png/${m[2]}`, sizes: `${size}x${size}`, type: 'image/png', purpose };
        return { src: size <= 192 ? '/pwa-192x192.png' : '/pwa-512x512.png', sizes: `${size}x${size}`, type: 'image/png', purpose };
      };
      res.set('Content-Type', 'application/manifest+json');
      res.set('Cache-Control', 'public, max-age=300');
      res.json({
        id: `/pwa/${slug}`,
        name,
        short_name: name.slice(0, 12),
        description: `${name} on Tutorial OS.`,
        theme_color: accent || '#EA580C',
        background_color: accent || '#EA580C',
        display: 'standalone',
        // Each facility's app starts at its own address: the access-code page
        // carrying the facility, so Chrome's periodic app refresh re-reads
        // THIS facility's manifest. With two branded apps on one phone, a
        // shared start_url would let one app drift to the other's branding.
        start_url: `/?centre=${encodeURIComponent(slug)}#access`,
        scope: '/',
        icons: [icon(192, 'any'), icon(512, 'maskable')],
        related_applications: [{ platform: 'webapp', url: `/api/public/pwa-manifest?centre=${slug}`, id: `/pwa/${slug}` }],
      });
    } catch (error: any) {
      console.error('[pwa-manifest] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not build the app manifest. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: facility logo upload for the signup popup. A data URL in, a hosted
  // Cloudinary URL out (tos/logos), so the branding is ready before the centre
  // exists and provisionCentre can store it on the centre document.
  // ==========================================================================
  app.post('/api/public/logo-upload', async (req, res) => {
    try {
      const ip = clientIp(req);
      if (!(await countRateLimit(`logo-${ip.replace(/\W/g, '')}`, 10, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many uploads. Please try again later.' });
      }
      const dataUrl = String(req.body?.data || '');
      const m = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!m) return res.status(400).json({ error: 'Upload a PNG, JPG or WebP image.' });
      const bytes = Math.floor((m[2].length * 3) / 4);
      if (bytes > 2 * 1024 * 1024) return res.status(413).json({ error: 'The logo can be up to 2 MB.' });
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) return res.status(500).json({ error: 'Logo hosting is not configured on this deployment.' });
      const form = new FormData();
      form.append('upload_preset', preset);
      form.append('folder', 'tos/logos');
      form.append('file', dataUrl);
      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
      const data: any = await resp.json().catch(() => null);
      const url = data && typeof data.secure_url === 'string' ? data.secure_url : '';
      if (!resp.ok || !url) return res.status(502).json({ error: 'The logo could not be uploaded. Please try again.' });
      res.json({ ok: true, url });
    } catch (error: any) {
      console.error('[logo-upload] failed:', error?.message || error);
      res.status(500).json({ error: 'The logo could not be uploaded. Please try again.' });
    }
  });

  // ==========================================================================
  // AUTHENTICATED: image upload for profile photos and facility photos.
  // A data URL in, a hosted Cloudinary URL out (tos/profiles or tos/facility).
  // Profile photos up to 2 MB, facility photos up to 4 MB.
  // ==========================================================================
  // Cloudinary upload config for study materials (PDFs and images) uploaded by
  // tutors and centre admins. Videos are never uploaded: the tutor pastes a link.
  app.get('/api/centre/materials/upload-config', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) throw httpError(503, 'Material uploads are not configured yet.');
      res.json({ ok: true, cloud, preset, folder: 'tos/materials' });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material upload config failed.' });
    }
  });

  // ==========================================================================
  // AUTHENTICATED: study-material deletion. Delete runs on the server (Admin
  // SDK) so it cannot be blocked by a stale rules release: a tutor may delete
  // only a material they uploaded, and centre admins/owners any material in
  // their centre. Centre isolation is checked on the material doc itself, so
  // one centre can never delete another centre's material.
  // ==========================================================================
  // Study-material create runs on the server (Admin SDK) so an upload reaches
  // every student of the centre even when the deployed Firestore rules release
  // is older than the app. The browser keeps its local copy either way.
  // ==========================================================================
  // AUTHENTICATED: student study-material list. Batch 45: served by the
  // server with pagination enforced HERE (10 per page, ?page= query), never
  // by slicing a full list in the browser. requireMembership checks the
  // caller really belongs to the centre they ask about, so one centre can
  // never read another centre's materials. The subject filter is applied
  // before the page is cut, so a filtered page is still a full page.
  // ==========================================================================
  // Batch 931: the subject cards the study-materials section opens on. One
  // grouped read over the same cached snapshot the list route serves, so the
  // browser learns every subject that holds materials, how many sit in it,
  // and when the newest landed, without paging through the library first.
  // requireMembership runs the same way, so one centre never reads another's
  // subject list.
  app.get('/api/student/study-materials/subjects', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId);
      const materialsCacheKey = `studyMaterials:${centreId}`;
      let all = readCacheGet(materialsCacheKey, MATERIALS_CACHE_TTL_MS);
      if (!all) {
        const snap = await adminDb.collection('studyMaterials').where('centreId', '==', centreId).limit(400).get();
        all = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
          .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
        readCacheSet(materialsCacheKey, all);
      }
      // Batch 931: the handout cards preview the subject, so each group
      // also carries who shared the newest material and the two most recent
      // titles. all is already newest first, so the first rows per key are
      // the newest.
      const groups = new Map<string, { subject: string; count: number; latestAt: string; tutor: string; recent: Array<{ title: string; topic: string; type?: string }> }>();
      const previewRow = (m: Record<string, any>) => ({
        title: String(m.title || '').trim().slice(0, 120),
        topic: String(m.topic || '').trim().slice(0, 120),
        type: String(m.type || '').trim().slice(0, 20) || undefined,
      });
      for (const m of all) {
        const key = subjectKey(m.subject);
        if (!key) continue;
        const cur = groups.get(key);
        if (cur) {
          cur.count += 1;
          if (cur.recent.length < 2) cur.recent.push(previewRow(m));
          continue;
        }
        groups.set(key, {
          subject: String(m.subject || '').trim(),
          count: 1,
          latestAt: String(m.uploadedAt || ''),
          tutor: String(m.tutorName || '').trim().slice(0, 80),
          recent: [previewRow(m)],
        });
      }
      const subjects = Array.from(groups.values()).sort((a, b) => b.count - a.count
        || String(b.latestAt || '').localeCompare(String(a.latestAt || '')));
      res.json({ ok: true, subjects });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Study-material subjects failed.' });
    }
  });

  app.get('/api/student/study-materials', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId);
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '10'), 10) || 10));
      const subjectQ = subjectKey(String(req.query.subject || ''));
      // Batch 931: an optional search query. When one is present the route
      // hands back every matching row (capped at 50) instead of a page, so
      // the browser's search results never hide a match behind pagination.
      const searchQ = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
      // Batch 297: the centre's material snapshot is served from the server
      // read cache for MATERIALS_CACHE_TTL_MS, so the opens a centre's
      // students and staff make in that window share ONE Firestore read.
      // Every material write below drops this key, so an upload or edit is
      // live on the next open.
      const materialsCacheKey = `studyMaterials:${centreId}`;
      let all = readCacheGet(materialsCacheKey, MATERIALS_CACHE_TTL_MS);
      if (!all) {
        const snap = await adminDb.collection('studyMaterials').where('centreId', '==', centreId).limit(400).get();
        all = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
          .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
        readCacheSet(materialsCacheKey, all);
      }
      const rows = subjectQ && subjectQ !== 'all'
        ? all.filter((m) => subjectKey(m.subject) === subjectQ)
        : all;
      if (searchQ) {
        const hits = rows.filter((m) => [m.title, m.topic, m.tutorName, m.description, m.subject]
          .some((v) => String(v || '').toLowerCase().includes(searchQ)));
        return res.json({ ok: true, materials: hits.slice(0, 50), page: 1, limit: 50, hasMore: false, total: hits.length });
      }
      const total = rows.length;
      const paged = rows.slice((page - 1) * limit, page * limit);
      res.json({ ok: true, materials: paged, page, limit, hasMore: page * limit < total, total });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Study-material list failed.' });
    }
  });

  // Batch 290: a student's own favourites. Two arrays ride the student's
  // own record (favouriteMaterials, favouriteVideos), so the same list
  // follows the student on any device they sign in on; the toggle route is
  // students-only and writes through the Admin SDK, so no rules publish is
  // needed.
  app.get('/api/student/favourites', async (req, res) => {
    try {
      const caller = getCaller(req);
      const snap = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
      const materials = new Set<string>();
      const videos = new Set<string>();
      for (const d of snap.docs) {
        const row = d.data() as Record<string, any>;
        for (const id of Array.isArray(row.favouriteMaterials) ? row.favouriteMaterials : []) materials.add(String(id));
        for (const id of Array.isArray(row.favouriteVideos) ? row.favouriteVideos : []) videos.add(String(id));
      }
      res.json({ ok: true, materials: Array.from(materials), videos: Array.from(videos) });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Favourites read failed.' });
    }
  });

  app.post('/api/student/favourites', async (req, res) => {
    try {
      const caller = getCaller(req);
      const kind = String(req.body?.kind || '').trim();
      const id = String(req.body?.id || '').trim().slice(0, 128);
      const saved = !!req.body?.saved;
      if (kind !== 'material' && kind !== 'video') throw httpError(400, 'kind must be material or video.');
      if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid id is required.');
      const snap = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
      if (snap.empty) throw httpError(403, 'No student record is linked to this sign-in.');
      const field = kind === 'material' ? 'favouriteMaterials' : 'favouriteVideos';
      const batch = adminDb.batch();
      for (const d of snap.docs) {
        const row = d.data() as Record<string, any>;
        const current = new Set<string>(Array.isArray(row[field]) ? row[field].map(String) : []);
        if (saved) current.add(id); else current.delete(id);
        batch.update(d.ref, { [field]: Array.from(current) });
      }
      await batch.commit();
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Favourites update failed.' });
    }
  });

  // Study-material list read for staff portals (batch 178): the same
  // Admin-SDK read the student route does, scoped to one centre, so the tutor
  // and admin lists can heal themselves from the server whenever the browser's
  // live stream is slow or denied by an older rules release.
  app.get('/api/centre/study-materials', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      // Batch 297: same cached snapshot the student route uses - the staff
      // list shares the centre's one Firestore read per TTL window.
      const materialsCacheKey = `studyMaterials:${centreId}`;
      let materials = readCacheGet(materialsCacheKey, MATERIALS_CACHE_TTL_MS);
      if (!materials) {
        const snap = await adminDb.collection('studyMaterials').where('centreId', '==', centreId).limit(400).get();
        materials = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
          .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
        readCacheSet(materialsCacheKey, materials);
      }
      // Batch 181: study-material privacy. A tutor sees only the materials
      // they uploaded themselves; admins and owners see everything, and
      // students keep seeing everything through the student route. Older
      // uploads carry only the uploader's name, so a tutor's own legacy
      // materials stay visible through a name match.
      if (String(membership.role || '') === 'tutor') {
        let myName = '';
        try {
          const tSnap = await adminDb.collection('tutors').where('uid', '==', caller.uid).limit(1).get();
          if (!tSnap.empty) myName = String(tSnap.docs[0].data()?.name || '').trim().toLowerCase();
        } catch { /* the name fallback stays off when the lookup fails */ }
        const mine = materials.filter((m) => String(m.tutorId || '') === caller.uid
          || (!String(m.tutorId || '') && myName && String(m.tutorName || '').trim().toLowerCase() === myName));
        return res.json({ ok: true, materials: mine });
      }
      res.json({ ok: true, materials });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Study-material list failed.' });
    }
  });

  app.post('/api/centre/study-materials', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || req.body?.centreId || '').trim().slice(0, 120);
      const material = req.body?.material || {};
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const id = String(material.id || '').trim().slice(0, 128);
      if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid material id is required.');
      const title = String(material.title || '').trim().slice(0, 200);
      const subject = String(material.subject || '').trim().slice(0, 120);
      if (!title || !subject) throw httpError(400, 'Title and subject are required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const payload: Record<string, any> = {
        ...material,
        id,
        title,
        subject,
        centreId,
        uploadedAt: String(material.uploadedAt || new Date().toISOString()),
      };
      if (membership.role === 'tutor') payload.tutorId = caller.uid;
      delete payload.ownedBy;
      await adminDb.collection('studyMaterials').doc(id).set(JSON.parse(JSON.stringify(payload)));
      readCacheDrop('studyMaterials:');
      res.json({ ok: true, id });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material upload failed.' });
    }
  });

  // Study-material edit: same server path so an edit (including a replaced
  // file list) persists for students regardless of the rules release.
  app.patch('/api/centre/study-materials/:id', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || req.body?.centreId || '').trim().slice(0, 120);
      const materialId = String(req.params?.id || '').trim().slice(0, 128);
      if (!centreId) throw httpError(400, 'centreId is required.');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(materialId)) throw httpError(400, 'A valid material id is required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const ref = adminDb.collection('studyMaterials').doc(materialId);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'This material no longer exists.');
      const data = snap.data() || {};
      if (String(data.centreId || '') !== centreId) throw httpError(403, 'You do not have access to this material.');
      if (membership.role === 'tutor' && String(data.tutorId || '') !== caller.uid) {
        throw httpError(403, 'You can only edit materials you uploaded.');
      }
      // Undefined values make the Admin SDK throw; strip them so a save
      // cannot fail just because an optional field was left out.
      const patch: Record<string, any> = JSON.parse(JSON.stringify(req.body?.patch || {}));
      delete patch.centreId;
      delete patch.id;
      delete patch.uploadedAt;
      if (membership.role === 'tutor') patch.tutorId = caller.uid;
      await ref.set(patch, { merge: true });
      readCacheDrop('studyMaterials:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material update failed.' });
    }
  });

  app.delete('/api/centre/study-materials/:id', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || req.body?.centreId || '').trim().slice(0, 120);
      const materialId = String(req.params?.id || '').trim().slice(0, 128);
      if (!centreId) throw httpError(400, 'centreId is required.');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(materialId)) throw httpError(400, 'A valid material id is required.');
      const membership = await requireMembership(caller, centreId, ['owner', 'admin', 'tutor']);
      const ref = adminDb.collection('studyMaterials').doc(materialId);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'This material no longer exists.');
      const data = snap.data() || {};
      if (String(data.centreId || '') !== centreId) throw httpError(403, 'You do not have access to this material.');
      if (membership.role === 'tutor' && String(data.tutorId || '') !== caller.uid) {
        throw httpError(403, 'You can only delete materials you uploaded.');
      }
      await ref.delete();
      readCacheDrop('studyMaterials:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material delete failed.' });
    }
  });

  // Batch 297: one cached read of the whole video registry, shared by the
  // TOS console list and the student library. The first caller inside the
  // TTL window pays the Firestore read; every other caller in the window,
  // worldwide, is served from memory. Video write routes drop this key.
  async function videoRowsCached(): Promise<Record<string, any>[]> {
    const cached = readCacheGet('videoResources:all', REGISTRY_CACHE_TTL_MS);
    if (cached) return cached;
    const snap = await adminDb.collection('videoResources').get();
    const rows = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
      .sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    readCacheSet('videoResources:all', rows);
    return rows;
  }

  // Batch 940: the engagement stats behind the best-performers-first video
  // list. One stats document per video (id = the video's YouTube id) holding
  // views, watch sessions and completions; written only by the beacon route
  // below with the Admin SDK behind the verified-caller gate, so no Firestore
  // rules release is involved. Reads sit behind the same short shared cache
  // the material lists use, and the beacon route drops it, so scores move
  // within a minute of a student watching.
  async function videoStatsCached(): Promise<Record<string, Record<string, any>>> {
    const cached = readCacheGetPayload('videoStats:all', MATERIALS_CACHE_TTL_MS);
    if (cached) return cached as Record<string, Record<string, any>>;
    const snap = await adminDb.collection('videoStats').get();
    const map: Record<string, Record<string, any>> = {};
    for (const d of snap.docs) map[d.id] = d.data() as Record<string, any>;
    readCacheSetPayload('videoStats:all', map);
    return map;
  }

  // Batch 940: the ranking weights live as platform settings data
  // (platformConfig.videoRank), sanitised per field; when nothing is set the
  // defaults in videoRanking.ts carry the whole system.
  async function videoRankCfg(): Promise<VideoRankConfig> {
    try {
      const cfg: any = await getPlatformConfig();
      return videoRankConfigFrom(cfg?.videoRank);
    } catch {
      return VIDEO_RANK_DEFAULTS;
    }
  }

  // Batch 297: the same shared-cache shape for the shorts registry.
  async function shortRowsCached(): Promise<Record<string, any>[]> {
    const cached = readCacheGet('shortResources:all', REGISTRY_CACHE_TTL_MS);
    if (cached) return cached;
    const snap = await adminDb.collection('shortResources').get();
    const rows = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
      .sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    readCacheSet('shortResources:all', rows);
    return rows;
  }

  // VIDEO RESOURCES (batch 41): platform-level YouTube lesson videos. The
  // videoResources collection is written ONLY here, by TOS staff routes, and
  // read through the student route below with the Admin SDK, so no Firestore
  // rules release is needed for any of this to work. One video the platform
  // admin adds once; every facility's students see the same library under
  // Resources > Video classes.
  app.get('/api/tos/video-resources', async (req, res) => {
    try {
      requireTos(req);
      // Batch 297: served from the shared registry cache.
      const videos = await videoRowsCached();
      res.json({ ok: true, videos });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video list failed.' });
    }
  });

  app.post('/api/tos/video-resources', async (req, res) => {
    try {
      const caller = requireTos(req);
      const videoId = parseYoutubeId(String(req.body?.youtubeUrl || req.body?.link || ''));
      if (!videoId) throw httpError(400, 'That link is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=...');
      // Batch 42: the title field is gone. A video carries the exam types it
      // prepares students for (from the TOS exam registry), a subject and the
      // topic students see, which is now required.
      const subject = String(req.body?.subject || '').trim().slice(0, 120);
      if (!subject) throw httpError(400, 'Subject is required.');
      const examTypes = Array.isArray(req.body?.examTypes)
        ? Array.from(new Set((req.body.examTypes as any[]).map((x) => String(x).trim().toUpperCase().slice(0, 40)).filter(Boolean)))
        : [];
      if (!examTypes.length) throw httpError(400, 'Pick at least one exam type for this video.');
      const topic = String(req.body?.topic || '').trim().slice(0, 160);
      if (!topic) throw httpError(400, 'Topic is required. It is the name students see on the video.');
      const description = String(req.body?.description || '').trim().slice(0, 280);
      // One copy of each video: a repeat link is refused with a clear message.
      const dup = await adminDb.collection('videoResources').where('videoId', '==', videoId).limit(1).get();
      if (!dup.empty) throw httpError(409, 'This video is already in the library. Find it in the list and edit it instead of adding it again.');
      const id = 'vid-' + crypto.randomBytes(6).toString('hex');
      const now = new Date().toISOString();
      const payload: Record<string, any> = {
        id, subject, topic, description, examTypes, videoId,
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
        addedAt: now,
        addedBy: String(caller.email || caller.uid || ''),
        updatedAt: now,
      };
      await adminDb.collection('videoResources').doc(id).set(JSON.parse(JSON.stringify(payload)));
      readCacheDrop('videoResources:');
      res.json({ ok: true, id, video: payload });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Adding the video failed.' });
    }
  });

  // STARTER PACKS (batch 166 for Mathematics, batch 240 for every science
  // subject): one-tap import of the curated YouTube lesson libraries (video
  // harvest, every link validated live) into videoResources. The console
  // picks the subject (Mathematics default, plus the eight science subjects
  // from SCIENCE_STARTER_PACKS). Dry-run writes NOTHING: it reads the existing
  // videoIds and reports what a confirm would add, skip as duplicates, and the
  // topics the students will see. Only a call with { dryRun: false } writes,
  // and the TOS console drives both steps, so nothing lands without the
  // admin's confirm.
  app.post('/api/tos/video-resources/bulk-import', async (req, res) => {
    try {
            const caller = requireTos(req);
      const dryRun = req.body?.dryRun !== false;
      // Batch 240: the console picks the subject; Mathematics stays the default.
      const requested = String(req.body?.subject || '').trim();
      const sciencePack = Object.prototype.hasOwnProperty.call(SCIENCE_STARTER_PACKS, requested) ? SCIENCE_STARTER_PACKS[requested] : null;
      const commercialPack = Object.prototype.hasOwnProperty.call(COMMERCIAL_STARTER_PACKS, requested) ? COMMERCIAL_STARTER_PACKS[requested] : null;
      const artPack = Object.prototype.hasOwnProperty.call(ART_STARTER_PACKS, requested) ? ART_STARTER_PACKS[requested] : null;
      // Batch 258: the English Language / Use of English family pack and the
      // Civic Education pack join the same one-tap dry-run import flow.
      const englishPack = Object.prototype.hasOwnProperty.call(ENGLISH_STARTER_PACKS, requested) ? ENGLISH_STARTER_PACKS[requested] : null;
      const civicPack = Object.prototype.hasOwnProperty.call(CIVIC_STARTER_PACKS, requested) ? CIVIC_STARTER_PACKS[requested] : null;
      if (requested && !sciencePack && !commercialPack && !artPack && !englishPack && !civicPack && requested !== MATH_STARTER_PACK_SUBJECT) {
        return res.status(400).json({ error: 'Unknown starter pack subject.' });
      }
      const subject = sciencePack || commercialPack || artPack || englishPack || civicPack ? requested : MATH_STARTER_PACK_SUBJECT;
      const pack = sciencePack || commercialPack || artPack || englishPack || civicPack || MATH_STARTER_PACK;
      const durations: Record<string, number> = { ...MATH_VIDEO_DURATIONS, ...SCIENCE_VIDEO_DURATIONS, ...COMMERCIAL_VIDEO_DURATIONS, ...ART_VIDEO_DURATIONS };
      const snap = await adminDb.collection('videoResources').get();
      const existing = new Set<string>(snap.docs.map((d) => String((d.data() as any)?.videoId || '')));
      const fresh = pack.filter((v) => !existing.has(v.videoId));
      const skipped = pack.length - fresh.length;
      if (dryRun) {
        const topics: Record<string, number> = {};
        for (const v of fresh) topics[v.topic] = (topics[v.topic] || 0) + 1;
        return res.json({ ok: true, dryRun: true, subject, total: pack.length, toAdd: fresh.length, skipped, topics });
      }
      const now = new Date().toISOString();
      let written = 0;
      for (let i = 0; i < fresh.length; i += 400) {
        const slice = fresh.slice(i, i + 400);
        const batch = adminDb.batch();
        for (const v of slice) {
          const id = 'vid-' + crypto.randomBytes(6).toString('hex');
          batch.set(adminDb.collection('videoResources').doc(id), JSON.parse(JSON.stringify({
            id, subject, topic: v.topic, description: v.description, examTypes: v.examTypes,
            videoId: v.videoId, youtubeUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
            ...(typeof durations[v.videoId] === 'number' && durations[v.videoId] > 0 ? { durationSeconds: durations[v.videoId] } : {}),
            addedAt: now, addedBy: String(caller.email || caller.uid || ''), updatedAt: now,
          })));
        }
        await batch.commit();
        readCacheDrop('videoResources:');
        written += slice.length;
      }
      res.json({ ok: true, subject, written, skipped, total: pack.length });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Import failed.' });
    }
  });

  // DURATION BACKFILL (batch 167): writes durationSeconds onto the library
  // videos that lack one, from the measured lengths stored with the starter
  // pack. Dry-run writes NOTHING: it reports how many would be updated, how
  // many already carry a duration and how many have none available yet. Only
  // a call with { dryRun: false } writes, from the TOS console, so nothing
  // lands without the admin's confirm.
  app.post('/api/tos/video-resources/backfill-durations', async (req, res) => {
    try {
      requireTos(req);
      const dryRun = req.body?.dryRun !== false;
      const snap = await adminDb.collection('videoResources').get();
      const planned: { id: string; videoId: string; durationSeconds: number }[] = [];
      let already = 0;
      let noneAvailable = 0;
      for (const d of snap.docs) {
        const v = d.data() as Record<string, any>;
        const sec = MATH_VIDEO_DURATIONS[String(v.videoId || '')] ?? SCIENCE_VIDEO_DURATIONS[String(v.videoId || '')] ?? COMMERCIAL_VIDEO_DURATIONS[String(v.videoId || '')] ?? ART_VIDEO_DURATIONS[String(v.videoId || '')];
        if (typeof v.durationSeconds === 'number' && v.durationSeconds > 0) { already += 1; continue; }
        if (typeof sec === 'number' && sec > 0) planned.push({ id: d.id, videoId: String(v.videoId), durationSeconds: sec });
        else noneAvailable += 1;
      }
      if (dryRun) {
        return res.json({ ok: true, dryRun: true, wouldUpdate: planned.length, alreadyHave: already, noneAvailable });
      }
      const now = new Date().toISOString();
      let written = 0;
      for (let i = 0; i < planned.length; i += 400) {
        const slice = planned.slice(i, i + 400);
        const batch = adminDb.batch();
        for (const p of slice) {
          batch.update(adminDb.collection('videoResources').doc(p.id), JSON.parse(JSON.stringify({ durationSeconds: p.durationSeconds, updatedAt: now })));
        }
        await batch.commit();
        readCacheDrop('videoResources:');
        written += slice.length;
      }
      res.json({ ok: true, written, noneAvailable });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'The duration backfill failed.' });
    }
  });

  app.patch('/api/tos/video-resources/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid video id is required.');
      const ref = adminDb.collection('videoResources').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'This video no longer exists.');
      const patch: Record<string, any> = {};
      if (req.body?.youtubeUrl !== undefined) {
        const videoId = parseYoutubeId(String(req.body.youtubeUrl));
        if (!videoId) throw httpError(400, 'That link is not a YouTube video link.');
        patch.videoId = videoId;
        patch.youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
      }
      if (req.body?.examTypes !== undefined) {
        const examTypes = Array.isArray(req.body.examTypes)
          ? Array.from(new Set((req.body.examTypes as any[]).map((x) => String(x).trim().toUpperCase().slice(0, 40)).filter(Boolean)))
          : [];
        if (!examTypes.length) throw httpError(400, 'Pick at least one exam type for this video.');
        patch.examTypes = examTypes;
      }
      if (req.body?.subject !== undefined) {
        const subject = String(req.body.subject).trim().slice(0, 120);
        if (!subject) throw httpError(400, 'Subject cannot be empty.');
        patch.subject = subject;
      }
      if (req.body?.topic !== undefined) {
        const topic = String(req.body.topic).trim().slice(0, 160);
        if (!topic) throw httpError(400, 'Topic cannot be empty. It is the name students see on the video.');
        patch.topic = topic;
      }
      if (req.body?.description !== undefined) patch.description = String(req.body.description).trim().slice(0, 280);
      patch.updatedAt = new Date().toISOString();
      await ref.set(patch, { merge: true });
      readCacheDrop('videoResources:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video update failed.' });
    }
  });

  app.delete('/api/tos/video-resources/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid video id is required.');
      await adminDb.collection('videoResources').doc(id).delete();
      readCacheDrop('videoResources:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video delete failed.' });
    }
  });

  // Batch 249: subject families — exam bodies that list the SAME subject
  // under two names (JAMB's PRINCIPLES OF ACCOUNTS vs WAEC and NECO's
  // FINANCIAL ACCOUNTING; JAMB's USE OF ENGLISH vs WAEC and NECO's ENGLISH
  // LANGUAGE). The library files the lessons under the family's primary
  // name, and every match below compares the family key, so either name on
  // a student's profile serves the same lessons.
  // Student-side read: any verified caller (student, tutor or centre admin)
  // gets the same platform library, newest first, capped at 300.
  app.get('/api/student/video-resources', async (req, res) => {
    try {
      const caller = getCaller(req);
      const all = await videoRowsCached();
      // Batch 42 exam filter: a student sees the videos tagged with the exam
      // THEY are registered for. Their exam comes from the student record's
      // programme (examToRegister / programmeName, e.g. "JAMB UTME 2026"), so
      // the match is by keyword: a video tagged JAMB and WAEC shows for both,
      // a WAEC-only video stays hidden from a JAMB student. Videos without
      // exam tags (added before batch 42) and callers without an exam on
      // their profile (tutors, admins) see the whole library.
      let examStrings: string[] = [];
      // Batch 241: the subjects the student registered for scope the video
      // library too: a student registered for four subjects sees only those
      // four subjects' videos, whatever else the library holds.
      let subjectStrings: string[] = [];
      let callerCentreId = '';
      try {
        const stu = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
        for (const d of stu.docs) {
          const row = d.data() as Record<string, any>;
          if (!callerCentreId && row.centreId) callerCentreId = String(row.centreId);
          for (const key of ['examToRegister', 'programmeName']) {
            const v = String(row?.[key] || '').trim().toUpperCase();
            if (v && !examStrings.includes(v)) examStrings.push(v);
          }
          // Batch 115: a multi-programme student carries every exam they sit.
          // Batch 241: the flat registered-subjects list and every
          // programme's own subject picks both feed the scope.
          if (Array.isArray(row.subjects)) {
            for (const sub of row.subjects) {
              const v = subjectKey(sub);
              if (v && !subjectStrings.includes(v)) subjectStrings.push(v);
            }
          }
          if (Array.isArray(row.programmes)) {
            for (const p of row.programmes) {
              const v = String(p?.programmeName || '').trim().toUpperCase();
              if (v && !examStrings.includes(v)) examStrings.push(v);
              if (Array.isArray(p?.subjects)) {
                for (const sub of p.subjects) {
                  const sv = subjectKey(sub);
                  if (sv && !subjectStrings.includes(sv)) subjectStrings.push(sv);
                }
              }
            }
          }
        }
      } catch { examStrings = []; subjectStrings = []; }
      // Batch 44: every facility decides whether its students see the TOS
      // video class library. Batch 1003: the switch now removes only the
      // video LESSONS; the shorts feed stays for every facility whether the
      // switch is on or off. The switch is read on this very request from
      // the centre's document, so it lands the moment the admin flips it.
      // A facility's own uploaded materials are a separate list and are
      // never touched by this switch.
      let videoClassesOff = false;
      if (callerCentreId) {
        try {
          const cs = await adminDb.collection('centres').doc(callerCentreId).get();
          videoClassesOff = cs.exists && (cs.data() as any)?.videoClassesEnabled === false;
        } catch { videoClassesOff = false; }
      }
      let hidden = 0;
      const examScoped = videoClassesOff ? [] : all.filter((v) => {
        const tags: string[] = Array.isArray(v.examTypes)
          ? (v.examTypes as any[]).map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : [];
        if (!tags.length) return true;
        if (!examStrings.length) return true;
        const hit = examStrings.some((s) => tags.some((t) => s.includes(t) || t.includes(s)));
        if (!hit) hidden += 1;
        return hit;
      });
      // Batch 241: subject scoping sits after the exam filter. A student
      // with registered subjects sees only videos whose subject is one of
      // theirs (videos without a subject stay out too); a caller with no
      // registered subjects on their profile keeps the whole library, the
      // same convention the batch 42 exam filter set.
      // Batch 276: the old 300-video cap is gone. It sat between the
      // subject scope and the subject query filter, so when a student's
      // scoped library outgrew it (the English/accounting packs pushed this
      // centre's past 300), every video beyond the newest 300 fell off the
      // list before the subject filter ever ran - the oldest subjects
      // (Mathematics here) returned zero rows while their videos sat in the
      // registry. The cap was never load-bearing: pagination is enforced
      // below on 10-per-page rows, so the payload never grows with the
      // library, and the route already reads the whole collection either
      // way, so Firestore reads are unchanged. Unbounded now: no subject
      // can be silently cut again.
      const videos = (subjectStrings.length
        ? examScoped.filter((v) => {
            const sv = subjectKey(v.subject);
            const hit = !!sv && subjectStrings.includes(sv);
            if (!hit) hidden += 1;
            return hit;
          })
        : examScoped
      );
      // Batch 45: pagination is enforced HERE, on the server, never by
      // slicing in the browser. 10 lessons per page by default; the student
      // app asks for the next page when it needs it. The subject filter is
      // applied before the page is cut, so a filtered page is still a full
      // page of that subject.
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '10'), 10) || 10));
      const subjectQ = subjectKey(String(req.query.subject || ''));
      const rows = subjectQ && subjectQ !== 'all'
        ? videos.filter((v) => subjectKey(v.subject) === subjectQ)
        : videos;
      // Batch 165: the topic dropdown the student sees is built from the
      // topics actually present on the videos THEY can watch (same subject,
      // same exam filtering), so a topic with nothing watchable never shows.
      const topics = Array.from(new Set(rows.map((v) => String(v.topic || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
      const topicQ = String(req.query.topic || '').trim().toLowerCase();
      let finalRows = topicQ && topicQ !== 'all'
        ? rows.filter((v) => String(v.topic || '').trim().toLowerCase() === topicQ)
        : rows;
      // Batch 167 duration filter: maxDuration is a whole number of minutes.
      // A video counts when its durationSeconds is known and at or under the
      // cap; videos with no duration on file stay out of a capped list until
      // the console's "Add video durations" backfill fills them.
      const maxDur = Number.parseInt(String(req.query.maxDuration || ''), 10);
      if (Number.isFinite(maxDur) && maxDur > 0 && maxDur <= 600) {
        finalRows = finalRows.filter((v) => {
          const sec = Number(v.durationSeconds);
          return Number.isFinite(sec) && sec > 0 && sec <= maxDur * 60;
        });
      }
      // Batch 940: best performers first. The rows are scored against the
      // engagement stats (watch-through weighted above raw opens, a small
      // capped views term, a freshness floor so a brand-new video is never
      // buried before it has numbers) and sorted best-first; ties keep the
      // registry's newest-first order because the sort is stable. The
      // filters and pagination above are untouched: ranking orders the rows
      // a student can already see, never widens or shrinks the set. Every
      // row carries its view count so the card can show it.
      let statsMap: Record<string, Record<string, any>> = {};
      try { statsMap = await videoStatsCached(); } catch { statsMap = {}; }
      const rankCfg = await videoRankCfg();
      const ranked = finalRows
        .map((v) => {
          const stat = statsMap[videoStatKey(v as Record<string, any>)] || {};
          return { ...(v as Record<string, any>), rankScore: computeVideoScore(stat, rankCfg), views: Math.max(0, Number(stat.views) || 0) };
        })
        .sort(rankCompare);
      const total = ranked.length;
      // Batch 249: the paged rows carry their slashed family label
      // ("Financial Accounting / Principles of Accounts") when the subject
      // is one exam bodies name two ways, so the student screens show the
      // merged name without any Firestore rewrite.
      const paged = ranked
        .slice((page - 1) * limit, page * limit)
        .map((v) => {
          const { rankScore: _rankScore, ...rest } = v;
          void _rankScore;
          return { ...rest, subjectLabel: familyLabelOf((rest as Record<string, any>).subject) };
        });
      res.json({ ok: true, videos: paged, hidden, page, limit, hasMore: page * limit < total, total, topics });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video list failed.' });
    }
  });

  // Batch 940: the student-side engagement beacon. The player reports one
  // open per pop-up session and, when the session closes (or the lesson
  // finishes), the furthest watch-through percent it reached. Both are
  // folded into the video's stats document inside a transaction, so two
  // students beaconing the same video at once cannot lose a count. TikTok
  // embeds carry no progress events, so they report opens only. The caller
  // must be a verified portal user (student, tutor or centre admin), the
  // same gate the video list itself sits behind.
  app.post('/api/student/video-stats', async (req, res) => {
    try {
      getCaller(req);
      const videoId = cleanStr(req.body?.videoId, 64);
      if (!videoId) throw httpError(400, 'videoId is required.');
      const open = req.body?.open === true;
      const pct = req.body?.pct === undefined || req.body?.pct === null || req.body?.pct === ''
        ? null
        : clampWatchPct(req.body?.pct);
      if (!open && (pct === null || pct <= 0)) throw httpError(400, 'Nothing to record.');
      const ref = adminDb.collection('videoStats').doc(videoId);
      const now = new Date().toISOString();
      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const stat = snap.exists ? (snap.data() as Record<string, any>) : {};
        const next = applyVideoBeacon(stat, { open, pct }, now);
        tx.set(ref, next, { merge: true });
      });
      readCacheDrop('videoStats');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video stats failed.' });
    }
  });

  // Batch 940: the console's read-only performance table. Every registry
  // video with its views, average watch-through, completion share and rank
  // score, best first, so the platform owner can see which lessons hold
  // students and which never do. Reads only; nothing here writes.
  app.get('/api/tos/video-performance', async (req, res) => {
    try {
      requireTos(req);
      const videos = await videoRowsCached();
      let statsMap: Record<string, Record<string, any>> = {};
      try { statsMap = await videoStatsCached(); } catch { statsMap = {}; }
      const rankCfg = await videoRankCfg();
      const rows = videos
        .map((v) => {
          const stat = statsMap[videoStatKey(v)] || {};
          const views = Math.max(0, Number(stat.views) || 0);
          const watchCount = Math.max(0, Number(stat.watchCount) || 0);
          const watchSum = Math.max(0, Number(stat.watchSum) || 0);
          const completions = Math.max(0, Number(stat.completions) || 0);
          const avgWatchPct = watchCount > 0 ? Math.round((watchSum / watchCount) * 10) / 10 : 0;
          const completionPct = views > 0 ? Math.round((completions / views) * 1000) / 10 : 0;
          return {
            id: String(v.id || ''),
            topic: String(v.topic || ''),
            subject: familyLabelOf(v.subject),
            views,
            avgWatchPct,
            completionPct,
            score: computeVideoScore(stat, rankCfg),
            addedAt: String(v.addedAt || ''),
          };
        })
        .sort((a, b) => b.score - a.score || String(b.addedAt).localeCompare(String(a.addedAt)));
      res.json({ ok: true, videos: rows, config: rankCfg });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Video performance failed.' });
    }
  });

  // SHORTS (batch 173): platform-level vertical shorts for the student
  // shorts feed. The shortResources collection is written ONLY here, by TOS
  // staff routes, and read through the student route below with the Admin
  // SDK, so no Firestore rules release is needed for any of this to work.
  // A short is shaped like a video resource with one extra visibility rule:
  // subject 'Generic' means the short is for EVERY student on the exam
  // programme it is tagged with, whatever subjects they registered.
  app.get('/api/tos/short-resources', async (req, res) => {
    try {
      requireTos(req);
      // Batch 297: served from the shared registry cache.
      const shorts = await shortRowsCached();
      res.json({ ok: true, shorts });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Shorts list failed.' });
    }
  });

  app.post('/api/tos/short-resources', async (req, res) => {
    try {
      const caller = requireTos(req);
      const videoId = parseYoutubeId(String(req.body?.youtubeUrl || req.body?.link || ''));
      if (!videoId) throw httpError(400, 'That link is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=... or a youtube.com/shorts/... link.');
      // Subject 'Generic' is allowed and means every student under the
      // programme; any other subject is a real subject students register.
      const subject = String(req.body?.subject || '').trim().slice(0, 120);
      if (!subject) throw httpError(400, 'Pick a subject, or pick General.');
      const examTypes = Array.isArray(req.body?.examTypes)
        ? Array.from(new Set((req.body.examTypes as any[]).map((x) => String(x).trim().toUpperCase().slice(0, 40)).filter(Boolean)))
        : [];
      if (!examTypes.length) throw httpError(400, 'Pick at least one exam type for this short.');
      const topic = String(req.body?.topic || '').trim().slice(0, 160);
      if (!topic) throw httpError(400, 'Topic is required. It is the name students see on the short.');
      const description = String(req.body?.description || '').trim().slice(0, 280);
      // One copy of each short inside the shorts library; the same video can
      // still be a lesson video too, the two libraries are separate.
      const dup = await adminDb.collection('shortResources').where('videoId', '==', videoId).limit(1).get();
      if (!dup.empty) throw httpError(409, 'This short is already in the shorts library. Find it in the list and edit it instead of adding it again.');
      const id = 'sho-' + crypto.randomBytes(6).toString('hex');
      const now = new Date().toISOString();
      const payload: Record<string, any> = {
        id, subject, topic, description, examTypes, videoId,
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
        addedAt: now,
        addedBy: String(caller.email || caller.uid || ''),
        updatedAt: now,
      };
      await adminDb.collection('shortResources').doc(id).set(JSON.parse(JSON.stringify(payload)));
      readCacheDrop('shortResources:');
      res.json({ ok: true, id, short: payload });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Adding the short failed.' });
    }
  });

  app.patch('/api/tos/short-resources/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid short id is required.');
      const ref = adminDb.collection('shortResources').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'This short no longer exists.');
      const patch: Record<string, any> = {};
      if (req.body?.youtubeUrl !== undefined) {
        const videoId = parseYoutubeId(String(req.body.youtubeUrl));
        if (!videoId) throw httpError(400, 'That link is not a YouTube video link.');
        patch.videoId = videoId;
        patch.youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
      }
      if (req.body?.examTypes !== undefined) {
        const examTypes = Array.isArray(req.body.examTypes)
          ? Array.from(new Set((req.body.examTypes as any[]).map((x) => String(x).trim().toUpperCase().slice(0, 40)).filter(Boolean)))
          : [];
        if (!examTypes.length) throw httpError(400, 'Pick at least one exam type for this short.');
        patch.examTypes = examTypes;
      }
      if (req.body?.subject !== undefined) {
        const subject = String(req.body.subject).trim().slice(0, 120);
        if (!subject) throw httpError(400, 'Subject cannot be empty. Pick a subject, or pick General.');
        patch.subject = subject;
      }
      if (req.body?.topic !== undefined) {
        const topic = String(req.body.topic).trim().slice(0, 160);
        if (!topic) throw httpError(400, 'Topic cannot be empty. It is the name students see on the short.');
        patch.topic = topic;
      }
      if (req.body?.description !== undefined) patch.description = String(req.body.description).trim().slice(0, 280);
      patch.updatedAt = new Date().toISOString();
      await ref.set(patch, { merge: true });
      readCacheDrop('shortResources:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Short update failed.' });
    }
  });

  app.delete('/api/tos/short-resources/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid short id is required.');
      await adminDb.collection('shortResources').doc(id).delete();
      readCacheDrop('shortResources:');
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Short delete failed.' });
    }
  });

  // Student-side read for the shorts feed: any verified caller. Visibility
  // per short: programme match first (batch 42 keyword logic, untagged
  // shorts and callers without an exam see everything), then subject - a
  // short tagged Generic shows to everyone under the programme, a short
  // tagged a real subject only to students who registered that subject.
  // The batch 44 video-classes switch gates the shorts feed the same way it
  // gates the lesson library. Non-student callers (tutors, centre admins)
  // see everything.
  app.get('/api/student/short-resources', async (req, res) => {
    try {
      const caller = getCaller(req);
      const all = await shortRowsCached();
      let examStrings: string[] = [];
      let subjects: string[] = [];
      let callerCentreId = '';
      let foundStudent = false;
      try {
        const stu = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
        for (const d of stu.docs) {
          foundStudent = true;
          const row = d.data() as Record<string, any>;
          if (!callerCentreId && row.centreId) callerCentreId = String(row.centreId);
          for (const key of ['examToRegister', 'programmeName']) {
            const v = String(row?.[key] || '').trim().toUpperCase();
            if (v && !examStrings.includes(v)) examStrings.push(v);
          }
          if (Array.isArray(row.programmes)) {
            for (const p of row.programmes) {
              const v = String(p?.programmeName || '').trim().toUpperCase();
              if (v && !examStrings.includes(v)) examStrings.push(v);
            }
          }
          // Subjects are plain strings on the student record.
          if (Array.isArray(row.subjects)) {
            for (const sub of row.subjects) {
              const v = String(sub || '').trim();
              if (v && !subjects.some((x) => x.toLowerCase() === v.toLowerCase())) subjects.push(v);
            }
          }
        }
      } catch { examStrings = []; }
      // Batch 1003: shorts no longer follow the facility's video-classes
      // switch. The switch removes only the lesson videos; the shorts feed
      // stays for every facility whether the switch is on or off.
      const shorts = all.filter((v) => {
        const tags: string[] = Array.isArray(v.examTypes)
          ? (v.examTypes as any[]).map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : [];
        if (tags.length && examStrings.length) {
          const hit = examStrings.some((s) => tags.some((t) => s.includes(t) || t.includes(s)));
          if (!hit) return false;
        }
        const subj = String(v.subject || '').trim();
        if (!subj || subj.toLowerCase() === 'generic') return true;
        // A real subject: only students who registered it see the short.
        if (!foundStudent || !subjects.length) return false;
        return subjects.some((s) => s.toLowerCase() === subj.toLowerCase());
      });
      // Batch 276: the shorts cap is gone with the lessons cap (same
      // between-scope-and-filter shape). The feed shuffles client-side and
      // carries no page slice, so the whole scoped feed rides one response;
      // that stays small (shorts are few and slim) but re-check if the
      // shorts library ever grows into the thousands.
      res.json({ ok: true, shorts });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Shorts list failed.' });
    }
  });

  // EXAM REGISTRY (batch 42): the examinations TOS registers learning
  // resources for. Platform staff manage the list from the Learning
  // Resources tab; the first read seeds the standard Nigerian exams so the
  // picker is never empty. Students never read this list directly - their
  // programme matches against it on the student video route above.
  app.get('/api/tos/exam-types', async (req, res) => {
    try {
      requireTos(req);
      const ref = adminDb.collection('examTypes');
      let snap = await ref.get();
      if (snap.empty) {
        const now = new Date().toISOString();
        const batch = adminDb.batch();
        for (const name of ['JAMB', 'WAEC', 'NECO', 'IJMB', 'JUPEB']) {
          const id = 'exam-' + name.toLowerCase();
          // JAMB is objectives only; the essay bodies run both question forms
          // until an admin narrows them (batch 60).
          batch.set(ref.doc(id), { id, name, addedAt: now, questionType: id === 'exam-jamb' ? 'mcq' : 'both' });
        }
        await batch.commit();
        snap = await ref.get();
      }
      // Batch 60: every exam carries a question-type setting (mcq, theory or
      // both). Older docs predate the field, so backfill it on read: JAMB is
      // objectives only, every other exam runs both forms until narrowed.
      const missingType = snap.docs.filter((d) => !['mcq', 'theory', 'both'].includes(String((d.data() as any)?.questionType || '')));
      if (missingType.length) {
        const fix = adminDb.batch();
        for (const d of missingType) {
          fix.set(d.ref, { questionType: d.id === 'exam-jamb' ? 'mcq' : 'both' }, { merge: true });
        }
        await fix.commit();
      }
      const exams = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
        .map((e: Record<string, any>) => ({ ...e, questionType: ['mcq', 'theory', 'both'].includes(String(e.questionType || '')) ? String(e.questionType) : (String(e.id) === 'exam-jamb' ? 'mcq' : 'both') }))
        .sort((a: Record<string, any>, b: Record<string, any>) => String(a.name || '').localeCompare(String(b.name || '')));
      res.json({ ok: true, exams });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Exam list failed.' });
    }
  });

  app.post('/api/tos/exam-types', async (req, res) => {
    try {
      const caller = requireTos(req);
      const name = String(req.body?.name || '').trim().slice(0, 24);
      if (!name) throw httpError(400, 'Type the exam name to register.');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const id = slug ? 'exam-' + slug : 'exam-' + crypto.randomBytes(4).toString('hex');
      const dup = await adminDb.collection('examTypes').doc(id).get();
      if (dup.exists) throw httpError(409, 'That exam is already registered.');
      const qType = String(req.body?.questionType || 'mcq').trim().toLowerCase();
      if (!['mcq', 'theory', 'both'].includes(qType)) throw httpError(400, 'Question type must be mcq, theory or both.');
      const now = new Date().toISOString();
      // Batch 136: a registered exam that matches a launch programme (JAMB,
      // WAEC, NECO, IJMB, JUPEB, BECE, common entrance) starts with TOS's
      // default subject list of the popular subjects that programme asks
      // for, unless the caller sent their own list.
      const subjects = Array.isArray(req.body?.subjects)
        ? normalizeExamSubjects(req.body?.subjects)
        : defaultSubjectsForExam(id, name);
      const payload = { id, name, addedAt: now, addedBy: String(caller.email || caller.uid || ''), questionType: qType, subjects };
      await adminDb.collection('examTypes').doc(id).set(payload);
      // Batch 146: every registry subject gets its TOS subject channel the
      // moment the list is saved (one channel per unique subject name, this
      // exam added to its exam list). Best effort: the console's backfill
      // button recovers anything this misses.
      try { await ensureSubjectChannelsForExam(id, subjects); } catch { /* best effort */ }
      res.json({ ok: true, exam: payload });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Registering the exam failed.' });
    }
  });

  // Batch 60: change an exam's question form. The name is immutable because
  // question bank and mock documents key their exam tags on the normalised
  // name; renaming would orphan every tagged question.
  app.patch('/api/tos/exam-types/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid exam id is required.');
      // BATCH 114: the patch also carries the per-exam subject caps the TOS
      // admin sets for students. questionType is optional so a caps-only save
      // works; minSubjects 0 means no minimum requirement, maxSubjects 0
      // means no limit.
      const bodyQType = req.body?.questionType;
      let qType: string | null = null;
      if (bodyQType !== undefined && bodyQType !== null && String(bodyQType).trim() !== '') {
        qType = String(bodyQType).trim().toLowerCase();
        if (!['mcq', 'theory', 'both'].includes(qType)) throw httpError(400, 'Question type must be mcq, theory or both.');
      }
      const capOf = (raw: unknown, label: string): number | null => {
        if (raw === undefined || raw === null || String(raw).trim() === '') return null;
        const n = Math.floor(Number(raw));
        if (!Number.isFinite(n) || n < 0 || n > 30) throw httpError(400, `${label} must be between 0 and 30.`);
        return n;
      };
      const minSubjects = capOf(req.body?.minSubjects, 'Minimum subjects');
      const maxSubjects = capOf(req.body?.maxSubjects, 'Maximum subjects');
      if (minSubjects !== null && maxSubjects !== null && minSubjects > 0 && maxSubjects > 0 && minSubjects > maxSubjects) {
        throw httpError(400, 'The minimum cannot exceed the maximum.');
      }
      const ref = adminDb.collection('examTypes').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That exam is not registered.');
      const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (qType) update.questionType = qType;
      if (minSubjects !== null) update.minSubjects = minSubjects;
      if (maxSubjects !== null) update.maxSubjects = maxSubjects;
      // BATCH 133: the registry's centralised subject list for this exam.
      // When the key is present the array replaces the whole list (trimmed,
      // deduped case-insensitively, department falls back to General); when
      // it is absent the stored list is untouched, so caps-only saves keep
      // working as before.
      if (req.body?.subjects !== undefined) {
        if (!Array.isArray(req.body.subjects)) throw httpError(400, 'The subject list must be a list of subjects.');
        update.subjects = normalizeExamSubjects(req.body.subjects);
      }
      await ref.set(update, { merge: true });
      // Batch 146: keep the TOS subject channels in step with the saved list.
      if (update.subjects) {
        try { await ensureSubjectChannelsForExam(id, update.subjects); } catch { /* best effort */ }
      }
      res.json({ ok: true, exam: { id, ...(snap.data() as Record<string, any>), ...update } });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Updating the exam failed.' });
    }
  });

  app.delete('/api/tos/exam-types/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid exam id is required.');
      await adminDb.collection('examTypes').doc(id).delete();
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Removing the exam failed.' });
    }
  });

  // ==========================================================================
  // Custom exam requests (batch 64): exams facilities typed on the signup
  // form that are not in the registry. The TOS admin reviews each one:
  // approving registers it in the examTypes library so it can get its own
  // questions; discarding closes it as not relevant. The examRequests
  // collection is server-only (requireTos routes + the public trial route),
  // so no Firestore rules changes are involved.
  // ==========================================================================
  app.get('/api/tos/exam-requests', async (req, res) => {
    try {
      requireTos(req);
      const snap = await adminDb.collection('examRequests').orderBy('requestedAt', 'desc').limit(50).get();
      const requests = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
      res.json({ ok: true, requests });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Loading exam requests failed.' });
    }
  });

  app.post('/api/tos/exam-requests/:id/decide', async (req, res) => {
    try {
      const caller = requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid request id is required.');
      const decision = String(req.body?.decision || '').trim().toLowerCase();
      if (!['approve', 'discard'].includes(decision)) throw httpError(400, 'Decision must be approve or discard.');
      const ref = adminDb.collection('examRequests').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That request is not on file.');
      const data = snap.data() as Record<string, any>;
      if (data.status !== 'pending') throw httpError(409, 'That request has already been reviewed.');
      const now = new Date().toISOString();
      let addedExam: Record<string, any> | null = null;
      if (decision === 'approve') {
        const name = String(data.examName || '').trim().slice(0, 24);
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const examId = slug ? 'exam-' + slug : 'exam-' + crypto.randomBytes(4).toString('hex');
        const dup = await adminDb.collection('examTypes').doc(examId).get();
        if (!dup.exists) {
          // Custom exams run both question forms until an admin narrows them,
          // mirroring the registry's default for non-JAMB exams.
          // Batch 136: an approved custom exam whose name matches a launch
          // programme (someone typed JAMB on signup) still gets that
          // programme's default subject list; genuinely new exams start empty.
          const payload = { id: examId, name, addedAt: now, addedBy: String(caller.email || caller.uid || ''), questionType: 'both', subjects: defaultSubjectsForExam(examId, name) };
          await adminDb.collection('examTypes').doc(examId).set(payload);
        }
        addedExam = { id: examId, name, questionType: 'both' };
      }
      await ref.set(
        {
          status: decision === 'approve' ? 'approved' : 'rejected',
          decidedAt: now,
          decidedBy: String(caller.email || caller.uid || ''),
        },
        { merge: true },
      );
      res.json({ ok: true, status: decision === 'approve' ? 'approved' : 'rejected', exam: addedExam });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Reviewing the exam request failed.' });
    }
  });

  // FACILITY TYPE REGISTRY (batch 54): the kinds of education facility TOS
  // serves and the exam programmes each one prepares students for. Platform
  // staff manage the list from the console's System tab; the signup flow's
  // Type-of-facility dropdown and its exam pre-selection read it live through
  // the public route below, so an edit here changes what new owners see the
  // next time the form opens. The first read seeds the six launch kinds so
  // the dropdown is never empty. Server-only collection (facilityTypes); the
  // public side only reads, so no Firestore rules release is needed.
  const FACILITY_TYPE_SEEDS: Array<{ name: string; exams: string[] }> = [
    { name: 'Tutorial centre', exams: ['JAMB', 'WAEC', 'NECO'] },
    { name: 'School', exams: ['WAEC', 'NECO'] },
    { name: 'A-level centre', exams: ['IJMB', 'JUPEB'] },
    { name: 'Adult education centre', exams: ['WAEC', 'NECO'] },
    { name: 'Bridge programmes', exams: ['JAMB', 'IJMB', 'JUPEB'] },
    { name: 'Professional exam centre', exams: [] },
  ];

  const listFacilityTypes = async () => {
    const ref = adminDb.collection('facilityTypes');
    let snap = await ref.get();
    if (snap.empty) {
      const now = new Date().toISOString();
      const batch = adminDb.batch();
      for (const seed of FACILITY_TYPE_SEEDS) {
        const slug = seed.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const id = 'ftype-' + slug;
        batch.set(ref.doc(id), { id, name: seed.name, exams: seed.exams, addedAt: now });
      }
      await batch.commit();
      snap = await ref.get();
    }
    // Order (Nov 30): tutorial centre first, then A-level centres, then
    // schools; every other kind follows alphabetically. Only the read order
    // changes: the stored list and the console's editing are untouched.
    const preferredTypeOrder = ['tutorial centre', 'a-level centre', 'school'];
    const typeRank = (n: any) => {
      const i = preferredTypeOrder.indexOf(String(n || '').toLowerCase().trim());
      return i === -1 ? preferredTypeOrder.length : i;
    };
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
      .sort((a, b) => typeRank(a.name) - typeRank(b.name) || String(a.name || '').localeCompare(String(b.name || '')));
  };

  // Exams arrive as an array or a comma-separated string; they are stored
  // uppercase and deduplicated, capped at 8, because that is what the exam
  // chips and question-bank tags compare against.
  const sanitizeFacilityExams = (raw: any): string[] => {
    const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of list) {
      const name = String(item || '').trim().toUpperCase().slice(0, 24);
      if (name && !seen.has(name)) { seen.add(name); out.push(name); }
      if (out.length >= 8) break;
    }
    return out;
  };

  // ==========================================================================
  // Fee packages (batch 116): a facility-set bundle price for students who
  // sit an exact set of two or more exam programmes together. The admin
  // ticks the active programmes, sees their fee total, and sets the price
  // those students pay instead. Stored as data on the programmePackages
  // collection; the live read in lib/fees.ts keeps an edit reaching every
  // portal at once.
  app.get('/api/centre/programme-packages', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const snap = await adminDb.collection('programmePackages').where('centreId', '==', centreId).get();
      const packages = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
        .sort((a: Record<string, any>, b: Record<string, any>) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      res.json({ ok: true, packages });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Loading the fee packages failed.' });
    }
  });

  const validateProgrammePackageBody = async (centreId: string, rawIds: unknown, rawPrice: unknown, excludeId?: string) => {
    const ids = Array.from(new Set((Array.isArray(rawIds) ? rawIds : []).map((x: any) => String(x || '').trim()).filter(Boolean)));
    if (ids.length < 2) throw httpError(400, 'A package needs at least two exam programmes.');
    if (ids.length > 8) throw httpError(400, 'A package can hold at most eight exam programmes.');
    const price = Math.floor(Number(rawPrice));
    if (!Number.isFinite(price) || price <= 0) throw httpError(400, 'Type the package price students will pay.');
    const progSnap = await adminDb.collection('programmes').where('centreId', '==', centreId).get();
    const picked: Array<{ id: string; name: string; fee: number }> = [];
    for (const id of ids) {
      const doc = progSnap.docs.find((d) => d.id === id);
      const data = (doc?.data() || {}) as Record<string, any>;
      if (!doc || String(data.status || '') !== 'Active') {
        throw httpError(400, 'Every ticked programme must be an active exam programme of this facility.');
      }
      picked.push({ id, name: String(data.name || ''), fee: Number(data.fee || 0) });
    }
    const totalFee = picked.reduce((sum, p) => sum + (Number.isFinite(p.fee) ? p.fee : 0), 0);
    if (totalFee <= 0) throw httpError(400, 'The ticked programmes have no fees set yet.');
    if (price >= totalFee) throw httpError(400, 'The package price must be below the total fee of the ticked programmes.');
    const setKey = (vals: unknown) => ((Array.isArray(vals) ? vals : []) as unknown[]).map((v) => String(v || '').trim().toLowerCase()).sort().join('|');
    const wanted = setKey(ids);
    const existing = await adminDb.collection('programmePackages').where('centreId', '==', centreId).get();
    const dup = existing.docs.find((d) => d.id !== excludeId && setKey((d.data() as any)?.programmeIds) === wanted);
    if (dup) throw httpError(409, 'A package for that exact set of programmes already exists.');
    return { ids, picked, totalFee, price };
  };

  app.post('/api/centre/programme-packages', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const { ids, picked, totalFee, price } = await validateProgrammePackageBody(centreId, req.body?.programmeIds, req.body?.packagePrice);
      const now = new Date().toISOString();
      const payload = {
        centreId,
        programmeIds: ids,
        programmeNames: picked.map((p) => p.name),
        totalFee,
        packagePrice: price,
        createdAt: now,
        updatedAt: now,
        updatedBy: String(caller.email || caller.uid || ''),
      };
      const ref = await adminDb.collection('programmePackages').add(payload);
      res.json({ ok: true, package: { id: ref.id, ...payload } });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Saving the fee package failed.' });
    }
  });

  app.patch('/api/centre/programme-packages/:id', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid package id is required.');
      const ref = adminDb.collection('programmePackages').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That package no longer exists.');
      const centreId = String((snap.data() as any)?.centreId || '').trim();
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const { ids, picked, totalFee, price } = await validateProgrammePackageBody(centreId, req.body?.programmeIds, req.body?.packagePrice, id);
      const update = {
        programmeIds: ids,
        programmeNames: picked.map((p) => p.name),
        totalFee,
        packagePrice: price,
        updatedAt: new Date().toISOString(),
        updatedBy: String(caller.email || caller.uid || ''),
      };
      await ref.set(update, { merge: true });
      res.json({ ok: true, package: { id, ...(snap.data() as Record<string, any>), ...update } });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Updating the fee package failed.' });
    }
  });

  app.delete('/api/centre/programme-packages/:id', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid package id is required.');
      const ref = adminDb.collection('programmePackages').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That package no longer exists.');
      const centreId = String((snap.data() as any)?.centreId || '').trim();
      await requireMembership(caller, centreId, ['owner', 'admin']);
      await ref.delete();
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Removing the fee package failed.' });
    }
  });

  // ==========================================================================
  // Programme deletion (batch 117): a facility deletes an exam programme it
  // no longer needs. The programme document goes away, every student
  // enrolled on it loses it (their batch-115 multi-programme picks are
  // pruned, and the legacy single-programme fields are cleared when they
  // pointed at it), and any fee package that held the programme is pruned
  // below two programmes (removed) or re-priced to the programmes left in
  // it. Nothing hard-coded: every number is re-derived from live documents.
  app.delete('/api/centre/programmes/:id', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid programme id is required.');
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const ref = adminDb.collection('programmes').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'That programme no longer exists.');
      const prog = (snap.data() || {}) as Record<string, any>;
      if (String(prog.centreId || '') !== centreId) throw httpError(403, 'That programme belongs to another facility.');
      const name = String(prog.name || 'this programme');

      const progSnap = await adminDb.collection('programmes').where('centreId', '==', centreId).get();
      const byId = new Map(progSnap.docs.map((d) => [d.id, d.data() as Record<string, any>]));

      const stuSnap = await adminDb.collection('students').where('centreId', '==', centreId).limit(1000).get();
      const delNameKey = String(prog.name || '').trim().toLowerCase();
      const updates: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown>; student: Record<string, any> }> = [];
      for (const d of stuSnap.docs) {
        const s = (d.data() || {}) as Record<string, any>;
        const picks = Array.isArray(s.programmes) ? s.programmes as any[] : null;
        // BATCH 120: name-only picks leave with the programme too, so no
        // orphaned pick keeps pointing at a programme that no longer exists.
        const kept = picks ? picks.filter((p) =>
          String(p?.programmeId || '') !== id &&
          !(!String(p?.programmeId || '') && String(p?.programmeName || '').trim().toLowerCase() === delNameKey)
        ) : null;
        const arrayPruned = !!picks && kept!.length !== picks.length;
        // BATCH 121: students registered before the multi-programme flow
        // carry only the programme's name (no id), so the id check alone
        // skipped them and a deleted programme's name and stored fee stayed
        // on their record. Name-only legacy records now leave with it too.
        const legacyHit =
          String(s.programmeId || '') === id ||
          (!String(s.programmeId || '') &&
            String(s.programmeName || '').trim().toLowerCase() === delNameKey);
        if (!arrayPruned && !legacyHit) continue;
        const data: Record<string, unknown> = { programmeId: '', programmeName: '' };
        if (arrayPruned) data.programmes = kept;
        updates.push({ ref: d.ref, data, student: { ...s, ...data } as Record<string, any> });
      }

      let packagesRemoved = 0;
      let packagesUpdated = 0;
      const pkgSnap = await adminDb.collection('programmePackages').where('centreId', '==', centreId).get();
      // BATCH 120: the packages as the fee rules will see them after this
      // delete, for the student rebase below.
      const remainingPackages: any[] = [];
      for (const d of pkgSnap.docs) {
        const pkg = (d.data() || {}) as Record<string, any>;
        const ids: string[] = (Array.isArray(pkg.programmeIds) ? pkg.programmeIds : []).map((x: any) => String(x)).filter((x: string) => x !== id);
        if (ids.length === (Array.isArray(pkg.programmeIds) ? pkg.programmeIds.length : 0)) {
          remainingPackages.push({ id: d.id, ...pkg });
          continue;
        }
        if (ids.length < 2) {
          await d.ref.delete();
          packagesRemoved += 1;
        } else {
          const names = ids.map((pid) => String((byId.get(pid) || {}).name || ''));
          const totalFee = ids.reduce((sum, pid) => sum + (Number((byId.get(pid) || {}).fee) || 0), 0);
          await d.ref.set({ programmeIds: ids, programmeNames: names, totalFee, updatedAt: new Date().toISOString(), updatedBy: String(caller.email || caller.uid || '') }, { merge: true });
          remainingPackages.push({ id: d.id, ...pkg, programmeIds: ids, programmeNames: names, totalFee });
          packagesUpdated += 1;
        }
      }

      // BATCH 120: rebase every affected student's stored fee fields from the
      // live rules. Only ACTIVE programmes count toward the fee, a payment
      // tied to the deleted programme stops counting with it, and the stored
      // copies are rewritten to match so no surface keeps showing the deleted
      // programme's money. A bespoke admin fee (feeOverride) stands untouched.
      const remainingProgrammes = progSnap.docs
        .filter((docSnap) => docSnap.id !== id)
        .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) })) as any[];
      for (const u of updates) {
        try {
          const stu = u.student;
          if (stu.feeOverride) continue;
          const paySnap = await adminDb.collection('payments').where('studentId', '==', u.ref.id).get();
          const theirPayments = paySnap.docs.map((docSnap) => docSnap.data());
          // BATCH 121: when nothing of the student's registrations survives
          // the delete (no remaining picks and the legacy pointer gone), the
          // resolver's stored-fee fallback would hand the deleted
          // programme's money straight back, so the fee and what they paid
          // toward it both drop to zero and the record shows No fee set.
          const nothingLeft = studentProgrammeSet(stu as any).length === 0;
          const newPaid = nothingLeft ? 0 : resolveStudentPaid(stu as any, theirPayments, remainingProgrammes);
          const newFee = nothingLeft ? 0 : resolveStudentFee(stu as any, remainingProgrammes, remainingPackages);
          const outstanding = Math.max(newFee - newPaid, 0);
          const paymentStatus = newFee <= 0 ? 'Pending' : outstanding <= 0 ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';
          u.data.paidAmount = newPaid;
          u.data.totalFee = newFee;
          u.data.outstandingBalance = outstanding;
          u.data.paymentStatus = paymentStatus;
        } catch (rebaseErr) {
          console.warn('Programme delete fee rebase failed for a student:', rebaseErr);
        }
      }

      for (let i = 0; i < updates.length; i += 400) {
        const chunk = adminDb.batch();
        updates.slice(i, i + 400).forEach((u) => chunk.update(u.ref, u.data));
        await chunk.commit();
      }

      await ref.delete();
      res.json({ ok: true, name, studentsUpdated: updates.length, packagesRemoved, packagesUpdated });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Deleting the programme failed.' });
    }
  });

  // BATCH 114: the exam-programme allowlist. A facility builds its exam
  // programmes from the exams it picked at onboarding (centre doc
  // audienceTypes) plus the exams the TOS registry attaches to its facility
  // kind (facilityTypes.exams), intersected with the APPROVED exam registry
  // (examTypes). A custom exam typed at onboarding only joins the list once
  // the TOS admin approves it (examRequests -> examTypes), so its question
  // bank can be developed first. Each exam carries its TOS-set min/max
  // subject caps. A centre that recorded no onboarding exams stays ungated:
  // the whole approved registry is available, the same fallback the mock
  // gate uses, so nothing empties out because an old field is missing.
  app.get('/api/centre/exam-allowlist', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '').trim().slice(0, 120);
      if (!centreId) throw httpError(400, 'centreId is required.');
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const centreSnap = await adminDb.collection('centres').doc(centreId).get();
      const centre = (centreSnap.data() || {}) as Record<string, any>;
      const own = (Array.isArray(centre.audienceTypes) ? centre.audienceTypes : [])
        .map((x: any) => String(x || '').trim().toUpperCase())
        .filter(Boolean);
      const typeName = String(centre.facilityType || '').trim().toLowerCase();
      const types = await listFacilityTypes();
      const typeExams = ((types.find((t: Record<string, any>) => String(t.name || '').toLowerCase() === typeName)?.exams || []) as unknown[])
        .map((x) => String(x || '').trim().toUpperCase())
        .filter(Boolean);
      const wanted = new Set<string>([...own, ...typeExams]);
      const snap = await adminDb.collection('examTypes').get();
      const registry = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>));
      const pool = wanted.size ? registry.filter((e) => wanted.has(String(e.name || '').trim().toUpperCase())) : registry;
      const exams = pool
        .map((e) => ({
          id: String(e.id),
          name: String(e.name || '').trim(),
          minSubjects: Number.isFinite(Number(e.minSubjects)) && Number(e.minSubjects) > 0 ? Math.floor(Number(e.minSubjects)) : 0,
          maxSubjects: Number.isFinite(Number(e.maxSubjects)) && Number(e.maxSubjects) > 0 ? Math.floor(Number(e.maxSubjects)) : 0,
        }))
        .filter((e) => e.name)
        .sort((a, b) => a.name.localeCompare(b.name));
      res.json({ ok: true, exams });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Exam allowlist failed.' });
    }
  });

  // Public read of the exam registry's subject caps. The enrolment form and
  // the student's own academic-details editor both cap each programme's
  // subject picks at the exam's TOS maximum (0 = no cap). Reads nothing
  // per-facility and writes nothing.
  app.get('/api/public/exam-registry', async (req, res) => {
    try {
      const snap = await adminDb.collection('examTypes').get();
      const exams = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>))
        .map((e) => ({
          id: String(e.id),
          name: String(e.name || '').trim(),
          minSubjects: Number.isFinite(Number(e.minSubjects)) && Number(e.minSubjects) > 0 ? Math.floor(Number(e.minSubjects)) : 0,
          maxSubjects: Number.isFinite(Number(e.maxSubjects)) && Number(e.maxSubjects) > 0 ? Math.floor(Number(e.maxSubjects)) : 0,
          // BATCH 133: the TOS admin's centralised subject list for this exam,
          // departments included, so facility screens pick from it instead of typing subjects.
          subjects: normalizeExamSubjects(e.subjects),
        }))
        .filter((e) => e.name)
        .sort((a, b) => a.name.localeCompare(b.name));
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, exams });
    } catch {
      res.status(500).json({ error: 'Could not load the exam registry.' });
    }
  });

  // Public read for the signup form: the dropdown lists these kinds and
  // picking one pre-selects its exams. Rate limited like the other public
  // routes; it writes nothing except the one-time seed above.
  app.get('/api/public/facility-types', async (req, res) => {
    try {
      const ip = clientIp(req);
      if (!(await countRateLimit(`ftypes-${ip.replace(/\W/g, '')}`, 60, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      }
      const types = await listFacilityTypes();
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, types: types.map((t) => ({ id: t.id, name: t.name, exams: Array.isArray(t.exams) ? t.exams : [] })) });
    } catch (error: any) {
      res.status(Number(error?.status || 500)).json({ error: error?.message || 'Facility type list failed.' });
    }
  });

  app.get('/api/tos/facility-types', async (req, res) => {
    try {
      requireTos(req);
      const types = await listFacilityTypes();
      res.json({ ok: true, types });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Facility type list failed.' });
    }
  });

  app.post('/api/tos/facility-types', async (req, res) => {
    try {
      const caller = requireTos(req);
      const name = String(req.body?.name || '').trim().slice(0, 60);
      if (!name) throw httpError(400, 'Type the facility kind to add.');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const id = slug ? 'ftype-' + slug.slice(0, 48) : 'ftype-' + crypto.randomBytes(4).toString('hex');
      const dup = await adminDb.collection('facilityTypes').doc(id).get();
      if (dup.exists) throw httpError(409, 'That facility kind is already registered.');
      const now = new Date().toISOString();
      const payload = { id, name, exams: sanitizeFacilityExams(req.body?.exams), addedAt: now, addedBy: String(caller.email || caller.uid || '') };
      await adminDb.collection('facilityTypes').doc(id).set(payload);
      res.json({ ok: true, type: payload });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Adding the facility kind failed.' });
    }
  });

  app.patch('/api/tos/facility-types/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid facility kind id is required.');
      const ref = adminDb.collection('facilityTypes').doc(id);
      const doc = await ref.get();
      if (!doc.exists) throw httpError(404, 'That facility kind no longer exists.');
      const patch: Record<string, any> = {};
      if (req.body?.name !== undefined) {
        const name = String(req.body.name || '').trim().slice(0, 60);
        if (!name) throw httpError(400, 'Type the facility kind name.');
        patch.name = name;
      }
      if (req.body?.exams !== undefined) patch.exams = sanitizeFacilityExams(req.body.exams);
      if (Object.keys(patch).length) await ref.set(patch, { merge: true });
      const after = await ref.get();
      res.json({ ok: true, type: { id, ...(after.data() as Record<string, any>) } });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Saving the facility kind failed.' });
    }
  });

  app.delete('/api/tos/facility-types/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'A valid facility kind id is required.');
      await adminDb.collection('facilityTypes').doc(id).delete();
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Removing the facility kind failed.' });
    }
  });

  // Batch 327: branch activation runs on the server. The old client path
  // read centres/{id} directly, which the catch-all Firestore rule denies
  // every facility client, so the Activate button died on its first read and
  // never responded. The server can read the centre record, turn the
  // facility's current setup into branch one (the facility's own name, logo
  // and accent, on the free plan, per the 14 Dec ruling) and tag every
  // existing student and tutor with the branch id in one place.
  app.post('/api/centre/activate-branches', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId)) return res.status(400).json({ error: 'A valid facility id is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const cSnap = await adminDb.collection('centres').doc(centreId).get();
      if (!cSnap.exists) return res.status(404).json({ error: 'Facility not found.' });
      const cd: any = cSnap.data() || {};
      if (cd.branchCreation !== true) return res.status(403).json({ error: 'Branch creation is not enabled for your facility yet. Please ask TOS to enable it first.' });
      const existing = await adminDb.collection('branches').where('centreId', '==', centreId).get();
      if (!existing.empty) {
        let main: any = null;
        let mainT = Number.POSITIVE_INFINITY;
        existing.forEach((d) => {
          const t = Number(d.get('createdAt') || 0) || Number.POSITIVE_INFINITY;
          if (t < mainT) { mainT = t; main = { id: d.id, ...(d.data() as any) }; }
        });
        if (main && !String(main.branchCentreId || '')) {
          try { await adminDb.collection('branches').doc(String(main.id)).set({ branchCentreId: centreId }, { merge: true }); } catch { /* the switch route also backfills */ }
        }
        return res.json({ success: true, already: true, branch: main, tagged: 0 });
      }
      const id = `branch-${Date.now()}`;
      const accent = /^#[0-9a-fA-F]{6}$/.test(String(cd.accentColor || '')) ? String(cd.accentColor) : '';
      const branch: any = {
        id,
        centreId,
        branchCentreId: centreId, // batch 330: branch one IS the facility itself
        name: String(cd.name || cd.centreName || 'Branch one'),
        address: String(cd.address || ''),
        state: String(cd.state || ''),
        plan: 'free',
        createdAt: Date.now(),
      };
      if (cd.logoUrl) branch.logoUrl = String(cd.logoUrl);
      if (accent) branch.accent = accent;
      await adminDb.collection('branches').doc(id).set(branch);
      let tagged = 0;
      for (const coll of ['students', 'tutors']) {
        try {
          const snap = await adminDb.collection(coll).where('centreId', '==', centreId).get();
          const docs = snap.docs;
          for (let i = 0; i < docs.length; i += 400) {
            const w = adminDb.batch();
            for (const d of docs.slice(i, i + 400)) { w.update(d.ref, { branchId: id }); tagged += 1; }
            await w.commit();
          }
        } catch (err: any) {
          console.warn(`[branches] ${coll} backfill failed:`, err?.message || err);
        }
      }
      await audit({ actorUid: caller.uid, centreId, action: 'BRANCHES_ACTIVATED', before: null, after: { branchId: id, name: branch.name, tagged } });
      return res.json({ success: true, branch, tagged });
    } catch (e: any) {
      return res.status(e?.status || 500).json({ error: e?.message || 'Branches could not be activated. Please try again.' });
    }
  });

  // ==========================================================================
  // BRANCH SWITCHER (batch 328)
  // ==========================================================================

  // Batch 328: the switcher reads each caller's branch roster from the
  // server, filtered by membership, so a member can only ever see the
  // branches they belong to and a student can never see a switcher at all.
  // Which branches are open follows the batch 327 rule: with branch creation
  // on, every branch of the facility is open; with it off, only the main
  // branch (the oldest) is, and the other branches stay inactive.
  const branchRoster = async (centreId: string, role: string, uid: string) => {
    const cSnap = await adminDb.collection('centres').doc(centreId).get();
    const cd: any = cSnap.data() || {};
    const grant = cd.branchCreation === true;
    const snap = await adminDb.collection('branches').where('centreId', '==', centreId).get();
    const all: any[] = [];
    snap.forEach((d) => all.push({ id: d.id, ...(d.data() as any) }));
    all.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const mainId = all.length ? String(all[0].id) : '';
    const openIds: string[] = grant ? all.map((b) => String(b.id)) : (mainId ? [mainId] : []);
    let mine: string[];
    if (role === 'tutor') {
      // A tutor only ever switches inside the branches their own record
      // tags them to; a failed read shows no switcher, never a wrong one.
      const ids: string[] = [];
      try {
        const tSnap = await adminDb.collection('tutors').doc(uid).get();
        const td: any = tSnap.data() || {};
        if (Array.isArray(td.branchIds)) {
          for (const x of td.branchIds) ids.push(String(x));
        } else if (td.branchId) {
          ids.push(String(td.branchId));
        }
      } catch { /* lookup failure is never an access ruling */ }
      mine = ids.filter((id) => openIds.includes(id));
    } else {
      // The owner and the facility admins carry every open branch.
      mine = openIds;
    }
    return { all, mainId, openIds, mine, grant, cd };
  };

  // Batch 330: every branch is its own facility behind the curtain. Its own
  // centre document, its own lists, its own plan and its own branding, all
  // sharing the facility's single subdomain. The first time a branch is
  // entered, this helper provisions that centre document and returns its id.
  // Idempotent: a branch that already has its centre never gets a second one.
  const ensureBranchCentre = async (parentCentreId: string, target: any): Promise<string> => {
    const existing = String(target.branchCentreId || '');
    if (existing === parentCentreId) return existing;
    if (existing) {
      try {
        const ex = await adminDb.collection('centres').doc(existing).get();
        if (ex.exists) return existing;
      } catch { /* provisioning continues below */ }
    }
    const parent = ((await adminDb.collection('centres').doc(parentCentreId).get()).data() as any) || {};
    const slug = String(target.name || 'branch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'branch';
    let centreId = '';
    for (let i = 0; i < 5 && !centreId; i++) {
      const candidate = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
      try {
        if (!(await adminDb.collection('centres').doc(candidate).get()).exists) centreId = candidate;
      } catch { /* try the next candidate */ }
    }
    if (!centreId) throw httpError(500, 'That branch could not be set up. Please try again.');
    const now = new Date().toISOString();
    const centre: any = {
      name: String(target.name || ''),
      status: 'active',
      ownerUid: String(parent.ownerUid || ''),
      ownerEmail: String(parent.ownerEmail || ''),
      ownerPhone: String(parent.ownerPhone || ''),
      ownerName: String(parent.ownerName || ''),
      contact: { state: String(target.state || ''), city: '' },
      address: String(target.address || ''),
      logoUrl: String(target.logoUrl || ''),
      accentColor: String(target.accent || ''),
      autoApproveStudents: true,
      createdAt: now,
      credentialsNotDelivered: false,
      isBranch: true,
      parentCentreId,
      subdomain: String(parent.subdomain || ''),
    };
    await adminDb.collection('centres').doc(centreId).set(centre);
    // Branches start on the free plan: payment for one branch never covers
    // another, so each branch carries its own billing record.
    try {
      const plan = await getPlatformPlan('centre_free');
      await adminDb.collection('centreBilling').doc(centreId).set({
        centreId,
        planId: 'centre_free',
        seatCap: (plan as any).seatCap,
        billedSeatsMinimum: (plan as any).billedSeatsMinimum ?? 10,
        tier: 'lead',
        paidThrough: null,
        notes: 'Free branch: running on the platform free seats.',
      });
    } catch (err: any) {
      console.warn('[branches] branch billing record failed:', err?.message || err);
    }
    await adminDb.collection('centreSettings').doc(`${centreId}__attendance`).set({
      resumptionTime: '08:00 AM',
      closingTime: '03:30 PM',
      lateArrivalTime: '08:30 AM',
    });
    await adminDb.collection('branches').doc(String(target.id)).set({ branchCentreId: centreId }, { merge: true });
    return centreId;
  };

  app.get('/api/centre/branches', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '');
      if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId)) return res.status(400).json({ error: 'A valid facility id is required.' });
      const membership = await requireMembership(caller, centreId);
      if (membership.role === 'student') return res.status(403).json({ error: 'Students stay in their own branch.' });
      if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'tutor') {
        return res.status(403).json({ error: 'Only the facility owner, facility admins and tutors can switch branches.' });
      }
      // Batch 330: a branch centre borrows its facility's roster. Whichever
      // centre the app is standing in, the switcher always lists the same
      // sibling branches of the one facility.
      let facilityId = centreId;
      try {
        const cSnap = await adminDb.collection('centres').doc(centreId).get();
        const cd: any = cSnap.data() || {};
        if (cd.isBranch && cd.parentCentreId) facilityId = String(cd.parentCentreId);
      } catch { /* fall back to the queried id */ }
      const roster = await branchRoster(facilityId, membership.role, caller.uid);
      const branches = roster.all
        .filter((b) => roster.mine.includes(String(b.id)))
        .map((b) => ({
          id: String(b.id),
          name: String(b.name || ''),
          logoUrl: b.logoUrl || '',
          accent: b.accent || '',
          plan: b.plan || '',
          createdAt: Number(b.createdAt) || 0,
          branchCentreId: String(b.branchCentreId || ''),
        }));
      // The branch whose own centre the app is standing in is the current
      // one; inside the facility itself that is branch one.
      let current = (branches.find((b: any) => b.branchCentreId && b.branchCentreId === centreId) || ({} as any)).id || '';
      if (!current && centreId === facilityId && branches.length) current = String(branches[0].id);
      return res.json({
        success: true,
        branches,
        current,
        facilityId,
        canAdd: roster.grant && (membership.role === 'owner' || membership.role === 'admin'),
        role: membership.role,
      });
    } catch (e: any) {
      return res.status(e?.status || 500).json({ error: e?.message || 'The branch list could not be loaded. Please try again.' });
    }
  });

  app.post('/api/centre/switch-branch', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      const branchId = String(req.body?.branchId || '');
      if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId) || !branchId) {
        return res.status(400).json({ error: 'A facility and a branch are required.' });
      }
      const membership = await requireMembership(caller, centreId);
      if (membership.role === 'student') return res.status(403).json({ error: 'Students stay in their own branch.' });
      if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'tutor') {
        return res.status(403).json({ error: 'Only the facility owner, facility admins and tutors can switch branches.' });
      }
      // Batch 330: the roster lives with the facility, so a switch out of a
      // branch centre still sees every sibling branch.
      let facilityId = centreId;
      try {
        const cSnap = await adminDb.collection('centres').doc(centreId).get();
        const cd: any = cSnap.data() || {};
        if (cd.isBranch && cd.parentCentreId) facilityId = String(cd.parentCentreId);
      } catch { /* fall back to the queried id */ }
      const roster = await branchRoster(facilityId, membership.role, caller.uid);
      const target: any = roster.all.find((b) => String(b.id) === branchId);
      if (!target) return res.status(404).json({ error: 'That branch is not part of this facility.' });
      if (!roster.mine.includes(branchId)) return res.status(403).json({ error: 'You do not belong to that branch.' });
      // Batch 330: the switch is a real facility hand-over. The app re-enters
      // through the branch's own centre id, so every list, cache and screen
      // rebuilds inside the branch. A front-end-only swap never does that.
      let branchCentreId = String(target.branchCentreId || '');
      if (!branchCentreId) {
        if (branchId === String(roster.mainId)) {
          branchCentreId = facilityId; // branch one is the facility itself
          try { await adminDb.collection('branches').doc(branchId).set({ branchCentreId: facilityId }, { merge: true }); } catch { /* the roster route falls back */ }
        } else {
          branchCentreId = await ensureBranchCentre(facilityId, target);
        }
      }
      // The caller gets an active membership on the branch centre, mirroring
      // their facility role, so the re-entry validates like any facility.
      try {
        const mRef = adminDb.collection('memberships').doc(`${caller.uid}__${branchCentreId}`);
        if (!(await mRef.get()).exists) {
          await mRef.set({
            uid: caller.uid,
            centreId: branchCentreId,
            role: membership.role,
            status: 'active',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      } catch (err: any) {
        console.warn('[branches] branch membership sync failed:', err?.message || err);
      }
      const recColl = membership.role === 'tutor' ? 'tutors' : 'admins';
      try {
        await adminDb.collection(recColl).doc(caller.uid).set({ activeBranchId: branchId }, { merge: true });
      } catch (err: any) {
        console.warn('[branches] switch persistence failed:', err?.message || err);
      }
      await audit({ actorUid: caller.uid, centreId: facilityId, action: 'BRANCH_SWITCHED', before: null, after: { branchId, name: String(target.name || ''), branchCentreId } });
      return res.json({
        success: true,
        branch: { id: branchId, name: String(target.name || ''), logoUrl: target.logoUrl || '', accent: target.accent || '' },
        branchCentreId,
        facilityId,
      });
    } catch (e: any) {
      return res.status(e?.status || 500).json({ error: e?.message || 'The branch could not be switched. Please try again.' });
    }
  });

  // Batch 330: adding a branch is a server job. The roster doc and the
  // branch's own centre document are created together, so the new branch is
  // a fully independent facility from its first switch: own name, own
  // branding, own plan, own lists, sharing the facility's single subdomain.
  app.post('/api/centre/add-branch', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      const name = String(req.body?.name || '').trim();
      if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId)) return res.status(400).json({ error: 'A valid facility id is required.' });
      if (!name) return res.status(400).json({ error: 'Give the branch a name.' });
      const membership = await requireMembership(caller, centreId, ['owner', 'admin']);
      const cSnap = await adminDb.collection('centres').doc(centreId).get();
      if (!cSnap.exists) return res.status(404).json({ error: 'Facility not found.' });
      const cd: any = cSnap.data() || {};
      if (cd.branchCreation !== true) return res.status(403).json({ error: 'Branch creation is not enabled for your facility yet. Please ask TOS to enable it first.' });
      const branch: any = {
        id: `branch-${Date.now()}`,
        centreId,
        name,
        address: String(req.body?.address || '').trim(),
        state: String(req.body?.state || '').trim(),
        plan: 'free',
        createdAt: Date.now(),
      };
      if (/^#[0-9a-fA-F]{6}$/.test(String(req.body?.accent || ''))) branch.accent = String(req.body.accent);
      const logoUrl = String(req.body?.logoUrl || '').trim();
      if (logoUrl) branch.logoUrl = logoUrl;
      await adminDb.collection('branches').doc(branch.id).set(branch);
      const branchCentreId = await ensureBranchCentre(centreId, branch);
      // The facility owner holds absolute power over every branch: their
      // membership on the new branch centre is created here, not on switch.
      try {
        if (cd.ownerUid && String(cd.ownerUid) !== String(caller.uid)) {
          const oRef = adminDb.collection('memberships').doc(`${String(cd.ownerUid)}__${branchCentreId}`);
          if (!(await oRef.get()).exists) {
            await oRef.set({
              uid: String(cd.ownerUid),
              centreId: branchCentreId,
              role: 'owner',
              status: 'active',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
        }
      } catch (err: any) {
        console.warn('[branches] owner membership sync failed:', err?.message || err);
      }
      try {
        const mRef = adminDb.collection('memberships').doc(`${caller.uid}__${branchCentreId}`);
        if (!(await mRef.get()).exists) {
          await mRef.set({
            uid: caller.uid,
            centreId: branchCentreId,
            role: membership.role,
            status: 'active',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      } catch (err: any) {
        console.warn('[branches] creator membership sync failed:', err?.message || err);
      }
      await audit({ actorUid: caller.uid, centreId, action: 'BRANCH_ADDED', before: null, after: { branchId: branch.id, name, branchCentreId } });
      return res.json({ success: true, branch: { ...branch, branchCentreId } });
    } catch (e: any) {
      return res.status(e?.status || 500).json({ error: e?.message || 'The branch could not be added. Please try again.' });
    }
  });

  app.post('/api/centre/profile-image', async (req, res) => {
    try {
      const caller = getCaller(req);
      const kind = String(req.body?.kind || 'profile');
      // kind 'logo' is the facility's single logo image: besides uploading it
      // to Cloudinary it stores the hosted URL on the centre document, the
      // same place the signup puts it, so the facility landing page, the app
      // manifest and the app install page all pick the new logo up.
      const isLogo = kind === 'logo';
      const isWelcome = kind === 'welcome-image';
      const centreId = String(req.body?.centreId || '');
      if (isLogo || isWelcome) {
        if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId)) return res.status(400).json({ error: 'A valid facility id is required.' });
        await requireMembership(caller, centreId, ['owner']);
      }
      const maxBytes = kind === 'facility' || isWelcome ? 4 * 1024 * 1024 : 2 * 1024 * 1024;
      const folder = kind === 'facility' ? 'tos/facility' : isLogo ? 'tos/logos' : isWelcome ? 'tos/welcome' : 'tos/profiles';
      const ip = clientIp(req);
      if (!(await countRateLimit(`img-${ip.replace(/\W/g, '')}`, 40, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many uploads. Please try again later.' });
      }
      const dataUrl = String(req.body?.data || '');
      if ((isLogo || isWelcome) && req.body?.remove === true) {
        await adminDb.collection('centres').doc(centreId).set(isWelcome ? { welcomeImageUrl: '' } : { logoUrl: '' }, { merge: true });
        readCacheDrop('centre-by-slug:');
        await audit({ actorUid: caller.uid, centreId, action: isWelcome ? 'FACILITY_WELCOME_IMAGE_REMOVED' : 'FACILITY_LOGO_REMOVED', before: null, after: null });
        return res.json({ ok: true, url: '' });
      }
      const m = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!m) return res.status(400).json({ error: 'Upload a PNG, JPG or WebP image.' });
      const bytes = Math.floor((m[2].length * 3) / 4);
      if (bytes > maxBytes) {
        return res.status(413).json({ error: kind === 'facility' ? 'Each facility photo can be up to 4 MB.' : 'The image can be up to 2 MB.' });
      }
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
      if (!cloud || !preset) return res.status(500).json({ error: 'Image hosting is not configured on this deployment.' });
      const form = new FormData();
      form.append('upload_preset', preset);
      form.append('folder', folder);
      form.append('file', dataUrl);
      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
      const data: any = await resp.json().catch(() => null);
      const url = data && typeof data.secure_url === 'string' ? data.secure_url : '';
      if (!resp.ok || !url) return res.status(502).json({ error: 'The image could not be uploaded. Please try again.' });
      if (isLogo || isWelcome) {
        await adminDb.collection('centres').doc(centreId).set(isWelcome ? { welcomeImageUrl: url } : { logoUrl: url }, { merge: true });
        readCacheDrop('centre-by-slug:');
        await audit({ actorUid: caller.uid, centreId, action: isWelcome ? 'FACILITY_WELCOME_IMAGE_UPDATED' : 'FACILITY_LOGO_UPDATED', before: null, after: isWelcome ? { welcomeImageUrl: url } : { logoUrl: url } });
      }
      res.json({ ok: true, url });
    } catch (error: any) {
      console.error('[profile-image] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'The image could not be uploaded.' });
    }
  });

  // ADMIN: the facility's current logo, so the settings page can show what is
  // live before the admin uploads a replacement.
  app.get('/api/centre/branding-logo', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '');
      if (!/^[a-zA-Z0-9_-]{3,160}$/.test(centreId)) return res.status(400).json({ error: 'A valid facility id is required.' });
      await requireMembership(caller, centreId, ['owner']);
      const snap = await adminDb.collection('centres').doc(centreId).get();
      res.json({ ok: true, logoUrl: String((snap.data() as any)?.logoUrl || ''), welcomeImageUrl: String((snap.data() as any)?.welcomeImageUrl || ''), accentColor: String((snap.data() as any)?.accentColor || '') });
    } catch (error: any) {
      console.error('[branding-logo] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the facility logo.' });
    }
  });

  // ==========================================================================
  // AUTHENTICATED: real device session tracking. Every signed-in device
  // registers itself (one doc per user + device), pings its last-active time,
  // and honours the account's own expiry setting (0 = never expires).
  // ==========================================================================
  app.post('/api/centre/session-ping', async (req, res) => {
    try {
      const caller = getCaller(req);
      const key = String(req.body?.deviceKey || '').replace(/[^\w-]/g, '').slice(0, 64);
      if (!key) return res.status(400).json({ error: 'Missing device key.' });
      const ref = adminDb.collection('adminSessions').doc(`${caller.uid}__${key}`);
      const adminSnap = await adminDb.collection('admins').doc(caller.uid).get();
      const admin = (adminSnap.data() || {}) as any;
      const now = Date.now();
      const expiryDays = Number(admin.sessionExpiryDays || 0);
      const snap = await ref.get();
      const existing = (snap.data() || {}) as any;
      if (existing.revoked) return res.json({ revoked: true });
      const freshFlag = req.body?.fresh === true;
      const loginAt = freshFlag ? now : (typeof existing.loginAt === 'number' && existing.loginAt > 0 ? existing.loginAt : now);
      if (expiryDays > 0 && now - loginAt > expiryDays * DAY_MS) {
        await ref.set({ ...existing, uid: caller.uid, loginAt, lastActiveAt: now, revoked: true, revokedAt: now, revokeReason: 'expired' }, { merge: true });
        return res.json({ expired: true });
      }
      await ref.set({
        uid: caller.uid,
        email: caller.email || admin.email || '',
        name: admin.name || '',
        role: admin.role || '',
        centreId: admin.centreId || '',
        deviceKey: key,
        ua: String(req.headers['user-agent'] || '').slice(0, 300),
        ip: clientIp(req),
        loginAt,
        lastActiveAt: now,
        revoked: false,
      }, { merge: true });
      res.json({ ok: true });
    } catch (error: any) {
      console.error('[session-ping] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Session check failed.' });
    }
  });

  app.get('/api/centre/sessions', async (req, res) => {
    try {
      const caller = getCaller(req);
      const current = String(req.query.device || '').replace(/[^\w-]/g, '').slice(0, 64);
      const snap = await adminDb.collection('adminSessions').where('uid', '==', caller.uid).get();
      const sessions = snap.docs
        .map((d) => {
          const v = d.data() as any;
          return {
            id: d.id,
            device: describeDevice(String(v.ua || '')),
            ip: String(v.ip || ''),
            loginAt: Number(v.loginAt || 0),
            lastActiveAt: Number(v.lastActiveAt || 0),
            revoked: !!v.revoked,
            current: current ? d.id.endsWith(`__${current}`) : false,
          };
        })
        .sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0) || b.lastActiveAt - a.lastActiveAt);
      res.json({ ok: true, sessions });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load sessions.' });
    }
  });

  app.post('/api/centre/sessions/revoke', async (req, res) => {
    try {
      const caller = getCaller(req);
      const id = String(req.body?.id || '');
      const ref = adminDb.collection('adminSessions').doc(id);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: 'Session not found.' });
      if (String((snap.data() as any).uid || '') !== caller.uid) return res.status(403).json({ error: 'That session belongs to another account.' });
      await ref.set({ revoked: true, revokedAt: Date.now(), revokeReason: 'user' }, { merge: true });
      res.json({ ok: true });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Could not revoke the session.' });
    }
  });

  // ==========================================================================
  // PLATFORM: the app-only-portals switch. Public read (portals need it
  // before sign-in); writes go through TOS staff only.
  // ==========================================================================
  let platformSettingsCache: { at: number; value: { appOnlyPortals: boolean } } | null = null;
  app.get('/api/public/platform-settings', async (req, res) => {
    try {
      if (platformSettingsCache && Date.now() - platformSettingsCache.at < 15 * 1000) {
        return res.json(platformSettingsCache.value);
      }
      const snap = await adminDb.collection('platformSettings').doc('global').get();
      const value = { appOnlyPortals: !!(snap.data() as any)?.appOnlyPortals };
      platformSettingsCache = { at: Date.now(), value };
      res.set('Cache-Control', 'public, max-age=30');
      res.json(value);
    } catch (error: any) {
      console.error('[platform-settings] failed:', error?.message || error);
      res.json({ appOnlyPortals: false });
    }
  });

  app.post('/api/tos/platform-settings', async (req, res) => {
    try {
      const caller = requireTos(req);
      const enabled = req.body?.appOnlyPortals === true;
      await adminDb.collection('platformSettings').doc('global').set({
        appOnlyPortals: enabled,
        updatedAt: Date.now(),
        updatedBy: caller.uid,
      });
      platformSettingsCache = { at: Date.now(), value: { appOnlyPortals: enabled } };
      await audit({ actorUid: caller.uid, centreId: '', action: 'PLATFORM_SETTING_CHANGED', before: null, after: { appOnlyPortals: enabled } });
      res.json({ ok: true, appOnlyPortals: enabled });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Could not save the setting.' });
    }
  });

  // ==========================================================================
  // PUBLIC: self-serve trial. "Start my free trial" provisions the centre and
  // its owner on the spot and emails the welcome pack (access code, temporary
  // password, the centre's own sign-in link). No email-verification hop: the
  // credentials themselves are the verification, and a mistyped address
  // simply receives nothing. The same one-trial-per-person duplicate check
  // that provisioning applies keeps this endpoint from being farmed.
  // ==========================================================================
  app.post('/api/public/trial', async (req, res) => {
    try {
      const ip = clientIp(req);
      if (!(await countRateLimit(`ip-${ip.replace(/\W/g, '')}`, 20, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      }
      const checked = validateLeadBody(req.body);
      if (typeof checked === 'string') return res.status(400).json({ error: checked });
      if (!(await verifyCaptcha(req.body.captchaToken))) {
        return res.status(400).json({ error: 'Captcha verification failed. Please try again.' });
      }
      if (!(await countRateLimit(`email-${checked.email.replace(/\W/g, '')}`, 5, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests for this email. Please try again later.' });
      }
      const result = await provisionCentre({
        fullName: checked.fullName,
        businessName: checked.businessName,
        email: checked.email,
        phone: checked.phone,
        studentCount: checked.studentCount,
        state: checked.state,
        city: checked.city,
        address: typeof req.body.address === 'string' ? String(req.body.address).trim().slice(0, 200) : '',
        logoUrl: typeof req.body.logoUrl === 'string' && /^https:\/\//.test(String(req.body.logoUrl)) ? String(req.body.logoUrl).trim() : '',
        teacherCount: typeof req.body.teacherCount === 'string' ? String(req.body.teacherCount).trim().slice(0, 20) : '',
        examTypes: Array.isArray(checked.examTypes) ? checked.examTypes.filter(Boolean) : [],
        facilityType: typeof req.body.facilityType === 'string' ? String(req.body.facilityType).trim().slice(0, 60) : '',
        accentColor: checked.accentColor,
        skipTrial: checked.skipTrial === true,
        source: 'lead',
        actorUid: 'public:trial-form',
        appBaseUrl: baseUrl(req),
      });
      await adminDb.collection('leads').add({
        ...checked,
        status: 'trial_started',
        centreId: result.centreId,
        welcomeDelivered: result.welcomeDelivered,
        createdAt: new Date().toISOString(),
      });
      await audit({
        actorUid: 'public:trial-form',
        action: 'TRIAL_STARTED',
        after: {
          centreId: result.centreId,
          email: checked.email,
          businessName: checked.businessName,
          welcomeDelivered: result.welcomeDelivered,
        },
      });
      // Batch 64: exams a facility typed that are not in the registry become
      // pending requests for the TOS admin to review (approve adds them to
      // the library; discard closes them). Never blocks the trial.
      await fileCustomExamRequests({
        exams: Array.isArray(checked.examTypes) ? checked.examTypes.map(String) : [],
        centreId: result.centreId,
        centreName: checked.businessName,
        requestedBy: checked.email,
      });
      res.json({ success: true, emailDelivered: result.welcomeDelivered });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[trial] start failed:', error?.message || error);
      res.status(500).json({ error: 'Could not start your trial. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: email delivery test trigger (user-requested, 2026-11-13). A small
  // self-serve tool on the landing page: sends the ONE registered ZeptoMail
  // template (the welcome/login-details template) to an address the owner
  // types, so delivery can be checked without provisioning another trial
  // account. Guardrails: the endpoint is dead unless ZEPTOMAIL_TEST_TRIGGER
  // is "on" in the environment; per-IP and per-address rate limits; the
  // template key lives in the environment and is never logged; the merge
  // values are fixed sample data, so no real credentials flow through it.
  // Switch the env var off when testing is done.
  // ==========================================================================
  app.post('/api/public/email-test', async (req, res) => {
    if ((process.env.ZEPTOMAIL_TEST_TRIGGER || '').trim().toLowerCase() !== 'on') {
      return res.status(403).json({ error: 'The email test trigger is switched off.' });
    }
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const to = String(body.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 200) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const ip = clientIp(req);
      if (!(await countRateLimit(`emailtest-ip-${ip.replace(/\W/g, '')}`, 10, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      }
      if (!(await countRateLimit(`emailtest-to-${to.replace(/\W/g, '').toLowerCase()}`, 5, 60 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many test emails to this address. Please try again later.' });
      }
      // Fixed sample values so the template renders fully. Never a real
      // credential; login_email is the recipient's own address so the mail
      // reads sensibly when it lands.
      const result = await sendEmail({
        to,
        subject: 'Tutorial OS delivery test (welcome template)',
        html: '<p>Tutorial OS email delivery test: the welcome template. If you can read this, delivery works.</p>',
        text: 'Tutorial OS email delivery test: the welcome template. If you can read this, delivery works.',
        mergeFields: {
          full_name: 'Test Trigger',
          centre_name: 'TOS Test Facility',
          access_code: '123456',
          login_email: to,
          temp_password: 'Test-1234',
          sign_in_url: `${baseUrl(req)}/c/test-trigger`,
          app_url: 'https://tutorialos.com/app',
          whatsapp_url: 'https://chat.whatsapp.com/CfaN0Rt2J9IFZLsBkUUS2N?s=cl&p=a&iam=2',
        },
      });
      console.log(`[email-test] welcome template to ${to}: delivered=${result.delivered}${result.error ? ' error=' + result.error : ''}`);
      res.json({ success: result.delivered, delivered: result.delivered, error: result.error });
    } catch (error: any) {
      console.error('[email-test] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not send the test email. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: centre lookup by access code. The code is a centre selector, not
  // a secret: it reveals only the centre's own name before sign-in, and
  // sign-in plus membership still gate every piece of centre data.
  // ==========================================================================
  app.get('/api/public/centre-by-code', async (req, res) => {
    try {
      const code = String(req.query.code || '').trim();
      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Enter the 6-digit facility code.' });
      }
      const ip = clientIp(req);
      if (!(await countRateLimit(`code-lookup-${ip.replace(/\W/g, '')}`, 60, 15 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many lookups. Please try again shortly.' });
      }
      let centreId: string | null = null;
      const codeDoc = await adminDb.collection('accessCodes').doc(code).get();
      if (codeDoc.exists) centreId = codeDoc.data()?.centreId || null;
      if (!centreId) {
        // Codes set by hand on the centre document (as text or as a number).
        let snap = await adminDb.collection('centres').where('accessCode', '==', code).limit(2).get();
        if (snap.empty) {
          snap = await adminDb.collection('centres').where('accessCode', '==', Number(code)).limit(2).get();
        }
        const matches = snap.docs.filter((d) => String((d.data() as any)?.accessCode) === code);
        if (matches.length === 1) centreId = matches[0].id;
      }
      if (!centreId) {
        return res.status(404).json({ error: 'That code did not match any facility. Check it and try again.' });
      }
      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      if (!cDoc.exists) {
        return res.status(404).json({ error: 'That code did not match any facility. Check it and try again.' });
      }
      const c = cDoc.data() as any;
      res.json({
        centreId,
        centreName: c.name || 'Education facility',
        logoUrl: typeof c.logoUrl === 'string' ? c.logoUrl : '',
        accentColor: typeof c.accentColor === 'string' ? c.accentColor : '',
        suspended: c.status === 'suspended' || c.status === 'closed',
        welcomeImageUrl: typeof c.welcomeImageUrl === 'string' ? c.welcomeImageUrl : '',
      });
    } catch (error: any) {
      console.error('[facility-by-code] lookup failed:', error?.message || error);
      res.status(500).json({ error: 'Could not look up that code. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: centre lookup by facility NAME, for facilities that switched
  // their access code off. Such a facility's staff and students have never
  // held a code, so the access-code gate must not demand one from them:
  // typing the facility's own name identifies it instead. A facility name is
  // public (it is the facility's own page address), so this lookup hands
  // back only the same public identity the access-code lookup returns, and
  // only for a facility whose access code is switched off; a facility that
  // still requires its code answers requiresCode so the gate sends the
  // visitor back to the code box.
  // ==========================================================================
  app.get('/api/public/centre-by-name', async (req, res) => {
    try {
      const raw = String(req.query.name || '').trim().slice(0, 120);
      if (raw.length < 2) {
        return res.status(400).json({ error: "Enter your facility's name." });
      }
      const ip = clientIp(req);
      if (!(await countRateLimit(`code-lookup-${ip.replace(/\W/g, '')}`, 60, 15 * 60 * 1000))) {
        return res.status(429).json({ error: 'Too many lookups. Please try again shortly.' });
      }
      const slug = slugifyName(raw);
      if (!slug) return res.status(400).json({ error: "Enter your facility's name." });
      const snap = await adminDb.collection('centres').limit(200).get();
      const doc = snap.docs.find((d) => slugifyName(String((d.data() as any)?.name || '')) === slug);
      if (!doc) {
        return res.status(404).json({ error: 'No facility found with that name. Check the spelling and try again.' });
      }
      const c = doc.data() as any;
      if (c.accessCodeRequired === true) {
        return res.status(403).json({ requiresCode: true, error: 'This facility uses an access code. Enter the 6-digit code your facility gave you.' });
      }
      res.json({
        centreId: doc.id,
        centreName: c.name || 'Education facility',
        logoUrl: typeof c.logoUrl === 'string' ? c.logoUrl : '',
        accentColor: typeof c.accentColor === 'string' ? c.accentColor : '',
        suspended: c.status === 'suspended' || c.status === 'closed',
        welcomeImageUrl: typeof c.welcomeImageUrl === 'string' ? c.welcomeImageUrl : '',
        accessCodeRequired: false,
      });
    } catch (error: any) {
      console.error('[facility-by-name] lookup failed:', error?.message || error);
      res.status(500).json({ error: 'Could not look up that facility. Please try again.' });
    }
  });

  // ==========================================================================
  // PUBLIC: current published question-bank pointer for the student practice
  // screen. Returns only where the public Cloudinary file lives; the bank
  // file itself is fetched straight from the CDN, so student practice costs
  // zero Firestore reads. The pointer read is cached server-side for the
  // same reason. No centre, student or result data is exposed here.
  // ==========================================================================
  app.get('/api/public/questionbank/current', async (req, res) => {
    // MB1 decision: only the practice bank has a public file. The mock bank
    // publishes nothing public, so no mock pointer is ever served here.
    const kindRaw = String(req.query.kind || 'practice').trim().toLowerCase();
    if (kindRaw !== 'practice') {
      return res.status(400).json({ error: 'Only the practice bank has a public file. Mock papers are private.' });
    }
    const cached = qbPointerCache.get(kindRaw);
    if (cached && Date.now() - cached.at < QB_POINTER_TTL_MS) {
      return res.json(cached.value);
    }
    try {
      const doc = await adminDb.collection('qbMeta').doc(kindRaw).get();
      const d = (doc.data() || {}) as any;
      const value = doc.exists && d.currentFileUrl
        ? {
            version: Number(d.currentVersion) || 0,
            fileUrl: String(d.currentFileUrl),
            files: d.currentFiles && typeof d.currentFiles === 'object' ? d.currentFiles : null,
            publishedAt: String(d.currentPublishedAt || ''),
            liveCount: Number(d.liveCount) || 0,
            subjects: d.bySubject && typeof d.bySubject === 'object' ? d.bySubject : {},
          }
        : { version: 0 };
      qbPointerCache.set(kindRaw, { at: Date.now(), value });
      res.json(value);
    } catch (error: any) {
      console.error('[public/questionbank/current] failed:', error?.message || error);
      if (cached) return res.json(cached.value);
      res.status(500).json({ error: 'Could not load the question bank pointer. Please try again.' });
    }
  });

  app.get('/api/public/leads/verify', async (req, res) => {
    const token = String(req.query.token || '');
    const fail = (hash: string) => res.redirect(302, `${baseUrl(req)}/#${hash}`);
    if (!token) return fail('lead-invalid');
    try {
      const snap = await adminDb.collection('leads').where('verifyToken', '==', token).limit(1).get();
      if (snap.empty) return fail('lead-invalid');
      const leadDoc = snap.docs[0];
      const lead = leadDoc.data() as any;
      if (lead.status !== 'unverified') return fail('lead-welcome');
      if (lead.verifyExpiresAt && new Date(lead.verifyExpiresAt).getTime() < Date.now()) {
        await leadDoc.ref.update({ status: 'expired' });
        await audit({ actorUid: 'public:lead-verify', action: 'LEAD_EXPIRED', after: { leadId: leadDoc.id } });
        return fail('lead-expired');
      }
      if (!emailProviderConfigured()) {
        // No email provider: do not provision unattended (the temporary
        // password could not be delivered). TOS provisions from the portal
        // and shows the login details once.
        await leadDoc.ref.update({ status: 'verified', verifiedAt: new Date().toISOString() });
        return fail('lead-pending');
      }
      try {
        const result = await provisionCentre({
          fullName: lead.fullName,
          businessName: lead.businessName,
          email: lead.email,
          phone: lead.phone,
          studentCount: lead.studentCount,
          state: lead.state,
          city: lead.city,
          examTypes: lead.examTypes || [],
          skipTrial: lead.skipTrial === true,
          source: 'lead',
          actorUid: 'system:lead-verify',
        });
        await leadDoc.ref.update({
          status: 'provisioned',
          provisionedAt: new Date().toISOString(),
          centreId: result.centreId,
          credentialsNotDelivered: result.credentialsNotDelivered,
        });
        return fail('lead-welcome');
      } catch (err: any) {
        if (err?.status === 409) {
          await leadDoc.ref.update({ status: 'duplicate', notedAt: new Date().toISOString() });
          await audit({ actorUid: 'public:lead-verify', action: 'LEAD_DUPLICATE', after: { leadId: leadDoc.id, email: lead.email } });
          return fail('lead-duplicate');
        }
        throw err;
      }
    } catch (error: any) {
      console.error('[leads] verify failed:', error?.message || error);
      return fail('lead-invalid');
    }
  });

  // ==========================================================================
  // AUTH: first-login completion (Prompt C Part C)
  // ==========================================================================
  // ---- Student email OTP (registration confirmation) ----
  // Public prefix: these run before any sign-in exists.
  // Codes live server-side only; clients never read the collection. Six
  // digits, ten minutes, five wrong attempts burn the code.
  // The facility's registered programmes, for the student signup step pages:
  // exam options come from what the facility actually offers, and so do the
  // subject lists per exam. Only Active programmes are returned.
  app.get('/api/public/programmes', async (req, res) => {
    const centreId = String(req.query.centreId || '').trim();
    if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
    try {
      // The installed app and the signup flow carry the facility's name slug
      // (?centre=godzilla) while programme records are keyed to the centre's
      // document id. Resolve the slug to the document id when the value is not
      // already one, so the facility's own programmes load either way.
      let resolvedCentreId = centreId;
      const centreDoc = await adminDb.collection('centres').doc(centreId).get().catch(() => null);
      if (!centreDoc || !centreDoc.exists) {
        const centresSnap = await adminDb.collection('centres').limit(200).get();
        const doc = centresSnap.docs.find(
          (d) => slugifyName(String((d.data() as any)?.name || '')) === slugifyName(centreId)
        );
        if (doc) resolvedCentreId = doc.id;
      }
      const snap = await adminDb.collection('programmes').where('centreId', '==', resolvedCentreId).get();
      const programmes = snap.docs
        .map((d) => d.data() as any)
        .filter((p) => p.status === 'Active')
        .map((p) => ({
          name: String(p.name || ''),
          category: String(p.category || ''),
          subjects: Array.isArray(p.subjects) ? p.subjects.map((s: any) => String(s)) : [],
        }));
      res.json({ programmes });
    } catch {
      res.status(500).json({ error: 'Could not load the facility programmes.' });
    }
  });

  // Fee packages (batch 116), read by every portal that shows a student's
  // fee: the student dashboards, the payment views and the admin lists all
  // price a multi-programme student from this list. Package prices are what
  // the student already sees on their own dashboard, so the read stays
  // centre-scoped and public like the programme list above.
  app.get('/api/public/programme-packages', async (req, res) => {
    const centreId = String(req.query.centreId || '').trim();
    if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
    try {
      let resolvedCentreId = centreId;
      const centreDoc = await adminDb.collection('centres').doc(centreId).get().catch(() => null);
      if (!centreDoc || !centreDoc.exists) {
        const centresSnap = await adminDb.collection('centres').limit(200).get();
        const doc = centresSnap.docs.find(
          (d) => slugifyName(String((d.data() as any)?.name || '')) === slugifyName(centreId)
        );
        if (doc) resolvedCentreId = doc.id;
      }
      const snap = await adminDb.collection('programmePackages').where('centreId', '==', resolvedCentreId).get();
      const packages = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>));
      res.json({ ok: true, packages });
    } catch {
      res.status(500).json({ error: 'Could not load the fee packages.' });
    }
  });

  // The facility's registered subjects, for the student signup step pages:
  // the subject picker lists only what the facility itself registered in the
  // Subjects Manager, each tagged with the department it belongs to.
  app.get('/api/public/subjects', async (req, res) => {
    const centreId = String(req.query.centreId || '').trim();
    if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
    try {
      const snap = await adminDb.collection('subjects').where('centreId', '==', centreId).get();
      const subjects = snap.docs
        .map((d) => d.data() as any)
        .map((s) => ({ name: String(s.name || ''), department: String(s.department || 'General') }))
        .filter((s) => s.name);
      res.json({ subjects });
    } catch {
      res.status(500).json({ error: 'Could not load the facility subjects.' });
    }
  });

  // Server-side username availability for the student signup form.
  app.get('/api/public/username-check', async (req, res) => {
    const u = String(req.query.u || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{2,19}$/.test(u)) return res.json({ available: false, invalid: true });
    const snap = await adminDb.collection('usernames').doc(u).get().catch(() => null);
    res.json({ available: !snap || !snap.exists });
  });

  // Batch 906: does this email already hold an account? The student signup
  // asks before it ever tries to create a second one, so an existing student
  // lands on a sign-in page instead of an error wall.
  app.get('/api/public/email-registered', async (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.json({ registered: false, invalid: true });
    try {
      await adminAuth.getUserByEmail(email);
      res.json({ registered: true });
    } catch (e: any) {
      if (String(e?.code || e?.errorInfo?.code || '').includes('user-not-found')) return res.json({ registered: false });
      res.json({ registered: false, error: 'check-failed' });
    }
  });

  // Reserve a username once the account exists: first writer wins.
  app.post('/api/public/reserve-username', async (req, res) => {
    const u = String(req.body?.username || '').trim().toLowerCase();
    const uid = String(req.body?.uid || '').trim();
    const centreId = String(req.body?.centreId || '').trim();
    if (!/^[a-z][a-z0-9_]{2,19}$/.test(u) || !uid) {
      return res.status(400).json({ error: 'A valid username and account are required.' });
    }
    const ref = adminDb.collection('usernames').doc(u);
    try {
      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) throw new Error('taken');
        tx.set(ref, { username: u, uid, centreId, createdAt: new Date().toISOString() });
      });
      res.json({ success: true });
    } catch {
      res.status(409).json({ error: 'That username has just been taken. Choose another one.' });
    }
  });

  app.post('/api/public/send-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const centreName = String(req.body?.centreName || 'your centre').trim().slice(0, 80) || 'your centre';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    const ref = adminDb.collection('otpCodes').doc(email);
    const existing = await ref.get().catch(() => null);
    const prev: any = existing && existing.exists ? existing.data() : null;
    // A light resend brake: no more than one send every 45 seconds.
    if (prev?.lastSentAt && Date.now() - new Date(prev.lastSentAt).getTime() < 45000) {
      return res.status(429).json({ error: 'A code was just sent. Wait a moment and try again.' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const now = new Date();
    await ref.set({
      email,
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      createdAt: prev?.createdAt || now.toISOString(),
      lastSentAt: now.toISOString(),
    });
    const mail = await sendOtpEmail({ to: email, code, centreName, expiryMinutes: 10 });
    res.json({ success: true, delivered: mail.delivered });
  });

  app.post('/api/public/verify-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!email || !code) return res.status(400).json({ error: 'Email and code are required.' });
    const ref = adminDb.collection('otpCodes').doc(email);
    const snap = await ref.get().catch(() => null);
    if (!snap || !snap.exists) {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    const data: any = snap.data();
    if ((data.expiresAt || 0) < Date.now()) {
      await ref.delete().catch(() => {});
      return res.status(400).json({ error: 'That code has expired. Request a new one.' });
    }
    if ((data.attempts || 0) >= 5) {
      await ref.delete().catch(() => {});
      return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
    }
    if (String(data.code) !== code) {
      await ref.set({ attempts: (data.attempts || 0) + 1 }, { merge: true });
      return res.status(400).json({ error: 'That code is not correct. Check the email and try again.' });
    }
    await ref.delete().catch(() => {});
    // The code was correct: record it on the student record, so the app can
    // refuse any portal session for an account that never confirmed its
    // email. The uid must name a student whose email is the verified one, so
    // a guessed uid cannot mark someone else's account.
    const verifiedUid = String(req.body?.uid || '').trim();
    if (verifiedUid && /^[A-Za-z0-9_-]{20,}$/.test(verifiedUid)) {
      try {
        const sdoc = await adminDb.collection('students').doc(verifiedUid).get();
        if (sdoc.exists && String(sdoc.data()?.email || '').trim().toLowerCase() === email) {
          await adminDb.collection('students').doc(verifiedUid).set({ emailVerified: true }, { merge: true });
        }
      } catch (stampError: any) {
        console.error('[verify-otp] stamp failed:', stampError?.message || stampError);
      }
    }
    res.json({ success: true });
  });

  // Batch 302: the platform admin forgot-password flow. The same OTP plumbing
  // the facility email confirmation uses (one six-digit code, ten minutes,
  // five attempts, one send every 45 seconds), but the account must carry the
  // `tos` custom claim, so the flow can never reach a facility or student
  // account. The code lives in its own doc slot so it never collides with a
  // pending registration code for the same address.
  app.post('/api/public/tos-forgot-password/send-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      // Batch 312: an unknown email answers the same success shape with no
      // code written and nothing mailed, so this endpoint never reveals
      // whether an account exists. Only a malformed email is refused.
      return res.json({ success: true, delivered: false });
    }
    const claims = (user.customClaims || {}) as Record<string, any>;
    if (claims.tos !== true) {
      // Batch 312: same uniform answer for a non-admin account.
      return res.json({ success: true, delivered: false });
    }
    const ref = adminDb.collection('otpCodes').doc(`tosreset-${email}`);
    const existing = await ref.get().catch(() => null);
    const prev: any = existing && existing.exists ? existing.data() : null;
    // The same light resend brake: no more than one send every 45 seconds.
    if (prev?.lastSentAt && Date.now() - new Date(prev.lastSentAt).getTime() < 45000) {
      return res.status(429).json({ error: 'A code was just sent. Wait a moment and try again.' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const now = new Date();
    await ref.set({
      email,
      code,
      kind: 'tos-password-reset',
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      createdAt: prev?.createdAt || now.toISOString(),
      lastSentAt: now.toISOString(),
    });
    const mail = await sendPasswordResetOtpEmail({ to: email, code, expiryMinutes: 10 });
    res.json({ success: true, delivered: mail.delivered });
  });

  app.post('/api/public/tos-forgot-password/verify', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!email || !code) return res.status(400).json({ error: 'Email and code are required.' });
    const strong = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\d/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);
    if (!strong) {
      return res.status(400).json({ error: 'That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.' });
    }
    const ref = adminDb.collection('otpCodes').doc(`tosreset-${email}`);
    const snap = await ref.get().catch(() => null);
    if (!snap || !snap.exists) {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    const data: any = snap.data();
    if (data.kind !== 'tos-password-reset') {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    if ((data.expiresAt || 0) < Date.now()) {
      await ref.delete().catch(() => {});
      return res.status(400).json({ error: 'That code has expired. Request a new one.' });
    }
    if ((data.attempts || 0) >= 5) {
      await ref.delete().catch(() => {});
      return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
    }
    if (String(data.code) !== code) {
      await ref.set({ attempts: (data.attempts || 0) + 1 }, { merge: true });
      return res.status(400).json({ error: 'That code is not correct. Check the email and try again.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      return res.status(404).json({ error: 'No platform admin account uses that email.' });
    }
    try {
      await adminAuth.updateUser(user.uid, { password: newPassword });
    } catch (resetError: any) {
      console.error('[tos-forgot-password] reset failed:', resetError?.message || resetError);
      return res.status(500).json({ error: 'Could not set the new password. Try again in a moment.' });
    }
    // The first-login claims stop mattering once the owner sets a real
    // password themselves; clear them so the next sign-in lands on the
    // dashboard instead of the first-password screen.
    const claims = { ...((user.customClaims || {}) as Record<string, any>) };
    delete claims.mustChangePassword;
    delete claims.tempPasswordExpiresAt;
    try {
      await adminAuth.setCustomUserClaims(user.uid, claims);
    } catch (claimError: any) {
      console.error('[tos-forgot-password] claim clear failed:', claimError?.message || claimError);
    }
    await ref.delete().catch(() => {});
    await adminDb.collection('auditLogs').add({
      actorUid: user.uid,
      action: 'TOS_PASSWORD_RESET',
      at: new Date().toISOString(),
      after: { email },
    });
    res.json({ success: true });
  });


  // Batch 310: the student portal's forgot-password flow runs the same OTP
  // path the platform-admin card has run since batch 302. The email must
  // belong to a student account (a students doc carries the auth uid), and
  // the mail speaks in the facility's name: the student's centre leads the
  // header, the body and the From display name.
  app.post('/api/public/student-forgot-password/send-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      // Batch 312: an unknown email answers the same success shape with no
      // code written and nothing mailed, so this endpoint never reveals
      // whether an account exists. Only a malformed email is refused.
      return res.json({ success: true, delivered: false });
    }
    const claims = (user.customClaims || {}) as Record<string, any>;
    if (claims.tos === true) {
      // Batch 312: same uniform answer for a platform-admin email.
      return res.json({ success: true, delivered: false });
    }
    // Batch 311: students docs are keyed by uid, so try the direct read
    // first and fall back to the uid-field query.
    const stuDirect = await adminDb.collection('students').doc(user.uid).get().catch(() => null);
    const stuSnap = stuDirect && stuDirect.exists ? stuDirect : await adminDb.collection('students').where('uid', '==', user.uid).limit(1).get().catch(() => null);
    if (!stuSnap || stuSnap.empty) {
      // Batch 312: same uniform answer for an email with no student doc.
      return res.json({ success: true, delivered: false });
    }
    const stu = stuSnap.docs[0].data() as any;
    let centreName = 'Tutorial OS';
    const centreId = String(stu.centreId || '');
    if (centreId) {
      const centreDoc = await adminDb.collection('centres').doc(centreId).get().catch(() => null);
      if (centreDoc && centreDoc.exists) {
        centreName = String((centreDoc.data() as any)?.name || '') || centreName;
      }
    }
    const ref = adminDb.collection('otpCodes').doc(`studentreset-${email}`);
    const existing = await ref.get().catch(() => null);
    const prev: any = existing && existing.exists ? existing.data() : null;
    // The same light resend brake: no more than one send every 45 seconds.
    if (prev?.lastSentAt && Date.now() - new Date(prev.lastSentAt).getTime() < 45000) {
      return res.status(429).json({ error: 'A code was just sent. Wait a moment and try again.' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const now = new Date();
    await ref.set({
      email,
      code,
      kind: 'student-password-reset',
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      createdAt: prev?.createdAt || now.toISOString(),
      lastSentAt: now.toISOString(),
    });
    const mail = await sendStudentPasswordResetOtpEmail({ to: email, code, centreName, expiryMinutes: 10 });
    res.json({ success: true, delivered: mail.delivered });
  });

  app.post('/api/public/student-forgot-password/verify', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!email || !code) return res.status(400).json({ error: 'Email and code are required.' });
    const strong = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\d/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);
    if (!strong) {
      return res.status(400).json({ error: 'That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.' });
    }
    const ref = adminDb.collection('otpCodes').doc(`studentreset-${email}`);
    const snap = await ref.get().catch(() => null);
    if (!snap || !snap.exists) {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    const data: any = snap.data();
    if (data.kind !== 'student-password-reset') {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    if ((data.expiresAt || 0) < Date.now()) {
      await ref.delete().catch(() => {});
      return res.status(400).json({ error: 'That code has expired. Request a new one.' });
    }
    if ((data.attempts || 0) >= 5) {
      await ref.delete().catch(() => {});
      return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
    }
    if (String(data.code) !== code) {
      await ref.set({ attempts: (data.attempts || 0) + 1 }, { merge: true });
      return res.status(400).json({ error: 'That code is not correct. Check the email and try again.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      return res.status(404).json({ error: 'No student account uses that email.' });
    }
    // Batch 311: students docs are keyed by uid, so try the direct read
    // first and fall back to the uid-field query.
    const stuDirect = await adminDb.collection('students').doc(user.uid).get().catch(() => null);
    const stuSnap = stuDirect && stuDirect.exists ? stuDirect : await adminDb.collection('students').where('uid', '==', user.uid).limit(1).get().catch(() => null);
    if (!stuSnap || stuSnap.empty) {
      return res.status(404).json({ error: 'No student account uses that email.' });
    }
    try {
      await adminAuth.updateUser(user.uid, { password: newPassword });
    } catch (resetError: any) {
      console.error('[student-forgot-password] reset failed:', resetError?.message || resetError);
      return res.status(500).json({ error: 'Could not set the new password. Try again in a moment.' });
    }
    // The first-login claims stop mattering once the student sets a real
    // password themselves; clear them so the next sign-in goes straight to
    // the portal instead of the first-password screen.
    const claims = { ...((user.customClaims || {}) as Record<string, any>) };
    delete claims.mustChangePassword;
    delete claims.tempPasswordExpiresAt;
    try {
      await adminAuth.setCustomUserClaims(user.uid, claims);
    } catch (claimError: any) {
      console.error('[student-forgot-password] claim clear failed:', claimError?.message || claimError);
    }
    await ref.delete().catch(() => {});
    await adminDb.collection('auditLogs').add({
      actorUid: user.uid,
      action: 'STUDENT_PASSWORD_RESET',
      at: new Date().toISOString(),
      after: { email },
    });
    res.json({ success: true });
  });


  // Batch 311: the portal card's forgot-password flow runs the same OTP
  // path the platform-admin card has run since batch 302 and the student
  // card since batch 310. One portal card serves students, tutors and
  // facility admins, so the email may belong to any of the three; platform
  // admins are refused here because their own card already has this flow.
  // Students and staff docs are keyed by uid, so the lookup tries the
  // direct read first and falls back to the uid-field query.
  const resolvePortalAccount = async (uid: string) => {
    for (const coll of ['students', 'tutors', 'admins']) {
      const direct = await adminDb.collection(coll).doc(uid).get().catch(() => null);
      if (direct && direct.exists) return { coll, data: direct.data() as any };
      const snap = await adminDb.collection(coll).where('uid', '==', uid).limit(1).get().catch(() => null);
      if (snap && !snap.empty) return { coll, data: snap.docs[0].data() as any };
    }
    return null;
  };

  app.post('/api/public/portal-forgot-password/send-otp', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      // Batch 312: an unknown email answers the same success shape with no
      // code written and nothing mailed, so this endpoint never reveals
      // whether an account exists. Only a malformed email is refused.
      return res.json({ success: true, delivered: false });
    }
    const claims = (user.customClaims || {}) as Record<string, any>;
    if (claims.tos === true) {
      // Batch 312: same uniform answer for a platform-admin email.
      return res.json({ success: true, delivered: false });
    }
    const holder = await resolvePortalAccount(user.uid);
    if (!holder) {
      // Batch 312: same uniform answer for an email with no portal doc.
      return res.json({ success: true, delivered: false });
    }
    let centreName = 'Tutorial OS';
    const centreId = String(holder.data?.centreId || '');
    if (centreId) {
      const centreDoc = await adminDb.collection('centres').doc(centreId).get().catch(() => null);
      if (centreDoc && centreDoc.exists) {
        centreName = String((centreDoc.data() as any)?.name || '') || centreName;
      }
    }
    const ref = adminDb.collection('otpCodes').doc(`portalreset-${email}`);
    const existing = await ref.get().catch(() => null);
    const prev: any = existing && existing.exists ? existing.data() : null;
    // The same light resend brake: no more than one send every 45 seconds.
    if (prev?.lastSentAt && Date.now() - new Date(prev.lastSentAt).getTime() < 45000) {
      return res.status(429).json({ error: 'A code was just sent. Wait a moment and try again.' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const now = new Date();
    await ref.set({
      email,
      code,
      kind: 'portal-password-reset',
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      createdAt: prev?.createdAt || now.toISOString(),
      lastSentAt: now.toISOString(),
    });
    const mail = await sendAccountPasswordResetOtpEmail({ to: email, code, centreName, expiryMinutes: 10 });
    res.json({ success: true, delivered: mail.delivered });
  });

  app.post('/api/public/portal-forgot-password/verify', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!email || !code) return res.status(400).json({ error: 'Email and code are required.' });
    const strong = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\d/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);
    if (!strong) {
      return res.status(400).json({ error: 'That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.' });
    }
    const ref = adminDb.collection('otpCodes').doc(`portalreset-${email}`);
    const snap = await ref.get().catch(() => null);
    if (!snap || !snap.exists) {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    const data: any = snap.data();
    if (data.kind !== 'portal-password-reset') {
      return res.status(400).json({ error: 'No code was sent to this email. Request a new one.' });
    }
    if ((data.expiresAt || 0) < Date.now()) {
      await ref.delete().catch(() => {});
      return res.status(400).json({ error: 'That code has expired. Request a new one.' });
    }
    if ((data.attempts || 0) >= 5) {
      await ref.delete().catch(() => {});
      return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
    }
    if (String(data.code) !== code) {
      await ref.set({ attempts: (data.attempts || 0) + 1 }, { merge: true });
      return res.status(400).json({ error: 'That code is not correct. Check the email and try again.' });
    }
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      return res.status(404).json({ error: 'No account uses that email.' });
    }
    const holder = await resolvePortalAccount(user.uid);
    if (!holder) {
      return res.status(404).json({ error: 'No account uses that email.' });
    }
    try {
      await adminAuth.updateUser(user.uid, { password: newPassword });
    } catch (resetError: any) {
      console.error('[portal-forgot-password] reset failed:', resetError?.message || resetError);
      return res.status(500).json({ error: 'Could not set the new password. Try again in a moment.' });
    }
    // The first-login claims stop mattering once the account holder sets a
    // real password themselves; clear them so the next sign-in goes
    // straight to the portal instead of the first-password screen.
    const claims = { ...((user.customClaims || {}) as Record<string, any>) };
    delete claims.mustChangePassword;
    delete claims.tempPasswordExpiresAt;
    try {
      await adminAuth.setCustomUserClaims(user.uid, claims);
    } catch (claimError: any) {
      console.error('[portal-forgot-password] claim clear failed:', claimError?.message || claimError);
    }
    await ref.delete().catch(() => {});
    await adminDb.collection('auditLogs').add({
      actorUid: user.uid,
      action: 'PORTAL_PASSWORD_RESET',
      at: new Date().toISOString(),
      after: { email, accountKind: holder.coll },
    });
    res.json({ success: true });
  });

  // Batch 81: one first-login path for everybody. A tutor or centre admin
  // who has just signed in with their temporary password stamps their OWN
  // account with the same first-login claim the owner's account carries, so
  // the app shows them the owner's permanent-password screen. The server
  // decides: only the caller's own account, and only when their staff record
  // still shows an unchanged password (see beginStaffFirstLogin).
  app.post('/api/auth/begin-staff-first-login', async (req, res) => {
    try {
      const caller = getCaller(req);
      const result = await beginStaffFirstLogin(caller.uid);
      res.json(result);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[first-login] begin-staff failed:', error?.message || error);
      res.status(500).json({ error: 'Could not start the first-login step. Please try again.' });
    }
  });

  app.post('/api/auth/complete-first-login', async (req, res) => {
    try {
      const caller = getCaller(req);
      const result = await completeFirstLogin(caller.uid);
      res.json(result);
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[first-login] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not finish first login. Please try again.' });
    }
  });

  // ==========================================================================
  // CENTRE: owner access-code management (Prompt C Part C)
  // ==========================================================================
  app.get('/api/centre/access-code', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner']);
      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      if (!cDoc.exists) return res.status(404).json({ error: 'Facility not found.' });
      let accessCode = (cDoc.data() as any)?.accessCode;
      if (!accessCode) {
        const regenerated = await regenerateAccessCode(centreId, caller.uid, 'owner');
        accessCode = regenerated.accessCode;
      }
      res.json({ success: true, accessCode, accessCodeRequired: (cDoc.data() as any)?.accessCodeRequired === true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[access-code] read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the access code.' });
    }
  });

  app.post('/api/centre/access-code/regenerate', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner']);
      const result = await regenerateAccessCode(centreId, caller.uid, 'owner');
      res.json({ success: true, accessCode: result.accessCode });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[access-code] regenerate failed:', error?.message || error);
      res.status(500).json({ error: 'Could not regenerate the access code.' });
    }
  });

  // CENTRE (batch 44): the facility decides whether anyone is asked for the
  // access code at all. It is ON by default; a facility that switches it off
  // lets its students and staff go straight from the splash screen to
  // signing in. The code itself stays valid for anyone who still has it.
  app.post('/api/centre/access-code/require', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const required = req.body?.required !== false;
      await adminDb.collection('centres').doc(centreId).set(
        { accessCodeRequired: required, accessCodeRequiredUpdatedAt: new Date().toISOString() },
        { merge: true },
      );
      res.json({ success: true, accessCodeRequired: required });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[access-code] require toggle failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save the access-code setting.' });
    }
  });

  // CENTRE (batch 44): whether the facility's students see the Tutorial OS
  // video class library at all. The flag lives on the centre's document and
  // is read on every student video fetch, so the switch lands instantly.
  app.get('/api/centre/video-classes', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      res.json({ success: true, enabled: cDoc.exists ? (cDoc.data() as any)?.videoClassesEnabled !== false : true });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[video-classes] read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the video-classes setting.' });
    }
  });

  // Batch 183: students read the same switch the facility admin sets.
  // Batch 1003: the answer now means "video lessons allowed"; the shorts
  // feed never depends on it. Read-only; no writes, no rules changes.
  app.get('/api/student/video-classes-status', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stu = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
      let centreId = '';
      stu.forEach((d) => {
        const row = d.data() as Record<string, any>;
        if (!centreId && row.centreId) centreId = String(row.centreId);
      });
      if (!centreId) return res.json({ success: true, enabled: true });
      const cs = await adminDb.collection('centres').doc(centreId).get();
      return res.json({ success: true, enabled: !cs.exists || (cs.data() as any)?.videoClassesEnabled !== false });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[video-classes-status] read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not read the video-classes setting.' });
    }
  });

  app.post('/api/centre/video-classes', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const enabled = req.body?.enabled !== false;
      await adminDb.collection('centres').doc(centreId).set(
        { videoClassesEnabled: enabled, videoClassesUpdatedAt: new Date().toISOString() },
        { merge: true },
      );
      res.json({ success: true, enabled });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[video-classes] toggle failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save the video-classes setting.' });
    }
  });

  // ==========================================================================
  // CENTRE: staff invitations. The temporary password is generated on the
  // server and only ever emailed to the invitee; the admin who invites never
  // sees it, and it is never stored anywhere.
  // ==========================================================================
  // CENTRE: staff pay records. Owners and admins record what was actually
  // paid, with optional screenshot evidence; staff read only their own
  // records. Amounts are whatever the owner paid, never auto-computed.
  // CENTRE: run the automatic staff pay reminder sweep for this facility now.
  // The Netlify scheduled function (staff-pay-reminders.mts) does the same
  // sweep every morning in production; this route lets an owner test or run
  // it on demand. Sends are deduplicated per staff member, day and channel.
  app.post('/api/centre/staff-pay-reminders/run', requireAdminRole(['Super Admin', 'Finance Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const result = await runStaffPayReminderSweep({ centreId });
      res.json({ ok: true, ...result });
    } catch (error: any) {
      console.error('[staff pay reminders] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not run the reminders.' });
    }
  });

  // Plan capabilities for the active facility: which notification channels the
  // facility's plan allows. WhatsApp is a Facility Plus (centre_plus) feature;
  // Facility Standard facilities never see WhatsApp as a notification method.
  app.get('/api/centre/plan', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const bDoc = await adminDb.collection('centreBilling').doc(centreId).get();
      const billing = (bDoc.exists ? bDoc.data() : null) as any;
      const planId = String(billing?.planId || '') || 'centre_free';
      let planName = '';
      let whatsappNotifications = false;
      try {
        const plan = await getPlatformPlan(planId);
        planName = String(plan?.name || '');
        whatsappNotifications = plan?.whatsappNotifications === true;
      } catch { /* unknown plan: fail closed, WhatsApp stays hidden */ }
      res.json({ ok: true, planId, planName, whatsappNotifications });
    } catch (error: any) {
      console.error('[centre plan] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the plan.' });
    }
  });

  app.post('/api/centre/staff-payments', requireAdminRole(['Super Admin', 'Finance Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const staffId = String(req.body?.staffId || '').trim();
      if (!staffId) return res.status(400).json({ error: 'staffId is required.' });
      const collection = req.body?.collection === 'admins' ? 'admins' : 'tutors';

      const staffRef = adminDb.collection(collection).doc(staffId);
      const staffSnap = await staffRef.get();
      if (!staffSnap.exists) return res.status(404).json({ error: 'Staff member not found.' });
      const staff = staffSnap.data() as any;
      if (String(staff?.centreId || '') !== centreId) {
        return res.status(403).json({ error: 'This staff member does not belong to your facility.' });
      }

      const amount = Number(req.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ error: 'Enter the amount that was paid.' });
      }
      const modeRaw = String(req.body?.mode || '').trim();
      const mode = modeRaw === 'Cash' ? 'Cash' : 'Bank Transfer';
      const datePaid = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.datePaid || ''))
        ? String(req.body.datePaid)
        : new Date().toISOString().slice(0, 10);
      const periodsRaw = Number(req.body?.periodsCovered);
      const periodsCovered =
        collection === 'tutors' && Number.isFinite(periodsRaw) && periodsRaw > 0 ? Math.floor(periodsRaw) : null;
      const note = String(req.body?.note || '').slice(0, 400);
      const evidenceUrl = /^https:\/\//.test(String(req.body?.evidenceUrl || '')) ? String(req.body.evidenceUrl) : null;

      const doc: Record<string, any> = {
        centreId,
        staffId,
        collection,
        staffName: String(staff.name || ''),
        staffRole: String(staff.role || ''),
        amount: Math.round(amount),
        mode,
        datePaid,
        periodsCovered,
        note,
        evidenceUrl,
        recordedBy: caller.uid,
        createdAt: new Date().toISOString(),
      };
      const added = await adminDb.collection('staffPayments').add(doc);
      await staffRef.set({ lastPaidAt: datePaid, lastPaidAmount: Math.round(amount) }, { merge: true });

      // Batch 209: the person who was paid hears about it on every channel
      // the platform has: an in-app notification addressed to them alone, a
      // device push, an email when a mail provider is connected, and an
      // automated personal-chat message from the recording admin. Each step
      // catches its own failure so a notification problem can never fail a
      // payment that was already recorded.
      const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const paidParts = String(datePaid).split('-');
      const dateLabel = paidParts.length === 3
        ? `${Number(paidParts[2])} ${MONTHS_SHORT[Number(paidParts[1]) - 1] || ''} ${paidParts[0]}`
        : String(datePaid);
      const paidAmount = `\u20A6${Math.round(amount).toLocaleString('en-NG')}`;
      const paidDetail = `${paidAmount} recorded for ${dateLabel} via ${mode}${periodsCovered ? ` · covers ${periodsCovered} class${periodsCovered > 1 ? 'es' : ''}` : ''}${note ? ` · ${note}` : ''}`;
      const periodsWords = periodsCovered ? `, covering ${periodsCovered} class${periodsCovered > 1 ? 'es' : ''}` : '';
      const fanout: Record<string, unknown> = {};
      try {
        await pushNotification({
          centreId,
          type: 'payment',
          title: 'Salary payment recorded',
          body: paidDetail.slice(0, 400),
          audienceUid: staffId,
        });
        fanout.inApp = true;
      } catch (e: any) { fanout.inApp = e?.message || 'failed'; }
      try {
        const r = await sendPushNow({ centreId, uids: [staffId], title: 'Salary payment recorded', body: paidDetail.slice(0, 200), tag: `staffpay-${added.id}` });
        fanout.push = r.sent;
      } catch (e: any) { fanout.push = e?.message || 'failed'; }
      try {
        const staffEmail = String(staff?.email || '').trim().toLowerCase();
        if (!emailProviderConfigured()) fanout.email = 'no mail provider connected';
        else if (!staffEmail) fanout.email = 'no email on the staff record';
        else {
          let centreName = 'your facility';
          try {
            const cs = await adminDb.collection('centres').doc(centreId).get();
            centreName = String(cs.data()?.name || centreName).slice(0, 120) || centreName;
          } catch { /* the mail still goes out under the fallback name */ }
          const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const subject = `${centreName}: Salary payment recorded`;
          const text = `Hello ${String(staff?.name || 'there')},\n\nA salary payment of ${paidAmount} was recorded for you on ${dateLabel} via ${mode}${periodsWords}.${note ? `\n\nNote: ${note}` : ''}\n\n\u2014 ${centreName}`;
          const html = `<p>Hello ${esc(String(staff?.name || 'there'))},</p><p>A salary payment of <strong>${paidAmount}</strong> was recorded for you on ${esc(dateLabel)} via ${esc(mode)}${periodsWords}.</p>${note ? `<p>Note: ${esc(note)}</p>` : ''}<p>\u2014 ${esc(centreName)}</p>`;
          const r = await sendEmail({ to: staffEmail, subject, text, html, fromName: centreName });
          fanout.email = r.delivered ? 'sent' : (r.error || 'provider refused');
        }
      } catch (e: any) { fanout.email = e?.message || 'failed'; }
      try {
        const dm = await postStaffPaymentDM({
          centreId,
          fromUid: caller.uid,
          toUid: staffId,
          text: `Your salary payment of ${paidAmount} has been recorded for ${dateLabel} via ${mode}${periodsWords}.${note ? ` Note: ${note}` : ''}`,
        });
        fanout.chat = dm.ok ? 'sent' : (dm.skipped || 'skipped');
      } catch (e: any) { fanout.chat = e?.message || 'failed'; }
      console.log('[staff payment fanout]', added.id, JSON.stringify(fanout));

      res.json({ ok: true, id: added.id });
    } catch (error: any) {
      console.error('[staff payments record] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not record the payment.' });
    }
  });

  app.get('/api/centre/staff-payments', requireAdminRole(['Super Admin', 'Finance Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);
      const snap = await adminDb
        .collection('staffPayments')
        .where('centreId', '==', centreId)
        .orderBy('createdAt', 'desc')
        .limit(300)
        .get();
      res.json({ ok: true, payments: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    } catch (error: any) {
      console.error('[staff payments list] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load the pay records.' });
    }
  });

  app.get('/api/centre/staff-payments/mine', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.query?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId);
      const snap = await adminDb
        .collection('staffPayments')
        .where('centreId', '==', centreId)
        .where('staffId', '==', caller.uid)
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get();
      res.json({ ok: true, payments: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    } catch (error: any) {
      console.error('[staff payments mine] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not load your pay records.' });
    }
  });

  // CENTRE: staff pay setup. Only owners and admins set how a person is
  // paid; a tutor's per-class rate is a record of what a class is worth,
  // never an automatic salary calculation.
  // CENTRE: staff details edit. Everything about a staff member is editable
  // here except their email, which stays fixed. Bank account details ride
  // along so the facility always has where to pay them.
  app.patch('/api/centre/staff/details', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const staffId = String(req.body?.staffId || '').trim();
      if (!staffId) return res.status(400).json({ error: 'staffId is required.' });
      const collection = req.body?.collection === 'admins' ? 'admins' : 'tutors';
      const isTutorDoc = collection === 'tutors';

      const ref = adminDb.collection(collection).doc(staffId);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: 'Staff member not found.' });
      if (String((snap.data() as any)?.centreId || '') !== centreId) {
        return res.status(403).json({ error: 'This staff member does not belong to your facility.' });
      }

      const body = req.body || {};
      const update: Record<string, any> = { updatedAt: new Date().toISOString() };
      const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

      const name = str(body.name, 120);
      if (name) update.name = name;
      update.phone = str(body.phone, 40);
      update.bankName = str(body.bankName, 80);
      update.bankAccountName = str(body.bankAccountName, 80);
      update.bankAccountNumber = str(body.bankAccountNumber, 40);

      if (isTutorDoc) {
        update.bio = str(body.bio, 600);
        const depts = Array.isArray(body.departments)
          ? (body.departments as any[]).map(String).filter((d) => ['Science', 'Commercial', 'Arts'].includes(d)).slice(0, 5)
          : [];
        if (depts.length) update.departments = depts;
        const examTypes = Array.isArray(body.examTypes)
          ? (body.examTypes as any[]).map((x) => str(x, 80)).filter(Boolean).slice(0, 10)
          : [];
        if (examTypes.length) update.examTypes = examTypes;
        const subjects = Array.isArray(body.subjects)
          ? (body.subjects as any[]).map((x) => str(x, 80)).filter(Boolean).slice(0, 20)
          : [];
        if (subjects.length) update.subjects = subjects;
      } else {
        update.department = str(body.department, 80) || 'General';
        update.jobTitle = str(body.jobTitle, 80);
        const role = str(body.role, 40);
        if (['Super Admin', 'Facility Admin', 'Admin Secretary', 'Finance Admin', 'Tutor'].includes(role)) update.role = role;
      }

      const payFrequencyRaw = String(body.payFrequency || '').trim();
      const payFrequency = ['daily', 'weekly', 'monthly'].includes(payFrequencyRaw) ? payFrequencyRaw : '';
      update.payFrequency = payFrequency;
      const payDayRaw = Number(body.payDay);
      update.payDay = payFrequency && Number.isFinite(payDayRaw) && payDayRaw >= 0 && payDayRaw <= 28 ? Math.floor(payDayRaw) : null;
      const ratePerPeriod = Number(body.ratePerPeriod);
      update.ratePerPeriod = isTutorDoc && payFrequency && Number.isFinite(ratePerPeriod) && ratePerPeriod > 0 ? Math.round(ratePerPeriod) : null;
      const payAmount = Number(body.payAmount);
      update.payAmount = !isTutorDoc && payFrequency && Number.isFinite(payAmount) && payAmount > 0 ? Math.round(payAmount) : null;
      update.payUpdatedAt = new Date().toISOString();

      await ref.set(update, { merge: true });
      res.json({ ok: true });
    } catch (error: any) {
      console.error('[staff details] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not save the changes.' });
    }
  });

  app.patch('/api/centre/staff/pay', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const staffId = String(req.body?.staffId || '').trim();
      if (!staffId) return res.status(400).json({ error: 'staffId is required.' });
      const collection = req.body?.collection === 'admins' ? 'admins' : 'tutors';
      const isTutorDoc = collection === 'tutors';

      const ref = adminDb.collection(collection).doc(staffId);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: 'Staff member not found.' });
      if (String((snap.data() as any)?.centreId || '') !== centreId) {
        return res.status(403).json({ error: 'This staff member does not belong to your facility.' });
      }

      const payFrequencyRaw = String(req.body?.payFrequency || '').trim();
      const payFrequency = ['daily', 'weekly', 'monthly'].includes(payFrequencyRaw) ? payFrequencyRaw : '';
      const payDayRaw = Number(req.body?.payDay);
      const ratePerPeriod = Number(req.body?.ratePerPeriod);
      const payAmount = Number(req.body?.payAmount);

      const update: Record<string, any> = { payUpdatedAt: new Date().toISOString() };
      update.payFrequency = payFrequency;
      update.payDay = payFrequency && Number.isFinite(payDayRaw) && payDayRaw >= 0 && payDayRaw <= 28 ? Math.floor(payDayRaw) : null;
      update.ratePerPeriod = isTutorDoc && payFrequency && Number.isFinite(ratePerPeriod) && ratePerPeriod > 0 ? Math.round(ratePerPeriod) : null;
      update.payAmount = !isTutorDoc && payFrequency && Number.isFinite(payAmount) && payAmount > 0 ? Math.round(payAmount) : null;

      await ref.set(update, { merge: true });
      res.json({ ok: true });
    } catch (error: any) {
      console.error('[staff pay] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Could not save the pay setup.' });
    }
  });

  app.post('/api/centre/staff/invite', requireAdminRole(['Super Admin']), async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const name = String(req.body?.name || '').trim().slice(0, 120);
      const email = normalizeEmail(String(req.body?.email || ''));
      const phone = String(req.body?.phone || '').trim().slice(0, 40);
      const role = String(req.body?.role || '').trim();
      const allowedRoles = ['Tutor', 'Facility Admin', 'Admin Secretary', 'Finance Admin', 'Super Admin'];
      if (!name) return res.status(400).json({ error: 'The name is required.' });
      if (!email || !email.includes('@')) return res.status(400).json({ error: 'A valid email address is required.' });
      if (!allowedRoles.includes(role)) return res.status(400).json({ error: 'Unknown role.' });

      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      if (!cDoc.exists) return res.status(404).json({ error: 'Facility not found.' });
      const centreName = String((cDoc.data() as any)?.name || 'your facility');
      const accessCode = String((cDoc.data() as any)?.accessCode || '');

      for (const coll of ['admins', 'tutors']) {
        const dup = await adminDb.collection(coll)
          .where('centreId', '==', centreId)
          .where('email', '==', email)
          .limit(1)
          .get();
        if (!dup.empty) return res.status(409).json({ error: `${email} is already on this facility's staff list.` });
      }
      try {
        await adminAuth.getUserByEmail(email);
        return res.status(409).json({ error: `The email ${email} already has a Tutorial OS account.` });
      } catch {
        // No account with that email yet: good, carry on.
      }

      const tempPassword = crypto.randomBytes(12).toString('base64url');
      const authUser = await adminAuth.createUser({ email, password: tempPassword, displayName: name });

      const payFrequencyRaw = String(req.body?.payFrequency || '').trim();
      const payFrequency = ['daily', 'weekly', 'monthly'].includes(payFrequencyRaw) ? payFrequencyRaw : '';
      const payDayRaw = Number(req.body?.payDay);
      const ratePerPeriod = Number(req.body?.ratePerPeriod);
      const payAmount = Number(req.body?.payAmount);

      const isTutor = role === 'Tutor';
      const doc: Record<string, any> = {
        id: authUser.uid,
        name,
        email,
        phone,
        bankName: String(req.body?.bankName || '').trim().slice(0, 80),
        bankAccountName: String(req.body?.bankAccountName || '').trim().slice(0, 80),
        bankAccountNumber: String(req.body?.bankAccountNumber || '').trim().slice(0, 40),
        role,
        status: 'Invited',
        temporaryPassword: null,
        hasChangedPassword: false,
        createdAt: new Date().toISOString(),
        centreId,
      };
      if (isTutor) {
        doc.subjects = Array.isArray(req.body?.subjects) ? req.body.subjects.map((x: any) => String(x)).slice(0, 20) : ['General Studies'];
        doc.departments = Array.isArray(req.body?.departments) ? req.body.departments.map((x: any) => String(x)).slice(0, 5) : ['Science'];
        doc.examTypes = Array.isArray(req.body?.examTypes) ? req.body.examTypes.map((x: any) => String(x)).slice(0, 10) : [];
        doc.bio = String(req.body?.bio || '').slice(0, 600);
        doc.programmeIds = Array.isArray(req.body?.programmeIds) ? req.body.programmeIds.map((x: any) => String(x)).slice(0, 10) : [];
        doc.rating = 0;
        doc.totalClassesTaught = 0;
        doc.ratePerHour = 3500;
        doc.avatar = '';
      } else {
        doc.department = 'General';
        doc.jobTitle = role;
      }

      if (payFrequency) {
        doc.payFrequency = payFrequency as any;
        if (Number.isFinite(payDayRaw) && payDayRaw >= 0 && payDayRaw <= 28) doc.payDay = Math.floor(payDayRaw);
      }
      if (isTutor && Number.isFinite(ratePerPeriod) && ratePerPeriod > 0) doc.ratePerPeriod = Math.round(ratePerPeriod);
      if (!isTutor && Number.isFinite(payAmount) && payAmount > 0) doc.payAmount = Math.round(payAmount);

      const emailRes = await sendEmail(buildStaffInviteEmail({
        to: email,
        fullName: name,
        centreName,
        role,
        loginEmail: email,
        tempPassword,
        accessCode,
        appUrl: baseUrl(req),
      }));
      if (!emailRes.delivered) {
        // Without the email there is no way in, so undo the account entirely
        // rather than leave anyone stranded without a password.
        await adminAuth.deleteUser(authUser.uid).catch(() => undefined);
        return res.status(502).json({ error: 'The welcome email could not be sent, so nobody was invited. Please try again.' });
      }
      await adminDb.collection(isTutor ? 'tutors' : 'admins').doc(authUser.uid).set(doc);

      // The facility entry path reads memberships, so a new staff account
      // gets its row here and can enter the facility on first sign-in.
      const membershipRole = role === 'Tutor'
        ? 'tutor'
        : role === 'Admin Secretary'
          ? 'secretary'
          : role === 'Finance Admin'
            ? 'finance'
            : 'admin';
      const nowIso = new Date().toISOString();
      await adminDb.collection('memberships').doc(`${authUser.uid}__${centreId}`).set({
        uid: authUser.uid,
        centreId,
        role: membershipRole,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      }, { merge: true });

      await audit({ actorUid: caller.uid, centreId, action: 'STAFF_INVITED', after: { email, role, collection: isTutor ? 'tutors' : 'admins' } });
      res.json({ success: true, emailDelivered: true, tempPassword });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      const code = String(error?.code || error?.errorInfo?.code || '');
      if (code.includes('email-already-exists') || code.includes('email-already-in-use')) {
        return res.status(409).json({ error: 'That email already has a Tutorial OS account.' });
      }
      console.error('[staff invite] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not send the invitation.' });
    }
  });

  // Batch 96: the admin enrolment form mints a student login the way staff
  // invites do: a temporary password, the facility access code, and a welcome
  // email. The record saves with an active student membership but no seat, so
  // the student signs in and lands on the ask-your-facility-for-a-seat screen
  // until the seats panel assigns one.
  app.post('/api/centre/students/invite', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      if (!centreId) return res.status(400).json({ error: 'centreId is required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const parsed = validateStudentInvite(req.body || {});
      if (parsed.error || !parsed.value) {
        return res.status(400).json({ error: parsed.error || 'The enrolment details are incomplete.' });
      }
      const v = parsed.value;

      const cDoc = await adminDb.collection('centres').doc(centreId).get();
      if (!cDoc.exists) return res.status(404).json({ error: 'Facility not found.' });
      const centreName = String((cDoc.data() as any)?.name || 'your facility');
      const accessCode = String((cDoc.data() as any)?.accessCode || '');

      const dupEmail = await adminDb.collection('students')
        .where('centreId', '==', centreId)
        .where('email', '==', v.email)
        .limit(1)
        .get();
      if (!dupEmail.empty) return res.status(409).json({ error: `${v.email} is already enrolled at this facility.` });
      const dupUsername = await adminDb.collection('students')
        .where('centreId', '==', centreId)
        .where('username', '==', v.username)
        .limit(1)
        .get();
      if (!dupUsername.empty) return res.status(409).json({ error: `The username ${v.username} is already taken at this facility.` });
      // Batch 107: the register is the global gate. Check it before anything
      // is created so a taken username costs nothing.
      const preReg = await adminDb.collection('usernames').doc(v.username).get().catch(() => null);
      if (preReg && preReg.exists) {
        return res.status(409).json({ error: `The username ${v.username} is already taken. Choose another one.` });
      }
      try {
        await adminAuth.getUserByEmail(v.email);
        return res.status(409).json({ error: `The email ${v.email} already has a Tutorial OS account.` });
      } catch {
        // No account with that email yet: good, carry on.
      }

      const tempPassword = crypto.randomBytes(12).toString('base64url');
      const authUser = await adminAuth.createUser({ email: v.email, password: tempPassword, displayName: v.name });
      // Batch 97: the invited student's first sign-in lands on the permanent-
      // password page (the same screen staff invites use), never the email-
      // code page. The claim drives that screen; the doc flag records it.
      await adminAuth.setCustomUserClaims(authUser.uid, studentInviteFirstLoginClaims(Date.now()));
      // Batch 107: the chosen username is claimed in the username register at
      // enrolment, the same register self-signup reserves from. Profile and
      // chat read this register, so a manually enrolled student arrives with
      // their username already set instead of being asked to choose one.
      try {
        await adminDb.runTransaction(async (tx) => {
          const ref = adminDb.collection('usernames').doc(v.username);
          const snap = await tx.get(ref);
          if (snap.exists && String((snap.data() as any)?.uid || '') !== authUser.uid) {
            throw new Error('taken');
          }
          const nowIso = new Date().toISOString();
          tx.set(ref, {
            username: v.username,
            usernameLower: v.username,
            studentId: authUser.uid,
            uid: authUser.uid,
            studentName: '',
            centreId,
            setBy: caller.uid,
            setByStudent: false,
            lastChangedAt: nowIso,
            updatedAt: nowIso,
          });
        });
      } catch {
        await adminAuth.deleteUser(authUser.uid).catch(() => undefined);
        return res.status(409).json({ error: `The username ${v.username} is already taken. Choose another one.` });
      }

      const studentDoc = buildStudentInviteDoc(
        v,
        authUser.uid,
        centreId,
        `STU-${Math.floor(1000 + Math.random() * 9000)}`,
      );

      const emailRes = await sendEmail(buildStudentInviteEmail({
        to: v.email,
        fullName: v.name,
        centreName,
        loginEmail: v.email,
        username: v.username,
        tempPassword,
        accessCode: accessCode || undefined,
      }));
      if (!emailRes.delivered) {
        // Without the email there is no way in, so undo the account entirely
        // rather than leave anyone stranded without a password.
        await adminAuth.deleteUser(authUser.uid).catch(() => undefined);
        // The username claim belongs to this student alone; release it too.
        await adminDb.collection('usernames').doc(v.username).delete().catch(() => undefined);
        return res.status(502).json({ error: 'The welcome email could not be sent, so nobody was enrolled. Please try again.' });
      }
      await adminDb.collection('students').doc(authUser.uid).set(studentDoc);
      const nowIso = new Date().toISOString();
      await adminDb.collection('memberships').doc(`${authUser.uid}__${centreId}`).set({
        uid: authUser.uid,
        centreId,
        role: 'student',
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      }, { merge: true });

      await audit({ actorUid: caller.uid, centreId, action: 'STUDENT_INVITED', after: { email: v.email, username: v.username } });
      res.json({ success: true, tempPassword, accessCode });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      const code = String(error?.code || error?.errorInfo?.code || '');
      if (code.includes('email-already-exists') || code.includes('email-already-in-use')) {
        return res.status(409).json({ error: 'That email already has a Tutorial OS account.' });
      }
      console.error('[student invite] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not enrol the student.' });
    }
  });

  // Batch 99: permanent student removal (facility owner/admin only). The
  // student's facility records go, any seat they hold is released back to
  // the pool banked with its remaining days, their membership goes, and the
  // login account itself is deleted only when this facility holds their
  // last membership. Kept: past payment records (real income) and the chat
  // history the other side of a conversation still sees.
  app.post('/api/centre/students/delete', async (req, res) => {
    try {
      const caller = getCaller(req);
      const centreId = String(req.body?.centreId || '');
      const studentUid = String(req.body?.studentUid || '');
      if (!centreId || !studentUid) return res.status(400).json({ error: 'centreId and studentUid are required.' });
      await requireMembership(caller, centreId, ['owner', 'admin']);

      const sDoc = await adminDb.collection('students').doc(studentUid).get();
      if (!sDoc.exists) return res.status(404).json({ error: 'Student not found.' });
      const sData = (sDoc.data() || {}) as any;
      if (String(sData.centreId || '') !== centreId) {
        return res.status(403).json({ error: 'That student does not belong to this facility.' });
      }
      const studentName = String(sData.name || 'the student');
      const studentEmail = String(sData.email || '');

      // Release the student's seats the way the access switch-off does: the
      // seat banks with its remaining days, it is never destroyed.
      let seatsReleased = 0;
      const seatsSnap = await adminDb.collection('centreSeats')
        .where('centreId', '==', centreId)
        .where('studentUid', '==', studentUid)
        .get();
      for (const seatDoc of seatsSnap.docs) {
        try {
          await setSeatSwitchService({
            actorUid: caller.uid,
            actorEmail: String(caller.email || ''),
            centreId,
            seatId: seatDoc.id,
            active: false,
          });
          seatsReleased++;
        } catch (seatErr: any) {
          console.error('[student delete] seat release failed:', seatDoc.id, seatErr?.message || seatErr);
        }
      }

      // Remove every membership record for this facility, then delete the
      // login account only when no other facility still holds them.
      const memSnap = await adminDb.collection('memberships').where('uid', '==', studentUid).get();
      let otherMemberships = 0;
      for (const memDoc of memSnap.docs) {
        const memData = (memDoc.data() || {}) as any;
        if (String(memData.centreId || '') === centreId || memDoc.id === `${studentUid}__${centreId}`) {
          await memDoc.ref.delete();
        } else {
          otherMemberships++;
        }
      }
      let accountDeleted = false;
      if (otherMemberships === 0) {
        try {
          await adminAuth.deleteUser(studentUid);
          accountDeleted = true;
        } catch (authErr: any) {
          console.error('[student delete] auth deletion failed:', authErr?.message || authErr);
        }
        // Batch 101: the record itself goes too, so the directory stops
        // listing the student the moment the delete lands. A student still
        // held by another facility keeps their record for that facility.
        try {
          await adminDb.collection('students').doc(studentUid).delete();
        } catch (docErr: any) {
          console.error('[student delete] student record deletion failed:', docErr?.message || docErr);
        }
        try {
          await adminDb.collection('pushTokens').doc(studentUid).delete();
        } catch (ptErr: any) {
          console.error('[student delete] push token deletion failed:', ptErr?.message || ptErr);
        }
      }

      try {
        await audit({
          actorUid: caller.uid,
          centreId,
          action: 'STUDENT_DELETED',
          after: { name: studentName, email: studentEmail, seatsReleased, accountDeleted },
        });
      } catch (auditErr: any) {
        console.error('[student delete] audit failed:', auditErr?.message || auditErr);
      }

      res.json({ success: true, seatsReleased, accountDeleted });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[student delete] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not delete the student.' });
    }
  });

  // ==========================================================================
  // TOS platform console API (Prompt C Part D). Every route below requires
  // the `tos` claim on a verified token.
  // ==========================================================================
  const tosGuard = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      requireTos(req);
      next();
    } catch (error: any) {
      res.status(error?.status || 403).json({ error: error?.message || 'TOS staff only.' });
    }
  };
  app.use('/api/tos', tosGuard);

  app.get('/api/tos/overview', async (req, res) => {
    try {
      // One round-trip batch: config, centres, leads and the audit page all
      // load together; only the billing map needs the centre ids first.
      const [config, centresSnap, leadsSnap, auditSnap] = await Promise.all([
        getPlatformConfig(),
        adminDb.collection('centres').limit(200).get(),
        adminDb.collection('leads').limit(200).get(),
        adminDb.collection('auditLogs').orderBy('at', 'desc').limit(10).get(),
      ]);
      const billingMap = await loadBillingMap(centresSnap.docs.map((d) => d.id));
      // Seat-days: facilities with a pool report active/total seats, not the
      // legacy billing counters.
      const seatPoolByCentre: Record<string, { active: number; total: number }> = {};
      try {
        const seatSnap = await adminDb.collection('centreSeats').get();
        for (const d of seatSnap.docs) {
          const cid = String((d.data() as any).centreId || '');
          const st = String((d.data() as any).status || 'available');
          if (!cid) continue;
          seatPoolByCentre[cid] = seatPoolByCentre[cid] || { active: 0, total: 0 };
          seatPoolByCentre[cid].total += 1;
          if (st === 'active') seatPoolByCentre[cid].active += 1;
        }
      } catch { /* the legacy counters stay the fallback */ }
      // Batch 1006: Overdue and Awaiting payment are retired. The overview
      // counts facilities by what they pay for instead: paid plans versus
      // unpaid.
      const counts: Record<string, number> = { active: 0, suspended: 0, paidPlans: 0, unpaid: 0 };
      let seatsUsed = 0;
      let seatsCap = 0;
      const weekAhead = Date.now() + 7 * DAY_MS;
      const leadCentres: Array<{ centreId: string; name: string }> = [];
      centresSnap.docs.forEach((d) => {
        const centre = { id: d.id, ...(d.data() as any) };
        const billing = billingMap.get(d.id) || null;
        const status = effectiveStatus(centre, billing, config);
        counts[status] = (counts[status] || 0) + 1;
        const pid = String(billing?.planId || '');
        if (pid.includes('standard') || pid.includes('plus') || pid.includes('premium')) counts.paidPlans++;
        else counts.unpaid++;
        if (billing) {
          const pool = seatPoolByCentre[d.id];
          if (pool && pool.total > 0) {
            seatsUsed += pool.active;
            seatsCap += pool.total;
          } else {
            seatsUsed += billing.activeStudentCount || 0;
            seatsCap += billing.seatCap || 0;
          }
          if (facilityTier(billing) === 'lead') {
            leadCentres.push({ centreId: d.id, name: centre.name });
          }
        }
      });
      const leadCounts: Record<string, number> = {};
      leadsSnap.docs.forEach((d) => {
        const s = (d.data() as any).status || 'unknown';
        leadCounts[s] = (leadCounts[s] || 0) + 1;
      });
      res.json({
        centres: { ...counts, total: centresSnap.size },
        seats: { used: seatsUsed, cap: seatsCap },
        leadCentres,
        leads: { ...leadCounts, total: leadsSnap.size },
        recentAudit: auditSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch (error: any) {
      console.error('[tos/overview] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the overview.' });
    }
  });

  app.get('/api/tos/leads', async (req, res) => {
    try {
      const status = String(req.query.status || '');
      const snap = status
        ? await adminDb.collection('leads').where('status', '==', status).limit(200).get()
        : await adminDb.collection('leads').limit(200).get();
      const leads = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      res.json({ leads });
    } catch (error: any) {
      console.error('[tos/leads] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load leads.' });
    }
  });

  app.post('/api/tos/leads/:id/action', async (req, res) => {
    try {
      const caller = requireTos(req);
      const leadRef = adminDb.collection('leads').doc(req.params.id);
      const leadDoc = await leadRef.get();
      if (!leadDoc.exists) return res.status(404).json({ error: 'Lead not found.' });
      const lead = leadDoc.data() as any;
      const type = String(req.body?.type || '');

      if (type === 'resend-verification') {
        if (lead.status !== 'unverified') return res.status(400).json({ error: 'Only unverified leads can be re-verified.' });
        const token = crypto.randomBytes(24).toString('hex');
        await leadRef.update({ verifyToken: token, verifyExpiresAt: new Date(Date.now() + 2 * DAY_MS).toISOString() });
        const verifyUrl = `${baseUrl(req)}/api/public/leads/verify?token=${token}`;
        const emailRes = await sendEmail(
          buildVerificationEmail({ to: lead.email, fullName: lead.fullName, businessName: lead.businessName, verifyUrl })
        );
        if (!emailRes.delivered) console.log(`[leads] verification link for lead ${leadDoc.id}: ${verifyUrl}`);
        await audit({ actorUid: caller.uid, action: 'LEAD_VERIFICATION_RESENT', after: { leadId: leadDoc.id, delivered: emailRes.delivered } });
        return res.json({ success: true, delivered: emailRes.delivered });
      }

      if (type === 'provision') {
        if (lead.status === 'provisioned') return res.status(400).json({ error: 'This lead is already provisioned.' });
        if (lead.status === 'rejected') return res.status(400).json({ error: 'This lead was rejected. Restore it first.' });
        const result = await provisionCentre({
          fullName: lead.fullName,
          businessName: lead.businessName,
          email: lead.email,
          phone: lead.phone,
          studentCount: lead.studentCount,
          state: lead.state,
          city: lead.city,
          examTypes: lead.examTypes || [],
          skipTrial: lead.skipTrial === true,
          source: 'tos',
          actorUid: caller.uid,
        });
        await leadRef.update({
          status: 'provisioned',
          provisionedAt: new Date().toISOString(),
          centreId: result.centreId,
          credentialsNotDelivered: result.credentialsNotDelivered,
        });
        // The temporary password is returned exactly once, only when the
        // email could not be delivered, so staff can hand it over directly.
        return res.json({
          success: true,
          centreId: result.centreId,
          accessCode: result.accessCode,
          welcomeDelivered: result.welcomeDelivered,
          ...(result.tempPassword ? { tempPassword: result.tempPassword } : {}),
        });
      }

      if (type === 'reject') {
        const reason = String(req.body?.reason || '').trim().slice(0, 300);
        await leadRef.update({ status: 'rejected', rejectedReason: reason, rejectedAt: new Date().toISOString() });
        await audit({ actorUid: caller.uid, action: 'LEAD_REJECTED', after: { leadId: req.params.id, reason } });
        return res.json({ success: true });
      }

      return res.status(400).json({ error: 'Unknown action.' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/leads] action failed:', error?.message || error);
      res.status(500).json({ error: 'Action failed.' });
    }
  });

  app.get('/api/tos/centres', async (req, res) => {
    try {
      const config = await getPlatformConfig();
      const queryText = String(req.query.query || '').toLowerCase();
      const statusFilter = String(req.query.status || '');
      const centresSnap = await adminDb.collection('centres').limit(200).get();
      const billingMap = await loadBillingMap(centresSnap.docs.map((d) => d.id));
      // Live seat numbers per facility: active student memberships counted in
      // one pass, and the same cap logic the facility's own panel uses (an
      // explicit TOS-set cap wins even during trial).
      const activeSeatsByCentre = new Map<string, number>();
      try {
        const activeSeatsSnap = await adminDb
          .collection('memberships')
          .where('role', '==', 'student')
          .where('status', '==', 'active')
          .select('centreId')
          .get();
        activeSeatsSnap.forEach((snap) => {
          const cid = String((snap.data() as any)?.centreId || '');
          if (cid) activeSeatsByCentre.set(cid, (activeSeatsByCentre.get(cid) || 0) + 1);
        });
      } catch { /* fall back to the stored counter below */ }
      const plansById = new Map<string, any>();
      for (const pid of Array.from(new Set(centresSnap.docs.map((d) => String((billingMap.get(d.id) as any)?.planId || '')).filter(Boolean)))) {
        try { plansById.set(pid, await getPlatformPlan(pid)); } catch { /* plan missing: cap falls back to the stored number */ }
      }
      // Leads vs facilities: a facility is onboarded once its owner set their
      // own password (ownerOnboardedAt, or the owner's staff record).
      const adminsSnap = await adminDb.collection('admins').limit(500).get();
      const onboardedByCentre = new Map<string, { uid: string; changed: boolean }>();
      for (const a of adminsSnap.docs) {
        const ad = a.data() as any;
        if (ad.centreId) onboardedByCentre.set(String(ad.centreId), { uid: String(ad.uid || a.id), changed: ad.hasChangedPassword === true });
      }
      const centres = centresSnap.docs
        .map((d) => {
          const centre = { id: d.id, ...(d.data() as any) };
          const billing = billingMap.get(d.id) || null;
          return {
            id: d.id,
            name: centre.name,
            ownerEmail: centre.ownerEmail || '',
            ownerName: centre.ownerName || '',
            centreStatus: centre.status,
            billingStatus: billing ? effectiveStatus(centre, billing, config) : centre.status,
            tier: facilityTier(billing),
            upgradedAt: billing?.upgradedAt || null,
            planId: billing?.planId || null,
            seatsUsed: activeSeatsByCentre.get(d.id) ?? (billing?.activeStudentCount ?? 0),
            seatCap: billing ? seatCapFor(billing, plansById.get(String(billing.planId || '')) || null, effectiveStatus(centre, billing, config)) : null,
            trialEndsAt: billing?.trialEndsAt || null,
            credentialsNotDelivered: !!centre.credentialsNotDelivered,
            ownerOnboarded: !!centre.ownerOnboardedAt || (onboardedByCentre.get(d.id)?.changed === true),
            createdAt: centre.createdAt,
          };
        })
        .filter((c) => {
          if (statusFilter && c.billingStatus !== statusFilter) return false;
          if (queryText && !`${c.name} ${c.ownerEmail}`.toLowerCase().includes(queryText)) return false;
          return true;
        })
        .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      // Self-heal for facilities whose owner already set their own password
      // before this flag existed: one Auth read per unflagged facility, and
      // the flag is written once so later loads cost nothing extra.
      const needsCheck = centres.filter((c) => {
        if (c.ownerOnboarded) return false;
        const a = onboardedByCentre.get(String(c.id));
        return !!a?.uid;
      }).slice(0, 20);
      for (const c of needsCheck) {
        try {
          const owner = await adminAuth.getUser(onboardedByCentre.get(String(c.id))!.uid);
          const ownerClaims = (owner.customClaims || {}) as Record<string, any>;
          if (!ownerClaims.mustChangePassword) {
            await adminDb.collection('centres').doc(String(c.id)).set({ ownerOnboardedAt: new Date().toISOString() }, { merge: true });
            c.ownerOnboarded = true;
          }
        } catch { /* keep it as a lead when the lookup fails */ }
      }
      res.json({
        centres,
        seats: {
          used: centres.reduce((n: number, c: any) => n + (Number(c.seatsUsed) || 0), 0),
          cap: centres.reduce((n: number, c: any) => n + (Number(c.seatCap) || 0), 0),
        },
      });
    } catch (error: any) {
      console.error('[tos/facilities] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load facilities.' });
    }
  });

  // Bulk-delete facilities permanently: every facility-owned record, the
  // owner's and members' sign-in accounts included, with no trace left
  // behind (the platform's own audit trail for these facilities goes too).
  app.post('/api/tos/centres/bulk-delete', async (req, res) => {
    try {
      const caller = requireTos(req);
      const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = raw.map((v: any) => String(v || '')).filter((v: string) => /^[A-Za-z0-9_-]{3,160}$/.test(v)).slice(0, 20);
      if (!ids.length) return res.status(400).json({ error: 'Select the facilities to delete first.' });
      const results: Array<{ id: string; ok: boolean; error?: string }> = [];
      for (const id of ids) {
        try {
          await deleteCentreCascade(id, caller.uid, 'Bulk delete from the Tutorial OS console', { audit: false, purgeAudit: true });
          results.push({ id, ok: true });
        } catch (err: any) {
          console.error('[tos/facilities] bulk delete failed:', id, err?.message || err);
          results.push({ id, ok: false, error: err?.message || 'Deletion failed.' });
        }
      }
      res.json({ results, deleted: results.filter((r) => r.ok).length });
    } catch (error: any) {
      console.error('[tos/facilities] bulk delete failed:', error?.message || error);
      res.status(500).json({ error: 'Could not delete the selected facilities.' });
    }
  });

  app.get('/api/tos/centres/:id', async (req, res) => {
    try {
      const cDoc = await adminDb.collection('centres').doc(req.params.id).get();
      if (!cDoc.exists) return res.status(404).json({ error: 'Facility not found.' });
      const bDoc = await adminDb.collection('centreBilling').doc(req.params.id).get();
      // Same seat numbers the facility's own panel shows: the live active
      // count and the effective cap (an explicit TOS-set cap wins even during
      // trial).
      const centre = cDoc.data() as any;
      const billing = bDoc.exists ? (bDoc.data() as any) : null;
      const config = await getPlatformConfig();
      let plan: any = null;
      if (billing?.planId) { try { plan = await getPlatformPlan(billing.planId); } catch { plan = null; } }
      const status = billing ? effectiveStatus(centre, billing, config) : 'active';
      const seatPool = await getSeatPool(req.params.id).catch(() => null);
      let seatsUsed = billing?.activeStudentCount ?? 0;
      try { seatsUsed = await countActiveStudents(req.params.id); } catch { /* keep the stored counter */ }
      const seats = seatPool && seatPool.total > 0
        ? { used: seatPool.active, cap: seatPool.total }
        : { used: seatsUsed, cap: billing ? seatCapFor(billing, plan, status) : 0 };
      const paymentsSnap = await adminDb.collection('billingPayments').where('centreId', '==', req.params.id).limit(100).get();
      const auditSnap = await adminDb.collection('auditLogs').where('centreId', '==', req.params.id).limit(50).get();
      res.json({
        centre: { id: cDoc.id, ...cDoc.data() },
        billing: bDoc.exists ? bDoc.data() : null,
        seats,
        seatPool: seatPool || undefined,
        payments: paymentsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as any))
          .sort((a: any, b: any) => String(b.at || '').localeCompare(String(a.at || ''))),
        audit: auditSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as any))
          .sort((a: any, b: any) => String(b.at || '').localeCompare(String(a.at || ''))),
      });
    } catch (error: any) {
      console.error('[tos/facilities] detail failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the facility.' });
    }
  });

  app.post('/api/tos/centres/:id/action', async (req, res) => {
    try {
      const caller = requireTos(req);
      const cRef = adminDb.collection('centres').doc(req.params.id);
      const cDoc = await cRef.get();
      if (!cDoc.exists) return res.status(404).json({ error: 'Facility not found.' });
      const bRef = adminDb.collection('centreBilling').doc(req.params.id);
      const bDoc = await bRef.get();
      const type = String(req.body?.type || '');
      const before = bDoc.exists ? bDoc.data() : null;

      const auditChange = async (action: string, after: any) =>
        audit({ actorUid: caller.uid, centreId: req.params.id, action, before, after });

      if (type === 'set-plan') {
        const planId = String(req.body?.planId || '');
        await getPlatformPlan(planId); // validates the plan exists
        await bRef.update({ planId });
        await auditChange('PLAN_CHANGED', { planId });
        return res.json({ success: true });
      }
      if (type === 'set-seat-cap') {
        const seatCap = Number(req.body?.seatCap);
        if (!Number.isInteger(seatCap) || seatCap < 1 || seatCap > 100000) return res.status(400).json({ error: 'Seat cap must be a positive number.' });
        await bRef.update({ seatCap });
        await auditChange('SEAT_CAP_CHANGED', { seatCap });
        return res.json({ success: true });
      }
      if (type === 'set-billed-minimum') {
        const billedSeatsMinimum = Number(req.body?.billedSeatsMinimum);
        if (!Number.isInteger(billedSeatsMinimum) || billedSeatsMinimum < 0 || billedSeatsMinimum > 100000) return res.status(400).json({ error: 'Minimum must be zero or more.' });
        await bRef.update({ billedSeatsMinimum });
        await auditChange('BILLED_MINIMUM_CHANGED', { billedSeatsMinimum });
        return res.json({ success: true });
      }
      if (type === 'set-free-seats') {
        // Batch 22: this facility's custom free-seat grant. null clears the
        // override so the platform-wide default applies again.
        const raw = req.body?.freeSeatsCustom;
        let value: number | null = null;
        if (raw !== null && raw !== undefined) {
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 0 || n > 100000) return res.status(400).json({ error: 'Free seats must be zero or more.' });
          value = n;
        }
        await bRef.set({ freeSeatsCustom: value }, { merge: true });
        await auditChange('FREE_SEATS_OVERRIDE', { freeSeatsCustom: value });
        return res.json({ success: true, freeSeatsCustom: value });
      }
      // Batch 325: branch creation is granted per facility by the TOS admin
      // only, on the facility's request. The flag lives on the centre record
      // and is enforced server-side: the facility's dashboard reads it live,
      // so the Branches section appears the moment it is granted and
      // disappears the moment it is removed. No facility client can set it.
      // Batch 326: the catch-all Firestore rule denies every client a direct
      // read of centres/{id}, so the facility dashboard could never hear the
      // grant (the same wall the brand-accent listener has always hit). The
      // grant now also mirrors onto settings/{centreId}__branchCreation: the
      // settings collection is publicly readable and client-unwritable, so the
      // mirror is a live read channel the facility cannot forge, and a missing
      // doc still reads as not granted.
      if (type === 'set-branch-creation') {
        const branchCreation = !!req.body?.branchCreation;
        await cRef.update({ branchCreation });
        const flagRef = adminDb.collection('settings').doc(`${req.params.id}__branchCreation`);
        if (branchCreation) await flagRef.set({ granted: true });
        else await flagRef.delete();
        await auditChange(branchCreation ? 'BRANCH_CREATION_GRANTED' : 'BRANCH_CREATION_REVOKED', { branchCreation });
        return res.json({ success: true, branchCreation });
      }
      if (type === 'regenerate-access-code') {
        const result = await regenerateAccessCode(req.params.id, caller.uid, 'tos');
        return res.json({ success: true, accessCode: result.accessCode });
      }
      if (type === 'resend-credentials') {
        const result = await resendCredentials(req.params.id, caller.uid);
        return res.json({ success: true, delivered: result.delivered, ...(result.tempPassword ? { tempPassword: result.tempPassword } : {}) });
      }
      // Batch 58: resend the login details WITHOUT resetting the password
      // while the owner has not signed in yet. Once they have set their own
      // password the temporary one is gone, so the console is told to use
      // the reset flow instead.
      if (type === 'resend-login-details') {
        const result = await resendLoginDetails(req.params.id, caller.uid);
        return res.json({
          success: true,
          delivered: result.delivered,
          alreadyActive: result.alreadyActive === true,
          ...(result.tempPassword ? { tempPassword: result.tempPassword } : {}),
        });
      }
      if (type === 'record-payment') {
        const amount = Number(req.body?.amount);
        const periodEnd = String(req.body?.periodEnd || '');
        const method = String(req.body?.method || '').trim().slice(0, 60);
        const reference = String(req.body?.reference || '').trim().slice(0, 120);
        const note = String(req.body?.note || '').trim().slice(0, 500);
        const seats = Math.max(0, Math.floor(Number(req.body?.seats || 0)));
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Enter a payment amount.' });
        if (!periodEnd || isNaN(new Date(periodEnd).getTime())) return res.status(400).json({ error: 'Enter the period the payment covers.' });
        if (!bDoc.exists) return res.status(400).json({ error: 'This facility has no billing document yet.' });
        // Batch 1001: a payment is always recorded against a plan. The TOS
        // admin picks the plan the payment is for; a facility sitting on the
        // Free plan cannot have a payment recorded against it at all, because
        // the Free plan costs nothing. The picked plan becomes the facility's
        // plan, so the plan field at the top of this facility's settings
        // moves with the payment.
        const planId = String(req.body?.planId || '').trim();
        let paidPlan: any = null;
        if (planId) {
          try { paidPlan = await getPlatformPlan(planId); } catch { paidPlan = null; }
        }
        if (!paidPlan) return res.status(400).json({ error: 'Choose the plan this payment is for.' });
        if (planId === 'centre_free') return res.status(400).json({ error: 'A payment cannot be recorded against the Free plan. Choose Standard or Premium.' });
        const planName = String(paidPlan.name || planId);
        // Batch 60: the console can attach the receipt (same rules as the
        // facility's own upload: PNG/JPG/WebP image or PDF, up to 4 MB), so
        // the facility sees the proof in its seat payment history, exactly
        // like the payments it makes itself.
        let receiptUrl = '';
        const receiptData = String(req.body?.receiptData || '');
        if (receiptData) {
          const rm = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(receiptData);
          if (!rm) return res.status(400).json({ error: 'The receipt must be a PNG, JPG or WebP image, or a PDF.' });
          const rBytes = Math.floor((rm[2].length * 3) / 4);
          if (rBytes > 4 * 1024 * 1024) return res.status(413).json({ error: 'The receipt can be up to 4 MB.' });
          const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
          const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || '');
          if (!cloud || !preset) return res.status(500).json({ error: 'Receipt hosting is not configured on this deployment.' });
          const endpoint = rm[1] === 'application/pdf' ? 'raw' : 'image';
          try {
            const form = new FormData();
            form.append('upload_preset', preset);
            form.append('folder', 'tos/receipts');
            form.append('file', receiptData);
            const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`, { method: 'POST', body: form });
            const cd: any = await resp.json().catch(() => null);
            receiptUrl = cd && typeof cd.secure_url === 'string' ? cd.secure_url : '';
            if (!resp.ok || !receiptUrl) return res.status(502).json({ error: 'The receipt could not be uploaded. Please try again.' });
          } catch { return res.status(502).json({ error: 'The receipt could not be uploaded. Please try again.' }); }
        }
        await adminDb.collection('billingPayments').add({
          centreId: req.params.id,
          amount,
          periodCoveredUntil: new Date(periodEnd).toISOString(),
          method,
          reference,
          note,
          seats,
          planId,
          planName,
          ...(receiptUrl ? { receiptUrl } : {}),
          actorUid: caller.uid,
          at: new Date().toISOString(),
        });
        // Batch 1001: the plan the payment was for becomes the facility's
        // plan, so the plan field at the top of the facility settings
        // reflects it the moment the payment lands.
        // Batch 1006: the payment date is evidence, never an expiry — every
        // seat carries its own days. A recorded payment moves the plan and
        // the facility tier; it never starts a facility-level countdown.
        await bRef.update({ planId, planChosenAt: new Date().toISOString(), tier: 'facility', paidThrough: null });
        await cRef.update({ status: 'active', credentialsNotDelivered: false });
        // Seat-days: the payment tops the facility's seat pool. Locked seats
        // reopen with a fresh 30 days first, then new seats are added.
        let seatResult: any = null;
        if (seats > 0) {
          try { seatResult = await provisionSeats(req.params.id, seats); } catch (e) { console.error('[tos/facilities] seat provisioning failed:', (e as Error).message); }
          if (seatResult && seatResult.capped) {
            seatResult.message = `Only ${seatResult.added} of ${seatResult.requested} seat(s) could be added: this facility can hold up to ${seatResult.cap} paid seats.`;
          }
          if (seatResult && seatResult.planRequired) {
            return res.status(400).json({ error: seatResult.message || 'Choose a plan before creating seats.' });
          }
        }
        // Batch 26: paying for the platform minimum of seats upgrades a lead
        // into a facility. The tier flip is what turns the public landing
        // page on and moves the facility into the TOS facility section.
        let upgraded = false;
        try {
          const config = await getPlatformConfig();
          const minimum = Math.max(0, Math.floor(Number((config as any)?.paidSeatMinimum ?? 5)));
          const paidHeld = await countPaidSeatsForCentre(req.params.id);
          if (paidHeld >= minimum && facilityTier(before) === 'lead') {
            await bRef.update({ tier: 'facility', upgradedAt: new Date().toISOString() });
            await auditChange('FACILITY_UPGRADED', { paidHeld, minimum });
            upgraded = true;
          }
        } catch (e) { console.error('[tos/facilities] tier flip failed:', (e as Error).message); }
        await auditChange('PAYMENT_RECORDED', { amount, periodCoveredUntil: new Date(periodEnd).toISOString(), method, reference, seats, planId, planName, seatResult });
        // Batch 60: the facility hears immediately: in-app + push to the
        // owner and admins, and one email each.
        try {
          await notifySeatPaymentRegistered({ centreId: req.params.id, amount, periodEnd, seats, method, reference, ...(receiptUrl ? { receiptUrl } : {}) });
        } catch (e) { console.error('[tos/facilities] payment notify failed:', (e as Error).message); }
        return res.json({ success: true, ...(upgraded ? { upgraded: true } : {}), ...(seatResult ? { seats: seatResult } : {}) });
      }
      if (type === 'suspend') {
        const reason = String(req.body?.reason || '').trim().slice(0, 300);
        if (!reason) return res.status(400).json({ error: 'A reason is required.' });
        await cRef.update({ status: 'suspended', suspendedReason: reason });
        await audit({ actorUid: caller.uid, centreId: req.params.id, action: 'CENTRE_SUSPENDED', after: { reason } });
        return res.json({ success: true });
      }
      if (type === 'delete-centre') {
        const reason = String(req.body?.reason || '').trim().slice(0, 300);
        if (!reason) return res.status(400).json({ error: 'A reason is required to delete a facility.' });
        await deleteCentreCascade(req.params.id, caller.uid, reason);
        return res.json({ success: true });
      }
      if (type === 'reactivate') {
        const reason = String(req.body?.reason || '').trim().slice(0, 300);
        if (!reason) return res.status(400).json({ error: 'A reason is required.' });
        await cRef.update({ status: 'active', suspendedReason: null });
        await audit({ actorUid: caller.uid, centreId: req.params.id, action: 'CENTRE_REACTIVATED', after: { reason } });
        return res.json({ success: true });
      }
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/facilities] action failed:', error?.message || error);
      res.status(500).json({ error: 'Action failed.' });
    }
  });

  app.get('/api/tos/plans', async (req, res) => {
    try {
      const plansSnap = await adminDb.collection('platformPlans').get();
      const config = await getPlatformConfig();
      res.json({ plans: plansSnap.docs.map((d) => ({ id: d.id, ...d.data() })), config });
    } catch (error: any) {
      console.error('[tos/plans] read failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load plans.' });
    }
  });

  app.post('/api/tos/plans', async (req, res) => {
    try {
      const caller = requireTos(req);
      const plans = Array.isArray(req.body?.plans) ? req.body.plans : [];
      const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : null;

      for (const p of plans) {
        const id = String(p?.id || '');
        if (!id) return res.status(400).json({ error: 'Each plan needs an id.' });
        const current = await getPlatformPlan(id);
        const update: Record<string, any> = {};
        const numeric = ['price', 'seatCap', 'trialSeatCap', 'trialDays'];
        const flags = ['studentChat', 'whatsappNotifications', 'aiEssayMarking', 'aiQuestionGen', 'aiPerformanceAnalysis'];
        numeric.forEach((k) => {
          if (p[k] !== undefined) {
            const n = Number(p[k]);
            if (!Number.isFinite(n) || n < 0) throw httpError(400, `${k} must be zero or more.`);
            update[k] = n;
          }
        });
        flags.forEach((k) => {
          if (p[k] !== undefined) update[k] = p[k] === true;
        });
        if (p.name !== undefined) update.name = String(p.name).slice(0, 80);
        if (Object.keys(update).length) {
          await adminDb.collection('platformPlans').doc(id).update(update);
          await audit({ actorUid: caller.uid, action: 'PLAN_UPDATED', before: { id, ...current }, after: { id, ...update } });
        }
      }

      let applied: any = null;
      if (config) {
        const update: Record<string, any> = {};
        ['trialDays', 'skipTrialDiscountPct', 'trialGraceDays', 'aiRouteRateLimitPerHour', 'billedSeatsMinimum', 'trialMaxSeats', 'paidMaxSeats', 'freeSeatsGeneral', 'paidSeatMinimum', 'paidSeatDays'].forEach((k) => {
          if (config[k] !== undefined) {
            const n = Number(config[k]);
            if (!Number.isFinite(n) || n < 0) throw httpError(400, `${k} must be zero or more.`);
            update[k] = n;
          }
        });
        if (config.paidSeatsUnlimited !== undefined) update.paidSeatsUnlimited = config.paidSeatsUnlimited === true;
        // Batch 27: the account facilities pay into and the admin WhatsApp
        // number are platform settings too.
        ['payAccountName', 'payAccountNumber', 'payBank', 'tosWhatsappNumber'].forEach((k) => {
          if (config[k] !== undefined) update[k] = String(config[k]).trim().slice(0, 120);
        });
        // Batch 89/91: the AI credit numbers are platform settings too. The
        // per-plan tables use the REAL plan ids (centre_free, centre_standard,
        // centre_plus); the short names earlier saves wrote are merged onto
        // their real id. Question generation is never free: a Free-plan
        // number above zero is refused.
        ['tutorAiCostMessage', 'tutorAiCostImage', 'tutorAiQgMaxPerRun'].forEach((k) => {
          if (config[k] !== undefined && config[k] !== '') {
            const n = Number(config[k]);
            if (!Number.isFinite(n) || n < 1) throw httpError(400, `${k} must be one or more.`);
            update[k] = Math.floor(n);
          }
        });
        const LEGACY_PLAN_KEY: Record<string, string> = { standard: 'centre_standard', premium: 'centre_plus', centre_premium: 'centre_plus' };
        const cleanPlanTable = (table: any, qgen: boolean): Record<string, number> => {
          const clean: Record<string, number> = {};
          if (!table || typeof table !== 'object') return clean;
          Object.keys(table).forEach((rawKey) => {
            if (table[rawKey] === undefined || table[rawKey] === '') return;
            const n = Number(table[rawKey]);
            if (!Number.isFinite(n) || n < 0) throw httpError(400, `AI credits for ${rawKey} must be zero or more.`);
            const isLegacy = Boolean(LEGACY_PLAN_KEY[rawKey]);
            const key = isLegacy ? LEGACY_PLAN_KEY[rawKey] : rawKey;
            const val = Math.floor(n);
            if (qgen && key === 'centre_free' && val > 0) {
              throw httpError(400, 'Question generation is not available on the Free plan; its number stays at zero.');
            }
            if (!(key in clean) || !isLegacy) clean[key] = val;
          });
          return clean;
        };
        const chatAllowance = cleanPlanTable(config.tutorAiAllowance, false);
        if (Object.keys(chatAllowance).length) update.tutorAiAllowance = chatAllowance;
        const qgAllowance = cleanPlanTable(config.tutorAiQgAllowance, true);
        if (Object.keys(qgAllowance).length) update.tutorAiQgAllowance = qgAllowance;
        if (Object.keys(update).length) {
          await adminDb.collection('platformConfig').doc('global').update(update);
          // Batch 25: the saved numbers reach every facility NOW. The sweep
          // trims or tops up each facility's free-seat grant (override wins)
          // and holds trial facilities to the trial paid-seat cap, detaching
          // the students on removed seats.
          try {
            applied = await enforceSeatConfigAcrossFacilities(await getPlatformConfig());
            await audit({ actorUid: caller.uid, action: 'CONFIG_ENFORCED', after: { update, applied } });
          } catch (sweepError: any) {
            console.error('[tos/plans] config enforcement sweep failed:', sweepError?.message || sweepError);
          }
        }
      }
      res.json({ success: true, ...(applied ? { applied } : {}) });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      console.error('[tos/plans] update failed:', error?.message || error);
      res.status(500).json({ error: 'Could not save plan changes.' });
    }
  });

  app.get('/api/tos/audit', async (req, res) => {
    try {
      const centreId = String(req.query.centreId || '');
      const queryText = String(req.query.query || '').toLowerCase();
      const snap = centreId
        ? await adminDb.collection('auditLogs').where('centreId', '==', centreId).limit(200).get()
        : await adminDb.collection('auditLogs').orderBy('at', 'desc').limit(200).get();
      const entries = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as any))
        .filter((e: any) => !queryText || JSON.stringify(e).toLowerCase().includes(queryText))
        .sort((a: any, b: any) => String(b.at || '').localeCompare(String(a.at || '')));
      res.json({ entries });
    } catch (error: any) {
      console.error('[tos/audit] failed:', error?.message || error);
      res.status(500).json({ error: 'Could not load the audit log.' });
    }
  });

  app.post('/api/tos/billing-sweep', async (req, res) => {
    try {
      const caller = requireTos(req);
      const result = await runBillingSweep();
      await audit({ actorUid: caller.uid, action: 'BILLING_SWEEP_RUN', after: result });
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error('[billing-sweep] manual run failed:', error?.message || error);
      res.status(500).json({ error: 'Billing sweep failed.' });
    }
  });

  // Batch 92: trial-leftover repair. First call (apply false) is a dry run
  // that only reports what would change; the console's second click sends
  // apply true and the repair is written and audited.
  app.post('/api/tos/trial-leftovers/repair', async (req, res) => {
    try {
      const caller = requireTos(req);
      const apply = req.body?.apply === true;
      const result = await repairTrialLeftovers(apply, caller.uid);
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error('[trial-leftover-repair] failed:', error?.message || error);
      res.status(500).json({ error: 'The trial-leftover repair failed.' });
    }
  });

  // ==========================================================================
  // INTERNAL: billing sweep, protected by the INTERNAL_API_SECRET header.
  // ==========================================================================
  app.post('/api/internal/billing-sweep', async (req, res) => {
    try {
      const result = await runBillingSweep();
      await audit({ actorUid: 'system:billing-sweep', action: 'BILLING_SWEEP_RUN', after: result });
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error('[billing-sweep] failed:', error?.message || error);
      res.status(500).json({ error: 'Billing sweep failed.' });
    }
  });

  // Routes split into tosRoutes2.ts (manual centre creation, access-code
  // setting, team, directory views) register here so they stay behind the
  // same /api/tos guard and ahead of the static/SPA fallback.
  // Batch 38: the public partnership-proposal page (per-facility link with
  // social preview tags + client-side PDF). Unauthenticated by design.
  registerProposalRoutes(app);
  registerProposalApiRoutes(app);

  registerTosRoutes2(app);
  registerChatRoutes(app);

  // Batch 286: the AI essay marker. gradeAllEssays has POSTed
  // /api/grade-essay since the essay flow landed; the route now exists and
  // marks every essay attempt, assessment and practice alike, through the one
  // Vertex AI client. Any failure answers 502 and the client falls back to its
  // own local grader, so marking never blocks a submit.
  app.post('/api/grade-essay', async (req, res) => {
    const caller = (req as any).caller as Caller | undefined;
    if (!caller) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const { items } = validateMarkingBody(req.body);
      if (!checkMarkingRate(caller.uid)) {
        return res.status(429).json({ error: 'Too many marking requests. Try again shortly.' });
      }
      const grades = await markEssays(items);
      res.json({ grades });
    } catch (error: any) {
      console.error('[grade-essay] failed:', error?.message || error);
      res.status(error?.status || 500).json({ error: error?.message || 'Essay marking failed.' });
    }
  });

  // Platform question bank: authoring + the versioned Cloudinary publish
  // pipeline. Same /api/tos guard; nothing here writes without confirm.
  registerQuestionBankRoutes(app);
}