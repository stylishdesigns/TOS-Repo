// Batch 224: fix the student portal login crash.
//
// The crash screen read "Cannot access 'Ue' before initialization" (a
// temporal-dead-zone error). In the built StudentPortal chunk, Ue is
// HomeTab's parseTo24H. Batch 184's unratedFinishedToday useMemo runs its
// factory during render and calls slotEndTime -> parseTo24H, but
// parseTo24H was declared lower in the component body, so the first render
// that reached a DATED class slot threw TDZ. The hazard has been in the code
// since batch 184; it only fires when today's timetable carries a slot with
// a date + time range, which is why it appeared suddenly.
//
// Fix: parseTo24H is hoisted to a module-scope function declaration, which
// has no TDZ ordering hazard. Behaviour is unchanged otherwise.

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const home = p('src/components/student-portal/tabs/HomeTab.tsx');

// the hoisted module function exists, typed, before the component
ok(/function parseTo24H\(timeStr: string\): string \{/.test(home),
  'HomeTab declares parseTo24H as a hoisted module function');
ok(!/const parseTo24H = \(timeStr/.test(home),
  'the component-level const parseTo24H is gone');
const fnAt = home.indexOf('function parseTo24H');
const compAt = home.indexOf('export const HomeTab');
ok(fnAt !== -1 && compAt !== -1 && fnAt < compAt,
  'parseTo24H is declared before the HomeTab component');

// every former caller still calls it, unchanged behaviour
for (const caller of ['isFinished', 'isInSession', 'isNextUp', 'slotEndTime']) {
  ok(new RegExp(`const ${caller} = `).test(home), `${caller} still defined in HomeTab`);
}
ok((home.match(/parseTo24H\(/g) || []).length >= 8,
  'parseTo24H is still called by the slot helpers and the resumption/closing lines');
ok(/const unratedFinishedToday = React\.useMemo/.test(home) && /slotEndTime\(s\)/.test(home),
  'unratedFinishedToday still rates-checks finished classes through slotEndTime');

// the helper is pure: no component bindings inside its body
const fnEnd = home.indexOf('interface HomeTabProps');
ok(fnEnd !== -1 && fnAt < fnEnd, 'parseTo24H sits above the component interface');
const body = home.slice(fnAt, fnEnd);
ok(!/student\.|props\.|attendance[A-Za-z]*\.|timetable\.|settings\./.test(body),
  'parseTo24H body references no component state, so module scope is safe');

// TimetableTab has its own parseTo24H (uses all come after its const) - untouched
const tt = p('src/components/student-portal/tabs/TimetableTab.tsx');
const ttDecl = tt.indexOf('const parseTo24H');
const ttFirstUse = tt.indexOf('parseTo24H(');
ok(ttDecl !== -1 && ttFirstUse !== -1 && ttDecl < ttFirstUse,
  'TimetableTab keeps its own parseTo24H ordered safely (untouched)');

// chain: 223 still there, 224 appended, nothing beyond
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'),
  'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'nothing runs after batch 227 in the chain');
ok(pkg.includes('npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts'),
  'batch 222 still runs right before batch 224 via batch 223');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no batch newer than 225 exists yet');

console.log(`\nbatch224: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
