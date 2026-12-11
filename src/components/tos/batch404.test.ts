// Batch 404: the settings card speaks the redesign's language. Duration is a
// dropdown in 15-minute steps, subjects per mock and attempts per day are
// dropdowns, the compulsory subject name and question counts leave the
// settings completely (the admin picks every subject a mock takes, with its
// own count; per-student compulsory subjects arrive with the student-records
// build), results release gains the fixed/unfixed choice - unfixed releases
// the moment the attempt window closes that day - and every time field opens
// the branded clock as a popup with Done and Cancel instead of sitting inline.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const fails: string[] = [];
const pass: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) pass.push(name); else fails.push(name); };
const read = (p: string) => readFileSync(join('src', p), 'utf8');

const tm = read('components/tos/TosMocks.tsx');
const routes = read('server/mockRoutes.ts');
const rel = read('server/mockRelease.ts');
const smr = read('server/studentMockRoutes.ts');
const popup = read('components/ui/BrandTimePopup.tsx');

// The popup time picker.
ok('BrandTimePopup exists and wraps the branded dropdown clock', popup.includes('export const BrandTimePopup') && popup.includes("from './BrandClockField'"));
ok('the popup has Done and Cancel', popup.includes('> Done') && popup.includes('> Cancel'));
ok('the popup closes on Escape and outside clicks', popup.includes("e.key === 'Escape'") && popup.includes('contains(e.target as Node)'));
ok('the popup speaks 24-hour HH:MM both ways', popup.includes('HH:MM 24-hour'));
ok('the settings clock fields use the popup', tm.includes('BrandTimePopup') && !tm.includes('<BrandClockField'));
ok('no browser time input anywhere in the mocks tab', !tm.includes('type="time"'));

// Dropdowns for fixed choices.
ok('JAMB duration is a 15-minute-step dropdown', tm.includes("pick('Duration', 'jamb.durationMinutes', Array.from({ length: 24 }, (_, i) => (i + 1) * 15)") && !tm.includes("'Duration (minutes)'"));
ok('WAEC/NECO duration is a 15-minute-step dropdown', tm.includes("pick('Duration', 'waecNeco.durationMinutes'"));
ok('subjects per mock is a dropdown', tm.includes("pick('Subjects per mock', 'jamb.subjectCount'"));
ok('attempts per day replaces mocks per day in both blocks', tm.includes("pick('Attempts per day', 'jamb.schedule.mocksPerDay'") && tm.includes("pick('Attempts per day', 'waecNeco.schedule.mocksPerDay'") && !tm.includes("'Mocks per day'"));
ok('a stored value outside the list joins the list', tm.includes('!values.includes(cur)'));

// The compulsory fields leave the settings.
ok('compulsory subject questions and counts are gone', !tm.includes('Compulsory subject questions') && !tm.includes("'Other subject questions'"));
ok('compulsory subject name is gone', !tm.includes('Compulsory subject name') && !tm.includes("set('jamb.compulsorySubject'"));
ok('the save body no longer sends the compulsory fields', !tm.includes('compulsorySubject: s.jamb.compulsorySubject') && !tm.includes('compulsoryCount: Number(s.jamb.compulsoryCount)') && !tm.includes('otherCount: Number(s.jamb.otherCount)'));
ok('the server stops requiring the compulsory subject in a JAMB mock', !routes.includes('must include ${settings.jamb.compulsorySubject}') && !routes.includes('compulsory-subject'));

// Fixed / unfixed results release.
ok('the results release is a fixed/unfixed dropdown in both blocks', tm.includes('<option value="unfixed">Unfixed: as soon as the mock ends</option>') && tm.includes('<option value="fixed">Fixed time each day</option>') && tm.includes("releaseModeSel('jamb.schedule')") && tm.includes("releaseModeSel('waecNeco.schedule')"));
ok('the unfixed note says results go out at window close', tm.includes('the moment the attempt window closes'));
ok('the schedule body carries the release mode', tm.includes("resultsMode: block?.schedule?.resultsMode === 'unfixed' ? 'unfixed' : 'fixed'"));
ok('MockSchedule carries the release mode', routes.includes("resultsMode: 'fixed' | 'unfixed'") && routes.includes("resultsMode: 'fixed' as const"));
ok('stored schedules normalise the mode (anything older stays fixed)', routes.includes("resultsMode: s.resultsMode === 'unfixed' ? 'unfixed' : 'fixed'") && routes.includes('const resultsMode = s.resultsMode'));
ok('validateSettingsBody keeps the legacy compulsory values from the stored doc', routes.includes('prev?: MockSettings') && routes.includes('prev?.jamb?.compulsorySubject'));
ok('the settings POST reads the stored doc before writing', routes.includes('const prev = (await readSettings()).settings'));

// One due-time helper everywhere.
ok('mockReleaseDueMs: unfixed is the window close, fixed is the results hour', routes.includes("if (sched.resultsMode === 'unfixed') return lagosInstantMs(String(mockDate), sched.windowEndHourLagos, sched.windowEndMinuteLagos);") && routes.includes('sched.resultsNextDay ? 1 : 0'));
ok('the sweep and the manual release read the helper', rel.includes('const dueAt = mockReleaseDueMs(String(mock.date), sched);') && rel.includes('const dueAt = mockReleaseDueMs(String(r.mock.date), sched);') && !rel.includes('addDays'));
ok('the student release times read the helper too', (smr.match(/mockReleaseDueMs\(/g) || []).length >= 3 && smr.includes('  mockReleaseDueMs,') && !smr.includes('resultsNextDay ? 1 : 0'));

// Chain hygiene.
ok('batch404 is the newest chain file', existsSync('src/components/tos/batch404.test.ts') && !existsSync('src/components/tos/batch405.test.ts'));
ok('no batch number beyond 404 exists yet', !Array.from({ length: 24 }, (_, i) => 405 + i).some((n) => existsSync(join('src/components/tos', `batch${n}.test.ts`))));

console.log(`batch404: ${pass.length} passed${fails.length ? `, ${fails.length} failed` : ' - all checks pass'}`);
if (fails.length) { for (const f of fails) console.error(`FAIL ${f}`); process.exitCode = 1; }
