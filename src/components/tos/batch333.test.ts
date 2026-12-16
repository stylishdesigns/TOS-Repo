// Batch 333, piece 1: the mock automation. One place where TOS switches the
// year-round cycle on: JAMB daily, WAEC and NECO on a shared two-week Monday
// grid that always rests on Sunday. The arranger is pure and deterministic:
// the same (subjects, anchor Monday, cycle, salt, majors) always builds the
// same 14-day grid; majors and minors stay mixed across both weeks, the
// three core subjects sit on their own days and never back to back, and an
// exam day never carries two subjects from the same department. The TOS
// console drives it from a new Automation card; facilities stay read-only.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_AUTOMATION_SETTINGS, buildCycleGrid, cycleForDate, isMondayYmd,
  normalizeAutomationSettings, addDaysYmd,
} from '../../lib/mockAutomationGrid';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };
const root = join(import.meta.dirname, '..', '..', '..');

// The real WAEC/NECO registry: 33 subjects across four departments.
const WAEC_SUBJECTS: Array<[string, string]> = [
  ['English Language', 'General'], ['Mathematics', 'General'], ['Civic Education', 'General'],
  ['French', 'General'], ['Hausa', 'General'], ['Igbo', 'General'], ['Yoruba', 'General'],
  ['Arabic', 'General'], ['Home Management', 'General'], ['Computer Studies', 'General'],
  ['Data Processing', 'General'], ['Physical Education', 'General'],
  ['Further Mathematics', 'Science'], ['Physics', 'Science'], ['Chemistry', 'Science'],
  ['Biology', 'Science'], ['Agricultural Science', 'Science'], ['Geography', 'Science'],
  ['Technical Drawing', 'Science'], ['Food and Nutrition', 'Science'],
  ['Economics', 'Commercial'], ['Commerce', 'Commercial'], ['Financial Accounting', 'Commercial'],
  ['Book Keeping', 'Commercial'], ['Marketing', 'Commercial'], ['Office Practice', 'Commercial'],
  ['Government', 'Arts'], ['Literature in English', 'Arts'], ['Christian Religious Studies', 'Arts'],
  ['Islamic Religious Studies', 'Arts'], ['History', 'Arts'], ['Visual Arts', 'Arts'], ['Music', 'Arts'],
];
const subjects = WAEC_SUBJECTS.map(([name, department]) => ({ name, departments: [department] }));
const MAJORS = DEFAULT_AUTOMATION_SETTINGS.waecNeco.majors;

// 1. The cycle calendar: Monday anchor, two Sundays rest, cycles roll over.
ok(isMondayYmd('2026-12-21') && !isMondayYmd('2026-12-22'), 'the anchor must be a Monday');
ok(cycleForDate('2026-12-21', '2026-12-21').dayIndex === 0, 'the anchor day is day 0');
ok(cycleForDate('2026-12-21', '2026-12-27').isRestDay, 'the first Sunday rests');
ok(cycleForDate('2026-12-21', '2027-01-03').isRestDay, 'the second Sunday rests');
const nextMonday = cycleForDate('2026-12-21', '2027-01-04');
ok(nextMonday.cycleIndex === 1 && nextMonday.dayIndex === 0, 'the next Monday opens the next cycle');
const before = cycleForDate('2026-12-21', '2026-12-20');
ok(before.cycleIndex === -1 && before.isRestDay, 'the day before the anchor closes the previous cycle');
ok(addDaysYmd('2026-12-21', 14) === '2027-01-04', 'a cycle is fourteen days');

// 2. Settings: defaults, whitelist validation, Monday check.
ok(DEFAULT_AUTOMATION_SETTINGS.jamb.perSubject === 40 && DEFAULT_AUTOMATION_SETTINGS.jamb.english === 60, 'JAMB counts default to 40 and 60');
ok(DEFAULT_AUTOMATION_SETTINGS.jamb.enabled === false && DEFAULT_AUTOMATION_SETTINGS.waecNeco.enabled === false, 'every programme ships off until TOS switches it on');
let threw = '';
try { normalizeAutomationSettings({ waecNeco: { anchorMonday: '2026-12-22' } }); } catch (e: any) { threw = String(e.message); }
ok(threw.includes('Monday'), 'a non-Monday anchor is refused');
const normed = normalizeAutomationSettings({ jamb: { perSubject: 55 }, waecNeco: { salt: 3 } });
ok(normed.jamb.perSubject === 55 && normed.jamb.english === 60 && normed.waecNeco.salt === 3, 'valid fields ride through with defaults beside them');
ok(normalizeAutomationSettings({ jamb: { perSubject: 999 } }).jamb.perSubject === 40, 'an out-of-range count falls back to the default');

// 3. The arranger: every subject exactly once across twelve exam days.
const grid = buildCycleGrid(subjects, '2026-12-21', 0, 0, MAJORS);
const examDays = grid.days.filter((d) => !d.rest);
ok(grid.days.length === 14, 'the grid covers the full fourteen days');
ok(examDays.length === 12, 'twelve exam days carry subjects');
ok(grid.days[6].rest && grid.days[13].rest, 'both Sundays rest');
const placed = examDays.flatMap((d) => d.subjects.map((s) => s.name.toLowerCase()));
ok(placed.length === 33, 'all 33 subjects placed');
ok(new Set(placed).size === 33, 'no subject appears twice');

