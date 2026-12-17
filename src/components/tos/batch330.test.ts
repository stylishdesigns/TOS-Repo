// Batch 330: three mobile fixes on the admin dashboard and the header, plus
// the branch switch that actually switches.
//
// 1. Greeting card: the profile picture sits beside the greeting text at the
//    top on mobile and the rest of the card follows below it.
// 2. Mobile menu: the search bar is gone on mobile and the header icons pull
//    closer to the left, so the profile dropdown shows even when the branch
//    switcher is in the row. Facilities without branches keep their layout.
// 3. Branch switch: a switch re-enters the app through the branch's own
//    facility id. Every branch is its own centre behind the curtain: its own
//    lists, its own plan, its own branding, sharing the facility's single
//    subdomain. Staff land in their last signed-in branch.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
let pass = 0;
const fails: string[] = [];
const ok = (cond: any, msg: string) => { if (cond) pass += 1; else fails.push(msg); };
const src = (p: string) => readFileSync(join(root, p), 'utf8');

const routes = src('src/server/extendedRoutes.ts');
const tenant = src('src/server/tenantService.ts');
const ctx = src('src/context/AppContext.tsx');
const types = src('src/types.ts');
const dash = src('src/components/dashboard/DashboardOverview.tsx');
const nav = src('src/components/layout/TopNav.tsx');

// 1. Greeting card on mobile: avatar beside the greeting, content follows.
ok(dash.includes('relative w-11 h-11 sm:w-24 sm:h-24 shrink-0 rounded-full overflow-hidden'), 'greeting avatar is small on mobile, full size from sm up');
ok(dash.includes('relative z-10 flex items-start sm:items-center gap-3 sm:gap-5 px-4 py-4'), 'greeting row top-aligns on mobile and keeps the desktop row on larger screens');
ok(dash.includes('justify-start sm:justify-center'), 'greeting text, date and badges align left on mobile');
ok(dash.includes('text-left sm:text-center'), 'the snapshot line follows the new alignment');
ok(!dash.includes('w-20 h-20 sm:w-24'), 'the old oversized mobile avatar is gone');

// 2. Mobile menu: search hidden below md, icons pulled closer, switcher capped.
ok(nav.includes('relative hidden md:flex items-center bg-[#F8FAFC]'), 'the global search bar is hidden on mobile and stays on md+ screens');
ok(nav.includes('flex items-center space-x-2 md:space-x-4 shrink-0 ml-2 md:ml-4'), 'header icons sit closer to the left on mobile');
ok(nav.includes('max-w-[110px] md:max-w-[160px]'), 'the branch switcher caps its width on mobile so the profile dropdown fits');
ok(!nav.includes('relative flex items-center bg-[#F8FAFC]'), 'the old always-visible search bar is gone');

// 3. Branch switch: real hand-over through the branch's own centre id.
ok(routes.includes('const ensureBranchCentre'), 'the server provisions a branch centre the first time a branch is entered');
ok(routes.includes('isBranch: true'), 'a branch centre is marked as a branch');
ok(routes.includes('parentCentreId'), 'a branch centre records the facility it belongs to');
ok((routes.match(/cd\.isBranch && cd\.parentCentreId/g) || []).length >= 2, 'the roster and the switch both resolve the facility behind a branch centre');
ok(routes.includes("app.post('/api/centre/add-branch'"), 'adding a branch is a server job');
ok(routes.includes("planId: 'centre_free'"), 'every branch centre starts on the free plan');
ok(routes.includes('branchCentreId: centreId, // batch 330: branch one IS the facility itself'), 'branch one carries the facility id');
ok(routes.includes('branchCentreId,'), 'the switch answers with the branch facility id');
ok(routes.includes('role: membership.role'), 'the caller keeps their facility role on the branch centre');
ok(tenant.includes("if ((centre as any)?.isBranch) continue;"), 'the facility picker lists the facility, never its branches');
ok(ctx.includes("sessionStorage.setItem('tos_activeCentreId', targetCentreId)"), 'a switch re-enters through the branch facility id');
ok((ctx.match(/_activeBranchCentre_/g) || []).length >= 3, 'the last signed-in branch is remembered with its facility, entered on sign-in and cleared when stale');
ok(ctx.includes("authedFetch('/api/centre/add-branch'"), 'adding a branch goes through the server');
ok(ctx.includes('branchFacilityIdRef.current = String(data.facilityId'), 'the roster keeps the facility id even inside a branch');
ok(ctx.includes("branchCentreId: String(b.branchCentreId || '') || undefined"), 'roster branches carry their facility id');
ok(ctx.includes("localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${facilityId}`)"), 'switching back to branch one clears the branch memory');
ok(types.includes('branchCentreId?: string'), 'the Branch type carries the branch facility id');

// Chain guards.
ok(existsSync(join(root, 'src/components/tos/batch330.test.ts')), 'batch330 exists');
ok(!existsSync(join(root, 'src/components/tos/batch341.test.ts')), 'no batch number beyond 341 exists yet');
for (const f of ['batch320', 'batch321', 'batch322']) {
  const g = src(`src/components/tos/${f}.test.ts`);
  ok(g.includes("'batch340 is the newest chain file'"), `the ${f} guard rides the new chain end`);
}
const b262 = src('src/components/tos/batch262.test.ts');
ok(b262.includes('/Batch\\s*34[0-9]|Batch\\s*3[5-9][0-9]|Batch\\s*40[3-9]|Batch\\s*4[1-9][0-9]/'), 'the horizon band starts past 330');
const b325 = src('src/components/tos/batch325.test.ts');
ok(b325.includes("'/Batch\\\\s*34[0-9]|Batch\\\\s*3[5-9][0-9]|Batch\\\\s*40[3-9]|Batch\\\\s*4[1-9][0-9]'"), 'batch325 rides the moved horizon band');
const b329 = src('src/components/tos/batch329.test.ts');
ok(b329.includes('Batch\\\\\\\\s*34[0-9]'), 'batch329 rides the moved horizon band');
let newer = 0;
for (const f of ['src/server/extendedRoutes.ts', 'src/server/tenantService.ts', 'src/context/AppContext.tsx', 'src/components/dashboard/DashboardOverview.tsx', 'src/components/layout/TopNav.tsx', 'src/types.ts']) {
  const d = src(f);
  if (/Batch\s*33[1-9]|Batch\s*3[4-9][0-9]|Batch\s*40[3-9]|Batch\s*4[1-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 331+ refs');


// The switch splash: the device's remembered launch brand must be rebranded
// to the branch being entered before the reload, so the splash names the
// branch you are going into, never the facility you are leaving.
ok(ctx.includes("const rawBrand = localStorage.getItem('tos:launch-brand')"), 'the switch reads the remembered launch brand');
ok(ctx.includes('centreId: targetCentreId,'), 'the remembered brand re-points at the branch centre');
ok(ctx.includes("name: String(out?.branch?.name || name)"), 'the remembered brand carries the branch name');
ok(ctx.includes("accent: /^#[0-9a-fA-F]{6}$/.test(String(out?.branch?.accent || ''))"), 'the branch accent is used when the branch carries one');
ok(ctx.includes('the switch rebrands it to the branch being entered'), 'the rebrand intent is documented at the write');
ok(ctx.indexOf('centreId: targetCentreId,') !== -1 && ctx.indexOf('centreId: targetCentreId,') < ctx.indexOf('window.location.reload();'), 'the rebrand lands before the reload');

console.log(`batch330: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch330: checks complete`);
