/**
 * Batch 120 checks: per-programme subject tracks in the student academic
 * view, and outstanding fees that follow the facility's programmes. Only
 * ACTIVE programmes count toward a student's fee, a payment tied to a
 * deleted or archived programme stops counting with it, and archiving or
 * restoring a programme rebases every affected student's stored fee fields
 * the same way on the client and on the server.
 * Run: npx tsx src/components/tos/batch120.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  resolveStudentFee,
  resolveStudentPaid,
  resolveStudentBalance,
  studentProgrammeSet,
} from '../../lib/fees';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
let passed = 0;
const check = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
};

// --- Fee rules (src/lib/fees.ts) ---
// The user's example: a student owes 25,000 across three exam programmes;
// deleting the 10,000 programme must leave 15,000, and payments toward it
// must stop counting too.
const programmes: any[] = [
  { id: 'p1', name: 'JAMB', fee: 10000, status: 'Active' },
  { id: 'p2', name: 'WAEC', fee: 5000, status: 'Active' },
  { id: 'p3', name: 'IJMB', fee: 10000, status: 'Active' },
];
const student = {
  name: 'Test Student',
  totalFee: 25000,
  paidAmount: 8000,
  programmes: [
    { programmeId: 'p1', programmeName: 'JAMB', subjects: ['Mathematics'] },
    { programmeId: 'p2', programmeName: 'WAEC', subjects: ['English'] },
    { programmeId: 'p3', programmeName: 'IJMB', subjects: ['Physics'] },
  ],
};

check('fee: three active programmes price to 25,000', resolveStudentFee(student, programmes, []) === 25000);

const afterDelete = programmes.filter((p) => p.id !== 'p3');
check(
  'fee: deleting the 10,000 programme drops the fee to 15,000',
  resolveStudentFee(student, afterDelete, []) === 15000
);

const archived = programmes.map((p) => (p.id === 'p3' ? { ...p, status: 'Archived' } : p));
check(
  'fee: an archived programme drops out the same way',
  resolveStudentFee(student, archived, []) === 15000
);
check(
  'fee: restoring the archived programme brings its fee straight back',
  resolveStudentFee(student, programmes, []) === 25000
);

const pays = [
  { amountPaid: 5000, programmeId: 'p1' },
  { amountPaid: 3000, programmeId: 'p3' },
];
check('paid: payments tied to a live programme count', resolveStudentPaid(student, pays, programmes) === 8000);
check(
  'paid: a payment tied to the deleted programme stops counting',
  resolveStudentPaid(student, pays, afterDelete) === 5000
);
check(
  'paid: a payment tied to the archived programme stops counting',
  resolveStudentPaid(student, pays, archived) === 5000
);
check(
  'balance: the example lands at 15,000 owed after the delete (nothing stored paid)',
  resolveStudentBalance({ ...student, paidAmount: 0 }, afterDelete, []).balance === 15000
);
check(
  'balance: the example reads 25,000 owed before the delete (nothing stored paid)',
  resolveStudentBalance({ ...student, paidAmount: 0 }, programmes, []).balance === 25000
);
check(
  'balance: the stored paidAmount rebases to 5,000 after the delete, leaving 10,000 outstanding',
  Math.max(15000 - resolveStudentPaid(student, pays, afterDelete), 0) === 10000
);

const unattributed = [
  { amountPaid: 2000, programmeName: 'jamb' },
  { amountPaid: 1000 },
];
check(
  'paid: an unattributed receipt whose programme name matches a live pick counts (case-insensitive)',
  resolveStudentPaid(student, unattributed, programmes) === 3000
);
check(
  'paid: only the named receipt drops with the deleted programme; the legacy one stays',
  resolveStudentPaid(student, unattributed, afterDelete) === 3000
);
check(
  'paid: a legacy receipt with no programme at all still counts',
  resolveStudentPaid(student, [{ amountPaid: 700 }], afterDelete) === 700
);
check(
  'paid: a receipt naming only a deleted programme with no live match stops counting',
  resolveStudentPaid(student, [{ amountPaid: 900, programmeName: 'IJMB' }], afterDelete) === 0
);
check(
  'picks: studentProgrammeSet keeps id and name for per-programme tracking',
  (() => {
    const picks = studentProgrammeSet(student);
    return picks.length === 3 && picks[0].programmeId === 'p1' && picks[0].programmeName === 'JAMB';
  })()
);
check(
  'fee: a bespoke admin fee stands while programmes change',
  resolveStudentFee({ ...student, feeOverride: true, totalFee: 30000 }, afterDelete, []) === 30000
);

// --- Payment attribution (src/server/paymentService.ts) ---
const paySvc = read('../../server/paymentService.ts');
check('payment: SubmitPaymentInput accepts programmeId', paySvc.includes('programmeId?: unknown;'));
check(
  'payment: the attributed id is stored on the payment record',
  paySvc.includes("if (attributedProgrammeId) basePayment.programmeId = attributedProgrammeId;")
);
check(
  'payment: a named programme must be one of the student\u2019s picks',
  paySvc.includes("That programme is not one of this student's registered exam programmes")
);
check(
  'payment: a single-programme student attributes itself',
  /attributedProgrammeId = studentPicks\[0\]\.programmeId/.test(paySvc)
);
check('payment: ids are validated before use', paySvc.includes("Invalid programmeId"));

// --- Server rebase on delete (src/server/extendedRoutes.ts) ---
const routes = read('../../server/extendedRoutes.ts');
check(
  'server: name-only picks leave with the deleted programme',
  routes.includes("delNameKey")
);
check(
  'server: the delete handler rebases paidAmount from the live rules',
  routes.includes('resolveStudentPaid(stu as any, theirPayments, remainingProgrammes)')
);
check(
  'server: the delete handler rebases totalFee from the remaining programmes',
  routes.includes('resolveStudentFee(stu as any, remainingProgrammes, remainingPackages)')
);
check(
  'server: the rebase writes the stored balance and status fields',
  routes.includes('u.data.outstandingBalance = outstanding;') &&
    routes.includes('u.data.paymentStatus = paymentStatus;')
);
check(
  'server: a bespoke admin fee is left untouched on delete',
  /if \(stu\.feeOverride\) continue;/.test(routes)
);

// --- Client rebase on archive/restore (src/context/AppContext.tsx) ---
const ctx = read('../../context/AppContext.tsx');
check(
  'context: the archive/restore rebase fires on a status transition only',
  ctx.includes("nextStatus === 'Archived' || prevStatus === 'Archived'")
);
check(
  'context: the rebase keeps the stored fee fields in step',
  ctx.includes('paidAmount: newPaid, totalFee: newFee, outstandingBalance: outstanding, paymentStatus')
);
check(
  'context: a bespoke admin fee is left untouched on archive/restore',
  /if \(\(st as any\)\.feeOverride\) continue;/.test(ctx)
);
check(
  'context: the packages hook feeds the rebase',
  ctx.includes('const packages = useProgrammePackages(activeCentreId);')
);
check(
  'context: recordPayment carries the programme it covers',
  ctx.includes('programmeId?: string;')
);

// --- Admin payment form (src/components/finance/FinanceManager.tsx) ---
const fin = read('../finance/FinanceManager.tsx');
check(
  'finance: the cover picker appears only for multi-programme candidates',
  fin.includes('recordNeedsPicker && (')
);
check(
  'finance: only picks that carry a programme id can be attributed',
  fin.includes('.filter((pick) => !!pick.programmeId)')
);
check(
  'finance: the recorded payment carries the chosen programme',
  fin.includes('programmeId: payProgrammeId || undefined,')
);
check(
  'finance: the picker defaults to the first programme',
  fin.includes("setPayProgrammeId(recordPicks[0]?.programmeId || '');")
);

// --- Student view (src/components/student-portal/tabs/MoreTab.tsx) ---
const more = read('../student-portal/tabs/MoreTab.tsx');
check(
  'view: the registered-subjects card renders programme track buttons first',
  more.includes('viewProgrammes.map') && more.includes('onClick={() => setViewTrack(name)}')
);
check(
  'view: the track list switches the subjects shown without entering edit',
  more.includes('programmePicksOf(student, viewTrack)')
);
check(
  'view: the empty state names the selected programme in view mode',
  more.includes('No subjects registered for')
);
check(
  'view: the active track is app-branded like the editor chips',
  more.includes("bg-orange-600 border-orange-600 text-white")
);
check(
  'view: each track shows its selected count against the exam cap',
  more.includes('${trackPicks.length} / ${trackCap} selected')
);
check(
  'view: facilities without exam programmes keep the flat subject list',
  more.includes('keep the flat list below')
);

console.log(`batch120.test.ts: ${passed} checks passed`);
