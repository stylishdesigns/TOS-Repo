// Batch 158: channel pictures everywhere, the whole header on open, and the
// blinking friend-request bell with its splash pop-up list.
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

const routes = readFileSync('src/server/chatRoutes.ts', 'utf8');
const tab = readFileSync('src/components/student-portal/tabs/ChatTab.tsx', 'utf8');
const mgr = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test as string;

// 1. The photo the console uploads reaches every server read.
ok(/photoUrl: typeof d\.photoUrl === 'string' && d\.photoUrl\.startsWith\('https:\/\/'\)/.test(routes), 'loadGroupFromDoc reads photoUrl off the group doc');
ok(/\.map\(\(g\) => \(\{ id: g\.id, name: g\.name, kind: g\.kind, subject: g\.subject, photoUrl: g\.photoUrl \|\| null, access: g\.access, createdAt: g\.createdAt \} as any\)\)/.test(routes), 'staff bootstrap facility groups carry photoUrl');

// 2. The room header paints whole the instant the room is tapped.
ok(!tab.includes("{group?.name || 'Chat'}"), 'the loading header no longer shows the bare name beside the back button');
ok(tab.includes('flex-1 min-w-0 flex items-center justify-center gap-2.5'), 'the loading header is centred like the loaded one');
ok(/channelPhoto \? <img src=\{channelPhoto\}/.test(tab), 'the loading header shows the channel picture while messages load');
ok(tab.includes("aria-label=\"Group info\""), 'the loading header keeps the info button');

// 3. Friend requests: blink + splash pop-up instead of a separate page.
ok(!tab.includes('if (requestsOpen) {\n    return (\n      <FriendRequestsScreen'), 'tapping the bell no longer replaces the chat screen');
ok(tab.includes('fixed inset-0 z-[70] flex items-end sm:items-center justify-center'), 'the request list opens as a splash pop-up over the chat');
ok(tab.includes('animate-in slide-in-from-bottom-4'), 'the pop-up slides in');
ok(/<FriendRequestsScreen\n              onBack=\{\(\) => \{\n                setRequestsOpen\(false\);/.test(tab), 'the pop-up still drives the request screen');
ok(tab.includes("<UserPlus className={`w-4 h-4 ${pendingCount > 0 ? 'fo-blink' : ''}`} />"), 'the friend-request icon blinks while requests are pending');
ok(css.includes('@keyframes foBlink') && css.includes('.fo-blink { animation: foBlink 1.1s ease-in-out infinite; }'), 'the blink keyframes ship in the stylesheet');

// 4. Groups rows show their own photo when one is set.
ok(/\) : g\.photoUrl \? \(\n              <img src=\{g\.photoUrl\}/.test(tab), 'facility group rows show the group photo');

// 5. Tutors and centre admins see channel pictures too.
ok(mgr.includes('photoUrl?: string | null;'), 'the staff group row type knows the photo');
ok(/g\.kind === 'personal' \? \([\s\S]*?\) : g\.photoUrl \? \(/.test(mgr), 'staff list rows show the channel photo');
ok(/group\.kind === 'personal' \? \([\s\S]*?\) : group\.photoUrl \? \(/.test(mgr), 'staff room headers show the channel photo');

// 6. The chain runs this test.
ok(pkg.includes('npx tsx src/components/tos/batch158.test.ts'), 'the npm test chain runs batch 158');

console.log(`batch 158: ${pass} checks, ${fail} failed`);
process.exit(fail ? 1 : 0);
