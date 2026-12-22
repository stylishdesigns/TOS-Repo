// Batch 335, piece 3: the WAEC/NECO cycle generator. With WAEC/NECO
// automation on, one pass fills the next two weeks from the cycle grid the
// user checked: every exam day carries the subjects the arranger placed
// there (one per department, the core subjects on their own days, both
// Sundays resting), each subject carries MCQ and essay sections, and WAEC
// and NECO each get their own paper so they never show the same questions
// on the same day. Essays draw from the shared practice bank's essay shelf,
// capped at what it holds, so a subject without published essays yet runs
// MCQ-only until the bank grows.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };

// 1. The pure lib: blueprint, day plan, deterministic draw.
import {
  CYCLE_DAYS_AHEAD, ESSAY_BLUEPRINT_OVERRIDES, blueprintEssayFor,
  buildCycleDayPlan, cycleSlice,
} from '../../lib/mockAutomationCycle';

ok(CYCLE_DAYS_AHEAD === 14, 'the cycle fills a full two weeks');
ok(Object.keys(ESSAY_BLUEPRINT_OVERRIDES).length === 0, 'no subject overrides the default blueprint yet');
ok(blueprintEssayFor('Physics', 5) === 5, 'the blueprint rides the settings default');
ESSAY_BLUEPRINT_OVERRIDES['literature in english'] = 4;
ok(blueprintEssayFor('Literature in English', 5) === 4, 'a per-subject blueprint override wins');
ok(blueprintEssayFor('Literature in English', 0) === 4, 'the override stands even at a zero default');
delete ESSAY_BLUEPRINT_OVERRIDES['literature in english'];

const plan = buildCycleDayPlan(
  [
    { name: 'Physics', department: 'Science', major: true, combined: false },
    { name: 'Commerce', department: 'Commercial', major: true, combined: false },
    { name: 'Music', department: 'Arts', major: false, combined: false },
  ],
  20, 5,
  { physics: { mcq: 20, essay: 0 }, commerce: { mcq: 12, essay: 10 }, music: { mcq: 20, essay: 10 } },
);
ok(plan.specs.length === 3, 'every placed subject carries a plan');
const phys = plan.specs.find((s) => s.subject === 'Physics');
ok(!!phys && phys.count === 20 && phys.essay === 0, 'a subject without published essays runs MCQ-only');
const com = plan.specs.find((s) => s.subject === 'Commerce');
ok(!!com && com.count === 12 && com.essay === 5, 'counts cap at what the bank holds');
ok(plan.shortfalls.some((m) => m.includes('Physics: 0 of 5 essays published')), 'essay shortfalls are named');
ok(plan.shortfalls.some((m) => m.includes('Commerce: 12 of 20 MCQs available')), 'MCQ shortfalls are named');
ok(plan.dropped.length === 0, 'nothing drops while the bank still fills a section');
const empty = buildCycleDayPlan([{ name: 'Hausa', department: 'General', major: false, combined: false }], 20, 5, {});
ok(empty.specs.length === 0 && empty.dropped.includes('Hausa'), 'a subject the bank cannot fill at all drops with a note');

const pool = Array.from({ length: 30 }, (_, i) => ({ id: `q${String(i).padStart(2, '0')}` }));
const a = cycleSlice(pool, 5, 'waec|2026-12-21|physics');
const b = cycleSlice(pool, 5, 'waec|2026-12-21|physics');
const c = cycleSlice(pool, 5, 'neco|2026-12-21|physics');
const d = cycleSlice(pool, 5, 'waec|2026-12-22|physics');
ok(a.length === 5 && a.every((x) => pool.includes(x)), 'the slice takes only pool ids');
ok(a.map((x) => x.id).join(',') === b.map((x) => x.id).join(','), 'the same seed draws the same questions');
ok(a.map((x) => x.id).join(',') !== c.map((x) => x.id).join(','), 'a different programme seed draws a different paper');
ok(a.map((x) => x.id).join(',') !== d.map((x) => x.id).join(','), 'a different day seed rotates the draw');

