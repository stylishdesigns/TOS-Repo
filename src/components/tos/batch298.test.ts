// Batch 298: three parity fixes across the staff chat surfaces.
// (1) Tapping a status-reply quote in a staff chat now opens the status it
//     answers, like the student side. ChatManager was never handing its
//     onOpenStatusReply down to the thread list, so the quote in every
//     tutor and admin DM rendered dead. AdminChatEntry gets the same
//     deep-link hand-off to the staff status screen.
// (2) Skeleton loaders reach the staff chat thread: quiet message bubbles
//     while the first read runs instead of a spinner, matching the student
//     thread.
// (3) The TOS console's chat section wears the same skeletons: channel rows
//     while the channel list loads, status rows while the TOS status
//     overview loads.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const cm = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const ac = readFileSync('src/components/communications/AdminChatEntry.tsx', 'utf8');
const tc = readFileSync('src/components/tos/TosChat.tsx', 'utf8');

// 1. The quote hand-off reaches the thread list.
ok(cm.includes('onOpenStatusReply={onOpenStatusReply} staffFilter={view}'), 'the quote hand-off reaches the thread list');
ok(cm.includes('m.statusReply.statusId && m.statusReply.ownerUid && onOpenStatusReply'), 'the quote stays a button only with its ids');

// 2. The staff thread wears skeleton bubbles, not a spinner.
ok(cm.includes('aria-label="Loading messages"'), 'the thread wears skeleton bubbles while its first read runs');
ok(cm.includes('the messages fade in over them'), 'the thread skeleton names its stand-in');
ok(!cm.includes('flex items-center justify-center py-8"><Loader2'), 'the thread spinner is gone');

// 3. The admin entry hands a quote tap to the staff status screen.
ok(ac.includes('const [deepLink, setDeepLink] = useState<'), 'the admin entry holds the status deep link');
ok(ac.includes("onOpenStatusReply={(link) => { setDeepLink({ ...link, nonce: Date.now() }); setMode('status'); }}"), 'a quote tap jumps the admin to Status with the deep link');
ok(ac.includes('deepLink={deepLink} onDeepLinkConsumed={() => setDeepLink(null)}'), 'the staff status screen gets the deep link and clears it');

// 4. The TOS console's chat section wears the same skeletons.
ok(tc.includes('aria-label="Loading channels"'), 'the console channels panel wears skeleton rows');
ok(tc.includes('aria-label="Loading status"'), 'the console status panel wears skeleton rows while its first sync runs');
ok(!tc.includes('py-14 flex items-center justify-center'), 'the console chat spinner is gone');
ok(tc.includes('aria-label="Loading settings"'), 'the console settings screen loads as a quiet skeleton');
ok(tc.includes('aria-label="Loading reports"'), 'the console escalation list loads as quiet report rows');

// Chain placement: batch 295 is the newest test in the chain.
const GUARDS = ['batch276', 'batch277', 'batch281', 'batch282', 'batch283', 'batch284', 'batch285', 'batch288', 'batch289', 'batch290', 'batch291', 'batch292', 'batch294'];
for (const g of GUARDS) {
  const f = `src/components/tos/${g}.test.ts`;
  const src = readFileSync(f, 'utf8');
  const gn = g.replace('batch', '');
  ok(src.includes('beyond 299 exists yet') && src.includes('300 + i'), `batch${gn} guard moved to 299`);
}
ok(!Array.from({ length: 24 }, (_, i) => 300 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}), 'no batch number beyond 299 exists yet');
ok(existsSync('src/components/tos/batch299.test.ts') && !existsSync('src/components/tos/batch300.test.ts'), 'batch299 is the newest chain file');

console.log(`batch295: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
process.exit(0);
