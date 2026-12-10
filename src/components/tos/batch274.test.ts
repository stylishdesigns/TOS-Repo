// Batch 274: the attendance clock follows the owner's Dec 10 ruling.
// (1) The amber "Running late" card is text only: it never checks the student
//     in, whatever they tap. Check-in travels only through the Check In
//     button, which stays open after the late gate until closing time.
// (2) Check In stays dead after closing. NOTE: the owner's second Dec 10
//     ruling (batch 277) reverted the check-out half - Check Out waits for
//     closing time to open again - so this file only carries what still
//     stands from batch 274: the text-only late card and the check-in guard.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');

// 1. The late card is text only.
const cardStart = home.indexOf('{openToday && isRunningLate');
const cardEnd = home.indexOf('Running late', cardStart);
ok(cardStart > 0 && cardEnd > cardStart, 'the amber late card block is present');
const card = cardStart > 0 ? home.slice(cardStart, cardEnd + 30) : '';
ok(cardStart > 0 && !card.includes('onClick'), 'the late card carries no onClick: it cannot check the student in');
ok(cardStart > 0 && !card.includes('<button'), 'the late card is not a button any more');
ok(home.includes('Use the Check In button below.'), 'the card copy points to the Check In button');
ok(!home.includes('Tap to check in.'), 'the old tap-to-check-in copy is gone');

// 2. What still stands from batch 274: the check-in side.
ok(home.includes('if (afterClosing) return;'), 'handleClockInAction still refuses after closing');
ok(home.includes('disabled={!!clockedInAt || beforeResumption || afterClosing}'), 'Check In stays disabled after closing for a student who never checked in');

// 3. The check-out side moved back to batch 277 (asserted there).
ok(!home.includes('disabled={!clockedInAt || !!clockedOutAt || afterClosing}'), 'batch 274\'s dead-after-closing checkout gate is gone (reverted by batch 277)');

// 4. The chip still freezes: at the student's check-out time, or at closing
//    time for a student who never checks out.
ok(home.includes('clockedInAt && isClosingTime'), 'the chip keeps its closing-time freeze branch');
ok(home.includes('? closingToday'), 'the chip freezes on closingToday when the day ends');

console.log(`batch274: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
