// Batch 282: statuses open straight from a chat quote (no loading step),
// the reply button stops lagging in behind the fetch on repeat opens, and
// the student chat settings say plain Everyone for friend requests.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass += 1; else fails.push(m); };

const st = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const ct = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const mgr = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const sp = readFileSync('src/components/student-portal/StudentPortal.tsx', 'utf8');
const tp = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');

// 1. The deep link carries the status's own content from the chat quote.
ok(st.includes('kind?: string;\n  text?: string;\n  bg?: string;\n  photoUrl?: string;\n  videoUrl?: string;\n}'), 'StatusDeepLink carries the quoted status content');

// 2. The deep-link effect paints the tapped update before the overview lands.
ok(st.includes('const canSeed = !data?.settings'), 'the deep link paints from the quote when the overview is not in yet');
ok(st.includes("deepLink.kind !== 'music'"), 'music statuses still wait for the overview');
ok(st.includes('seed: [{'), 'the deep-link open passes the quoted update as the seed');

// 3. The viewer renders while the overview is still loading, on stand-in policy.
ok(st.includes('settings={data.settings || STATUS_SEED_SETTINGS}'), 'the viewer falls back to stand-in policy until the overview lands');
ok(st.includes('allowReplies: true, lastsHours: 24'), 'the stand-in policy leaves replies open');

// 4. The replies lock starts from what the viewer already knows.
ok(st.includes('const statusLockCache = new Map<string, boolean>();'), "a cache remembers each owner's last known replies setting");
ok(st.split('statusLockCache.get(').length >= 3, 'the viewer reads the cache at open and on person change');
ok(st.includes('statusLockCache.set(person.uid, !!d.repliesLocked);'), 'the /user fetch fills the lock cache');

// 5. Chat quotes hand the content over on tap (student and staff sides).
ok(ct.includes('kind: m.statusReply!.kind, text: m.statusReply!.text, bg: m.statusReply!.bg'), 'the student quote passes the status content through');
ok(mgr.includes('kind: m.statusReply!.kind, text: m.statusReply!.text, bg: m.statusReply!.bg'), 'the staff quote passes the status content through');
ok(ct.split('ownerUsername?: string; kind?: string').length >= 3, 'both student chat entry points carry the extended link type');
ok(mgr.split('ownerUsername?: string; kind?: string').length >= 4, 'staff chat entry points carry the extended link type');
ok(sp.includes('nonce: number; kind?: string') && tp.includes('nonce: number; kind?: string'), 'both portals carry the extended deep-link state');

// 6. Friend requests say plain Everyone.
ok(ct.includes("{ value: 'everyone', label: 'Everyone' }"), 'the student friend-request label is plain Everyone');
ok(!ct.includes('Everyone on Tutorial OS'), 'the Tutorial OS wording is gone from the student settings');

// 7. Chain placement: batch 289 is the newest test in the chain (batch 283 realigned).
// (Renumbered from 282: the parallel session's batch 282 landed mid-flight.)
const g276 = readFileSync('src/components/tos/batch276.test.ts', 'utf8');
const g277 = readFileSync('src/components/tos/batch277.test.ts', 'utf8');
const g281 = readFileSync('src/components/tos/batch281.test.ts', 'utf8');
const g282 = readFileSync('src/components/tos/batch282.test.ts', 'utf8');
ok(g276.includes('beyond 300 exists yet') && g276.includes('301 + i'), 'batch276 guard moved to 300');
ok(g277.includes('beyond 300 exists yet') && g277.includes('301 + i'), 'batch277 guard moved to 300');
ok(g281.includes('beyond 300 exists yet') && g281.includes('301 + i'), 'batch281 guard moved to 300');
ok(g282.includes('beyond 300 exists yet') && g282.includes('301 + i'), 'batch282 guard moved to 300');
ok(!Array.from({ length: 24 }, (_, i) => 301 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 300 exists yet');

console.log(`batch283: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
