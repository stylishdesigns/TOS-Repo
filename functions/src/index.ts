/**
 * Firebase Cloud Functions wrapper around the same Express app in server.ts.
 *
 * Batch 185: the migration scaffold. Netlify keeps serving /api exactly as
 * today; this wrapper exists so the SAME server can also run on Firebase,
 * where 2M invocations a month are free and per-second billing is cheaper
 * than Netlify's fixed 1 GB-Hr pricing. Nothing points at it yet; the
 * cutover is a later batch.
 *
 * Deploy (from the repo root, once a Firebase login is connected):
 *   npx firebase-tools deploy --only functions --project excellence-tutorial-b20f7
 * (the config lives in the repo-root firebase.json next to the emulator's firestore block).
 *
 * Secrets ride functions/.env (never committed; .env.example lists every
 * name). On Firebase the admin SDK uses the platform's default credentials,
 * so FIREBASE_SERVICE_ACCOUNT_JSON is NOT needed here.
 */
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

// Must be set before server.ts is imported so it skips app.listen().
process.env.CLOUD_FUNCTIONS = 'true';
process.env.NODE_ENV = 'production';
// Public identifiers by design: the same values every browser bundle carries
// (netlify.toml notes Firebase secures data access with Firestore rules, not
// the config). Env values still win so a test project can be aimed at.
process.env.FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID || 'excellence-tutorial-b20f7';
process.env.FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  'ai-studio-excellencetutori-8f17639e-56a5-4f6b-8031-016b3f70cf68';

type ExpressApp = (req: any, res: any) => any;

let cachedApp: ExpressApp | null = null;

async function getApp(): Promise<ExpressApp> {
  if (cachedApp) return cachedApp;
  // ESM hoists static imports, so the env assignments above would lose the
  // race against a static import of server.ts; the dynamic import keeps the
  // order (the Netlify wrapper does the same).
  const mod = await import('../../server');
  cachedApp = (await mod.startServer()) as unknown as ExpressApp;
  return cachedApp;
}

/** The name this function is deployed under, so its URL prefix can be trimmed. */
const FN = 'tosapi';

/** Normalize the incoming URL to what the Express app expects (/api/...). */
function normalizePath(rawUrl: string): string {
  const qi = rawUrl.indexOf('?');
  let p = qi === -1 ? rawUrl : rawUrl.slice(0, qi);
  const query = qi === -1 ? '' : rawUrl.slice(qi);
  // cloudfunctions.net/<fn>/... carries the function name as a path prefix;
  // the direct run.app URL does not. Accept both shapes.
  if (p === `/${FN}`) p = '/';
  else if (p.startsWith(`/${FN}/`)) p = p.slice(FN.length + 1);
  if (p.startsWith('/api/')) return p + query;
  if (p === '/api') return '/api/' + query;
  // Batch 38: pretty proposal links serve through the public route.
  if (p.startsWith('/proposal/')) return '/api/public' + p + query;
  return '/api' + (p.startsWith('/') ? p : '/' + p) + query;
}

export const tosApi = onRequest(
  {
    memory: '512MiB',
    timeoutSeconds: 60,
    // The cutover rides a same-origin proxy (Netlify redirects /api/* to the
    // function URL), so the browser never calls cross-origin and CORS is not
    // needed. Revisit only if the app ever calls the function URL directly
    // from a different origin.
  },
  async (req, res) => {
    const app = await getApp();
    req.url = normalizePath(req.url || '/');
    return app(req, res);
  },
);

// ---------------------------------------------------------------------------
// Scheduled sweeps: the five Netlify scheduled functions, same crons, same
// bodies. onSchedule creates the Cloud Scheduler job on first deploy.
// ---------------------------------------------------------------------------

