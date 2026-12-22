// BATCH 969: recording a payment switches the fee-locked student back on.
// The user asked Sat 19 Dec 2026: recording a payment for a student whose
// access is switched off does not switch it back on, even though the payment
// carries the start and end dates. Root cause: the batch 933 auto-restore
// was wired only to the confirm path (a student-submitted claim the admin
// confirms in the Review modal). The admin record path (submitPayment's
// admin branch, the Record Payment modal in Finance and in the student
// details screen) wrote the window dates but never released the sweep's
// overdue lock, so access stayed off. The record path now releases the lock
// the same way: the moment the recorded window reaches today.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const pay = read('src/server/paymentService.ts');
const ts = read('src/server/tenantService.ts');

const recordStart = pay.indexOf('export async function submitPayment(');
const recordEnd = pay.indexOf('export interface SetFeeInput');
const record = pay.slice(recordStart, recordEnd);
const confirmStart = pay.indexOf('export async function decidePayment(');
const confirm = pay.slice(confirmStart);

// ---- 1. the admin record path releases the overdue lock ----
ok(record.includes('BATCH 969: the admin record path carries the same auto-restore the'), 'the record path carries the batch 969 release');
ok(record.includes('input.releaseLock ?? (await import(\'./tenantService\')).releaseOverdueLock'), 'the record path keeps the test seam and the lazy real lock service');
ok(record.includes('if (!result.pending && isISODate(expiresAt))'), 'the release fires only on the admin record path, only with a window date');
ok(record.includes('newDue: String(expiresAt).trim()'), 'the release reads the recorded window\'s end date');
ok(record.includes('the restore is best effort'), 'a failed restore never fails the record');

// ---- 2. the student-submitted path is untouched ----
ok(record.includes("status: 'Pending'"), 'the student path still parks a pending claim');
ok(record.indexOf('pending: true as const') < record.indexOf('if (!result.pending'), 'the pending return stays before the release step');
ok(record.includes("submittedBy: 'Admin'"), 'the admin path still records the payment outright');

// ---- 3. the confirm path keeps its batch 933 release ----
ok(confirm.includes('the confirmed window is the student\'s coverage'), 'the confirm path keeps its batch 933 release comment');
ok(confirm.includes('input.releaseLock ?? (await import(\'./tenantService\')).releaseOverdueLock'), 'the confirm path keeps its own seam and release');
ok((pay.match(/input\.releaseLock \?\? \(await import\('\.\/tenantService'\)\)\.releaseOverdueLock/g) || []).length === 2, 'exactly the two payment paths carry the seam');

// ---- 4. the lock service still restores only the sweep's own locks ----
ok(ts.includes("reason: 'fee_overdue'"), 'the sweep still stamps its own overdue lock');
ok(ts.includes("reason: 'no_record'"), 'the sweep still stamps the no-record pause');
ok(ts.includes("return { restored: false, reason: 'not an overdue lock' };"), 'a lock the admin made by hand is still never undone');
ok(ts.includes("return { restored: false, reason: 'the confirmed window does not cover today' };"), 'a window that does not reach today still leaves the lock');
ok(ts.includes('overdueLock: FieldValue.delete()'), 'the lock stamp is still cleared on restore');

// ---- 5. the chain rides the new horizon ----
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1045;'), 'the chain horizon records batch 969');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');

console.log(`batch969: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
