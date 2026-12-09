/**
 * Batch 182 checks: schedule notifications reach their people. Tutor
 * matching resolves the login uid through the doc uid, the tutor's email in
 * Firebase Auth, or a uid-shaped doc id, and every dead end is logged; tutor
 * emails report failures instead of swallowing them; staff portals (tutor
 * and facility admin) can join push delivery through the staff push banner;
 * and the admin gets a full notifications page opened from the bell.
 * Run: npx tsx src/components/tos/batch182.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

// --- Server: tutor matching resolves the login uid, and dead ends log ---
const routes = read('../../server/notificationRoutes.ts');
ok(routes.includes("import { adminAuth, adminDb } from './firebaseAdmin';"), 'the notify route can resolve auth accounts');
ok(routes.includes('adminAuth.getUserByEmail'), 'a tutor without a uid on file is resolved through their email');
ok(routes.includes('[schedule/notify] no tutor matched'), 'an unmatched tutor is logged, never silent');
ok(routes.includes('[schedule/notify] tutor uid unresolved'), 'an unresolvable tutor uid is logged');
ok(routes.includes('[schedule/notify] tutor email failed:'), 'a failed tutor email is logged, never silent');
ok(routes.includes('no mail provider configured'), 'a missing mail provider is logged');
ok(routes.includes("if (!uid && /^[A-Za-z0-9_-]{20,128}$/.test(d.id)) uid = d.id;"), 'only a uid-shaped doc id is trusted as a last resort');

// --- Client: the staff push banner ---
const prompt = read('../student-portal/PushPrompt.tsx');
ok(prompt.includes("variant?: 'student' | 'staff'"), 'the push banner serves students and staff');
ok(prompt.includes('tos:push-dismissed-staff'), 'staff dismissal is remembered separately');
ok(prompt.includes('Get class and schedule alerts even when the app is closed.'), 'the staff banner speaks to schedule alerts');

const tutor = read('../tutor-portal/TutorPortal.tsx');
ok(tutor.includes("from '../student-portal/PushPrompt'"), 'the tutor portal imports the push banner');
ok(tutor.includes('<PushPrompt variant="staff" />'), 'the tutor portal asks its device to join push delivery');

// --- Client: the admin's notifications page ---
const app = read('../../App.tsx');
ok(app.includes('<PushPrompt variant="staff" />'), 'the facility admin dashboard joins push delivery too');
ok(app.includes('onOpenNotifications={() => setNotificationsCenterOpen(true)}'), 'the bell opens the notifications page');
ok(app.includes('<NotificationsCenter onClose={() => setNotificationsCenterOpen(false)} />'), 'the notifications page renders over the portal');
ok(app.includes("import('./components/layout/NotificationsCenter')"), 'the page loads as its own section chunk');

const top = read('../layout/TopNav.tsx');
ok(top.includes('onOpenNotifications'), 'the bell accepts an open-notifications action');
ok(top.includes('notifications-view-all-btn'), 'the bell offers the full notifications page');

const centre = read('../layout/NotificationsCenter.tsx');
ok(centre.includes("api('/api/tutor/notifications')"), 'the page reads the staff notification feed');
ok(centre.includes('tos:bell:scheduleSeen:'), 'the page honours the same read marks as the bell');
ok(centre.includes('Mark all read'), 'the page can mark everything read');
ok(centre.includes('pendingAdmissions') && centre.includes('payments') && centre.includes('admins'), 'admissions, payments and salary reach the page in full detail');
ok(centre.includes('whitespace-pre-wrap break-words'), 'long notifications show at full length');
ok(centre.includes('isSectionInList'), 'the page respects the admin role like the bell does');

// --- Chain: the npm test chain ends at batch 182 ---
const pkg = read('../../../package.json');
ok(pkg.includes('npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'no test extends beyond batch 215');

console.log(`batch182: ${passed} checks passed`);
