// BATCH 1009: the admin assessment window can no longer publish without real
// times. The window picker silently stamped 08:00 onto every day tap, so an
// admin who set only the dates published an assessment whose start and end
// were the same hidden moment, and students met an exam that had already
// ended. The hour and minute now sit beside the day grid on the right, a day
// picked with no chosen time stays date-only and reads "time not set", and
// publish refuses until both windows carry a real start and end time. The
// tutor portal's split date + time fields already do this right and stay.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const mgr = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');

// the hidden default stamp is gone
ok(!mgr.includes('T${pad2(selHour ?? 8)}:${pad2(selMin ?? 0)}'), 'tapping a day no longer stamps a hidden 08:00');
ok(mgr.includes('selHour !== null && selMin !== null'), 'a day tap keeps an already-chosen time');
ok(mgr.includes(": `${year}-${pad2(month + 1)}-${pad2(d)}`"), 'a day picked with no chosen time stores the date alone');
ok(mgr.includes("const hasTime = !!(value && value.includes('T'));"), 'the picker tracks whether a time was actually chosen');

// the closed field tells the truth
ok(mgr.includes('time not set'), 'a date-only window reads "time not set" on the closed field');
ok(mgr.includes('Pick hour + min'), 'the picker nudges for the missing hour and minute');

// time beside the calendar, never under it
ok(mgr.includes('Batch 1009: the hour and minute sit BESIDE the day grid on the right'), 'the picker comment names the new layout');
ok(mgr.includes('calendar on the left, time on the right'), 'the popup places time beside the calendar');
ok(mgr.includes('w-[5.5rem] shrink-0'), 'the time column sits in its own right-hand column');
ok(!/Clock className="w-3\.5 h-3\.5 text-slate-400 shrink-0"[\s\S]{0,200}<select/.test(mgr), 'the hour and minute no longer sit below the day grid');

// publish refuses until both windows carry real times
ok(mgr.includes("!setupData.startTime.includes('T') || !setupData.endTime.includes('T')"), 'publish requires a real time in both windows');
ok(mgr.includes("title: 'Cannot publish yet'"), 'the refusal toast names itself');
ok(mgr.includes('choose the hour and minute beside the calendar, then publish'), 'the refusal tells the admin exactly how to fix it');
ok(!mgr.includes("title: 'Missing Window'"), 'the old guard that dates alone could pass is gone');

// the tutor portal's own time flow is untouched
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
ok(tutor.includes('ASSESSMENT_TIME_OPTIONS'), 'the tutor still picks its window times from its own time list');
ok(tutor.includes('startTimePart') && tutor.includes('endTimePart'), 'the tutor still splits its windows into date + time fields');

console.log(`batch1009: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
