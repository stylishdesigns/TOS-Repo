/**
 * Batch 100: login error readability in the facility dark skin, permanent
 * student delete, seat-based fee balance, "available" username copy, busy
 * enrol button, and students minting as Invited until their first sign-in
 * completes.
 */
import { buildStudentInviteDoc } from '../../server/studentInvite';
import { seatFeeBalance } from '../../lib/fees';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');
const studentsList = read('src/components/students/StudentsList.tsx');
const authPortal = read('src/components/auth/AuthPortal.tsx');
const detailModal = read('src/components/modals/StudentDetailModal.tsx');
const appContext = read('src/context/AppContext.tsx');
const routes = read('src/server/extendedRoutes.ts');
const provisioning = read('src/server/provisioning.ts');
const overview = read('src/components/dashboard/DashboardOverview.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// Invited until first login
const inviteDoc = buildStudentInviteDoc(
  {
    name: 'Test Student', email: 't@example.com', dob: '2010-01-01', gender: 'Male',
    state: 'Lagos', phone: '08012345678', address: '', parentName: 'P', parentWhatsApp: '08012345678',
    programmeId: 'p1', programmeName: 'JAMB Intensive', branchName: 'Main', department: 'Science',
    subjects: ['English'], courseOfStudy: '', universityChoice: '', totalFee: 50000,
  } as any,
  'uid-1', 'centre-1', 'SID-1'
);
ok('manually enrolled student mints as Invited', inviteDoc.status === 'Invited');
ok('invited student still proves control via the temp password', inviteDoc.hasChangedPassword === false && inviteDoc.emailVerified === true);
ok('first-login flip already handles Invited -> Active', provisioning.includes("staffData.status === 'Invited' ? { status: 'Active' }"));

// Fee balance counts only students holding a RUNNING seat. Membership
// flags can drift (a student reads active while sitting on no seat), so
// the live seat docs are the truth: an active seat with no student on it
// counts nothing, and a seatless student owes the facility nothing.
const seats = [
  { id: 's1', status: 'active', studentUid: 'uid-a' },
  { id: 's2', status: 'active', studentUid: '' },
  { id: 's3', status: 'available', studentUid: '' },
];
const students = [
  { uid: 'uid-a', paidAmount: 0, programmeName: 'JAMB' },
  { uid: 'uid-b', paidAmount: 0, programmeName: 'JAMB' },
  { uid: 'uid-c', paidAmount: 0, programmeName: 'JAMB' },
];
const programmes: any[] = [{ id: 'p1', name: 'JAMB', fee: 50000 }];
const balance = seatFeeBalance(students, programmes, seats);
ok('fee balance sums running-seat holders only', balance === 50000);
ok('an empty running seat counts nothing', balance === 50000);
ok('no seat pool loaded means no total', Number.isNaN(seatFeeBalance(students, programmes, undefined)));
ok('seatless students owe nothing even when memberships read active',
  seatFeeBalance(students, programmes, [{ status: 'available', studentUid: '' }]) === 0);

// Source checks: the six user-visible fixes exist
ok('username copy reads available, not free', studentsList.includes('That username is available.') && !studentsList.includes('That username is free.'));
ok('enrol button shows a busy state', studentsList.includes('Enrolling...') && studentsList.includes('disabled={enrolling}'));
ok('Invited appears in the status filter', studentsList.includes("{ value: 'Invited', label: 'Invited' }"));
ok('fee card shows a dash while the seat pool loads', studentsList.includes("Number.isNaN(feeBalanceValue) ? '—'"));
ok('dark-skin login error text is theme-aware', authPortal.includes("color: darkSkin ? '#f8fafc' : '#1e293b'"));
ok('dark-skin notice banner is theme-aware', authPortal.includes("darkSkin ? { color: '#fcd34d' }"));
ok('delete endpoint is owner/admin only', routes.includes("app.post('/api/centre/students/delete'") && routes.includes("await requireMembership(caller, centreId, ['owner', 'admin']);"));
ok('delete removes the student record itself', routes.includes("await adminDb.collection('students').doc(studentUid).delete();"));
ok('delete releases seats via the switch-off banking', routes.includes("seatId: seatDoc.id,\n            active: false,"));
ok('login account is deleted only on the last membership', routes.includes("otherMemberships === 0"));
ok('context exposes deleteStudentPermanently', appContext.includes('deleteStudentPermanently'));
ok('detail modal has a confirm-gated delete', detailModal.includes('Delete permanently') && detailModal.includes('confirmDelete'));

console.log(`batch100: ${passed} checks passed`);

// Batch 101 source checks: the overview speaks the seat-holder basis
ok('overview fee total uses seat holders', overview.includes('seatFeeBalance(students, programmes as any, seatsSummary?.seats)'));
ok('overview fee shows a dash while the pool loads', overview.includes('Number.isNaN(totalOutstanding)'));
ok('overview seat card counts running seats, not members', overview.includes("filter((s) => s.status === 'active' && s.studentUid).length"));
ok('overview seat card no longer shows a Lead chip', !overview.includes("seatsSummary?.tier === 'lead'"));
