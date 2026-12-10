// Batch 270: the confirm/decline flow follows the owner's ruling.
// (1) Confirm Payment stays dead until the admin has picked BOTH dates the
// payment covers, the start and the due date - and the open handler no
// longer pre-fills today, so both dates are genuinely the admin's input.
// The server holds the same line on the confirm route, so a hand-built API
// call cannot confirm a claim with no window; a reject still can.
// (2) The decline reason is no longer a field parked in the modal body:
// the Decline button opens a pop-up, the admin fills the reason there and
// submits, and the submit stays dead until a reason is written.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const fm = readFileSync('src/components/finance/FinanceManager.tsx', 'utf8');
const ps = readFileSync('src/server/paymentService.ts', 'utf8');

// 1. Both dates are the admin's input before Confirm wakes.
ok(fm.includes("setReviewFrom(pay.effectiveFrom || '');"), 'the open handler no longer pre-fills today as the start date');
const confirmIdx = fm.indexOf('Confirm Payment');
ok(confirmIdx > 0 && fm.slice(Math.max(0, confirmIdx - 700), confirmIdx).includes('reviewBusy || !reviewFrom.trim() || !reviewTo.trim()'), 'Confirm Payment is disabled until both window dates are picked');
ok(fm.includes('Both the start and due date are required before Confirm activates.'), 'the window section says why Confirm is asleep');

// 2. The decline reason moved into a pop-up.
const declineBtnIdx = fm.indexOf('setReviewDeclineOpen(true)');
ok(declineBtnIdx > 0, 'the Decline button opens the reason pop-up');
const modalBody = fm.slice(fm.indexOf('Review Student Payment'), declineBtnIdx);
ok(!modalBody.includes('Reason for declining'), 'no reason field parked in the review modal body');
ok(!fm.includes('(optional, shown to the student)'), 'the old optional reason field is gone');
const popIdx = fm.indexOf('Reason for declining (shown to the student)');
ok(popIdx > declineBtnIdx, 'the reason label lives in the pop-up after the Decline button');
const popTail = fm.slice(popIdx);
ok(popTail.includes('disabled={reviewBusy || !reviewReason.trim()}'), 'the pop-up submit stays dead until a reason is written');
const submitIdx = popTail.indexOf("'Decline Payment'");
ok(submitIdx > 0 && popTail.slice(Math.max(0, submitIdx - 500), submitIdx).includes('handleReviewReject'), 'the pop-up submit drives the same reject handler');
ok(popTail.includes('Cancel'), 'the pop-up offers a way out');

// 3. The server holds the same line.
ok(ps.includes('if (!isISODate(effectiveFrom) || !isISODate(expiresAt)) {'), 'the server guard checks both window dates');
ok(ps.includes("'Set the payment window (start and due dates) before confirming.'"), 'the server refuses a confirm with no window in plain words');

// 4. Guard: nothing newer hides in the files this batch touched.
const guarded = ['src/components/finance/FinanceManager.tsx', 'src/server/paymentService.ts', 'src/components/tos/batch128.test.ts'];
let newer = 0;
for (const f of guarded) {
  if (/Batch\s*271/.test(readFileSync(f, 'utf8'))) newer += 1;
}
ok(newer === 0, 'no batch 271+ refs');

console.log(`batch270: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
