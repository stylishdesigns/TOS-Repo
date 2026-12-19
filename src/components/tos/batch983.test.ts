// BATCH 983: two things the user hit in the facility admin's read-only CBT
// mock mirror. (1) The JAMB day card's "View paper" opened the NECO paper:
// the fetch named only centreId + date, and on a day carrying a mock per
// exam programme (batch 926) the server answered with the day's first
// programme's paper. The fetch now names the programme (the chip pick, else
// the day card's own exam type) and the cache keys on date + programme.
// (2) The "Your exam programmes" chip strip still sat above the leaderboard
// even though the leaderboard has its own programme pills: the strip now
// belongs to the mock view alone.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const mirror = read('src/components/academics/AdminCbtMockTab.tsx');
const routes = read('src/server/studentMockRoutes.ts');

// ---- 1. the paper fetch names the programme ----
ok(mirror.includes('const loadPaper = useCallback(async (date: string, prog: string) => {'), 'the paper fetch takes the programme');
ok(mirror.includes('const pKey = `${date}|${prog || \'\'}`;'), 'the paper cache keys on date + programme');
ok(mirror.includes('if (prog) pq.set(\'programme\', prog);'), 'the fetch carries the programme query');
ok(mirror.includes('const paperProg = day ? (progName || String(day.examType || \'\')) : \'\';'), 'the programme falls back to the day card\u2019s own exam type');
ok(mirror.includes('const paper = day ? paperMap[`${day.date}|${paperProg}`] : undefined;'), 'the lookup reads the same key');
ok(mirror.includes('onClick={() => loadPaper(day.date, paperProg)}'), 'the View paper button passes the programme');
ok(!mirror.includes('const paper = selected ? paperMap[selected] : undefined;'), 'the date-only paper lookup is gone');

// ---- 2. the server already picks by programme (batch 926) ----
ok(routes.includes("const qProgRaw = String((req.query as any)?.programme || '').slice(0, 120);"), 'the paper route reads the programme pick');
ok(routes.includes("const qProgRaw = String((req.query as any)?.programme || '').trim().slice(0, 120);"), 'the section route reads the programme pick');
ok(routes.includes("const mock = pickedMocks[0];"), 'the paper route answers with the matched programme\u2019s mock');

// ---- 3. the programmes strip belongs to the mock view alone ----
ok(mirror.includes("{mode === 'mock' && programmes.length > 1 && ("), 'the chip strip only renders in the mock view');
ok(mirror.includes("Batch 983: the mock view's strip alone; the leaderboard has its own"), 'the strip\u2019s comment records the change');
ok(!/mode === 'mock' && programmes\.length > 1 && \(/.test(read('src/components/tos/chainState.test.ts')), 'chainState stays clear of component needles');

// ---- 4. the chain ----
ok(existsSync('src/components/tos/batch984.test.ts') && existsSync('src/components/tos/batch983.test.ts'), 'the batch984 chain file still stands');

if (fails.length) {
  for (const f of fails) console.error(`  FAILED: ${f}`);
  console.error(`batch983: ${pass} checks passed, ${fails.length} failed`);
  process.exit(1);
}
console.log(`batch983: ${pass} checks passed`);