// The core subjects sit on their own days, spread across both weeks.
const coreNames = ['english language', 'mathematics', 'civic education'];
const coreDays = examDays.filter((d) => d.subjects.some((s) => coreNames.includes(s.name.toLowerCase())));
ok(coreDays.length === 3 && coreDays.every((d) => d.subjects.length === 1), 'each core subject sits on its own day');
const examIndexOf = (date: string) => grid.days.findIndex((d) => d.date === date);
const corePositions = coreDays.map((d) => examIndexOf(d.date)).sort((a, b) => a - b);
ok(corePositions[1] - corePositions[0] >= 2 && corePositions[2] - corePositions[1] >= 2, 'core days never sit back to back');
ok(corePositions[0] <= 5 && corePositions[2] >= 6, 'core subjects spread across both weeks');

// One subject per department per exam day.
for (const d of examDays) {
  const depts = d.subjects.map((s) => s.department.toLowerCase());
  ok(new Set(depts).size === depts.length, `day ${d.date} never doubles a department`);
}

// Majors and minors mixed in both weeks.
const majorsOfWeek = (lo: number, hi: number) => examDays
  .filter((d) => { const p = examIndexOf(d.date); return p >= lo && p <= hi; })
  .flatMap((d) => d.subjects)
  .filter((s) => MAJORS.some((m) => m.toLowerCase() === s.name.toLowerCase()));
const w1 = majorsOfWeek(0, 5);
const w2 = majorsOfWeek(6, 11);
ok(w1.length > 0 && w2.length > 0, 'both weeks carry major subjects');
ok(Math.abs(w1.length - w2.length) <= 2, `majors stay balanced (${w1.length} vs ${w2.length})`);

// Linked subjects never share a day.
const dayOf = (name: string) => examDays.find((d) => d.subjects.some((s) => s.name.toLowerCase() === name));
ok(dayOf('computer studies') !== dayOf('data processing'), 'Computer Studies and Data Processing never share a day');
ok(dayOf('food and nutrition') !== dayOf('home management'), 'Food and Nutrition and Home Management never share a day');

// Deterministic per cycle, different per cycle and per reshuffle.
const again = buildCycleGrid(subjects, '2026-12-21', 0, 0, MAJORS);
ok(JSON.stringify(again) === JSON.stringify(grid), 'the same cycle always builds the same arrangement');
const next = buildCycleGrid(subjects, '2026-12-21', 0, 1, MAJORS);
ok(JSON.stringify(next) !== JSON.stringify(grid), 'the next cycle reshuffles');
const salted = buildCycleGrid(subjects, '2026-12-21', 0, 5, MAJORS);
ok(JSON.stringify(salted) !== JSON.stringify(grid), 'a reshuffle moves the arrangement');
for (let ci = 0; ci < 6; ci++) {
  const g = buildCycleGrid(subjects, '2026-12-21', ci, ci, MAJORS);
  const ed = g.days.filter((d) => !d.rest);
  const names = ed.flatMap((d) => d.subjects.map((s) => s.name.toLowerCase()));
  ok(names.length === 33 && new Set(names).size === 33, `cycle ${ci} places all 33 subjects once`);
}

// 4. The routes are TOS-console only and audit logged; one document.
const routes = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
ok(routes.includes("app.get('/api/tos/mocks/automation'"), 'the automation read route exists');
ok(routes.includes("app.post('/api/tos/mocks/automation'"), 'the automation save route exists');
ok(routes.includes("'/api/tos/mocks/automation/reshuffle'"), 'the reshuffle route exists');
ok(routes.includes("collection(MOCK_AUTOMATION).doc('global')"), 'the settings live in one automation document');
ok(routes.includes("audit({ area: 'mocks', action: 'automation'"), 'the save is audit logged');
ok(routes.includes('normalizeAutomationSettings(req.body'), 'the save validates through the shared normalizer');

// 5. The Automation card sits in the Mocks tab and calls both routes.
const screen = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
ok(screen.includes("id: 'automation', label: 'Automation'"), 'the Automation tab sits in the Mocks tab');
ok(screen.includes('/api/tos/mocks/automation') && screen.includes('/api/tos/mocks/automation/reshuffle'), 'the card calls both routes');
ok(screen.includes('Reshuffle the coming cycle'), 'the reshuffle button is on the card');
ok(screen.includes('Rest day'), 'rest days are labelled');
ok(screen.includes('marks a major subject'), 'major subjects are marked in the grid');
ok(screen.includes('Essay blueprints'), 'the card points at the essay blueprints arriving in piece 3');

// 6. Chain guard.
ok(!existsSync(join(root, 'src/components/tos/batch334.test.ts')), 'no batch 334 yet');

console.log(`batch333: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch333: checks complete`);
