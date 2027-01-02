// Batch 1080: the sweep now closes the cycles the old code left open. A
// student paused under the pre-1077 code kept a 'fully paid' record forever:
// the skip path read the membership, saw the student was not active, and
// moved on before the restart could ever run. The catch-up sits inside that
// skip and runs the exact restart the pause itself runs (batch 1077), so no
// locked student can keep a paid window that already ended. Owing students
// never reach it: the catch-up only fires on a zero balance.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const sweep = readFileSync(join(root, 'src/server/feeReminders.ts'), 'utf-8');
const tenant = readFileSync(join(root, 'src/server/tenantService.ts'), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

// The catch-up lives inside the skip, not after it.
const skipStart = sweep.indexOf("if (mem.exists && String((mem.data() as any)?.status || '') !== 'active') {");
ok(skipStart >= 0, 'the skip block now opens a body instead of a bare continue');
const skipEnd = sweep.indexOf('} catch { /* a missing membership row reads as active */ }');
const skipBody = skipStart >= 0 && skipEnd > skipStart ? sweep.slice(skipStart, skipEnd) : '';
ok(skipBody.includes('BATCH 1080'), 'the catch-up carries its batch note');
ok(skipBody.includes('continue;'), 'everyone else is still skipped exactly as before');
ok(skipBody.includes('settings.autoLock && outstanding <= 0'), 'only an autoLock facility with a fully paid record reaches the restart');
ok(skipBody.includes('nextPaymentDue(byStudent.get(stu.id) || [])'), 'the window is read from the same payment history the reminders use');
ok(skipBody.includes("Date.parse(`${catchupDue}T12:00:00Z`) < Date.parse(`${today}T12:00:00Z`)"), 'only an expired window restarts');
ok(skipBody.includes('await restartExpiredPaidCycle({ studentUid, centreId, actorUid: ownerUid })'), 'the restart runs through the shared disable transaction');
ok(skipBody.includes('if (catchup.cycleRestarted) out.cyclesRestarted += 1;'), 'the run result counts the catch-up restarts');

// The wrapper reuses the same transaction the pause itself runs.
ok(tenant.includes('export async function restartExpiredPaidCycle'), 'the wrapper is exported from tenantService');
const wrapStart = tenant.indexOf('export async function restartExpiredPaidCycle');
const wrapBody = wrapStart >= 0 ? tenant.slice(wrapStart, wrapStart + 1400) : '';
ok(wrapBody.includes("auditAction: 'FEE_CYCLE_RESTARTED'"), 'the audit names the catch-up restart');
ok(wrapBody.includes('restartFeeCycle: true,'), 'the restart flag rides the call');
ok(wrapBody.includes("auditExtra: { catchup: true, reason: 'period_ended' }"), 'the audit notes the catch-up and its reason');

// The import is wired.
ok(sweep.includes("import { lockStudentAccessForOverdue, restartExpiredPaidCycle } from './tenantService';"), 'the sweep imports the wrapper');

if (failed) { console.log(`batch1080 FAIL: ${failed} of ${passed + failed}`); process.exit(1); }
console.log(`batch1080 ok: ${passed} checks`);
