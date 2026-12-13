// Batch 919: the countdown splash speaks to the student and only the
// student, and everything centers. The admin-facing furniture is gone
// (the "Once a day" badge, the "Swipe down or tap Got it" line, the
// Got it button and the header title); each registered exam is one
// centered block - name and start date on top, the huge days-left
// number in the middle, "days to go" under it - and one, two or three
// exams all sit as one centered group on the page. The once-a-day
// rhythm, the 8:00 AM window and the swipe-down close are unchanged.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { todayKey, daysUntil } from '../student-portal/examCountdown';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const splash = readFileSync(join(root, 'src/components/student-portal/ExamCountdownSplash.tsx'), 'utf8');
const pure = readFileSync(join(root, 'src/components/student-portal/examCountdown.ts'), 'utf8');

// 1. Nothing on the screen talks to the admin.
ok(!splash.includes('Once a day'), 'the "Once a day" badge is gone');
ok(!splash.includes('Swipe down or tap'), 'the how-to-close line is gone');
ok(!splash.includes('Got it'), 'the Got it button is gone');
ok(!splash.includes('Exam countdown'), 'the header title is gone');
ok(!splash.includes('Every exam you registered'), 'no meta line explains the screen');

// 2. The student voice only.
ok(splash.includes('Your papers start today'), "the exam's own day still greets the student");
ok(splash.includes('days to go'), 'the days label sits under the number');
ok(splash.includes('Starts {fmtDate(r.date)}'), 'each block still states its start date');
ok(splash.includes("{centreName || 'Your facility'}"), 'the facility name is the only header line');

// 3. The centered layout.
ok(splash.includes('flex-1 flex flex-col items-center justify-center'), 'the exam stack centers on the page');
ok(splash.includes('text-center'), 'every block centers its text');
ok(splash.includes('h-px w-14'), 'a thin divider separates exams');
ok(splash.includes("rows.length === 1 ? 'text-8xl'"), 'one exam gets the huge digit');
ok(splash.includes("rows.length === 2 ? 'text-7xl'"), 'two exams are managed onto the page');
ok(splash.includes("'text-6xl'"), 'three or more shrink to fit');
ok(splash.includes('style={{ color: accent }}'), 'the digit and facility name carry the brand colour');

// 4. The daily machinery is unchanged.
ok(pure.includes("const SHOWN_KEY = 'tos:exam-countdown-shown';"), 'the once-a-day marker still lives on the device');
ok(splash.includes("if (now.getHours() < 8) return;"), 'nothing shows before 8:00 AM');
ok(splash.includes("api('/api/public/exam-countdown')"), 'the splash still reads the public countdown');
ok(splash.includes("document.addEventListener('visibilitychange', wake)"), 'a returning to the app still re-checks the window');
ok(splash.includes('markShownDay(todayKey())'), 'closing still marks the day shown');
ok(splash.includes('if (dy > 110) close();'), 'a real swipe down still closes it');
ok(todayKey(new Date(2027, 2, 15)) === '2027-03-15', 'todayKey still formats the device date');
ok(daysUntil('2027-03-15', new Date(2027, 2, 15)) === 0, "the exam's own day still answers 0");

console.log(`batch919: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }

ok(!existsSync(join(root, 'src/components/tos/batch920.test.ts')), 'no batch 920 yet');
if (fails.length) process.exit(1);
console.log('batch919: guard holds');
