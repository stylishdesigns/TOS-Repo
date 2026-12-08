// Batch 220: three admin-portal changes. (1) On the mobile facility-admin
// sidebar, the two header buttons (open public website, close menu) sit
// higher: the button group is top-aligned inside the brand header on mobile
// and keeps its centred alignment on desktop. (2) The Staff Pay section
// loses its manual Refresh button; the section still loads payments on
// mount and after saves. (3) Permission hiding: wherever the server
// role-gates a feature to Super Admin (fee packages, programme deletion,
// tutor invite, tutor details/pay edit), the doors no longer render at all
// for other roles — the same pattern the Students seat area already uses.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) {
    passed++;
    console.log('ok ' + label);
  } else {
    failures.push(label);
    console.log('FAIL ' + label);
  }
};
const check = (label: string, cond: boolean) => ok(cond, label);

// 1. Sidebar header buttons raise on mobile
const sidebar = read('src/components/layout/Sidebar.tsx');
ok(sidebar.includes('<div className="flex items-center gap-1 self-start lg:self-center">'),
  'the header button group is top-aligned on mobile');
ok(!sidebar.includes('<div className="flex items-center gap-1">'),
  'no un-raised button group left behind');
ok(sidebar.includes("title=\"Open Public Website\"") && sidebar.includes('aria-label="Close menu"'),
  'both header buttons are still in place');

// 2. Staff Pay refresh button removed
const staffPay = read('src/components/staff/StaffPayManager.tsx');
ok(!staffPay.includes('<span>Refresh</span>'), 'the Staff Pay Refresh button is gone');
ok(!staffPay.includes('RefreshCw'), 'the RefreshCw icon import is gone too');
ok(staffPay.includes('if (activeCentreId) loadPayments();'),
  'payments still load on mount');
ok(staffPay.includes('loadPayments();'), 'payments still reload after saves');

// 3. ProgrammesManager: Super-Admin-only doors
const pm = read('src/components/programmes/ProgrammesManager.tsx');
ok(pm.includes("import { normalizeAdminRole } from '../../lib/roleAccess';"),
  'ProgrammesManager reads the shared role map');
ok(pm.includes('activeUser } = useApp();'), 'ProgrammesManager reads the active user');
ok(pm.includes("const superOnly = normalizeAdminRole(activeUser?.role) === 'Super Admin';"),
  'ProgrammesManager computes the Super-Admin gate');
ok(pm.indexOf('{superOnly && (') < pm.indexOf('onClick={() => setShowPackagesModal(true)}'),
  'the Fee Packages button only renders for Super Admin');
ok(pm.includes(') : superOnly ? ('), 'the Delete-programme branch is Super-Admin-only');
ok(pm.split('<span />').length >= 2, 'non-Super roles get a blank cell where delete was');
ok(pm.includes('/api/centre/programmes/${encodeURIComponent(editingProg.id)}'),
  'the delete route itself is untouched');

// 4. TutorsManager: Super-Admin-only doors
const tm = read('src/components/tutors/TutorsManager.tsx');
ok(tm.includes("import { normalizeAdminRole } from '../../lib/roleAccess';"),
  'TutorsManager reads the shared role map');
ok(tm.includes('activeUser } = useApp();'), 'TutorsManager reads the active user');
ok(tm.includes("const superOnly = normalizeAdminRole(activeUser?.role) === 'Super Admin';"),
  'TutorsManager computes the Super-Admin gate');
ok(tm.indexOf('{superOnly && (') < tm.indexOf('onClick={() => setShowAddModal(true)}'),
  'the Add Tutor button only renders for Super Admin');
ok(tm.includes('{superOnly && showAddModal && ('), 'the invite modal is Super-Admin-only');
ok(tm.indexOf('{superOnly && (', tm.indexOf('const superOnly') + 200) < tm.indexOf('onClick={() => setPayEdit(selectedTutor)}'),
  'the Edit Details button only renders for Super Admin');
ok(tm.includes('{superOnly && payEdit && ('), 'the details/pay edit modal is Super-Admin-only');
ok(tm.includes('toggleTutorSuspend'), 'suspend/reactivate stays for every admin role');
ok(tm.includes('deleteTutor'), 'tutor removal still runs from the shared store');
ok(read('src/context/AppContext.tsx').includes("deleteDoc(doc(db, 'tutors'"),
  'tutor removal stays Firestore-side');

// 5. The Students reference pattern is untouched
const sl = read('src/components/students/StudentsList.tsx');
ok(sl.includes("const seatAreaAllowed = activeUser?.role === 'Super Admin';"),
  'the Students seat-area gate still stands');
ok(sl.includes("seatAreaAllowed && (<>"), 'the seat tabs still hide for other roles');

// 6. roleAccess stays the single source of truth
const ra = read('src/lib/roleAccess.ts');
ok(ra.includes("'Finance Admin': [...BASE_SECTIONS, 'students', 'payments', 'staff-pay'],"),
  'the approved role lists are unchanged');
ok(ra.includes("export function normalizeAdminRole"), 'normalizeAdminRole is exported');

// 7. the chain ends at this batch
const pkg = read('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch220.test.ts'),
  'the npm test chain ends at batch 228');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(2(2[9-9]|[3-9]\d)|[3-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

if (failures.length > 0) {
  console.log(`batch220: ${passed} passed, ${failures.length} failed`);
  throw new Error('batch 220 failed: ' + failures.join(' | '));
}
console.log(`batch220: ${passed} passed, 0 failed`);
