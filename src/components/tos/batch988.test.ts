// BATCH 988: two additions to the fee-reminder sweep. (1) The facility
// admin's "Run reminders now" button now forces a resend: every click sends
// the reminders out again on every channel, whatever reminderSends already
// holds, so a manual run is never swallowed by the once-per-key guard; the
// daily schedule keeps the guard. (2) A guaranteed 24-hour-before notice:
// the day before a payment falls due the student hears it once more on
// email, push and chat, whatever the reminder settings say, with its own
// key so neither the window reminder nor the due-date final notice
// suppresses it.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const fee = read('src/server/feeReminders.ts');
const server = read('server.ts');

// --- 1. force resend on the run-now button ---
ok(fee.includes('force = false): Promise<boolean>'), 'markOnce takes the force flag');
ok(fee.includes('if (!force) {'), 'markOnce skips the once-check when forced');
ok(fee.includes('sweepCentre(centreId: string, out: FeeReminderRunResult, force = false)'), 'sweepCentre carries force');
ok((fee.match(/await markOnce\([^,()\n]+, force\)/g) || []).length >= 13, 'every send inside the sweep honours force');
ok(fee.includes('centreId?: string; force?: boolean } = {}'), 'the sweep options take force');
ok(fee.includes('await sweepCentre(opts.centreId, out, opts.force === true);'), 'the single-facility run passes force through');
ok(fee.includes('await sweepCentre(doc.id, out, opts.force === true);'), 'the all-facilities schedule passes force through');
ok(server.includes('runFeeReminderSweep({ centreId, force: true })'), 'the run-now button forces the resend');
ok(!server.includes('runFeeReminderSweep({ centreId });'), 'the unforced call is gone from the button route');

// --- 2. the 24-hour-before notice ---
ok(fee.includes('due24-${due}__email'), 'the due-tomorrow email has its own key');
ok(fee.includes('due24-${due}__push'), 'the due-tomorrow push has its own key');
ok(fee.includes('due24-${due}__chat'), 'the due-tomorrow chat has its own key');
ok(fee.includes("Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`) === DAY_MS"), 'the notice fires exactly one day before the due date');
ok(fee.includes("subject: `Reminder: fees due tomorrow (${centreName})`"), 'the email subject names the due-tomorrow notice');
ok(fee.includes('pushTitle: `${centreName}: fees due tomorrow`'), 'the push names the due-tomorrow notice');
ok(fee.includes('is due <strong>tomorrow</strong>'), 'the due-tomorrow email copy is its own');
ok(fee.includes('is due tomorrow. Kindly complete your payment'), 'the due-tomorrow chat copy is its own');
ok(fee.includes("emailFor(centreName, studentName, balance, due, 'due24')"), 'the sweep asks for the due24 variant');
ok(fee.includes("emailFor(centreName, studentName, balance, due, 'final')"), 'the final notice keeps its variant');
ok(fee.includes("variant: 'normal' | 'final' | 'due24' = 'normal'"), 'emailFor takes the variant');
ok(fee.indexOf('due24-${due}__email') < fee.indexOf('const dueWithinWindow'), 'the due-tomorrow notice runs before the settings-gated window');

// --- 3. the chain horizon ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1017;'), 'the horizon stands at 1006');
ok(!Array.from({ length: 20 }, (_, i) => 1018 + i).some((n) => {
  try { readFileSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`)); return true; } catch { return false; }
}), 'no batch number beyond 1017 exists yet');

console.log(`batch988: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
