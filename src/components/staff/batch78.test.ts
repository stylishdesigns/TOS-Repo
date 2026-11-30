/**
 * Batch 78: the Staff & Roles directory shows every staff member, and the
 * add-staff modal scrolls inside the viewport.
 *
 * 1. Tutors were invisible in Staff & Roles: the invite route writes Tutor
 *    role accounts to the tutors collection (the Tutors page reads it), while
 *    this page listed only the admins collection. Tutors are now merged in,
 *    and suspend/delete are routed to the tutor store for tutor rows.
 * 2. The Add Staff Member modal was a plain card, so its top and bottom were
 *    cut off on small screens; the card now caps at the viewport height with
 *    a fixed header and a scrollable form.
 */
import { readFileSync } from 'fs';

const src = readFileSync('src/components/staff/StaffRolesManager.tsx', 'utf8');
const results: string[] = [];
const check = (name: string, cond: boolean) => {
  results.push(`${cond ? 'ok' : 'FAIL'} ${name}`);
  if (!cond) process.exitCode = 1;
};

check('tutor store functions are wired into the page', src.includes('tutors, deleteTutor, toggleTutorSuspend'));
check('tutor rows are mapped into the directory', src.includes('const tutorRows = (tutors || []).map'));
check('the directory list is admins + tutors', src.includes('const allStaff = [...(admins || []), ...tutorRows]'));
check('the filter runs over the merged list', src.includes('const filteredStaff = allStaff.filter'));
check('the All Staff count covers tutors too', src.includes('All Staff ({allStaff.length})'));
check('suspend is routed to the tutor store for tutor rows', src.includes('if (tutorIds.has(staffId)) toggleTutorSuspend(staffId)'));
check('delete is routed to the tutor store for tutor rows', src.includes('if (tutorIds.has(viewingStaff.id)) await deleteTutor(viewingStaff.id)'));
check('the add-staff modal caps at the viewport height', src.includes('max-w-lg w-full max-h-[90vh] flex flex-col'));
check('the add-staff form scrolls with a fixed header', src.includes('mt-4 space-y-3.5 text-xs flex-1 min-h-0 overflow-y-auto'));

console.log(results.join('\n'));
if (process.exitCode === 1) console.log('batch78 FAIL');
else console.log('batch78 PASS');
