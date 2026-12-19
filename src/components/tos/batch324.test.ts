// Batch 324: the branch foundation, rebuilt to the owner's 14 Dec 2026 design
// (the approved mockup sheet). The Branch record carries a branch's own name,
// address, logo and accent colour, and every new branch starts on the Free
// Facility plan; the Branches section lives in the admin sidebar under
// SETTINGS, open to Super Admin and Facility Admin; the public website shows
// its locations section only when the facility actually has branches; and a
// fresh facility starts with no branches, the first one added becoming home
// for every record that carries no branch tag.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const types = readFileSync(join(root, 'src/types.ts'), 'utf8');
const initialData = readFileSync(join(root, 'src/initialData.ts'), 'utf8');
const ctx = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const roles = readFileSync(join(root, 'src/lib/roleAccess.ts'), 'utf8');
const t83 = readFileSync(join(root, 'src/components/tos/batch83.test.ts'), 'utf8');
const mgr = readFileSync(join(root, 'src/components/branches/BranchesManager.tsx'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
const sidebar = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
const site = readFileSync(join(root, 'src/components/public/PublicWebsite.tsx'), 'utf8');
const rules = readFileSync(join(root, 'tos-firestore.rules'), 'utf8');

// 1. The Branch record follows the owner's design.
const branchBlock = types.slice(types.indexOf('export interface Branch'), types.indexOf('export interface Branch') + 800);
ok(branchBlock.includes('name: string;'), 'branch keeps a name');
ok(branchBlock.includes('address: string;'), 'branch keeps an address');
ok(branchBlock.includes('logoUrl?: string;'), 'branch carries its own logo');
ok(branchBlock.includes('accent?: string;'), 'branch carries its own accent colour');
ok(branchBlock.includes('plan?: string;'), 'branch carries its own plan');
ok(branchBlock.includes('createdAt?: number;'), 'branch carries createdAt for the default-home rule');
ok(branchBlock.includes('state?: string;'), 'legacy state stays optional for old documents');
ok(!branchBlock.includes('capacity: number;'), 'the old required capacity is gone');

// 2. A fresh facility starts with no branches.
ok(initialData.includes('export const INITIAL_BRANCHES: Branch[] = [];'), 'INITIAL_BRANCHES is empty');

// 3. addBranch writes the free plan and keeps the rules validator happy.
ok(ctx.includes("Batch 324: branches follow the owner's design"), 'addBranch carries its marker');
ok(ctx.includes("plan: String(out?.branch?.plan || 'free')"), 'new branches start on the free plan');
ok(ctx.includes("state: branchData.state || ''"), 'state rides along empty for the Firestore rules');
ok(ctx.includes("subtitle: newBranch.address ? `Address: ${newBranch.address}` : 'New branch added'"), 'the activity log cites the address, not the old coordinator line');

// 4. Facility Admin carries the owner's branch powers (ruling, 14 Dec 2026).
ok(roles.includes("'cms-editor', 'branches', 'admissions']"), 'Facility Admin sees Branches');
ok(roles.includes('branch powers'), 'roleAccess notes the owner ruling');
ok(t83.includes("'cms-editor', 'branches', 'admissions']));"), 'the batch83 pin carries the amendment');

// 5. The section renders per the mockup.
ok(mgr.includes('Free Facility'), 'the plan chip reads Free Facility');
ok(!mgr.includes('Add your first branch'), 'no manual first-branch card: activation creates branch one (batch 325 rework)');
ok(!mgr.includes('becomes home for every student and staff member'), 'the old empty-state copy is gone (batch 325 rework)');
ok(mgr.includes('Starts on the Free plan'), 'the add tile names the free start');
ok(mgr.includes('shrinkImage(file, 320)'), 'the logo goes through the shared image shrinker');
ok(mgr.includes('ACCENTS'), 'accent swatches come from the shared palette');
ok(mgr.includes('New branches start on the'), 'the add form carries the free-plan note');
ok(!mgr.includes('capacity'), 'the old capacity field is gone');
ok(!mgr.includes("'All' | 'Active' | 'Pending'"), 'the old status tabs are gone');
ok(mgr.includes('defaultBranchId'), 'the default-home rule lives in the section');

// 6. Wired into the portal.
ok(app.includes("import('./components/branches/BranchesManager')"), 'App lazy-loads the Branches section');
ok(app.includes("adminSection === 'branches' && <BranchesManager />"), 'App renders Branches');
ok(sidebar.includes("centreBranchCreation ? [{ id: 'branches' as AdminSection, label: 'Branches', icon: Building2 }] : []"), 'the sidebar lists Branches only when the TOS admin granted it');

// 7. The public website shows locations only when branches exist.
ok(site.includes('branches.length > 0 && ('), 'the campuses section is guarded');

// 8. The rules keep their shape (no rules change in this batch).
ok(rules.includes('function isValidBranch(data)'), 'the branches rules validator still stands');
ok(rules.includes('match /branches/{branchId}'), 'the branches match block still stands');

console.log(`batch324: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.error('FAIL:', f)); process.exit(1); }
