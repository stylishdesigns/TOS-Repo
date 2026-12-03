/**
 * Batch 116 checks: fee packages. A facility can set a discounted tuition
 * for students who sit an exact set of two or more exam programmes together:
 * the admin ticks the programmes beside Add Exam Programs, sees the running
 * total of their fees, and sets the package price. Students on that exact
 * set see and pay the package price everywhere a fee shows, on the student
 * dashboards, in the admin lists and in the manual payment flows, with the
 * number of programmes shown as they pay.
 * Run: npx tsx src/components/tos/batch116.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

let passed = 0;
function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
}

// --- 1. the data model lives in types, never hard-coded ---
{
  const types = read('src/types.ts');
  check('types: ProgrammePackage interface exists', types.includes('export interface ProgrammePackage') && types.includes('programmeIds: string[];') && types.includes('packagePrice: number;'));
}

// --- 2. fees: the live read prices a multi-programme student ---
{
  const fees = read('src/lib/fees.ts');
  check('fees: resolveStudentFee accepts packages', fees.includes('packages: ProgrammePackage[] = []'));
  // Batch 120 realignment: the fee sum now prices only programmes that resolve to an ACTIVE status, so the sum line is the resolved reduce.
  check('fees: exact-set match before the fee sum', fees.indexOf('const matched = matchProgrammePackage(activeSet, packages);') < fees.indexOf('const sum = resolved.reduce('));
  check('fees: multi-programme students only, two or more', fees.includes('set.length > 1'));
  check('fees: feeOverride still wins over packages', fees.indexOf('feeOverride') < fees.indexOf('matchProgrammePackage('));
  check('fees: resolveStudentBalance passes packages through', fees.includes('resolveStudentFee(student, programmes, packages)'));
  check('fees: studentProgrammeCount exists for the fee displays', fees.includes('export const studentProgrammeCount'));
  check('fees: match is order-independent (sorted set key)', fees.includes(".sort().join('|')"));
  // Batch 120 realignment: the single-programme path is one resolved read now (same rule it always followed), with the stored copy as the no-fee-set fallback.
  check('fees: single-programme legacy path untouched', fees.includes('const sum = resolved.reduce(') && fees.includes('return Number(student.totalFee || 0);'));
  check('fees: package read is live, not stored on the student', !fees.includes('student.packagePrice'));
}

// --- 3. server: facility-scoped package routes with validation ---
{
  const server = read('src/server/extendedRoutes.ts');
  check('server: GET list is facility-scoped', server.includes("app.get('/api/centre/programme-packages', requireAdminRole(['Super Admin'])"));
  check('server: POST is membership-guarded', server.includes("app.post('/api/centre/programme-packages', requireAdminRole(['Super Admin'])") && server.includes("requireMembership(caller, centreId, ['owner', 'admin'])"));
  check('server: PATCH edits an existing package', server.includes("app.patch('/api/centre/programme-packages/:id'"));
  check('server: DELETE removes a package', server.includes("app.delete('/api/centre/programme-packages/:id'"));
  check('server: at least two programmes per package', server.includes('A package needs at least two exam programmes.'));
  check('server: at most eight programmes', server.includes('A package can hold at most eight exam programmes.'));
  check('server: programmes must be ACTIVE, re-read from the facility', server.includes('Every ticked programme must be an active exam programme of this facility.'));
  check('server: package price must sit below the total', server.includes('The package price must be below the total fee of the ticked programmes.'));
  check('server: duplicate set refused', server.includes('A package for that exact set of programmes already exists.'));
  check('server: names and total re-derived server-side', server.includes('programmeNames: picked.map((p) => p.name),'));
  check('server: every portal reads the packages', server.includes("app.get('/api/public/programme-packages'"));
  check('server: public read is centre-scoped', server.includes("collection('programmePackages').where('centreId', '==', resolvedCentreId)"));
}

// --- 4. the admin panel beside Add Exam Programs ---
{
  const pm = read('src/components/programmes/ProgrammesManager.tsx');
  check('manager: Fee Packages button sits beside Add Exam Programs', pm.indexOf('<span>Add Exam Programs</span>') < pm.indexOf('<span>Fee Packages</span>'));
  check('manager: the modal mounts with the facility programmes and id', pm.includes('programmes={programmes}') && pm.includes('centreId={activeCentreId}') && pm.includes('<FeePackagesModal'));
  const modal = read('src/components/programmes/FeePackagesModal.tsx');
  check('modal: ticks only ACTIVE programmes', modal.includes("programmes.filter((p) => p.status === 'Active')"));
  check('modal: running total shown live while ticking', modal.includes('const runningTotal = activeProgrammes') && modal.includes('Total tuition'));
  check('modal: discounted price field', modal.includes('Package price students pay'));
  check('modal: client guard mirrors the server (two or more)', modal.includes('Tick at least two exam programmes.'));
  check('modal: client guard mirrors the server (below the total)', modal.includes('The package price must be below the total fee of the ticked programmes.'));
  check('modal: saved packages list with total and price', modal.includes('line-through') && modal.includes('for students on this set'));
  check('modal: edit and remove per package', modal.includes('startEdit') && modal.includes('Confirm'));
}

// --- 5. every fee display reads the packages ---
{
  const home = read('src/components/student-portal/tabs/HomeTab.tsx');
  check('student home: fee reads packages', home.includes('resolveStudentFee(student, programmes || [], packages)'));
  const profile = read('src/components/student-portal/tabs/ProfileTab.tsx');
  check('student profile: fee reads packages', profile.includes('resolveStudentFee(student, programmes, packages)'));
  check('student profile: the count shows by the pay button', profile.includes('Tuition covers {programmeCount} exam programmes'));
  check('student profile: the pay modal names the count', profile.includes('Paying for {programmeCount} exam programmes'));
  const more = read('src/components/student-portal/tabs/MoreTab.tsx');
  check('student fees view: fee reads packages', more.includes('resolveStudentFee(student, programmes, packages)'));
  check('student fees view: the count shows on the fees modal', more.includes("exam programmes` : ''}"));
  const list = read('src/components/students/StudentsList.tsx');
  check('admin list: balances read packages', list.includes('resolveStudentBalance(st, programmes, packages)'));
  const finance = read('src/components/finance/FinanceManager.tsx');
  check('finance: fees and balances read packages', finance.includes('resolveStudentFee(st, programmes, packages)') && finance.includes('resolveStudentBalance(st, programmes, packages)'));
  const detail = read('src/components/modals/StudentDetailModal.tsx');
  check('student detail: manual payment amount reads packages', detail.includes('resolveStudentFee(selectedStudent, programmes, packages)'));
  check('student detail: the count shows as the admin pays', detail.includes('exam programmes priced together'));
}

// --- 6. the loader keeps a failed read from pricing anyone wrong ---
{
  const hook = read('src/lib/programmePackages.ts');
  check('loader: centre-scoped public read', hook.includes('/api/public/programme-packages?centreId='));
  check('loader: empty or failed load resolves to no packages', hook.includes('setPackages([])') && hook.includes('setPackages(next)'));
}

console.log(`ok  batch116: ${passed} checks passed`);