// 2. The settings carry the two cycle counts.
import { DEFAULT_AUTOMATION_SETTINGS, normalizeAutomationSettings } from '../../lib/mockAutomationGrid';
ok(DEFAULT_AUTOMATION_SETTINGS.waecNeco.mcqPerSubject === 20 && DEFAULT_AUTOMATION_SETTINGS.waecNeco.essayPerSubject === 5, 'the blueprint defaults ride the settings');
const norm = normalizeAutomationSettings({ waecNeco: { enabled: true, anchorMonday: '2026-12-21' } });
ok(norm.waecNeco.mcqPerSubject === 20 && norm.waecNeco.essayPerSubject === 5, 'missing counts fall back to the defaults');
const odd = normalizeAutomationSettings({ waecNeco: { enabled: true, anchorMonday: '2026-12-21', mcqPerSubject: 999, essayPerSubject: -3 } });
ok(odd.waecNeco.mcqPerSubject === 20 && odd.waecNeco.essayPerSubject === 5, 'out-of-range counts fall back to the defaults');

// 3. The server pass.
const cycleSrc = readFileSync(join(root, 'src/server/mockAutomationCycle.ts'), 'utf8');
ok(cycleSrc.includes('readWaecNecoPools'), 'the pass reads the bank pools in one scan');
ok(cycleSrc.includes("settings.waecNeco.enabled"), 'the pass gates on the saved WAEC/NECO setting');
ok(cycleSrc.includes("exams.find((e) => e.key === 'waec')"), 'the grid rides the WAEC registry entry');
ok(cycleSrc.includes('buildCycleDayPlan'), 'the day plan caps at the bank');
ok(cycleSrc.includes("for (const programme of ['waec', 'neco'] as const)"), 'WAEC and NECO each get their own mock');
ok(cycleSrc.includes('decideSlotDoc(existing, date, programme, { rebuildStaleMatched: true })'), 'a half-built automated draft is finished through the shared slot decision, never duplicated');
ok(readFileSync(join(root, 'src/lib/mockAutomationSlotStamp.ts'), 'utf8').includes("existing.questionSource === 'automation' && existing.automated === true"), 'the shared slot decision finishes a half-built automated draft');
ok(cycleSrc.includes('const guard = decideSlotDoc(d, date, programme') && readFileSync(join(root, 'src/lib/mockAutomationSlotStamp.ts'), 'utf8').includes('a ${st} mock sits on this day'), 'a cancelled or void day stays the admin\u2019s call');
ok(cycleSrc.includes("freezeScheduledMock(draft, { uid: 'automation' })"), 'the generator freezes through the one shared path');
ok(cycleSrc.includes("title: programme === 'waec' ? 'WAEC mock' : 'NECO mock'"), 'each programme carries its own title (no Automated wording anywhere a student sees)');
ok(cycleSrc.includes('cycleSlice(hard, hardTake,'), 'the MCQ draw is deterministic per programme, date and subject (hard first, batch 1028)');

// 4. The freeze branch and the cycle run route.
const routesSrc = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
ok(routesSrc.includes("if (!examKeys.includes('jamb'))"), 'the automation draw branches by exam family');
ok(routesSrc.includes('cyc.pickCycleMockMcq(subject, count, examKeys, dayKey)'), 'WAEC/NECO automation rides the cycle draw');
ok(routesSrc.includes('/api/tos/mocks/automation/generate-cycle'), 'the cycle run route exists');

// 5. The hourly sweep.
const functions = readFileSync(join(root, 'functions/src/index.ts'), 'utf8');
ok(functions.includes('runAutomationCycleSweep'), 'the hourly sweep runs the cycle pass');
ok(functions.includes('budgetMs: 240_000'), 'the two passes share the function budget');

// 6. The console.
const screen = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
ok(screen.includes('Run the cycle generator now'), 'the card carries the cycle run button');
ok(screen.includes('/api/tos/mocks/automation/generate-cycle'), 'the button calls the cycle route');
ok(screen.includes('mcqPerSubject'), 'the card exposes the MCQ count');
ok(screen.includes('essayPerSubject'), 'the card exposes the essay count');
ok(screen.includes('runs MCQ-only until the bank fills'), 'the card explains the essay gap');
ok(!screen.includes('arrive with the essay generator'), 'the piece-3 placeholder line is gone');

// 7. Chain guard.
ok(!existsSync(join(root, 'src/components/tos/batch345.test.ts')), 'no batch 344 yet');

console.log(`batch335: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch335: checks complete`);
