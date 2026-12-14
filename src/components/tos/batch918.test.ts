// Batch 918: the exam countdown. One date per exam programme in the mock
// settings, TOS-owned; the student app turns the exams a student registered
// for into a once-a-day FULL-SCREEN splash, days only, from 8:00 AM until
// the exam's own day. JAMB Mar 15, NECO Apr 1 and WAEC May 11 ship
// pre-filled for the 2027 sittings.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { todayKey, daysUntil, matchesStudentProgrammes, countdownRows } from '../student-portal/examCountdown';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const mocks = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
const tosMocks = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
const splash = readFileSync(join(root, 'src/components/student-portal/ExamCountdownSplash.tsx'), 'utf8');
const pure = readFileSync(join(root, 'src/components/student-portal/examCountdown.ts'), 'utf8');
const portal = readFileSync(join(root, 'src/components/student-portal/StudentPortal.tsx'), 'utf8');

// 1. The settings carry the exam countdown calendar, TOS-owned.
ok(mocks.includes('examDates: Record<string, string | null>;'), 'MockSettings carries examDates');
ok(mocks.includes("examDates: { JAMB: '2027-03-15', NECO: '2027-04-01', WAEC: '2027-05-11' }"), 'the 2027 sittings ship pre-filled');
ok(mocks.includes('examDates: mergeExamDates(d?.examDates),'), 'readSettings merges stored dates over the defaults');
ok(mocks.includes('examDates: validateExamDatesBody(body?.examDates, prev),'), 'the settings POST validates the dates block');

// 2. The read is tolerant, the write is strict.
ok(mocks.includes('export function isExamDate(v: unknown): v is string'), 'isExamDate checks a real calendar date');
ok(mocks.includes('function validateExamDatesBody(raw: unknown, prev?: MockSettings)'), 'the strict write validator exists');
ok(mocks.includes("throw httpError(400, 'Each exam start date must be a real date (YYYY-MM-DD).')"), 'a malformed date fails loudly');
ok(mocks.includes('if (entries.length > 40) throw httpError(400, \'Too many exam start dates.\')'), 'the map is capped at 40 exams');

// 3. The public countdown route answers the dated exams, soonest first.
ok(mocks.includes("app.get('/api/public/exam-countdown'"), 'the public countdown route is registered');
ok(mocks.includes('exams: countdownExams(settings)'), 'the route serves countdownExams');
ok(mocks.includes("res.set('Cache-Control', 'no-store');"), 'the countdown reads fresh, never a cached stale date');
ok(mocks.includes('a.date.localeCompare(b.date)'), 'rows sort soonest first');

// 4. The TOS settings screen lists a date field per registry exam.
ok(tosMocks.includes("import { BrandDatePicker } from '../ui/BrandDatePicker';"), 'the block uses the branded date picker');
ok(tosMocks.includes("Exam start dates \\u2014 the day each exam's papers begin"), 'the block is labelled plainly');
ok(tosMocks.includes('const exams = useExamRegistry();'), 'the block lists every exam in the registry');
ok(tosMocks.includes('examDates: s.examDates && typeof s.examDates === \'object\' ? s.examDates : {},'), 'the save carries the dates');
ok(tosMocks.includes('Students registered for an exam see its countdown once a day from 8:00 AM until that day.'), 'the admin note explains the daily rhythm');

// 5. The student splash: once a day, from 8:00 AM, full screen.
ok(pure.includes("const SHOWN_KEY = 'tos:exam-countdown-shown';"), 'the once-a-day marker lives on the device');
ok(splash.includes("if (now.getHours() < 8) return;"), 'nothing shows before 8:00 AM');
ok(splash.includes("api('/api/public/exam-countdown')"), 'the splash reads the public countdown');
ok(splash.includes('document.addEventListener(\'visibilitychange\', wake)'), 'a returning to the app re-checks the daily window');
ok(splash.includes('window.setInterval(wake, 60000)'), 'an app left open overnight pops at 8:00');
ok(splash.includes('markShownDay(todayKey())'), 'closing marks the day shown');
ok(splash.includes('if (dy > 110) close();'), 'a real swipe down closes it');
ok(splash.includes('Your papers start today'), 'the exam\u2019s own day greets, it never counts negative');
ok(splash.includes('countdownRows(r?.exams, programmes)'), 'only the student\u2019s registered exams ride the splash');
ok(portal.includes('profileGate === \'ok\' && !needSeat && portalMode === \'student\''), 'the splash mounts for students only, after the gates');
ok(portal.includes('enabled={!hideBottomNav}'), 'an active assessment is never covered');

// 6. Runtime: the day math and the matching rules.
ok(todayKey(new Date(2027, 2, 15)) === '2027-03-15', 'todayKey formats the device date');
ok(daysUntil('2027-03-15', new Date(2027, 2, 14)) === 1, 'the day before the exam answers 1');
ok(daysUntil('2027-03-15', new Date(2027, 2, 15)) === 0, 'the exam\u2019s own day answers 0');
ok(daysUntil('2027-03-15', new Date(2027, 2, 16)) === -1, 'a past day answers negative');
ok(daysUntil('not-a-date', new Date()) !== daysUntil('not-a-date', new Date()), 'a malformed date never lies'); // NaN !== NaN
ok(matchesStudentProgrammes('JAMB', [{ programmeName: 'JAMB' }]), 'an exact programme name matches');
ok(matchesStudentProgrammes('JAMB', [{ programmeName: 'JAMB 5 Months' }]), 'a programme naming its exam with extras still matches');
ok(matchesStudentProgrammes('WAEC', [{ programmeName: 'NECO' }]) === false, 'another exam never matches');
ok(matchesStudentProgrammes('NECO', [{ programmeId: 'neco' }]), 'a programme id matches too');
ok(matchesStudentProgrammes('JAMB', []) === false, 'a student registered for nothing matches nothing');
const rows = countdownRows(
  [{ name: 'JAMB', date: '2027-03-15' }, { name: 'NECO', date: '2027-03-13' }, { name: 'WAEC', date: '2027-05-11' }],
  [{ programmeName: 'JAMB' }, { programmeName: 'NECO' }, { programmeName: 'WAEC' }],
  new Date(2027, 2, 14),
);
ok(rows.length === 2 && !rows.some((r) => r.name === 'NECO'), 'a past start day drops off, a registered one included');
ok(rows[0]?.name === 'JAMB' && rows[0]?.days === 1 && rows[1]?.name === 'WAEC', 'rows sort soonest first');
ok(countdownRows([{ name: 'JAMB', date: '2027-03-15' }], [{ programmeName: 'WAEC' }], new Date(2027, 2, 14)).length === 0, 'unregistered exams stay off the splash');

console.log(`batch918: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }

ok(!existsSync(join(root, 'src/components/tos/batch921.test.ts')), 'no batch 921 yet');
if (fails.length) process.exit(1);
console.log('batch918: guard holds');
