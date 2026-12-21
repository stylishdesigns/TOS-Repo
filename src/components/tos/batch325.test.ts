// Batch 325: the branch rework, per the owner's rework ruling of 14 Dec 2026
// (~2:00 PM WAT, after testing batch 324 live). Branch creation is granted
// per facility by the TOS admin only, on the facility's request: the flag
// lives on the centre record, is written server-side from the TOS admin
// console, and the facility's sidebar follows it live, so the Branches
// section appears the moment it is granted and disappears the moment it is
// removed. A granted facility first sees an Activate branch creation button;
// activating turns the facility's current setup into branch one (its own
// name, logo and accent, and every existing student and tutor tagged to it),
// and only then does the Add-a-branch button show, for branch two onward.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const types = readFileSync(join(root, 'src/types.ts'), 'utf8');
const ctx = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const server = readFileSync(join(root, 'src/server/extendedRoutes.ts'), 'utf8');
const tosCentres = readFileSync(join(root, 'src/components/tos/TosCentres.tsx'), 'utf8');
const sidebar = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
const mgr = readFileSync(join(root, 'src/components/branches/BranchesManager.tsx'), 'utf8');
const roles = readFileSync(join(root, 'src/lib/roleAccess.ts'), 'utf8');
const rules = readFileSync(join(root, 'tos-firestore.rules'), 'utf8');

// 1. The grant is a data flag on the centre record, never hard-coded.
const centreBlock = types.slice(types.indexOf('export interface Centre'), types.indexOf('export interface CentreBilling'));
ok(centreBlock.includes('branchCreation?: boolean;'), 'the centre record carries the branchCreation flag');
ok(centreBlock.includes('Server-side flag'), 'the flag is documented as server-side');

// 2. The TOS admin action route writes the flag server-side.
ok(server.includes("app.post('/api/tos/centres/:id/action'"), 'the TOS admin action route exists');
ok(server.includes("if (type === 'set-branch-creation')"), 'the route handles set-branch-creation');
ok(server.includes('await cRef.update({ branchCreation });'), 'the flag is written on the centre record');
ok(server.includes("branchCreation ? 'BRANCH_CREATION_GRANTED' : 'BRANCH_CREATION_REVOKED'"), 'grant and removal are both audited');
ok(server.includes('return res.json({ success: true, branchCreation });'), 'the route answers with the new state');
ok(server.slice(server.indexOf('/api/tos/centres/:id/action'), server.indexOf('/api/tos/centres/:id/action') + 1200).includes('requireTos'), 'only TOS admins reach the action route');

// 3. The TOS admin console carries the switch on each facility's setup.
ok(tosCentres.includes("<Card title=\"Branch creation\">"), 'the facility setup shows a Branch creation card');
ok(tosCentres.includes("doAction('set-branch-creation', { branchCreation: !(centre as any).branchCreation })"), 'the switch calls the server action');
ok(tosCentres.includes('role="switch"'), 'the grant shows as a toggle switch (batch 327 rework)');
ok(tosCentres.includes('bg-emerald-500'), 'the toggle paints its on state');
ok(tosCentres.includes('set-branch-creation'), 'the toggle still drives the server-side grant');
ok(tosCentres.includes('Grant this facility the power to create branches.'), 'the console notes facilities request it');

// 4. The facility app follows the flag live.
ok(ctx.includes('const [centreBranchCreation, setCentreBranchCreationState] = useState(false);'), 'the live grant state exists');
ok(!ctx.includes('setCentreBranchCreationState(!!d?.branchCreation);'), 'no client reads the flag straight off the denied centres doc');
ok(ctx.includes("doc(db, 'settings', `${activeCentreId}__branchCreation`)"), 'the grant reaches the facility through the mirrored settings doc');
ok(ctx.includes('centreBranchCreation: boolean;'), 'the context exposes the flag');
ok(ctx.includes('activateBranches: () => Promise<void>;'), 'the context exposes activation');
ok(ctx.includes('centreBranchCreation,'), 'the provider value carries the flag');
ok(ctx.includes('activateBranches,'), 'the provider value carries activation');

// 5. The sidebar hides the section without the grant.
ok(sidebar.includes("...(centreBranchCreation ? [{ id: 'branches' as AdminSection, label: 'Branches', icon: Building2 }] : []),"), 'the Branches item is granted-only');
ok(!sidebar.includes("{ id: 'branches', label: 'Branches', icon: Building2 },"), 'no unconditional Branches item remains');
ok(roles.includes("'cms-editor', 'branches', 'admissions']"), 'roleAccess still governs who may open it once granted');

// 6. Activation: the facility's current setup becomes branch one.
ok(mgr.includes('{!centreBranchCreation ? ('), 'a revoked grant shows the guard screen');
ok(mgr.includes('Branch creation is not enabled'), 'the guard screen names the missing grant');
ok(mgr.includes('Activate branch creation'), 'the empty state offers activation');
ok(mgr.includes('Activating turns your facility&#x27;s current setup into branch one') || mgr.includes("turns your facility's current setup into branch one"), 'the activation card explains what happens');
ok(mgr.includes('onClick={activateNow}'), 'the activation button runs the flow');
ok(mgr.includes('disabled={activating}'), 'the activation button guards double clicks');
ok(mgr.includes('{!empty && ('), 'the Add-branch button is hidden until activation');
ok(!mgr.includes('onClick={openAdd}\n          className="flex items-center gap-2 px-4 py-2.5'), 'no stray unguarded add button at the old indentation');
ok(ctx.includes('const activateBranches = async () => {'), 'activation lives in the context');
ok(server.includes('if (!existing.empty) {'), 'activation runs only before any branch exists (server route, batch 327)');
ok(server.includes("name: String(cd.name || cd.centreName || 'Branch one')"), 'branch one takes the facility name (server route, batch 327)');
ok(server.includes("plan: 'free',"), 'branch one starts on the free plan (server route, batch 327)');
ok(server.includes('if (cd.logoUrl) branch.logoUrl = String(cd.logoUrl);'), 'branch one carries the facility logo (server route, batch 327)');
ok(server.includes('w.update(d.ref, { branchId: id })'), 'existing students and tutors are tagged to branch one (server route, batch 327)');
ok(server.includes("for (const coll of ['students', 'tutors'])"), 'the backfill covers students and tutors (server route, batch 327)');
ok(ctx.includes("title: 'Branches Activated'"), 'activation announces itself');

// 7. The rules keep their shape (no rules change in this batch).
ok(rules.includes('function isValidBranch(data)'), 'the branches rules validator still stands');
ok(rules.includes('match /branches/{branchId}'), 'the branches match block still stands');

// 8. The chain moved with the batch.
const b262 = readFileSync(join(root, 'src/components/tos/batch262.test.ts'), 'utf8');
ok(b262.includes('/Batch\\s*34[0-9]|Batch\\s*3[5-9][0-9]|Batch\\s*40[3-9]|Batch\\s*4[1-9][0-9]'), 'the horizon band starts past 330');
const b324 = readFileSync(join(root, 'src/components/tos/batch324.test.ts'), 'utf8');
ok(!b324.includes("{ id: 'branches', label: 'Branches', icon: Building2 }"), 'batch324 no longer pins the unconditional sidebar item');
ok(b324.includes("centreBranchCreation ? [{ id: 'branches' as AdminSection"), 'batch324 pins the granted-only sidebar item');
ok(b324.includes("!mgr.includes('Add your first branch')"), 'batch324 notes the manual first-branch card is gone');

console.log(`batch325: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.error('FAIL:', f)); process.exit(1); }
