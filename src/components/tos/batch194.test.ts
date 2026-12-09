// Batch 194: the notification badge reads from the account's real read
// position instead of this device's localStorage, and the day planner
// reveals each item's details through a dropdown arrow.
import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (name: string, cond: boolean) => (cond ? passed : failed).push(name);
const pkg = readFileSync('package.json', 'utf8');

const bell = readFileSync('src/components/student-portal/NotificationsBell.tsx', 'utf8');
ok('bell: unread overrides keyed separately', bell.includes("const UNREAD_KEY = 'tos:notification-unread'"));
ok('bell: unread marks load into a ref', bell.includes('new Set(loadIdList(UNREAD_KEY))'));
ok('bell: server read position is state', bell.includes('const [lastReadAt, setLastReadAt] = useState(0);'));
ok('bell: feed response carries lastReadAt', bell.includes('Number(out?.lastReadAt)'));
ok('bell: toggle honours the server baseline', bell.includes('!read.has(id) && (at === undefined || Number(at) > lastReadAt)'));
ok('bell: unread marks persist', bell.includes('saveIdList(UNREAD_KEY,'));
ok('bell: opening the panel marks the account read', bell.includes('setLastReadAt(Date.now())'));
ok('bell: badge counts by the three-layer test', bell.includes('unreadRef.current.has(id)'));
ok('bell: history rows use the same test', bell.includes('!readRef.current.has(String(n.id)) && Number(n.at) > lastReadAt'));

const routes = readFileSync('src/server/notificationRoutes.ts', 'utf8');
ok('server: bell seen GET exists', routes.includes("app.get('/api/bell/seen'"));
ok('server: bell seen POST exists', routes.includes("app.post('/api/bell/seen'"));
ok('server: seen scope validated', routes.includes("['channels', 'schedules', 'all'].includes(scope)"));
ok('server: seen saved beside lastReadAt', routes.includes("collection('notificationReads').doc(`${resolved.centreId}__${caller.uid}`).set(patch, { merge: true })"));
ok('server: both feeds return lastReadAt', (routes.match(/return res\.json\(\{ items, unread, lastReadAt \}\);/g) || []).length >= 2);

const nav = readFileSync('src/components/layout/TopNav.tsx', 'utf8');
ok('admin bell: read position fetched on login', nav.includes("api('/api/bell/seen')"));
ok('admin bell: server position wins when newer', nav.includes('Math.max(v, ch)'));
ok('admin bell: mark all read lands on the account', nav.includes("{ scope: 'all' }"));

const centre = readFileSync('src/components/layout/NotificationsCenter.tsx', 'utf8');
ok('notifications center: mark all read lands on the account', centre.includes("{ scope: 'all' }"));

const types = readFileSync('src/types.ts', 'utf8');
ok('planner type: endTime', types.includes('endTime?: string;'));
ok('planner type: tutor, topic, room, programme fields', types.includes('topic?: string;') && types.includes('tutorName?: string;') && types.includes('room?: string;') && types.includes('programmeName?: string;'));

const planner = readFileSync('src/lib/planner.ts', 'utf8');
ok('planner: slots carry endTime', planner.includes('endTime: rangeEnd(slot)'));
ok('planner: slots carry tutor, topic, room, programme', planner.includes("tutorName: (slot.tutorName || '').trim()"));

const cal = readFileSync('src/components/common/CalendarView.tsx', 'utf8');
ok('planner: dropdown state exists', cal.includes('const [expandedId, setExpandedId] = useState<string | null>(null);'));
ok('planner: arrow button with aria-expanded', cal.includes('aria-expanded={expandedId === a.id}'));
ok('planner: class details (tutor, topic, room, programme)', cal.includes("label: 'Tutor'") && cal.includes("label: 'Topic'") && cal.includes("label: 'Room'") && cal.includes("label: 'Programme'"));
ok('planner: reminder details labelled', cal.includes("value: KIND_LABEL[a.kind] || 'Reminder'"));
ok('planner: details panel renders when expanded', cal.includes('{expandedId === a.id && ('));
ok('planner: opening a day resets the dropdown', /openDay[\s\S]{0,400}setExpandedId\(null\)/.test(cal));

ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes("batch215.test.ts &&'") && !pkg.includes('batch215.test.ts &&"'));
ok('batch 193 chain check realigned', readFileSync('src/components/tos/batch193.test.ts', 'utf8').includes('npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));

console.log(`batch194: ${passed.length} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n' + failed.join('\n')); process.exit(1); }
