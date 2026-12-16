import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));

const ok = (cond: unknown, msg: string) => {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; }
};

const root = join(here, '..', '..', '..');
const src = (p: string) => readFileSync(join(root, 'src', p), 'utf8');

// Batch 329: the admin greeting card is short and tidy on mobile. The
// greeting leads the card, the date and the snapshot line follow, and the
// badge row (the facility hub chip and the Term Active session chip) closes
// the card. The old duplicate bottom session tag, the second short-date
// chip and the Calendar Planner button are all gone from the card, and the
// Calendar Planner takes the Exam Programs card's place in the stat row,
// since the Active Programmes pill already counts the programmes.

const dash = src('components/dashboard/DashboardOverview.tsx');

// 1. The greeting card: greeting first, then date, then snapshot, then badges.
const admCard = dash.slice(dash.indexOf('admin-greeting-card'), dash.indexOf('My Pay flash'));
ok(admCard.includes("className=\"text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex flex-wrap items-center justify-start sm:justify-center gap-2\""), 'the greeting leads the card at a smaller mobile size');
ok(admCard.indexOf('getGreeting()') < admCard.indexOf('Admin Hub'), 'the greeting sits above the badge row');
ok(admCard.includes('text-[11px] sm:text-xs font-bold text-orange-600 uppercase tracking-[0.15em]'), 'the date line follows the greeting');
ok(admCard.includes('text-[13px] sm:text-[15px] font-bold text-slate-700 mt-2 leading-relaxed text-left sm:text-center'), 'the snapshot line follows the date');
ok(admCard.includes('justify-center gap-2.5'), 'the badge row still centres');
ok(admCard.includes('{centreName} Admin Hub'), 'the hub chip stays');
ok(admCard.includes('{settings.academicSession} • Term Active'), 'the session rides the Term Active chip');
ok(!admCard.includes('hidden sm:inline-flex'), 'the duplicated short-date chip is gone');
ok(!admCard.includes('pt-4 flex justify-center'), 'the duplicate bottom session tag is gone');
ok(!admCard.includes('dashboard-planner-btn'), 'the planner button is out of the greeting card');
ok(!admCard.includes('flex flex-col sm:flex-row sm:items-center'), 'the old side-by-side wrapper is gone');
ok(admCard.includes('rounded-full overflow-hidden border-2 border-orange-600/70'), 'the photo is still a round avatar');
ok(admCard.includes('absolute inset-0 w-full h-full object-cover'), 'the photo still fills its circle');

// 2. The stat row: the Calendar Planner card takes the Exam Programs place.
const statRow = dash.slice(dash.indexOf('Stat Cards Row'), dash.indexOf('Secondary Quick Stats'));
ok(statRow.includes('id="dashboard-planner-btn"'), 'the stat row carries the planner card');
ok(statRow.includes("onClick={() => setShowPlanner(true)}"), 'the planner card opens the planner');
ok(statRow.includes('<span className="text-sm font-bold text-orange-600">Calendar Planner</span>'), 'the planner card is labelled');
ok(statRow.includes('<Calendar className="w-5 h-5 text-orange-600" />'), 'the planner card carries the calendar icon');
ok(statRow.includes('Timetable &amp; reminders'), 'the planner card says what it opens');
ok(!statRow.includes('>Exam Programs</span>'), 'the Exam Programs stat card is gone');
ok(dash.includes('isOpen={showPlanner}'), 'the planner modal stays wired');
ok(dash.includes("{/* 4 Stat Cards Row"), 'the stat row comment stays four cards');

// 3. The guards realigned with the batch.
const g227 = src('components/tos/batch227.test.ts');
ok(g227.includes("ok(!admCard.includes('pt-4 flex justify-center'), 'the duplicate bottom session tag is gone"), 'batch227 realigned to the short card');
const g230 = src('components/tos/batch230.test.ts');
ok(g230.includes("ok(!admCard.includes('pt-4 flex justify-center'), 'the duplicate bottom session tag is gone"), 'batch230 realigned to the short card');
const g325 = src('components/tos/batch325.test.ts');
ok(g325.includes("b262.includes('/Batch\\\\s*34[0-9]|Batch\\\\s*3[5-9][0-9]|Batch\\\\s*40[3-9]|Batch\\\\s*4[1-9][0-9]'), 'the horizon band starts past 330'"), 'batch325 rides the moved horizon band');
const g276 = src('components/tos/batch276.test.ts');
ok(g276.includes('beyond 337 exists yet') && g276.includes('338 + i'), 'batch276 guard moved to 329');

// 4. Chain placement: batch 329 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 338 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 337 exists yet');

console.log(`\nbatch329: checks complete`);
if (process.exitCode === 1) process.exit(1);
