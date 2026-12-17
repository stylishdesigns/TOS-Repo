// Batch 915: the mock section gets simpler. (1) The series builder leaves
// the TOS admin mocks tab: the sub-tab, its panel and every mention go; the
// server series routes stay so drafts the builder already made remain
// ordinary mocks on the calendar. (2) The Fallback results card leaves the
// mock settings; the legacy release-time fields keep travelling in the save
// body so the server defaults stay intact. (3) Scheduling a draft is one
// press: the Schedule button runs the readiness check and schedules
// straight away when it passes, with no typed SCHEDULE word. Cancelling,
// voiding and releasing keep their typed confirmations.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = join(import.meta.dirname, '..', '..', '..');
const tm = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
const mr = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');

// 1. The series builder is gone from the mocks tab.
ok(!tm.includes('SeriesPanel'), 'the SeriesPanel component is gone');
ok(!tm.includes("id: 'series'"), 'the series sub-tab entry is gone');
ok(!tm.includes("subTab === 'series'"), 'the series sub-tab render block is gone');
ok(tm.includes("v === 'settings' || v === 'leaderboard'"), 'the sub-tab memory no longer accepts series');
ok(!tm.includes('Series builder') && !tm.includes('series builder'), 'the series builder copy is gone');
ok(mr.includes("/api/tos/mocks/series"), 'the server series routes stay for drafts already made');
ok(tm.includes("its calendar, leaderboard and settings"), 'the tab copy reads calendar, leaderboard and settings');

// 2. The Fallback results card is gone from the mock settings.
ok(!tm.includes('Fallback results'), 'the fallback results card is gone');
ok(!tm.includes('Timezone stays Africa/Lagos'), 'the fallback card note is gone with it');
ok(tm.includes('releaseHourLagos: Number(s.releaseHourLagos)'), 'the legacy release time still travels in the save body');
ok(tm.includes('Save settings'), 'the settings save button stays');

// 3. Scheduling a draft is one press, no typing.
ok(!tm.includes('word="SCHEDULE"'), 'the typed SCHEDULE confirm is gone');
ok(tm.includes('if (r.ready) { await schedule(); return; }'), 'a first press runs readiness then schedules');
ok(tm.includes('if (readiness.ready) await schedule();'), 'a later press schedules straight from the stored check');
ok(!tm.includes("confirming !== 'schedule'") && !tm.includes("confirming === 'schedule'"), 'the schedule confirming gate is gone everywhere');
ok(tm.includes("useState<'' | 'cancel' | 'release' | 'void'>('')"), 'the confirming union drops schedule');
ok(tm.includes('Schedule this mock'), 'the Schedule button stays on the draft');
ok(tm.includes('Check readiness'), 'the manual readiness check stays');
ok(tm.includes('Fix the red items, then check readiness again before scheduling.'), 'a failed check still blocks scheduling with its reasons');
ok(tm.includes('word="CANCEL"'), 'cancelling keeps its typed confirm');

// 4. Chain hygiene.
ok(!existsSync(join(root, 'src/components/tos/batch934.test.ts')), 'no batch 934 yet');
ok(readFileSync(join(root, 'src/components/tos/batch914.test.ts'), 'utf8').includes('no batch 934 yet'), 'batch914 guards batch 916 now');

const total = passed + failures.length;
console.log(`batch915: ${passed} passed, ${failures.length} failed`);
if (failures.length) failures.forEach((f) => console.log('  FAILED: ' + f));
if (total === 0) { console.log('batch915: no checks ran'); process.exit(1); }
if (failures.length) process.exit(1);
