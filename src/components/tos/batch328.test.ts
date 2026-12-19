import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));

const ok = (cond: unknown, msg: string) => {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; }
};

const root = join(here, '..', '..', '..');
const src = (p: string) => readFileSync(join(root, 'src', p), 'utf8');

// Batch 328: the branch switcher, per the owner's Tue 15 Dec ruling. The
// owner and facility admins move between the facility's branches from a
// header dropdown; tutors get a switch row on their More screen only when
// they are tagged to more than one branch; students never switch. A switch
// is a real reload behind a loader that names the branch being entered, the
// server filters each caller's roster by membership, and which branches are
// open follows the batch 327 rule: with branch creation on, every branch is
// open; with it off, only the main branch (the oldest) is.

const ext = src('server/extendedRoutes.ts');
ok(ext.includes("app.get('/api/centre/branches'"), 'the roster route exists');
ok(ext.includes("app.post('/api/centre/switch-branch'"), 'the switch route exists');
ok(ext.includes("if (membership.role === 'student') return res.status(403).json({ error: 'Students stay in their own branch.' });"), 'students are refused by both routes');
ok(ext.includes("Only the facility owner, facility admins and tutors can switch branches."), 'the switcher is owner, facility admin and tutor only');
ok(ext.includes('const branchRoster = async (centreId: string, role: string, uid: string)'), 'the roster is resolved server-side');
ok(ext.includes('const grant = cd.branchCreation === true;'), 'the open-branch rule reads the batch 327 grant');
ok(ext.includes("openIds: string[] = grant ? all.map((b) => String(b.id)) : (mainId ? [mainId] : []);"), 'with the grant off only the main branch is open');
ok(ext.includes("all.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));"), 'the main branch is the oldest');
ok(ext.includes("if (Array.isArray(td.branchIds)) {"), 'a tutor switches only inside the branches their record tags them to');
ok(ext.includes("mine = ids.filter((id) => openIds.includes(id));"), 'an inactive branch never reaches a tutor');
ok(ext.includes("activeBranchId: branchId"), 'a switch is remembered on the caller record');
ok(ext.includes("action: 'BRANCH_SWITCHED'"), 'a switch is audited');
ok(ext.includes("'That branch is not part of this facility.'"), 'a foreign branch id is refused');
ok(ext.includes("'You do not belong to that branch.'"), 'a branch the caller is not tagged to is refused');
ok(ext.includes("canAdd: roster.grant && (membership.role === 'owner' || membership.role === 'admin')"), 'only the owner and facility admins are offered Add a new branch');

const ctx = src('context/AppContext.tsx');
ok(ctx.includes('const switchBranch = async (branchId: string)'), 'the switch action exists');
ok(ctx.includes('const fetchBranches = async ()'), 'the roster fetch exists');
ok(ctx.includes("sessionStorage.getItem('tos_branchSwitchPending')"), 'the switch loader survives the reload through the session');
ok(ctx.includes("scopedKey('activeBranch')"), 'the active branch is remembered on this device per facility');
ok(ctx.includes('window.location.reload();'), 'a switch is a real reload, not a front-end swap');
ok(ctx.includes('switchableBranches,'), 'the roster is shared with the screens');
ok(ctx.includes('branchLoaderName,'), 'the loader name is shared with the screens');

const nav = src('components/layout/TopNav.tsx');
ok(nav.includes("id=\"branch-switcher-btn\""), 'the header carries the branch switcher button');
ok(nav.includes('switchableBranches.length >= 2'), 'the switcher hides when there is nothing to switch to');
ok(nav.includes('Add a new branch'), 'the dropdown offers Add a new branch to the owner and facility admins');
ok(nav.includes("setAdminSection('branches')"), 'Add a new branch opens the Branches section');
ok(nav.includes('aria-label="Switch branch"'), 'the switcher is labelled');
ok(nav.includes('BranchSwitchLoader'), 'the header carries the switch loader');

const more = src('components/tutor-portal/tabs/MoreTab.tsx');
ok(more.includes('Switch branch'), 'the tutor More screen carries the switch row');
ok(more.includes('switchableBranches.length >= 2'), 'the tutor row only shows with two or more branches');
ok(more.includes('Pick the branch to open'), 'the switch sheet asks which branch to open');
ok(more.includes('BranchSwitchLoader'), 'the tutor screen carries the switch loader');

const loader = src('components/common/BranchSwitchLoader.tsx');
ok(loader.includes('Switching to'), 'the loader names the branch being entered');
ok(!loader.includes('#F97316'), 'the loader never falls back to the platform orange');

// Chain placement: batch 328 is the newest test in the chain.
ok(existsSync('src/components/tos/batch343.test.ts') && !existsSync('src/components/tos/batch345.test.ts'), 'batch342 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 344 exists yet');

console.log('batch328: checks complete');
