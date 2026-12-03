/**
 * Batch 117 checks: exam programme lifecycle and the TOS registry popup.
 * (1) The registered-exams panel (in the console's Settings tab since batch
 * 134) keeps its list scrollable and its own Refresh control. (2) An archived exam programme actually shows in the Archived
 * Exam Programs tab, is hidden from every new-student enrolment picker,
 * and stays on the students already enrolled in it. (3) The edit form
 * carries a delete button with a confirmation, and deleting removes the
 * programme from every student enrolled on it and prunes fee packages.
 * Run: npx tsx src/components/tos/batch117.test.ts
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

// --- 1. the registered-exams panel (batch 134: moved into the Settings tab) ---
{
  const rg = read('src/components/tos/TosExamRegistry.tsx');
  check('registry: the card renders in the Settings tab', rg.includes('Card title="Registered exams"'));
  check('registry: the exam list still scrolls inside the card', rg.includes('max-h-96 overflow-y-auto'));
  check('registry: the card keeps its own Refresh control', rg.includes('RefreshCw'));
}

// --- 2. the Archived tab is a real list ---
{
  const tab = read('src/components/programmes/ArchivedProgrammesTab.tsx');
  check('archive tab: renders the facility archived programmes', tab.includes("programmes.filter((p) => p.status === 'Archived')"));
  check('archive tab: keeps the empty state when nothing is archived', tab.includes('No Archived Exam Programs Yet'));
  check('archive tab: restore returns a programme to active', tab.includes("{ status: 'Active' }") && tab.includes('Restore'));
  check('archive tab: tells the admin what archiving does to students', tab.includes('no new student can see or add them'));
  check('archive tab: shows the real numbers', tab.includes('candidates enrolled') || tab.includes('candidate'));
}

// --- 3. archived programmes stay away from new students ---
{
  const list = read('src/components/students/StudentsList.tsx');
  check('enrolment: the tick rows skip archived programmes', list.includes("programmes.filter((p: any) => p.status !== 'Archived')"));
  check('enrolment: the fee display still reads every programme (archived students keep their fee)', list.includes('resolveStudentBalance(st, programmes, packages)'));
  const server = read('src/server/extendedRoutes.ts');
  check('student step pages: the public programme list already filters Active', /collection\('programmes'\)/.test(server) && server.includes("p.status === 'Active'"));
  const more = read('src/components/student-portal/tabs/MoreTab.tsx');
  check('student editor: picks come from the Active-only public route', more.includes('/api/public/programmes?centreId='));
  check('student editor: an enrolled student keeps their own picks (read from their record)', more.includes('student.programmes'));
}

// --- 4. delete removes the programme from everyone ---
{
  const server = read('src/server/extendedRoutes.ts');
  check('server: DELETE route exists with the admin guard', server.includes("app.delete('/api/centre/programmes/:id', requireAdminRole(['Super Admin'])"));
  check('server: membership is required', server.includes("requireMembership(caller, centreId, ['owner', 'admin'])"));
  check('server: a programme cannot be deleted across facilities', server.includes('That programme belongs to another facility.'));
  check('server: the legacy single-programme fields are cleared', server.includes("{ programmeId: '', programmeName: '' }"));
  check('server: multi-programme picks are pruned, not wiped', server.includes('data.programmes = kept'));
  check('server: packages under two programmes are removed', server.includes('if (ids.length < 2)'));
  check('server: surviving packages are re-priced from the live fees', server.includes('const totalFee = ids.reduce'));
  check('server: the report says how many students were updated', server.includes('studentsUpdated: updates.length'));
}

// --- 5. the edit form carries the delete ---
{
  const pm = read('src/components/programmes/ProgrammesManager.tsx');
  check('edit form: Delete programme button', pm.includes('<span>Delete programme</span>'));
  check('edit form: confirmation before anything is deleted', pm.includes('Yes, delete it') && pm.includes('Keep it'));
  check('edit form: the confirm resets when the form opens', pm.includes('handleOpenEdit(prog); setConfirmDeleteProg(false);'));
  check('edit form: delete walks the server route', pm.includes('/api/centre/programmes/') && pm.includes("method: 'DELETE'"));
  check('edit form: the toast reports the students updated', pm.includes('studentsUpdated'));
}

console.log(`ok  batch117: ${passed} checks passed`);
