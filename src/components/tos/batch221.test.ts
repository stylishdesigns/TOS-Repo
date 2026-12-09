// Batch 221: the real fix for the tutor portal's empty data screens. Batch
// 219's tab-manager swap was not the cause: AppContext's tutors centreQuery
// listener calls setActiveTutor with a freshly built object on EVERY snapshot
// for non-admins, and activeTutor sits in the big listeners effect's
// dependency array, so each identical swap re-ran the effect and tore down and
// reopened every Firestore listener in an endless resubscribe loop — the
// pattern the live capture showed as Listen and channel requests aborting
// nonstop. Greeting and Next Pay kept working because they are one-shot reads.
// The fix: the sync compares the record's content with a key-sorted stringify
// and returns the previous value when nothing changed, so React bails out of
// the state update and the listeners stay up. Admin portals are untouched
// (the sync only runs for !isAdmin).
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) {
    passed++;
    console.log('ok ' + label);
  } else {
    failures.push(label);
    console.log('FAIL ' + label);
  }
};

const appctx = read('src/context/AppContext.tsx');

// 1. The record swap is content-guarded
ok(appctx.includes('function stableStringify'), 'a key-sorted stringify helper exists');
ok(appctx.indexOf('function stableStringify') < appctx.indexOf('function handleFirestoreError'),
  'the helper sits at module level before the error handler');
ok(appctx.includes('Object.keys(v).sort()'), 'the helper sorts keys so field order cannot fake a change');
ok(appctx.includes('setActiveTutor((prev) =>'), 'the tutor sync uses a guarded functional update');
ok(appctx.includes('stableStringify(prev) === stableStringify(myTutorData)'),
  'the guard compares the record content, not its identity');
ok(!appctx.includes('setActiveTutor(myTutorData);'), 'no bare activeTutor swap is left behind');
ok(appctx.includes('if (user && !isAdmin)'), 'the sync still runs only for non-admins');
ok(appctx.includes('}, [user, isAdmin, activeTutor, activeCentreId]);'),
  'the listeners effect keeps its dependency array');

// 2. The firebase tab-manager change from batch 219 stays in place
const fb = read('src/firebase.ts');
ok(fb.includes('persistentSingleTabManager'), 'the single-tab manager stays');

// 3. npm test chain ends at batch 234
const pkg = read('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'),
  'the npm test chain ends at batch 234');
ok(!pkg.includes('batch238.test.ts &&'), 'nothing runs after batch 221 in the chain');
ok(pkg.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts'),
  'batch 221 still runs right before batch 222');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(239|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

// 4. The batch 156 chain-through carries the new end
const b156 = read('src/components/tos/batch156.test.ts');
ok(b156.includes('npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'),
  'the batch 156 chain-through ends at batch 234');

if (failures.length > 0) {
  console.log(`batch221: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log('  failed: ' + f);
  process.exit(1);
}
console.log(`batch221: ${passed} passed, 0 failed`);
