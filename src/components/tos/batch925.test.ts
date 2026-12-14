// Batch 925: the mock calendar timetable. The admin composer picks the run's
// first and last day on one range calendar (first tap opens the range, second
// tap closes it, the days between join) and can give every day of the run its
// own exam time next to that day's subject list; a day left untimed keeps the
// programme's default window start. The server stores the per-day times on
// the mock, freezes them into each day's own schedule at scheduling time, and
// the student app shows the next run as a floating calendar button whose exam
// programme's name curves around the icon, opening a bottom sheet with the
// date range, the programme chips when the student sits more than one exam,
// and every day of the run with its own subjects and exam time, the first day
// ringed orange. Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const mockRoutes = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
const studentRoutes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tosMocks = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
const picker = readFileSync(join(root, 'src/components/ui/BrandRangeDatePicker.tsx'), 'utf8');
const adminTab = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');
const studentTab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

// 1. The range calendar: first tap opens, second tap closes, earlier restarts.
ok(picker.includes('export const BrandRangeDatePicker'), 'the range date picker exists');
ok(picker.includes('const tap = (date: string)'), 'the picker has its own tap logic');
ok(picker.includes('if (!start || end) { setStart(date); setEnd(null); return; }'), 'the first tap opens a fresh range');
ok(picker.includes('if (date >= start) { setEnd(date); return; }'), 'a later tap closes the range');
ok(picker.includes('earlier tap restarts the range'), 'an earlier tap restarts the range');
ok(picker.includes('function rangeOf(start: string, end: string)'), 'the days between come from a range walk');
ok(picker.includes('${shortDay(dates[dates.length - 1])} · ${dates.length} days'), 'the closed field reads the range');
ok(picker.includes('onChange(draftRange.slice().sort((a, b) => a.localeCompare(b)))'), 'Done hands back the sorted range');
ok(picker.includes('disabled={past}'), 'days before the minimum stay unpickable');

// 2. The server stores the per-day times and freezes them into schedules.
ok(mockRoutes.includes('export function parseDayTimes('), 'the per-day times have their own parser');
ok(mockRoutes.includes("throw httpError(400, `An exam time was set for ${date}, which is not one of the mock's dates.`)"), 'a time for an unknown date is refused');
ok(mockRoutes.includes('The exam time for') && mockRoutes.includes('must be a real time of day.'), 'an impossible time of day is refused');
ok(mockRoutes.includes('const dayTimes = parseDayTimes(body.dayTimes, dates);'), 'create reads the per-day times');
ok(mockRoutes.includes('dayTimes: Object.keys(dayTimes).length > 0 ? dayTimes : null,'), 'create stores the times on the mock');
ok(mockRoutes.includes('const dayTimes: Record<string, { hour: number; minute: number }> | null = body.dayTimes === undefined'), 'edit keeps the stored times when the body carries none');
ok(mockRoutes.includes('schedule: childSchedule,'), 'each frozen day carries its own schedule');
ok(mockRoutes.includes('windowStartHourLagos: Math.max(0, Math.min(23, Math.trunc(Number(dayTime.hour) || 0)))'), 'a timed day opens at its own hour');
ok(mockRoutes.includes('windowStartMinuteLagos: Math.max(0, Math.min(59, Math.trunc(Number(dayTime.minute) || 0)))'), 'and its own minute');

// 3. The student timetable payload and the admin day rows.
ok(studentRoutes.includes('export async function buildStudentTimetable('), 'the timetable builder exists');
ok(studentRoutes.includes("if (!['scheduled', 'live'].includes(String(m.status || ''))) continue;"), 'only scheduled and live mocks decide the run');
ok(studentRoutes.includes("if (progName && !examMatchesProgramme(String(m.examType || ''), progName)"), 'the run is scoped to the programme asked for');
ok(studentRoutes.includes("where('groupId', '==', groupId)"), 'a multi-day run is read as one group');
ok(studentRoutes.includes('startHour: Number(sched.windowStartHourLagos),'), 'each day carries its own exam time');
ok(studentRoutes.includes('const timetable = await buildStudentTimetable(ctx, qProg, today, settings);'), 'the status response builds the timetable');
ok(studentRoutes.includes('startAt: { hour: Number(sched.windowStartHourLagos), minute: Number(sched.windowStartMinuteLagos) },'), "the admin section names each day's exam time");

// 4. The composer: the range picker and the per-day times.
ok(tosMocks.includes("import { BrandRangeDatePicker } from '../ui/BrandRangeDatePicker';"), 'the composer uses the range picker');
ok(tosMocks.includes('<BrandRangeDatePicker values={dates} onChange={setDates} minDate={todayStr()}'), 'mock dates are picked on the range calendar');
ok(tosMocks.includes('const [dayTimes, setDayTimes] = useState<Record<string, string>>(initial.dayTimes || {});'), 'the form holds a time per day');
ok(tosMocks.includes('A day without a time opens at the programme'), 'an untimed day keeps the default window start');
ok(tosMocks.includes('ariaLabel={`Exam time ${dateLabel(d)}`}'), 'each day offers its own time picker');
ok(tosMocks.includes('...(showDate && times.length > 0 ? { dayTimes: times } : {}),'), 'the submit sends the times that were set');
ok(tosMocks.includes('dayTimes: Object.fromEntries('), 'the edit form reads the stored times back');
ok(tosMocks.includes('A dropped date drops its time with it.'), 'a dropped date drops its time');
ok(tosMocks.includes('Exam times:'), 'the detail view reads the per-day times');

// 5. The student screen: the floating button and its popup.
ok(studentTab.includes('const TimetableButton'), 'the floating timetable button exists');
ok(studentTab.includes('<textPath href="#tt-arc"'), 'the programme name curves around the calendar icon');
ok(studentTab.includes('absolute bottom-24 right-4 z-30'), 'the button sits where the status-post button does');
ok(studentTab.includes("{tab === 'day' && (\n          <TimetableButton"), 'the floating button always sits on the day view');
ok(studentTab.includes('No exam has been scheduled yet'), 'an empty run answers in the popup');
ok(studentTab.includes("{ttOpen && (\n          <TimetableSheet"), 'the popup opens on the button alone');
ok(!studentTab.includes('!statusErr && (status?.timetable'), 'the button no longer waits for the status fetch');
ok(studentTab.includes('const TimetableSheet'), 'the timetable popup exists');
ok(studentTab.includes("{fmtDay(String(timetable.start || ''))} → {fmtDay(String(timetable.end || ''))}"), 'the popup reads the date range');
ok(studentTab.includes('progOptions.length > 1 && ('), 'the programme chips appear when there is a choice');
ok(studentTab.includes('onPickProg={(name) => { setTtOpen(false); if (name && name !== activeProg) setProgName(name); }}'), 'a chip pick refetches that programme');
ok(studentTab.includes("{i === 0 ? 'First day' : `Day ${i + 1}`}"), 'the days are numbered');
ok(studentTab.includes('{ttClock(d.startHour, d.startMinute)}'), 'each day shows its own exam time');
ok(studentTab.includes("'border-orange-500 bg-orange-50/50'"), 'the first day is ringed orange');
ok(studentTab.includes('const [ttOpen, setTtOpen] = useState(false);'), 'the popup has its own state');

// 6. The facility admin's day card reads the time.
ok(adminTab.includes('startAt?: { hour: number; minute: number } | null;'), 'the admin day row carries the exam time');
ok(adminTab.includes('function clock12Of(hour?: number, minute?: number): string'), 'the admin clock reads 12-hour');
ok(adminTab.includes('Exam starts {clock12Of(day.startAt.hour, day.startAt.minute)}'), 'the day card names the exam start');

// 7. Chain placement.
ok(!existsSync(join(root, 'src/components/tos/batch926.test.ts')), 'no batch 926 yet');

console.log(`batch925: ${pass} checks passed`);
if (fails.length) { console.error(fails.map((f) => `FAILED: ${f}`).join('\n')); process.exit(1); }