export const feeReminderSweep = onSchedule(
  { schedule: '0 6 * * *', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    const { runFeeReminderSweep } = await import('../../src/server/feeReminders');
    const { runPushSweep } = await import('../../src/server/pushSender');
    const reminders = await runFeeReminderSweep({});
    const push = reminders.pushed > 0 ? await runPushSweep({ limit: 50 }) : undefined;
    console.log('[fee-reminder-sweep]', JSON.stringify({ reminders, push }));
  },
);

// Batch 401: hourly, not once at 06:00 Lagos. Each mock releases when its
// programme's own results time passes (the default 06:00 the morning after
// is unchanged); a same-day results time lands during the day.
export const mockReleaseSweep = onSchedule(
  { schedule: '0 * * * *', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    const { runReleaseSweep } = await import('../../src/server/mockRelease');
    const result = await runReleaseSweep({ budgetMs: 8000 });
    console.log('[mock-release]', JSON.stringify(result));
  },
);

export const pushSenderSweep = onSchedule(
  { schedule: '0 * * * *', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    const { runPushSweep } = await import('../../src/server/pushSender');
    const { runAnnouncementSweep } = await import('../../src/server/announcementRoutes');
    const { runCheckInReminderSweep } = await import('../../src/server/checkInReminders');
    const { runSeatDaysSweep } = await import('../../src/server/seatDaysSweep');
    // Batch 1020: the status cleanup rides the same hourly pass, so expired
    // status media stops parking on Cloudinary forever.
    const { runStatusCleanupSweep } = await import('../../src/server/statusCleanup');
    const result = await runPushSweep({ limit: 20 });
    const announcements = await runAnnouncementSweep({ limit: 10 });
    const checkins = await runCheckInReminderSweep();
    const seatdays = await runSeatDaysSweep();
    const statuses = await runStatusCleanupSweep();
    console.log(
      '[push-sender]', JSON.stringify(result),
      '[announcements]', JSON.stringify(announcements),
      '[checkin-reminders]', JSON.stringify(checkins),
      '[seat-days]', JSON.stringify(seatdays),
      '[status-cleanup]', JSON.stringify(statuses),
    );
  },
);

export const seatPolicySweep = onSchedule(
  { schedule: '30 6 * * *', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    const { runSeatPolicySweep } = await import('../../src/server/seatSweep');
    const result = await runSeatPolicySweep({});
    console.log('[seat-policy-sweep]', JSON.stringify(result));
  },
);

export const staffPayRemindersSweep = onSchedule(
  { schedule: '0 6 * * *', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    const { runStaffPayReminderSweep } = await import('../../src/server/staffPayReminders');
    const { runPushSweep } = await import('../../src/server/pushSender');
    const reminders = await runStaffPayReminderSweep({});
    const push = reminders.pushed > 0 ? await runPushSweep({ limit: 50 }) : undefined;
    console.log('[staff-pay-reminders]', JSON.stringify({ reminders, push }));
  },
);

// Batch 334: the daily generator. Hourly, twenty minutes after the release
// sweep so the two never stack. Each pass makes sure the running week
// (Monday to Saturday; Sunday rests, batch 971) carries its automated JAMB
// mock; a day the bank cannot yet fill is reported and tried again the next
// hour, and mocks the automation fixed beyond the running week are
// cancelled so the next week's calendar stays free until its Monday.
export const mockAutomationSweep = onSchedule(
  { schedule: '20 * * * *', memory: '512MiB', timeoutSeconds: 540 },
  async () => {
    const { runAutomationDailySweep } = await import('../../src/server/mockAutomationDaily');
    const daily = await runAutomationDailySweep({ budgetMs: 240_000 });
    // Batch 335: the WAEC/NECO cycle rides the same hourly sweep. The two
    // budgets together stay inside the function's 540s ceiling.
    const { runAutomationCycleSweep } = await import('../../src/server/mockAutomationCycle');
    const cycle = await runAutomationCycleSweep({ budgetMs: 240_000 });
    console.log('[mock-automation]', JSON.stringify({ daily, cycle }));
  },
);
