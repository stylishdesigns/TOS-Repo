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

// Fee balance counts only seat holders
const seats = { 'uid-a': { status: 'active' }, 'uid-b': { status: 'off' } };
const students = [
  { uid: 'uid-a', paidAmount: 0, programmeName: 'JAMB' },
  { uid: 'uid-b', paidAmount: 0, programmeName: 'JAMB' },
];
const programmes: any[] = [{ id: 'p1', name: 'JAMB', fee: 50000 }];
const balance = seatFeeBalance(students, programmes, seats);
ok('fee balance sums seat holders only', balance === 50000);
ok('no seat pool loaded means no total', Number.isNaN(seatFeeBalance(students, programmes, undefined)));

// Source checks: the six user-visible fixes exist
ok('username copy reads available, not free', studentsList.includes('That username is available.') && !studentsList.includes('That username is free.'));
ok('enrol button shows a busy state', studentsList.includes('Enrolling...') && studentsList.includes('disabled={enrolling}'));
ok('Invited appears in the status filter', studentsList.includes("{ value: 'Invited', label: 'Invited' }"));
ok('fee card shows a dash while the seat pool loads', studentsList.includes("Number.isNaN(feeBalanceValue) ? '—'"));
ok('dark-skin login error text is theme-aware', authPortal.includes("color: darkSkin ? '#f8fafc' : '#1e293b'"));
ok('dark-skin notice banner is theme-aware', authPortal.includes("darkSkin ? { color: '#fcd34d' }"));
ok('delete endpoint is owner/admin only', routes.includes("app.post('/api/centre/students/delete'") && routes.includes("await requireMembership(caller, centreId, ['owner', 'admin']);"));
ok('delete releases seats via the switch-off banking', routes.includes("seatId: seatDoc.id,\n            active: false,"));
ok('login account is deleted only on the last membership', routes.includes("otherMemberships === 0"));
ok('context exposes deleteStudentPermanently', appContext.includes('deleteStudentPermanently'));
ok('detail modal has a confirm-gated delete', detailModal.includes('Delete permanently') && detailModal.includes('confirmDelete'));

console.log(`batch100: ${passed} checks passed`);
