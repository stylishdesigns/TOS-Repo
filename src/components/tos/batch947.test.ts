// Batch 947: the mock calendar route could not load. The per-day dedupe
// inside /api/student/mock/calendar-days read `row.examType` before `row`
// was declared, so every month that holds a mock threw a not-yet-defined
// error and the route answered "Could not load the mock calendar." The
// row's exam type is now read before the dedupe and the row reuses it.

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');

// the calendar route stays wired
ok(routes.includes("'/api/student/mock/calendar-days'"), 'the calendar-days route is still wired');
ok(routes.includes('Could not load the mock calendar.'), 'the route keeps its failure message');

// the row's exam type is read before the dedupe, and the dedupe uses it
const dedupeAt = routes.indexOf('some((r) => r.examType === rowExamType)');
ok(dedupeAt > -1, 'the per-day dedupe compares against the hoisted row exam type');
const declaredAt = routes.indexOf('const rowExamType = String(m.examType');
ok(declaredAt > -1 && declaredAt < dedupeAt, 'the row exam type is declared before the dedupe reads it');

// the old bug is gone: nothing reads row.examType in a dedupe any more
ok(!routes.includes('r.examType === row.examType'), 'no dedupe reads the not-yet-declared row');

// the row still carries the batch-936 shape
ok(routes.includes('subjects: daySubjects,'), 'the calendar row still carries the day subject combination');
ok(routes.includes('yours: daySubjects.filter'), 'the calendar row still carries the student\'s own subjects');

console.log(`batch947: ${passed} checks green`);
