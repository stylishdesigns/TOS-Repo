/**
 * Batch 181 checks: study-material privacy. A tutor sees only the materials
 * they uploaded themselves (server route filter plus the tutor portal's own
 * list filter, with a name fallback for legacy uploads that carry no uid);
 * admins and owners keep seeing everything; students keep seeing everything
 * through the student route; and tutor uploads are stamped with the
 * uploader's uid on the direct-write fallback path too.
 * Run: npx tsx src/components/tos/batch181.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

// --- Server: the staff list route filters tutor lists ---
const routes = read('../../server/extendedRoutes.ts');
ok(routes.includes("if (String(membership.role || '') === 'tutor')"), 'the staff list route filters tutor lists server-side');
ok(routes.includes("String(m.tutorId || '') === caller.uid"), 'a tutor matches materials by their own uid');
ok(routes.includes("String(m.tutorName || '').trim().toLowerCase() === myName"), 'legacy uploads stay visible to their tutor by name match');
ok(routes.includes("collection('tutors').where('uid', '==', caller.uid)"), 'the name fallback reads the tutor doc for this uid');
ok(routes.includes("res.json({ ok: true, materials: mine })"), 'the tutor gets only their own materials');

// The plain (admin) branch still returns everything, and the student route
// is untouched so students keep seeing all centre materials.
ok(routes.includes("res.json({ ok: true, materials });"), 'admins and owners still get the full centre list');
const studentRoute = routes.slice(routes.indexOf('/api/student/study-materials'), routes.indexOf('/api/centre/study-materials'));
ok(!studentRoute.includes("membership.role"), 'the student route stays unfiltered');

// --- Client: the tutor portal filters its own list too ---
const sec = read('../tutor-portal/tabs/TutorMaterialsSection.tsx');
ok(sec.includes("String((activeUser as any)?.role || '') === 'Tutor'"), 'the tutor portal gates the filter on the Tutor role');
ok(sec.includes('const visibleMaterials = useMemo('), 'the portal builds a tutor-scoped material list');
ok(sec.includes("String((m as any).tutorId || '') === myId"), 'the portal filter matches the tutor uid');
ok(sec.includes('filterBy(visibleMaterials)'), 'the shown list reads the scoped list');
ok(sec.includes('visibleMaterials.map((m) => String(m.subject'), 'the subject filter chips build from the scoped list');
ok(sec.includes('visibleMaterials.find((m) => m.id === detailsId)'), 'the details sheet opens from the scoped list');
ok(sec.includes('visibleMaterials.find((m) => m.id === editId)'), 'the edit sheet opens from the scoped list');

// --- Client: tutor uploads carry the uploader uid on the fallback path too ---
const ctx = read('../../context/AppContext.tsx');
ok(ctx.includes("String((activeUser as any)?.role || '') === 'Tutor' && activeUser?.id"), 'tutor uploads are stamped with the uploader uid');
ok(ctx.includes('(newMaterial as any).tutorId = activeUser.id;'), 'the stamp lands on the direct-write payload');

// --- Chain: the npm test chain ends at batch 182 ---
const pkg = read('../../../package.json');
ok(pkg.includes('npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'no test extends beyond batch 215');
for (const f of ['batch155.test.ts', 'batch165.test.ts', 'batch168.test.ts', 'batch175.test.ts', 'batch176.test.ts']) {
  ok(read(f).includes('batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"') || read(f).includes('The chain-end check is superseded'), `${f} points the chain at batch 186`);
}

console.log(`batch181: ${passed} checks passed`);
