// Batch 204: the study-materials self-heal read (batch 178's backfill) gets a
// brake. It fired once per snapshot error and once per effect re-run with no
// shared guard, so a failing stream (an expired token, a denied rules
// release) triggered hundreds of overlapping reads in minutes, drowned the
// phone's browser with ERR_INSUFFICIENT_RESOURCES, and took the tutor portal
// down with jank and a crash right after a timetable save. One read in
// flight, at most one attempt per 30 seconds, no matter how many error
// callbacks or re-mounts arrive; the live snapshot listener stays the
// everyday data path and the heal-on-error behaviour is kept.
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const ctx = readFileSync(join('src', 'context', 'AppContext.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// (1) the brake exists at module scope, shared across portals and re-mounts.
ok('cooldown constant is declared', ctx.includes('const STUDY_MATERIALS_BACKFILL_COOLDOWN_MS = 30_000;'));
ok('in-flight flag is module scope', ctx.includes('let studyMaterialsBackfillInFlight = false;'));
ok('last-attempt stamp is module scope', ctx.includes('let studyMaterialsBackfillLastAttempt = 0;'));

// (2) the backfill checks the brake before it reads and releases it after.
ok('backfill skips while a read is in flight', ctx.includes('if (studyMaterialsBackfillInFlight) return;'));
ok('backfill honours the cooldown gap', ctx.includes('if (now - studyMaterialsBackfillLastAttempt < STUDY_MATERIALS_BACKFILL_COOLDOWN_MS) return;'));
ok('backfill stamps the attempt before it reads', ctx.includes('studyMaterialsBackfillLastAttempt = now;'));
ok('backfill releases the flag in finally', /} finally \{\s*\n\s*studyMaterialsBackfillInFlight = false;\s*\n\s*\}/.test(ctx));

// (3) the heal-on-error path stays: the brake governs it, it is not removed.
ok('snapshot error still heals from the route', ctx.includes('void backfillStudyMaterials();') && ctx.includes("console.warn('studyMaterials snapshot error:', error);"));

// chain guards
ok('the npm test chain runs batch 204 on the way to 205', pkg.includes('batch204.test.ts && npx tsx src/components/tos/batch205.test.ts'));
ok('no test extends beyond batch 214', !pkg.includes('batch214.test.ts &&'));
console.log('batch204: checks done');
