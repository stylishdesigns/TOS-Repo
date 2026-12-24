// Batch 1053: a fully-paid student is no longer invisible to the fee sweep.
// The old balance test skipped every zero-balance student before their due
// date was ever read, so a student who paid a window in full and then
// stopped paying kept access forever: nothing was owed, so nothing looked
// past due. Now the latest confirmed window's expiry date is checked for
// them too: the day the paid period ends the student is warned on every
// channel, and the next day their access pauses on the same autoLock
// switch as fee defaulters, stamped period_ended, released by the same
// confirmed-payment path.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const sweep = read('src/server/feeReminders.ts');
const tenant = read('src/server/tenantService.ts');
const pay = read('src/server/paymentService.ts');
const chainState = read('src/components/tos/chainState.test.ts');

ok(chainState.includes('const NEWEST = 1054;'), 'the chain horizon records batch 1053');
let stale = 0;
for (let n = 1055; n <= 1073; n++) { if (existsSync(join(root, `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, 'no batch number beyond 1054 exists yet');

// The skip is gone: a zero balance no longer hides a student from the sweep.
ok(sweep.includes('if (!studentUid) continue;'), 'only a missing student id skips the sweep now');
ok(!sweep.includes('if (outstanding <= 0 || !studentUid) continue;'), 'the old balance skip is gone');

// The paid-up branch rides the window expiry, not the balance.
const expStart = sweep.indexOf('// BATCH 1053: a fully-paid student is no longer invisible');
const expEnd = expStart >= 0 ? sweep.indexOf('continue;\n    }', expStart) : -1;
ok(expStart >= 0 && expEnd > expStart, 'the paid-up expiry branch exists');
const exp = expStart >= 0 && expEnd > expStart ? sweep.slice(expStart, expEnd) : '';
ok(exp.includes('if (outstanding <= 0) {'), 'the branch opens on the zero balance');
ok(exp.includes('if (settings.autoLock && due) {'), 'the expiry rides the autoLock switch');
ok(exp.includes('if (due === today) {'), 'the warning lands the day the period ends');
ok(exp.includes('const duePassed = Date.parse(`${due}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`);'), 'the pause lands the day after');
ok(exp.includes("lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName, lockReason: 'period_ended' })"), 'the expiry pause stamps period_ended');
ok(exp.includes('__lock-${due}__expired__push'), 'the expiry pause has its own push key');
ok(exp.includes('Your paid period has ended, so your access is paused'), 'the pause push explains the expiry');
ok(exp.includes("kind: 'fee_period_ending'"), 'the expiry warning is its own push kind');
ok(exp.includes('paid period ends today'), 'the warning says the period ends today');
ok(exp.includes('expiryEmailFor(centreName, studentName, due)'), 'the warning sends its own email');
ok(exp.includes('ensurePersonalChat(centreId, ownerUid, studentUid)'), 'the warning lands in the personal chat');

// The expiry email speaks about the window, not a balance.
const emailFn = sweep.slice(sweep.indexOf('function expiryEmailFor'), sweep.indexOf('function ensurePersonalChat'));
ok(emailFn.includes('PAID PERIOD ENDED'), 'the expiry email is its own design');
ok(emailFn.includes('Paid period ended:'), 'the expiry email names the day the period ended');
ok(!emailFn.includes('Outstanding balance:'), 'the expiry email carries no balance row');

// The tenant stamp carries the new reason alongside the old two.
ok(tenant.includes("lockReason?: 'fee_overdue' | 'period_ended';"), 'the lock accepts the expiry reason');
ok(tenant.includes("reason: 'period_ended'") && tenant.includes("reason: 'fee_overdue'") && tenant.includes("reason: 'no_record'"), 'all three lock stamps exist');

// The owing and no-record flows are untouched.
ok(sweep.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName })'), 'the owing pause call is unchanged');
ok(sweep.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, studentName })'), 'the no-record pause call is unchanged');
ok(sweep.includes('settings.autoLock && due === today'), 'the owing final notice still rides the due date');
ok(sweep.includes('joinedDay === today'), 'the no-record day-before notice still rides the joining day');

// A new confirmed window still releases the pause.
ok(pay.includes('releaseOverdueLock'), 'a confirmed payment still releases the pause');

console.log(`batch1053: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
