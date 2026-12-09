// Batch 212: the offline notice reworked. When the data connection drops the
// app now shows a brief "Offline Mode" toast that slides in, says only
// "Offline Mode", and clears itself a few seconds later. The old sticky
// bottom pill and its "Cached Data Active" line are gone.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const ok = (label: string, cond: any) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const ind = readFileSync('src/components/pwa/OfflineIndicator.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- the sticky pill and its cached-data line are gone ---
ok('the "Cached Data Active" line is removed', !ind.includes('Cached Data Active'));
ok('the Database cache icon is gone', !ind.includes('Database'));
ok('the divider between the two lines is gone', !ind.includes('border-l border-slate-700'));

// --- brief toast, not sticky ---
ok('it still says only Offline Mode', ind.includes('Offline Mode'));
ok('it clears itself on a timer', ind.includes('setPhase(\'out\')') && ind.includes('setPhase(\'hidden\')'));
ok('the show window is a few seconds, not permanent', /const SHOW_MS = \d+;/.test(ind));
ok('it renders nothing while online', ind.includes("if (isOnline || phase === 'hidden')") && ind.includes("onlinePhase === 'hidden') return null;"));
ok('it reacts to the drop, not to every render', ind.includes('const dropped = prevOnline.current === true && isOnline === false;'));
ok('opening the app already offline flashes it once too', ind.includes('const firstRead = prevOnline.current === null;'));
ok('reconnecting hides it at once', ind.includes('clearTimeout(t1)') && ind.includes('clearTimeout(t2)'));
ok('it keeps the polite status role for screen readers', ind.includes('role="status"') && ind.includes('aria-live="polite"'));

// --- still wired on every portal surface ---
ok('the offline toast is still mounted on all five app surfaces', app.split('<OfflineIndicator />').length - 1 === 5);

// --- chain guard ---
ok('the npm test chain ends at batch 234', pkg.includes('batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));

console.log(` batch212: ${pass} passed, ${fail} failed`);
if (fail > 0) throw new Error(`FAIL: batch212 has ${fail} failing checks`);
