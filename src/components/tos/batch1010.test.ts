// BATCH 1010: the student's upcoming mock day answers like today's. The day
// card used to show "Live Live JAMB mock" because the freeze step wrote the
// display title ("Live JAMB mock") into the scheduled doc, and every read
// prepended "Live " again; it also read "None of your subjects that day. Come
// back on the day to take it." because the day route never carried the
// scheduled subject list. Now the freeze stores the clean title, the day
// route answers with the same subjects the calendar card shows, and the
// "come back" line is gone. The student home's payment card tells an owing
// student their next due date, read the same way the More screen reads it.
import { readFileSync } from 'fs';
import { cleanMockTitle, isAutomatedMockDoc, liveMockTitle } from '../../lib/mockTitles';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

// the title reads once, even for docs already carrying the stamped prefix
ok(cleanMockTitle('Live JAMB mock') === 'JAMB mock', 'cleanMockTitle strips the stamped Live prefix');
ok(cleanMockTitle('Automated JAMB mock') === 'JAMB mock', 'cleanMockTitle still strips the old Automated word');
ok(cleanMockTitle('JAMB mock') === 'JAMB mock', 'cleanMockTitle leaves a plain title alone');
ok(liveMockTitle({ automated: true, title: 'Live JAMB mock' }) === 'Live JAMB mock', 'a stamped automation doc reads Live once');
ok(liveMockTitle({ automated: true, title: 'JAMB mock' }) === 'Live JAMB mock', 'a clean automation doc reads Live once');
ok(liveMockTitle({ automated: true, title: 'Automated JAMB mock' }) === 'Live JAMB mock', 'a legacy Automated doc reads Live once');
ok(liveMockTitle({ automated: false, title: 'Live JAMB mock' }) === 'Live JAMB mock', 'a manual mock keeps its own title untouched');
ok(!isAutomatedMockDoc({ automated: false, title: 'Live JAMB mock' }), 'a stamped title alone does not mark a mock as automation-made');

// the freeze stores the clean title; the display rule stays read-side
const routes = readFileSync('src/server/mockRoutes.ts', 'utf8');
ok(!routes.includes('      title: liveMockTitle(mock),'), 'the freeze no longer writes the display title into the doc');
ok(routes.includes("title: isAutomatedMockDoc(mock) ? cleanMockTitle(mock.title) : String(mock.title || '')"), 'the freeze stores the clean title for automation drafts and the raw one for manual mocks');
ok(routes.includes('import { cleanMockTitle, isAutomatedMockDoc, liveMockTitle }'), 'mockRoutes imports the title helpers');
ok(routes.includes('Batch 1010'), 'the freeze names the batch');

// the day route answers an upcoming day with the calendar's subject list
const day = readFileSync('src/server/studentMockRoutes.ts', 'utf8');
ok(day.includes("...(state === 'upcoming' ? { yours: upcomingSubjects, yoursQuestions: upcomingQuestions } : {})"), 'the day route returns yours + yoursQuestions on upcoming days');
ok(day.includes('let upcomingSubjects: string[] = [];') && day.includes('let upcomingQuestions: number[] = [];'), 'the upcoming subject list and per-subject counts are computed');
ok(day.includes('dayMockSubjects(m, date)'), 'the day reads its stamped subjects first');
ok(day.includes('if (daySubs.length === 0 && (m.automated === true || String(m.questionSource || \'\') === \'automation\')'), 'the cycle grid reads the days the sweep never stamped');
ok(day.includes('registeredMockSubjects(m, ctx.programmes)'), 'the list narrows to the student\'s registered subjects');
ok(day.includes('upcomingSubjects.map((x) => selectedQuestionCount(m, [x]))'), 'each subject carries its own question count');
ok(day.includes('upcomingSubjects = daySubs.filter((x) => mineSet.includes(normSubject(x)))'), 'Batch 936 holds: the list narrows to the registered subjects, never the full day list');

// the "come back on the day" line is gone; the card still reads Scheduled
const tab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
ok(!tab.includes('Come back on the day to take it.'), 'the come-back-on-the-day line is gone');
ok(tab.includes("Scheduled"), 'the upcoming card still reads Scheduled');
ok(tab.includes('(dayInfo as any).yours'), "the upcoming card still reads the day's subject list");

// the payment card shows the owing student their next due date
const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');
ok(home.includes("import { formatDateLong, nextPaymentDue } from '../../../lib/paymentDates';"), 'HomeTab reads the payment-date helpers');
ok(home.includes('exams, payments } = useApp();'), 'HomeTab reads the payments list from the app store');
ok(home.includes('p.studentId === student.id || p.studentName === student.name'), 'the filter matches the student the same way More does');
ok(home.includes('const nextDueISO = nextPaymentDue(studentPayments);'), 'the due date comes from the most recently confirmed window');
ok(home.includes('{liveBalance > 0 && nextDueISO && ('), 'only an owing student sees the due date');
ok(home.includes('Due {formatDateLong(nextDueISO)}'), 'the due date sits under the balance as plain text');
ok(home.includes('Tuition Account'), 'the card\'s own arrangement stays');

console.log(`batch1010: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
