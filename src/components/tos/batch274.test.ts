// Batch 274: the attendance clock follows the owner's Dec 10 ruling.
// (1) The amber "Running late" card is text only: it never checks the student
//     in, whatever they tap. Check-in travels only through the Check In
//     button, which stays open after the late gate until closing time.
// (2) Once the facility's closing time has passed BOTH buttons go dead:
//     Check In (already settled) and now Check Out, even for a student still
//     checked in. Check Out is therefore open all day while the student is
//     checked in - what the chip's "frozen at the check-out time" always
//     implied - and the old check-out-opens-at-closing gate is gone.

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

// 2. Both buttons dead after closing.
ok(home.includes('const afterClosing = isClosingTime;'), 'afterClosing is closing time, whatever the check-in state');
ok(!home.includes('const afterClosing = !clockedInAt && isClosingTime;'), 'the old check-in-only afterClosing is gone');
ok(home.includes('if (afterClosing) return;'), 'handleClockInAction still refuses after closing');
ok(home.includes('disabled={!!clockedInAt || beforeResumption || afterClosing}'), 'Check In stays disabled after closing');
ok(home.includes('disabled={!clockedInAt || !!clockedOutAt || afterClosing}'), 'Check Out is disabled after closing too');
ok(!home.includes('|| !isClosingTime}'), 'the check-out-opens-at-closing gate is gone');

// 3. The hints say what the buttons now do.
ok(home.includes('Check-out is closed for today'), 'the checked-in hint says check-out closed after closing');
ok(home.includes('Tap Check Out when you leave'), 'the mid-day hint says checkout is open while checked in');
ok(!home.includes('Time complete'), "the old 'time complete' hint is gone");
ok(!home.includes('Check out opens at'), "the old 'check out opens at' hint is gone");

// 4. The chip still freezes: at the student's check-out time, or at closing
//    time for a student who never checks out.
ok(home.includes('clockedInAt && isClosingTime'), 'the chip keeps its closing-time freeze branch');
ok(home.includes('? closingToday'), 'the chip freezes on closingToday when the day ends');

console.log(`batch274: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
