// BATCH 966: two fixes the user asked for Sat 19 Dec 2026, with a screenshot
// of the screen a removed student still sees. (1) The post-login access gate
// still told the student their access "has been switched off" and hid the
// sign-out button on that path, so there was no way back to the login page.
// The screen now speaks in the approval words the portal's own gate already
// uses, keeps the WhatsApp line and Try again, and always offers Back to
// login. (2) A payment recorded from the student-details modal showed up in
// Fees & Payments and on the student portal but the student directory kept
// the old record, because recordPayment never cleared the paged student-list
// cache and the modal never mirrored the server's fresh numbers back. Now
// recordPayment clears the directory cache, the modal mirrors the fresh
// balance into the open modal and the student's row, and both record-payment
// submit buttons read "Record Payment" instead of "Generate Receipt" and
// "Post Payment & Issue Receipt".
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const app = read('src/App.tsx');
const modal = read('src/components/modals/StudentDetailModal.tsx');
const ctx = read('src/context/AppContext.tsx');
const fin = read('src/components/finance/FinanceManager.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the access gate no longer says switched off ----
ok(!app.includes('has been switched off'), 'the gate screen never tells the student they were switched off');
ok(app.includes('Your account needs approval. Please contact your facility admin to get back in.'), 'the gate screen speaks in the approval words the portal gate already uses');
ok(app.includes("accessBlocked ? 'Back to login' : 'Sign out'"), 'the gate screen offers Back to login on the blocked path');
ok(!app.includes('Once the admin restores your access, tap Try again.'), 'the helper line retired with the old screen (batch 968 made the gate the portal card)');

// ---- 2. the payment lands on the student directory ----
const rpIdx = ctx.indexOf('const recordPayment');
const rpEnd = ctx.indexOf('const confirmPayment');
ok(rpIdx > -1 && rpEnd > rpIdx && ctx.slice(rpIdx, rpEnd).includes('invalidateStudentsPageCache();'), 'recordPayment clears the paged student-list cache');

const recIdx = modal.indexOf('const handleRecordInstallment');
const recEnd = modal.indexOf('const handleSetFee');
ok(recIdx > -1 && recEnd > recIdx && modal.slice(recIdx, recEnd).includes('const result = await recordPayment('), 'the modal awaits the server read-back');
ok(recIdx > -1 && recEnd > recIdx && modal.slice(recIdx, recEnd).includes('updateStudent(selectedStudent.id, patch)'), 'the fresh numbers mirror into the student row');
ok(recIdx > -1 && recEnd > recIdx && modal.slice(recIdx, recEnd).includes('setSelectedStudent({ ...selectedStudent, ...patch } as any)'), 'the fresh numbers mirror into the open modal');

// ---- 3. both record buttons say Record Payment ----
ok(modal.includes('Record Payment') && !modal.includes('Generate Receipt'), 'the student-details submit says Record Payment');
ok(fin.includes('Record Payment') && !fin.includes('Post Payment & Issue Receipt'), 'the Fees & Payments submit says Record Payment');

// ---- 4. chain ----
ok(chainState.includes('const NEWEST = 1024;'), 'the chain horizon records batch 966');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');
ok(read('src/components/tos/batch963.test.ts').includes('NEWEST = 1024'), 'batch 963 rides the new horizon');
ok(existsSync('src/components/tos/batch966.test.ts'), 'the batch 966 test file exists');

console.log(`batch966: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log('batch966: checks complete');
