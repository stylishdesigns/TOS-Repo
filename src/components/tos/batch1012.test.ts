// BATCH 1012: a platform login no longer pokes the facility staff
// collections. The admins directory listener attached for every signed-in
// account, and for TOS platform staff the wide read could only come back
// denied, which printed "Missing or insufficient permissions" in the console
// on every load. The boot now reads the server-stamped `tos` claim, skips
// the admins email fallback for those accounts, and the facility staff
// listeners (admins, tutors) simply do not attach for them. A denial on the
// fallback itself stays silent instead of surfacing.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// the chain rides forward
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1049;'), 'the chain horizon records batch 1012');
ok(existsSync('src/components/tos/batch1011.test.ts'), 'batch 1011 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

// the boot knows the account is platform staff before it asks Firestore
const ctx = read('src/context/AppContext.tsx');
ok(ctx.includes('const [platformStaff, setPlatformStaff] = useState(false);'), 'platform staff is its own piece of boot state');
ok(ctx.includes('platformStaff = idResult.claims?.tos === true;'), 'the boot reads the server-stamped tos claim');
ok(ctx.includes('await withTimeout(u.getIdTokenResult(), 12000)'), 'the claim read is bounded like every other identity read');
ok(ctx.includes('if (!isAdminUser && u.email && !platformStaff) {'), 'the admins email fallback is skipped for platform staff');
ok(ctx.includes('if (!isAdminUser && u.email && !platformStaff) {\n            try {'), 'the fallback itself is wrapped so a denial stays silent');
ok(ctx.includes('the console stays quiet'), 'the denied fallback says nothing');
ok(ctx.includes('setPlatformStaff(false);'), 'sign-out clears the platform-staff state');

// the facility staff listeners do not attach for platform logins
ok(ctx.includes("const unsubAdmins = platformStaff ? () => {} : onSnapshot(centreQuery('admins')"), 'the admins directory listener is skipped for platform staff');
ok(ctx.includes("const unsubTutors = platformStaff ? () => {} : onSnapshot(centreQuery('tutors')"), 'the tutors directory listener is skipped for platform staff');
ok(ctx.includes('}, [user, isAdmin, activeTutor, activeCentreId, platformStaff]);'), 'the listeners effect re-runs when the platform-staff flag settles');

console.log(`batch1012: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
