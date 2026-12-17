import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));

const ok = (cond: unknown, msg: string) => {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; }
};

const root = join(here, '..', '..', '..');
const src = (p: string) => readFileSync(join(root, 'src', p), 'utf8');

// Batch 327: two moves on the branch story, both from the owner's evening
// ruling of 14 Dec 2026. (1) The TOS admin's Branch creation card becomes a
// toggle. On: the facility is granted branch creation and, once activated,
// runs its branches. Off: the facility returns to its main branch — the other
// branches go inactive, never deleted — and their students and tutors cannot
// sign in until the grant returns; they are told to contact the admin of
// their facility. Main-branch members and facility-level accounts keep
// access. (2) The "Activate branch creation" button never responded because
// the client path read centres/{id} directly, which the catch-all Firestore
// rule denies to every facility client. Activation now runs on the server: a
// new /api/centre/activate-branches route reads the centre record, creates
// branch one (facility's own name, logo and accent, free plan) and backfills
// every existing student and tutor. The gate lives in tenantService, at the
// door of both entry paths (fresh sign-in and session resume), fail-open on
// lookup errors so a failed read can never lock a member out.

// ---- Chain guard: batch 327 is the newest chain file ----
ok(existsSync('src/components/tos/batch339.test.ts') && !existsSync('src/components/tos/batch340.test.ts'), 'batch339 is the newest chain file');

// ---- The server-side activation route ----
const server = src('server/extendedRoutes.ts');
ok(server.includes("app.post('/api/centre/activate-branches'"), 'activation is a server route');
ok(server.includes("await requireMembership(caller, centreId, ['owner', 'admin']);"), 'only the facility owner or admin can activate');
ok(server.includes("if (cd.branchCreation !== true) return res.status(403).json({ error: 'Branch creation is not enabled for your facility yet"), 'activation is refused while the grant is off');
ok(server.includes('already: true'), 're-activating returns the existing main branch instead of a duplicate');
ok(server.includes("name: String(cd.name || cd.centreName || 'Branch one')"), 'branch one carries the facility name');
ok(server.includes("plan: 'free'"), 'branch one starts on the free plan (the 14 Dec ruling)');
ok(server.includes("for (const coll of ['students', 'tutors'])"), 'existing students and tutors are backfilled with the branch id');
ok(server.includes("w.update(d.ref, { branchId: id })"), 'the backfill writes branchId on each record');
ok(server.includes("action: 'BRANCHES_ACTIVATED'"), 'activation is audited');
ok(server.includes("const t = Number(d.get('createdAt') || 0) || Number.POSITIVE_INFINITY;"), 'the main branch is the oldest, by createdAt');

// ---- The inactive-branch login gate ----
const tenant = src('server/tenantService.ts');
ok(tenant.includes('async function assertBranchOpenFor('), 'the branch gate helper exists');
ok((tenant.match(/await assertBranchOpenFor\(/g) || []).length === 2, 'the gate runs on both entry paths (sign-in and session resume)');
ok(tenant.includes("if (role !== 'student' && role !== 'tutor') return;"), 'only students and tutors are gated; facility-level accounts stay open');
ok(tenant.includes("if (!centre || (centre as any).branchCreation === true) return;"), 'the gate steps aside the moment the grant returns');
ok(tenant.includes('blocked = false; // a lookup failure is never an access ruling'), 'a failed lookup never locks a member out');
ok(tenant.includes("throw httpError(403, 'Your branch is currently inactive. Please contact the admin of your facility to get back in.');"), 'the blocked member gets the simple contact-the-admin message');
ok(tenant.includes("const t = Number(d.get('createdAt') || 0) || Number.POSITIVE_INFINITY;"), 'the gate resolves the main branch the same way: oldest createdAt');
ok(tenant.includes('if (mainId && branchId !== mainId) blocked = true;'), 'only members of a non-main branch are blocked');
ok(tenant.includes('if (!bs.empty) {'), 'a facility with no branch records locks nobody out');

// ---- The toggle in the TOS console ----
const tosCentres = src('components/tos/TosCentres.tsx');
ok(tosCentres.includes('role="switch"'), 'the Branch creation grant is now a toggle switch');
ok(tosCentres.includes('aria-checked={!!centre.branchCreation}'), 'the toggle reflects the facility state');
ok(tosCentres.includes("centre.branchCreation ? 'bg-emerald-500' : 'bg-slate-600'"), 'the toggle paints on and off states');
ok(tosCentres.includes("centre.branchCreation ? 'translate-x-5' : 'translate-x-0'"), 'the toggle knob slides');
ok(tosCentres.includes("doAction('set-branch-creation', { branchCreation: !(centre as any).branchCreation })"), 'the toggle still drives the server-side grant');
ok(!tosCentres.includes("'Granted' : 'Not granted'"), 'the old granted/not-granted button is gone');
ok(tosCentres.includes('any other branch goes inactive'), 'the card copy explains the off behaviour');
ok(tosCentres.includes('returns to its main'), 'the card copy names the return to the main branch');
ok(tosCentres.includes('Nothing is deleted'), 'the card copy promises no data loss');

// ---- Activation through the server, never through the denied read ----
const ctx = src('context/AppContext.tsx');
ok(ctx.includes("authedFetch('/api/centre/activate-branches'"), 'activation calls the server route');
ok(ctx.includes('Select your facility before activating branches.'), 'activation names a missing facility instead of failing silently');
ok(ctx.includes('Your facility setup is already branch one.'), 'an already-activated facility gets a clear answer');
ok(!ctx.includes("getDoc(doc(db, 'centres', activeCentreId))"), 'the denied centres-doc read that killed the button is gone');
ok(ctx.includes('const activateBranches = async () => {'), 'activation still lives in the context');

// ---- The batch 325 guard follows the toggle ----
const b325 = src('components/tos/batch325.test.ts');
ok(b325.includes('role="switch"'), 'the batch 325 guard checks the toggle, not the old button');

console.log('batch327: checks complete');
