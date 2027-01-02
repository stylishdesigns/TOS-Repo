// Batch 933: the overdue seat pause (auto-lock) and the automatic restore.
//
// The user's ruling (Thu 17 Dec 2026): a student's access switches OFF
// automatically a day after the payment due date if they still owe, and
// switches back ON automatically the moment the admin confirms the payment
// with its start/end window. No manual admin restore step.
//
// Shape:
//  - settings.autoLock (default ON, an explicit false opts a facility out).
//  - The daily fee sweep's lock pass runs on its own toggle, so a facility
//    that silences the reminders still enforces its due dates.
//  - The lock uses the SAME disable transaction as the admin Access switch
//    (seat banked with its remaining days, counter exact, portal banner),
//    stamped overdueLock on the membership so a confirmed window can release
//    exactly that lock and never a disable the admin made by hand.
//  - Confirming a payment with a window covering today releases the lock in
//    the same request (best effort: a failed restore never fails a confirm).
//  - A manual Access switch in either direction clears the lock stamp: the
//    admin has taken over.

import { readFileSync, existsSync } from 'fs';

const pass: string[] = [];
const fails: string[] = [];
const ok = (msg: string, cond: any) => (cond ? pass.push(msg) : fails.push(msg));
const read = (f: string) => readFileSync(f, 'utf8');

const lib = read('src/lib/feeReminders.ts');
const sweep = read('src/server/feeReminders.ts');
const tenant = read('src/server/tenantService.ts');
const pay = read('src/server/paymentService.ts');
const fin = read('src/components/finance/FinanceManager.tsx');

// 1. Settings: autoLock is a real toggle, ON unless the facility saved it off.
ok('autoLock is a settings field', lib.includes('autoLock: boolean;'));
ok('autoLock defaults ON', lib.includes('autoLock: true,'));
ok('an explicit false is the only way off', lib.includes('autoLock: v.autoLock !== false,'));
ok('the default template warns about the pause', lib.includes('unpaid fees pause access a day after the due date'));

// 2. The sweep's lock pass: own toggle, strictly a day after, one push per due date.
ok('the sweep imports the lock', sweep.includes("import { lockStudentAccessForOverdue, restartExpiredPaidCycle } from './tenantService';")); // batch 1080 adds the catch-up import beside it
ok('the lock runs even when reminders are off', sweep.includes('!settings.enabled && !settings.autoLock'));
ok('the lock fires a day AFTER the due date, never on it', sweep.includes('Date.parse(`${due}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`)'));
ok('the lock is gated on autoLock', sweep.includes('if (settings.autoLock && due &&'));
ok('the lock calls the shared service', sweep.includes('lockStudentAccessForOverdue({ studentUid, centreId, ownerUid, due, studentName })'));
ok('the lock count is reported', sweep.includes('locked: number;') && sweep.includes('locked: 0,'));
ok('the lock notice rides the push queue', sweep.includes("kind: 'fee_lock',"));
ok('the notice says access comes back by itself', sweep.includes('access comes back on by itself once it is confirmed'));
ok('the lock notice sends once per due date', sweep.includes('__lock-${due}__push'));
ok('reminders stay off when the facility silenced them', sweep.includes('if (!settings.enabled) continue;'));

// 3. The shared disable path: one transaction for the admin switch and the lock.
ok('the disable core exists', tenant.includes('async function disableStudentAccessCore('));
ok('the core spreads extra membership fields', tenant.includes('...(params.extraMembershipFields || {})'));
ok('the admin switch rides the core', tenant.includes("auditAction: 'STUDENT_ACCESS_DISABLED',"));
ok('a manual switch-off clears the lock stamp', tenant.includes('extraMembershipFields: { overdueLock: FieldValue.delete() },'));
ok('a manual switch-on clears the lock stamp too', (tenant.match(/overdueLock: FieldValue\.delete\(\)/g) || []).length >= 3);
// BATCH 956 realign: the stamp is now conditional. A lock with a due date
// stamps fee_overdue; one without is the no-record pause and stamps no_record.
ok('the lock stamps the membership', tenant.includes('overdueLock: params.due') && tenant.includes("reason: 'fee_overdue'") && tenant.includes("reason: 'no_record'"));
ok('the lock writes its own audit action', tenant.includes("auditAction: 'STUDENT_ACCESS_AUTO_LOCKED',"));
ok('the audit says who and why', tenant.includes('...(params.due ? { due: params.due } : { noRecord: true }),') && tenant.includes('studentName: params.studentName,'));
ok('a second lock pass is a no-op', tenant.includes("return { locked: false, reason: 'already off' };"));

// 4. The restore: only the sweep's own locks, only a window covering today.
ok('the restore service exists', tenant.includes('export async function releaseOverdueLock('));
ok('a manual disable is never undone', tenant.includes("reason: 'not an overdue lock'"));
ok('a past window does not restore', tenant.includes("reason: 'the confirmed window does not cover today'"));
ok('the restore goes through the same activation path', tenant.includes('await activateStudentTransactional({') && tenant.includes('preferredSeatId: reopenedSeat?.id,'));
ok('the restore writes its own audit action', tenant.includes("action: 'STUDENT_ACCESS_AUTO_RESTORED',"));
ok('the restore never fails its caller', tenant.includes("return { restored: false, reason: e?.message || 'restore failed' };"));

// 5. The confirm releases the lock in the same request.
ok('the payment service pulls the release lazily (the unit tests run it on an in-memory Firestore)', pay.includes("await import('./tenantService')"));
ok('the override moves out of the transaction', (pay.match(/const override = tosOverride\(caller, actor\);/g) || []).length === 1);
ok('a rejected payment restores nothing', pay.includes("if (action !== 'reject' && confirmStudentId && confirmCentreId)"));
ok('the release result reaches the admin', pay.includes('accessRestored = true'));
ok('a failed restore never fails the confirm', pay.includes('the restore is best effort'));

// 6. The admin can turn the pause off.
ok('the toggle exists in the finance settings', fin.includes('Pause overdue seats'));
ok('the toggle is stateful', fin.includes('const [remAutoLock, setRemAutoLock] = useState(true);'));
ok('the toggle loads the saved value', fin.includes('setRemAutoLock(norm.autoLock !== false);'));
ok('the toggle saves with the rest', fin.includes('autoLock: remAutoLock,'));

// 7. Chain placement: batch 934 is the newest test in the chain.

if (fails.length) { console.error(`batch933: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch933: ${pass.length} passed`);
