// Batch 267: the server-slice pages come alive — the context now carries user.
// The batch 223/224/225 client store hooks (src/lib/centrePages.ts and
// src/lib/studentPages.ts) gate every fetch on the signed-in user read off
// useApp(), but the AppContext provider value never carried a user key: it
// exposed the auth user only as currentUser. Every one of those reads
// therefore gated on undefined and never fired, which is why Dem Gang's
// recorded payment sat invisible on the admin Fees & Payments page, the
// Students directory loaded nobody, the pending-claims bell badge stayed at
// zero and the dashboard cards never asked the server. The provider value
// now exposes the signed-in auth user as user beside currentUser, so all of
// those surfaces fetch again. TypeScript could not catch this because
// useApp()'s return type accepts any property (the consumers' destructures
// and this fix both type-check), so the batch test pins the wiring here.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const fin = readFileSync('src/components/finance/FinanceManager.tsx', 'utf8');
const nav = readFileSync('src/components/layout/TopNav.tsx', 'utf8');
const studentsList = readFileSync('src/components/students/StudentsList.tsx', 'utf8');
const dash = readFileSync('src/components/dashboard/DashboardOverview.tsx', 'utf8');
const pages = readFileSync('src/lib/centrePages.ts', 'utf8');
const spages = readFileSync('src/lib/studentPages.ts', 'utf8');

// ---- 1. the provider value exposes the auth user as user
ok(/currentUser: user,\n(?:\s*\/\/[^\n]*\n)*\s*user,/.test(ctx), 'the provider value exposes user beside currentUser');
ok(/Batch\s*267/.test(ctx), 'the fix carries the batch comment');

// ---- 2. the consumers still gate on it
ok(fin.includes('usePaymentsSummary(activeCentreId, user, true)'), 'FinanceManager asks for the payment summary with the roster');
ok(nav.includes('usePaymentsSummary(activeCentreId, user, false)'), 'the bell asks for the payment summary');
ok(studentsList.includes('useStudentsPageData(activeCentreId, user)'), 'the students directory asks the server for its page');
ok(dash.includes('usePaymentsSummary(activeCentreId, user, false)'), 'the dashboard asks for the payment summary');

// ---- 3. the store hooks keep their gates (they now receive a real user)
ok(pages.includes('if (!user || !centreId) return;'), 'the payments store still gates on user and centre');
ok(spages.includes('if (!centreId || !user) return;'), 'the students store still gates on centre and user');

// ---- guard: no newer batch in the guarded files
let newer = 0;
for (const d of [ctx, fin, nav, studentsList, dash, pages, spages]) {
  if (/Batch\s*26[8-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 268+ refs');

console.log(`batch267: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }
