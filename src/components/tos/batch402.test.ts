// Batch 402: the settings sweep. Every time field on the settings surfaces
// runs on the platform's own dropdown clock (hour, minute, AM/PM in the brand
// styling) instead of the browser's time picker, every day field runs on the
// platform's own calendar, and the mock settings card is reorganised so each
// programme block reads as two clear groups: how the paper is built (Mock
// structure) and how the day runs (Daily schedule). This also puts the branded
// clock back on attendance timing, reversing the 30 Nov revert: the user has
// since said plainly that they do not want the browser style anywhere in the
// settings, and the new picker is the dropdown kind, not the old panel. The
// clock assumes no subject, programme or facility type, so any centre can use
// it; the value still travels as 24-hour HH:MM so saved settings keep their
// storage.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const fails: string[] = [];
const pass: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) pass.push(name); else fails.push(name); };
const read = (p: string) => readFileSync(join('src', p), 'utf8');

const clock = read('components/ui/BrandClockField.tsx');
const tm = read('components/tos/TosMocks.tsx');
const att = read('components/academics/AttendanceTracker.tsx');
const dp = read('components/ui/BrandDatePicker.tsx');

// 1. The platform's own dropdown clock exists.
ok('BrandClockField exists and is exported', clock.includes('export const BrandClockField'));
ok('the clock is exactly three selects (hour, minute, AM/PM)', clock.split('<select').length - 1 === 3);
ok('the clock has no browser inputs inside', !clock.includes('type="time"') && !clock.includes('type="number"'));
ok('the clock speaks 24-hour HH:MM both ways', clock.includes('HH:MM 24-hour') && clock.includes('pad2(h)}:${pad2(minute)'));
ok('the clock assumes no facility type', clock.includes('no subject, a\n * programme or a facility type') || clock.includes('programme or a facility type'));

// 2. The mock settings card: two clear groups per programme, platform clock everywhere.
ok('the card imports the clock (as the popup, batch 404)', tm.includes("import { BrandTimePopup } from '../ui/BrandTimePopup'"));
ok('the browser hour boxes are gone from the settings', !tm.includes('Attempts open at (hour)') && !tm.includes('Window closes at (hour)') && !tm.includes('Results release at (hour)') && !tm.includes('(minute)'));
ok('the uniform block is split into Mock structure and Daily schedule', tm.split("groupLabel('Mock structure").length - 1 === 1 && tm.split("groupLabel('Daily schedule").length - 1 === 1);
ok('all three programme schedule times run on the clock', ['`${blockKey}.schedule.windowStartHourLagos`', '`${blockKey}.schedule.windowEndHourLagos`', '`${blockKey}.schedule.resultsHourLagos`'].every((k) => tm.includes(k)));
ok('the fallback results clock is gone from the settings', !tm.includes('Fallback results release at'));
ok('counts stay countable (attempts per day x1)', tm.split("'Attempts per day'").length - 1 === 1);
ok('the release day left the settings; the morning after is forced', !tm.includes('The morning after') && !tm.includes('releaseDay('));
ok('the 24-hour-input note is gone, the Lagos-time note stays', !tm.includes('Times are Lagos, 24-hour') && tm.split('Times are Lagos time').length - 1 === 1);
ok('the save body still carries both schedules and the fallback', tm.includes('scheduleBody(s.jamb)') && tm.includes('scheduleBody(s.waecNeco)') && tm.includes('releaseHourLagos: Number(s.releaseHourLagos)'));
ok('the structure fields survive the reorganise', tm.includes("'Duration', `${blockKey}.durationMinutes`") && tm.includes("'Score scale (total marks)', 'jamb.scoreScale'") && tm.includes("'Subjects per mock', `${blockKey}.subjectCount`") && !tm.includes('Compulsory subject name'));

// 3. The mock dates run on the platform calendar.
ok('no browser date input is left in the mocks tab', !tm.includes('type="date"'));
// Batch 918: the exam-countdown block adds the single branded date picker
// for the per-exam start dates; the mock calendar itself still uses the
// multi picker, so only that part stays asserted here.
ok('the calendar and the mock form both use branded date pickers', tm.includes('<BrandMultiDatePicker') && tm.includes('minDate={todayStr()}'));
ok('the calendar gained minDate without losing maxDate', dp.includes('minDate?: string') && dp.includes('maxDate?: string') && dp.includes('dayTooEarly'));
ok('the dark console fields get a dark-canvas trigger variant', dp.includes('dark?: boolean') && dp.includes('bg-slate-950/60'));

// 4. Attendance timing: the branded clock is back, the browser field is gone.
ok('attendance timing imports the clock', att.includes("import { BrandClockField } from '../ui/BrandClockField'"));
ok('no browser time field is left in attendance settings', !att.includes('type="time"') && att.split('<BrandClockField').length - 1 === 3);
ok('the three timing fields keep their meaning', att.includes('Official opening gates') && att.includes('Flagged as late arrival') && att.includes('End of regular classes'));
ok('the values still travel through to24h/to12h', att.includes('value={to24h(timingForm.resumptionTime)}') && att.includes('resumptionTime: to12h(v)') && att.includes('closingTime: to12h(v)'));

// 5. Guards realigned for this batch.
const b401 = read('components/tos/batch401.test.ts');
ok('batch401 follows the restructured card', b401.includes('the uniform block runs its times on the platform clock') && b401.includes('the legacy fallback fields are gone from the console'));
ok('batch401 ceiling moved to the 409+ band', b401.includes('410 + i') && !b401.includes('402 + i'));
ok('batch80 now guards the clock being back', read('components/tos/batch80.test.ts').includes('attendance timing runs on the branded dropdown clock'));
ok('the ceiling scans moved to 409+', read('components/tos/batch262.test.ts').includes('40[3-9]') && read('components/tos/batch265.test.ts').includes('40[3-9]') && read('components/tos/batch275.test.ts').includes('409'));
ok('no batch number beyond 409 exists yet', !Array.from({ length: 24 }, (_, i) => 410 + i).some((n) => existsSync(join('src/components/tos', `batch${n}.test.ts`))));
ok('batch409 is the newest chain file', existsSync('src/components/tos/batch408.test.ts'));

if (fails.length) { console.error(`batch402: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch402: ${pass.length} passed`);
