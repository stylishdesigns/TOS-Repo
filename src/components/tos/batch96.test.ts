/**
 * Batch 96 tests: the fee displays never read a stored zero balance as
 * "Paid Full", the sign-in access gate holds seat-less students, and the
 * student-invite validation mirrors the staff-invite workflow.
 */
import { resolveStudentBalance, isFeeCleared } from '../../lib/fees';
import { evaluateAccessGate } from '../../lib/access';
import { validateStudentInvite } from '../../server/studentInvite';

let pass = 0;
let fail = 0;
const expect = (cond: boolean, label: string) => {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error('FAIL: ' + label);
  }
};

const prog = { id: 'p1', name: 'JAMB', fee: 50000 } as any;

// The reported bug: a self-signup record (no stored balance at all) beside a live programme fee.
const signupStudent = { totalFee: 0, paidAmount: 0, programmeId: 'p1' } as any;
const bal = resolveStudentBalance(signupStudent, [prog]);
expect(bal.fee === 50000 && bal.balance === 50000, 'signup student with a live programme fee shows the full balance, not paid');
expect(!isFeeCleared(signupStudent, [prog]), 'signup student is never marked Paid Full');

// The legacy shape: a stored zero balance must not read as cleared either.
const legacy = { totalFee: 0, paidAmount: 0, outstandingBalance: 0 } as any;
expect(!isFeeCleared(legacy, [prog]), 'a stored zero balance does not make a student Paid Full');

// Partial payment shows the remainder.
const partial = { paidAmount: 20000, programmeId: 'p1' } as any;
const pb = resolveStudentBalance(partial, [prog]);
expect(pb.balance === 30000, 'partial payment shows the remaining balance');
expect(!isFeeCleared(partial, [prog]), 'a partial payment is not cleared');

// A student who really paid the live fee is cleared.
expect(isFeeCleared({ paidAmount: 50000, programmeId: 'p1' } as any, [prog]), 'a student who paid the live fee is cleared');
expect(!isFeeCleared({ paidAmount: 0 } as any, []), 'no fee set is never cleared');

// The sign-in access gate.
expect(evaluateAccessGate([]).blocked === null, 'no memberships: the gate passes (new signup flow)');
expect(evaluateAccessGate([{ centreId: 'c1', status: 'active', hasSeat: true }]).blocked === null, 'an active membership with a seat passes');
expect(evaluateAccessGate([{ centreId: 'c1', status: 'active', hasSeat: false }]).blocked === 'no-seat', 'an active membership without a seat is held for a seat');
expect(evaluateAccessGate([{ centreId: 'c1', status: 'disabled' }]).blocked === 'off', 'all memberships off still reports the switched-off banner first');
expect(evaluateAccessGate([{ centreId: 'c1', status: 'active', hasSeat: false, centreName: 'Godzilla' }]).centreName === 'Godzilla', 'the gate names the facility');

// Student invite validation (the staff-invite workflow, for students).
expect(validateStudentInvite({}).error !== undefined, 'an empty enrolment is refused');
expect(validateStudentInvite({ name: 'Ade', email: 'nope', username: 'ade' }).error !== undefined, 'a bad email is refused');
expect(validateStudentInvite({ name: 'Ade', email: 'a@b.com', username: 'Ade!' }).error !== undefined, 'a bad username is refused');
const ok = validateStudentInvite({ name: 'Ade Bola', email: ' A@B.com ', username: 'Ade_Bola', totalFee: '50000', subjects: ['Maths'] });
expect(!!ok.value && ok.value.email === 'a@b.com' && ok.value.username === 'ade_bola' && ok.value.totalFee === 50000, 'a valid enrolment normalizes email, username and fee');

console.log(`batch96: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
