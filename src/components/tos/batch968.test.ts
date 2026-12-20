// BATCH 968: the load-time blocked screen IS the portal card, everywhere.
// The user asked Sat 19 Dec 2026: when a student returns and signs in again,
// the old dark full-bleed page still flashed during load. They want ONE
// screen, the same "Account needs approval" card the portal gate shows the
// moment a seat is removed live. No old-style page anywhere.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const app = read('src/App.tsx');
const portal = read('src/components/student-portal/StudentPortal.tsx');
const login = read('src/components/student-portal/StudentLogin.tsx');

// ---- 1. the old full-bleed screen is gone from the load path ----
ok(!app.includes('h-screen w-full flex flex-col items-center justify-center bg-[var(--brand,#0f172a)]'), 'the old full-bleed blocked screen is gone from App.tsx');
ok(!app.includes('tracking-widest uppercase text-orange-500 mb-3'), 'no orange uppercase facility-name header on the blocked screen');
ok(!app.includes('Once the admin restores your access, tap Try again.'), 'the old helper line is gone with the old screen');

// ---- 2. the gate renders the exact portal card ----
ok(app.includes('fixed inset-0 z-[100] bg-slate-950 flex items-center justify-center p-6'), 'the blocked screen uses the portal gate backdrop');
ok(app.includes('max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl'), 'the blocked screen uses the portal gate card');
ok(app.includes("'Account needs approval'"), 'the gate heading is the portal heading');
ok(app.includes("'Your account needs approval. Please contact your facility admin to get back in.'"), 'the gate body is the portal body');
ok(app.includes('<ShieldAlert className="w-7 h-7 text-rose-400" />'), 'the gate icon matches the portal access-off icon');
ok(app.includes('Chat the admin on WhatsApp'), 'the WhatsApp line reads like the portal card');
ok(app.includes("style={{ background: 'var(--brand,#0F172A)' }}"), 'the WhatsApp button carries the facility brand colour like the portal card');
ok(app.includes("accessBlocked ? 'Back to login' : 'Sign out'"), 'Back to login still signs the student out to login');
ok(app.includes('onClick={retryCentreEntry}'), 'a failed open (not access) still offers Try again');
ok(app.includes('centreEntryError || \'Your facility could not be opened automatically.\''), 'non-access failures still show their real reason');
ok(app.includes("import { AlertCircle, Loader2, MessageCircle, ShieldAlert, ShieldCheck } from 'lucide-react';"), 'ShieldAlert rides the App imports');

// ---- 3. the portal gate is untouched ----
ok((portal.match(/Account needs approval/g) || []).length === 2, 'both portal gate cards still carry the unified heading');
ok((portal.match(/Your account needs approval\. Please contact your facility admin to get back in\./g) || []).length === 2, 'both portal gate cards still carry the unified body');
ok((login.match(/Account needs approval/g) || []).length === 2, 'both login bounces still carry the unified heading');

// ---- 4. the chain rides the new horizon ----
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1001;'), 'the chain horizon records batch 968');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');

console.log(`batch968: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
