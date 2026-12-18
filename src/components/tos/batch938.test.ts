// Batch 938: the future-day card stops leaking the word Automated.
// The user's report Thu 17 Dec 2026: opening a future date that has a mock
// set shows the Scheduled card with the raw "Automated WAEC mock" title on
// it. Batch 936 scrubbed a leading 'Automated' off every title the student
// reads, but the dayStatus route (the past/future day card) returned the
// mock's title raw, so the word survived on exactly the days the user
// checks. The day card now runs the same scrubber.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const smr = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');

// 1. the day card title is scrubbed like every other student-read title
ok(smr.includes('title: studentMockTitle(m.title || \'\'),'), 'the dayStatus card title is scrubbed');
ok(smr.includes('title: studentMockTitle(todayMock.title),'), 'the today card title is still scrubbed');
ok(smr.includes('title: studentMockTitle(m.title),'), 'the week strip titles are still scrubbed');

// 2. the missed-day line on a past day reads the same scrubbed title (it
// renders dayInfo.mock.title client-side, so the server fix covers it)

// 3. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch950.test.ts')), 'no batch 950 yet');

console.log(`ok batch938: ${passed} passed`);
