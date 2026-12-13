// Batch 914: the past-day rules for the app's date pickers and planner
// calendars. (1) The assessment composers - the tutor's AssessmentTab and
// the admin CBTManager's AppDateTimePicker - floor their day grids at
// today: past days grey out (slate-300 / #CBD5E1) and cannot be picked,
// matching the mock calendar's greyed-out effect. (2) The shared planner
// calendar (CalendarView) greys past days but keeps them selectable: a tap
// still opens that day's popup with every detail on it; only adding new
// reminders stays blocked on a past day, which batch 194 already enforces.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const cbtm = readFileSync(join(root, 'src/components/academics/CBTManager.tsx'), 'utf8');
const assess = readFileSync(join(root, 'src/components/tutor-portal/tabs/AssessmentTab.tsx'), 'utf8');
const cal = readFileSync(join(root, 'src/components/common/CalendarView.tsx'), 'utf8');

// 1. the admin composer's day grid floors at today
ok(cbtm.includes('const dayPast = (d: number)'), 'CBTManager has the dayPast floor');
ok(cbtm.includes('disabled={past}'), 'the composer day button is disabled for past days');
ok(cbtm.includes("'text-slate-300 cursor-not-allowed'"), 'past days grey out in the composer');
ok(cbtm.includes('Batch 914: past days grey out and cannot be picked'), 'the composer carries the batch 914 note');

// 2. the tutor composer floors both window pickers
const minDates = assess.split('minDate={new Date().toLocaleDateString(\'en-CA\')}').length - 1;
ok(minDates === 2, 'both assessment window pickers floor at today');
ok(assess.includes('ariaLabel="Start window date"'), 'the start window picker is still wired');
ok(assess.includes('ariaLabel="End window date"'), 'the end window picker is still wired');

// 3. the planner greys past days but keeps them selectable
ok(cal.includes('const isPastDay = dateStr < todayKey;'), 'CalendarView computes isPastDay');
ok(cal.includes("'bg-slate-100/70 border-slate-200/40 hover:bg-slate-100'"), 'past day cells carry the grey palette');
ok(cal.includes("isPastDay ? 'text-slate-400' : 'text-slate-700'"), 'past day numbers grey out');
ok(cal.includes("${isPastDay ? 'text-slate-400' : 'text-slate-500'}"), 'past day activity labels dim');
ok(!cal.includes('disabled={isPastDay}'), 'past days are never disabled in the planner');
ok(cal.includes('onClick={() => openDay(dateStr)}'), 'every planner day still opens its popup');
ok(cal.includes('Batch 914: past days grey out but stay tappable'), 'the planner carries the batch 914 note');

// 4. no batch 917 yet
ok(!existsSync(join(root, 'src/components/tos/batch917.test.ts')), 'no batch 917 yet');

const total = passed + failures.length;
console.log(`batch914: ${passed} passed, ${failures.length} failed`);
if (failures.length) failures.forEach((f) => console.log('  FAILED: ' + f));
if (total === 0) { console.log('batch914: no checks ran'); process.exit(1); }
if (failures.length) process.exit(1);
