// Batch 277: Check Out waits for the facility's closing time again, exactly
// as the owner ruled it before batch 274: while a student is checked in and
// the closing time has not completed, Check Out stays disabled (with its
// closing pulse primed); at closing time it opens and after closing it stays
// open, so a student who forgot to check out still can. Batch 274's other
// half stands untouched: the amber "Running late" card is text only and
// Check In stays dead after closing.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');

// 1. The batch 43/252 afterClosing contract is back (check-in-only dead zone).
ok(home.includes('const afterClosing = !clockedInAt && isClosingTime;'), 'afterClosing is the check-in-only contract again');
ok(!home.includes('const afterClosing = isClosingTime;'), 'batch-274 everything-dead afterClosing is gone');

// 2. Check Out: disabled after check-in until closing time, then open and
//    still open after closing.
ok(home.includes('disabled={!clockedInAt || !!clockedOutAt || !isClosingTime}'), 'Check Out is disabled after check-in until the closing time arrives');
ok(!home.includes('disabled={!clockedInAt || !!clockedOutAt || afterClosing}'), 'batch-274 dead-after-closing checkout gate is gone');
ok(home.includes("${isClosingTime ? 'animate-pulse' : ''}"), 'the closing pulse rides the open check-out button again');

// 3. The hints say what the button now does.
ok(home.includes('Time complete — you can check out now'), 'at closing time the hint says checkout is open');
ok(home.includes('Check out opens at ${attendanceSettings.closingTime}'), 'before closing the hint says when checkout opens');
ok(!home.includes('Check-out is closed for today'), 'batch-274 check-out-closed hint is gone');
ok(!home.includes('Tap Check Out when you leave'), 'batch-274 tap-any-time hint is gone');

// 4. Batch 274's surviving half is untouched.
const cardStart = home.indexOf('{openToday && isRunningLate');
const cardEnd = home.indexOf('Running late', cardStart);
const card = cardStart > 0 ? home.slice(cardStart, cardEnd + 30) : '';
ok(cardStart > 0 && !card.includes('onClick') && !card.includes('<button'), 'the amber late card is still text only');
ok(home.includes('Use the Check In button below.'), 'the card copy still points to the Check In button');
ok(home.includes('if (afterClosing) return;'), 'handleClockInAction still refuses after closing');
ok(home.includes('disabled={!!clockedInAt || beforeResumption || afterClosing}'), 'Check In still closes after closing for a student who never checked in');
ok(home.includes('clockedInAt && isClosingTime'), 'the chip keeps its closing-time freeze branch');
ok(home.includes('? closingToday'), 'the chip still freezes on closingToday when the day ends');

// 5. Guard: the check-out gate may not be dropped again without a new ruling.
const co = home.indexOf('aria-label="Check Out"');
const gate = home.lastIndexOf('disabled=', co);
ok(gate > 0 && home.slice(gate, co).includes('!isClosingTime'), 'the check-out gate still names isClosingTime');

// 6. Chain placement: batch 278 (status/chat fixes) is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 279 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 278 exists yet');

console.log(`batch277: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
