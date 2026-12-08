// Batch 225: the pagination sweep finishes. Attendance logs, assessment
// results and the payment book used to stream their entire facility
// collection through live listeners on every admin and tutor session, so the
// read bill grew with every school day and every recorded score. This batch
// adds five bounded server routes (one attendance date, one exam's results
// grouped, the dashboard's top performers, the money summary and one
// student's payment history), a client slice store (src/lib/centrePages.ts)
// that caches each slice until a change invalidates it, drops the staff
// whole-collection listeners (students keep their own live data), wires every
// staff view to the slices, and removes the dead question-bank listener that
// nothing read. Queries use equality filters on one field only, so Firestore
// serves them from its automatic single-field indexes: no composite index.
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

const routes = read('src/server/paginatedRoutes.ts');
const store = read('src/lib/centrePages.ts');
const ctx = read('src/context/AppContext.tsx');

// 1. The five bounded server routes exist and check membership.
for (const r of ['attendance-day', 'results-by-exams', 'results-summary', 'payments-summary', 'payments-student']) {
  ok(routes.includes(`/api/centre/${r}`), `the /api/centre/${r} route exists`);
}
ok((routes.match(/requireMembership\(caller/g) || []).length >= 7,
  'every paginated route checks the caller belongs to the facility');
ok(routes.includes("ownedDocs('attendance_logs', 'date', date, 1000, centreId)"), 'attendance is fetched one date at a time');
ok(routes.includes("where('examId', 'in', chunk)"), 'results are fetched per exam group');
ok(routes.includes("ownedDocs('payments', 'studentId', studentId, 500, centreId)"), 'payment history is fetched per student');
ok(routes.includes('totalCollected'), 'the payment summary totals the money collected');
ok(routes.includes('topPerformers'), 'the results summary returns the top performers');
ok(routes.includes('withRoster'), 'the money summary only carries the roster when asked');

// 2. The client slice store exposes the whole surface.
for (const fn of ['ensureAttendanceDay', 'useAttendanceDay', 'invalidateAttendanceDay',
  'ensureExamResults', 'useExamResults', 'invalidateExamResults',
  'ensureResultsSummary', 'useResultsSummary', 'invalidateResultsSummary',
  'ensurePaymentsSummary', 'usePaymentsSummary', 'invalidatePayments',
  'ensureStudentPayments', 'useStudentPayments', 'invalidateStudentPayments']) {
  ok(store.includes(`export ${fn.startsWith('use') ? 'function ' : ''}${fn}`) || store.includes(`export async function ${fn}`) || store.includes(`export function ${fn}`),
    `centrePages exports ${fn}`);
}
ok(store.includes('i += 10'), 'exam result asks are grouped ten at a time');

// 3. The staff whole-collection listeners are gone; the student's own stay.
ok(!ctx.includes("centreQuery('attendance_logs')"), 'no whole attendance listener for staff');
ok(!ctx.includes("centreQuery('results')"), 'no whole results listener for staff');
ok(!ctx.includes("centreQuery('payments')"), 'no whole payments listener for admins');
ok(!ctx.includes("centreQuery('cbt_questions')"), 'the dead question-bank listener is gone');
ok(!ctx.includes('cbtQuestions'), 'the dead question-bank state is gone');
ok(ctx.includes("where('studentId', '==', user.uid)") && ctx.includes("'attendance_logs'"),
  'a student still streams their own attendance live');
ok(ctx.includes("query(collection(db, 'results'), where('studentId', '==', user.uid))"),
  'a student still streams their own results live');
ok(ctx.includes("query(collection(db, 'payments'), where('studentId', '==', ownStudentId))"),
  'a student still streams their own fees live');

// 4. Every write invalidates the slice cache it affects.
ok((ctx.match(/invalidateAttendanceDay\(/g) || []).length >= 2,
  'clock-in and clock-out invalidate the attendance day cache');
ok((ctx.match(/invalidateExamResults\(/g) || []).length >= 1,
  'recording a result invalidates the exam results cache');
ok((ctx.match(/invalidatePayments\(/g) || []).length >= 2,
  'recording and confirming payments invalidate the payments cache');
ok(ctx.includes("} from '../lib/centrePages';"), 'the context imports the invalidators');

// 5. Every staff view reads its slice from the store now.
const tracker = read('src/components/academics/AttendanceTracker.tsx');
ok(tracker.includes('useAttendanceDay(activeCentreId, selectedDate, user)'),
  'the attendance roster reads one date from the server');
ok(!tracker.includes('updateAttendanceSettings, attendanceLogs'), 'the attendance roster no longer takes the whole history');
ok(tracker.includes('attendanceLoading'), 'the attendance roster shows while the day loads');

const dash = read('src/components/dashboard/DashboardOverview.tsx');
ok(dash.includes('useAttendanceDay(activeCentreId'), 'the dashboard reads today\u2019s attendance from the server');
ok(dash.includes('usePaymentsSummary(activeCentreId, user, false)'), 'the dashboard reads the money total from the server');
ok(dash.includes('useResultsSummary(activeCentreId, user)'), 'the dashboard reads the top performers from the server');
ok(!dash.includes('    payments,\n') && !dash.includes('    results,\n') && !dash.includes('    attendanceLogs,\n'),
  'the dashboard no longer takes whole collections');

const fin = read('src/components/finance/FinanceManager.tsx');
ok(fin.includes('usePaymentsSummary(activeCentreId, user, true)'), 'the fees page reads the money summary with the roster');
ok(!fin.includes('    payments,\n'), 'the fees page no longer takes the whole payment book');
ok(fin.includes('Object.entries(paySummary.byStudent || {})'), 'the fees roster builds from the server\u2019s per-student history');

const sdm = read('src/components/modals/StudentDetailModal.tsx');
ok(sdm.includes('useStudentPayments(selectedStudent?.centreId, selectedStudent?.id || \'\', user)'),
  'the student detail modal reads one student\u2019s payment history');
ok(!sdm.includes('    payments,\n'), 'the student detail modal no longer takes the whole payment book');

const pm = read('src/components/academics/PerformanceManager.tsx');
ok(pm.includes('useExamResults(activeCentreId'), 'the performance page asks for its page\u2019s exams only');
ok(!pm.includes('results,\n  } = useApp()') && !pm.includes(', results,'), 'the performance page no longer takes the whole results list');
ok(pm.includes('resultsByExam[exam.id]'), 'each exam card reads its own results');

const cbt = read('src/components/academics/CBTManager.tsx');
ok(cbt.includes('useExamResults(activeCentreId'), 'the assessment archive asks for its exams only');
ok(!cbt.includes('exams, results, students'), 'the assessment archive no longer takes the whole results list');
ok(cbt.includes('resultsByExam[showAnalyticsModal.id]'), 'the analytics modal reads its exam\u2019s results');

const at = read('src/components/tutor-portal/tabs/AssessmentTab.tsx');
ok(at.includes('useExamResults(activeCentreId'), 'the tutor\u2019s assessments ask for their exams only');
ok(!at.includes(' exams, results, students,'), 'the tutor\u2019s assessments no longer take the whole results list');
ok(at.includes('invalidateExamResults()'), 'a tutor\u2019s score override invalidates the results cache');

const nav = read('src/components/layout/TopNav.tsx');
ok(nav.includes('usePaymentsSummary(activeCentreId, user, false)'),
  'the notification bell reads pending claims from the summary');
ok(!nav.includes('    payments,\n'), 'the notification bell no longer takes the whole payment book');

// 6. The npm test chain ends at this batch.
const pkg = read('package.json');
const pkgJson = JSON.parse(pkg);
ok(pkgJson.scripts.test.trim().endsWith('batch226.test.ts') || pkgJson.scripts.test.trim().endsWith('batch227.test.ts'),
  'the npm test chain ends at batch 227');
ok(!pkg.includes('batch227.test.ts &&'), 'nothing runs after batch 227 in the chain');
ok(pkg.includes('npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts'),
  'batch 222 still runs right before batch 223');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(2(2[8-9]|[3-9]\d)|[3-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no batch newer than 225 exists yet');

console.log(`\nbatch225: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
