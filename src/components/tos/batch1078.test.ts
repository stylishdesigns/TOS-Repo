// Batch 1078: when a fully-paid student's paid period ends, the finished
// cycle closes and a fresh one opens on the same day the access pause lands:
// the balance returns to the full fee (the completed payment stays in the
// payments history), so no record can sit 'fully paid' while the student is
// paused for a new unpaid cycle. The restart rides the same transaction as
// the pause itself, is counted in the sweep result, and only the
// period_ended pause carries it; the fee-defaulters and no-record pauses
// are untouched, and a confirmed payment still releases the pause with a
// fresh due date that runs from the day it is confirmed.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const tenant = read('src/server/tenantService.ts');
const sweep = read('src/server/feeReminders.ts');

// The disable transaction carries the restart.
ok(tenant.includes('restartFeeCycle?: boolean;'), 'the disable core accepts the restart switch');
ok(tenant.includes('cycleRestarted: boolean; restartBalance: number }'), 'the disable core reports whether the cycle restarted (and the new balance)');
const txStart = tenant.indexOf("const { wasActive, cycleRestarted, restartBalance } = await adminDb.runTransaction");
ok(txStart >= 0, 'the disable transaction returns the restart outcome');
const txBody = txStart >= 0 ? tenant.slice(txStart, tenant.indexOf('return { wasActive, cycleRestarted, restartBalance };')) : '';
ok(txBody.includes('const stuDoc = params.restartFeeCycle ? await tx.get(stuRef) : null;'), 'the restart reads the fee fields before any write');
ok(txBody.includes('if (totalFee > 0 && paid >= totalFee) {'), 'the restart only fires on a fully paid record');
ok(txBody.includes('studentWrite.paidAmount = 0;'), 'the finished payment is cleared from the balance');
ok(txBody.includes('studentWrite.outstandingBalance = totalFee;'), 'the balance returns to the full fee');
ok(txBody.includes("studentWrite.paymentStatus = 'Pending';"), 'the record reads as a new unpaid cycle');
ok(txBody.includes("studentWrite: Record<string, unknown> = { accessStatus: 'off' }"), 'the access stamp still rides the same write');
ok(tenant.includes('...(cycleRestarted ? { feeCycleRestarted: true, newBalance: restartBalance } : {}),'), 'the audit records the restart');

// Only the period-ended pause carries it.
ok(tenant.includes("restartFeeCycle: params.lockReason === 'period_ended',"), 'the restart rides only the period-ended pause');
ok(tenant.includes("return { locked: wasActive, ...(params.lockReason === 'period_ended' ? { cycleRestarted } : {}) };"), 'the lock result reports the restart for the expiry path only');

// The owing and no-record pause calls are untouched.
ok(sweep.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName })'), 'the owing pause call is unchanged');
ok(sweep.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, studentName })'), 'the no-record pause call is unchanged');

// The sweep counts the restarts.
ok(sweep.includes('cyclesRestarted: number;'), 'the run result counts restarted cycles');
ok(sweep.includes('cyclesRestarted: 0,'), 'the counter starts at zero');
ok(sweep.includes('if (lockRes.cycleRestarted) out.cyclesRestarted += 1;'), 'the expiry pause counts the restart');

if (failed) { console.log(`batch1078 FAIL: ${failed} of ${passed + failed}`); process.exit(1); }
console.log(`batch1078 ok: ${passed} checks`);
