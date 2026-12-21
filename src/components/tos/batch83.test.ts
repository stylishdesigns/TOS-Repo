/**
 * Batch 83: role-based admin section access.
 * The approved per-role section lists are enforced in four places that must
 * stay in step: this shared map, the portal (sidebar, section guard, render
 * belt), the server (permissions answer + route gates) and the Firestore
 * rules file the owner publishes. These checks pin each piece to the map.
 */
import { readFileSync } from 'fs';
import { allowedSectionsFor, isSectionInList, normalizeAdminRole, ROLE_SECTIONS } from '../../lib/roleAccess';

let failures = 0;
const check = (name: string, ok: boolean) => { if (!ok) { failures++; console.error('FAIL:', name); } };

// The approved lists (owner, 30 Nov 2026; 'branches' joined Facility Admin on 14 Dec 2026).
check('super admin sees everything', JSON.stringify(ROLE_SECTIONS['Super Admin']) === JSON.stringify([
  'dashboard', 'overview', 'students', 'subjects', 'admissions', 'tutors', 'programmes', 'timetable',
  'attendance', 'results', 'cbt', 'cbt-mock', 'resources', 'payments', 'announcements', 'chat', 'website',
  'cms-editor', 'branches', 'settings', 'account', 'profile', 'staff-roles', 'staff-pay', 'parent-portal',
  'student-portal', 'tutor-portal']));
check('facility admin list', JSON.stringify(ROLE_SECTIONS['Facility Admin']) === JSON.stringify([
  'dashboard', 'overview', 'account', 'profile', 'students', 'tutors', 'subjects', 'programmes', 'timetable',
  'attendance', 'results', 'cbt', 'cbt-mock', 'resources', 'announcements', 'chat', 'website', 'cms-editor', 'branches', 'admissions']));
check('secretary list', JSON.stringify(ROLE_SECTIONS['Admin Secretary']) === JSON.stringify([
  'dashboard', 'overview', 'account', 'profile', 'students', 'timetable', 'attendance', 'payments', 'chat', 'admissions']));
check('finance list', JSON.stringify(ROLE_SECTIONS['Finance Admin']) === JSON.stringify([
  'dashboard', 'overview', 'account', 'profile', 'students', 'payments', 'staff-pay']));
check('tutor list', JSON.stringify(ROLE_SECTIONS['Tutor']) === JSON.stringify(['dashboard', 'overview', 'account', 'profile']));

// Legacy spellings normalize the same way everywhere.
check('legacy super admin', normalizeAdminRole('Super Administrator') === 'Super Admin');
check('legacy accountant', allowedSectionsFor('Accountant').includes('staff-pay'));
check('legacy admission officer', allowedSectionsFor('Admission Officer').includes('payments'));
check('unknown role fails closed', !allowedSectionsFor('Mystery Role').includes('payments'));

// The client-side list guard.
check('secretary may open payments', isSectionInList(ROLE_SECTIONS['Admin Secretary'], 'payments'));
check('facility admin may not open payments', !isSectionInList(ROLE_SECTIONS['Facility Admin'], 'payments'));
check('facility admin may not open staff pay', !isSectionInList(ROLE_SECTIONS['Facility Admin'], 'staff-pay'));
check('finance may not open staff roles', !isSectionInList(ROLE_SECTIONS['Finance Admin'], 'staff-roles'));
check('nothing locks before the list lands', isSectionInList([], 'payments'));
check('portal switches are not sections', isSectionInList(['dashboard'], 'student-portal'));

// The portal is wired to the list, not to raw role strings.
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
check('app asks the server for permissions', ctx.includes("fetch('/api/admin/permissions'"));
check('section change refuses a forbidden section', ctx.includes("Your role doesn't include that section."));
check('app exposes the list to components', ctx.includes('adminAllowedSections,'));
const sidebar = readFileSync('src/components/layout/Sidebar.tsx', 'utf8');
check('sidebar filters by the list', sidebar.includes('visibleNavGroups') && sidebar.includes('isSectionInList(adminAllowedSections, item.id)'));
const topnav = readFileSync('src/components/layout/TopNav.tsx', 'utf8');
check('topnav filters notifications by the list', topnav.includes('isSectionInList(adminAllowedSections, n.section)'));
const app = readFileSync('src/App.tsx', 'utf8');
check('forbidden section renders the overview instead', app.includes('!sectionAllowed && <DashboardOverview />'));
check('render chain is gated', app.includes("sectionAllowed && adminSection === 'settings'"));

// The server answers from the staff record and role-gates the sensitive routes.
const er = readFileSync('src/server/extendedRoutes.ts', 'utf8');
check('permissions endpoint exists', er.includes("'/api/admin/permissions'"));
check('route gates installed', (er.match(/requireAdminRole\(/g) || []).length >= 6);
check('staff payments gated', er.includes("app.post('/api/centre/staff-payments', requireAdminRole(['Super Admin', 'Finance Admin'])"));
check('staff invite super-only', er.includes("app.post('/api/centre/staff/invite', requireAdminRole(['Super Admin'])"));
const srv = readFileSync('server.ts', 'utf8');
check('payment confirm allows secretary + finance', srv.includes('requireAdminRole(["Super Admin", "Finance Admin", "Admin Secretary"])'));
const roles = readFileSync('src/server/adminRoles.ts', 'utf8');
check('server reads the admins record', roles.includes("collection('admins')"));
check('tos claim passes', roles.includes('tosClaim'));

// The seat control room is owner-only, client blank + server refused.
const sl = readFileSync('src/components/students/StudentsList.tsx', 'utf8');
check('seat area blanks for non-owners', sl.includes("const seatAreaAllowed = activeUser?.role === 'Super Admin'"));
check('seat tabs hidden for non-owners', sl.includes('{seatAreaAllowed && (<>'));
check('seat panels gated', sl.includes("seatAreaAllowed && activeViewTab === 'seats'"));
check('seat plan route owner-only', er.includes("app.get('/api/centre/seats/plan', requireAdminRole(['Super Admin'])"));
check('seat history route owner-only', er.includes("app.get('/api/centre/seats/payment-history', requireAdminRole(['Super Admin'])"));
const srvTs = srv;
check('seat switch/assign owner-only', srvTs.includes('app.post("/api/centre/seats/seat-switch", requireAdminRole(["Super Admin"])'));
check('no repeated popups', ctx.includes('toastDedupe.sig === sig'));

// The rules file the owner publishes carries the same enforcement.
const rules = readFileSync('firestore.rules', 'utf8');
check('rules read the role', rules.includes('function adminRole()'));
check('rules know the super admin', rules.includes('function isSuperAdmin()'));
check('staff list read: super + finance only', rules.includes("'Finance Admin', 'Accountant'"));
check('staff writes super-only', rules.includes('&& isSuperAdmin()'));
check('self-edit keeps role fixed', rules.includes("incoming().get('role', '') == existing().get('role', '')"));

if (failures) { console.error(`${failures} batch83 check(s) failed`); process.exit(1); }
console.log('batch83 role access: all checks pass');
