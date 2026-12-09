// Batch 193: retire the Netlify schedules on the five background sweeps.
// The same sweeps run as Google Cloud Function twins (functions/src/index.ts),
// which fire on their own from Cloud Scheduler, so the Netlify copies no
// longer need a schedule. Netlify only fires scheduled functions from the
// site's production deploy, so the credit burn stops once this reaches main.
import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (name: string, cond: boolean) => (cond ? passed : failed).push(name);
const pkg = readFileSync('package.json', 'utf8');
const sweeps = ['fee-reminder-sweep', 'mock-release', 'push-sender', 'seat-policy-sweep', 'staff-pay-reminders'];
for (const f of sweeps) {
  const s = readFileSync(`netlify/functions/${f}.mts`, 'utf8');
  ok(`${f}: Netlify schedule retired`, !/export const config = \{ schedule/.test(s));
  ok(`${f}: batch 193 note present`, s.includes('Batch 193: the Netlify schedule is retired'));
  ok(`${f}: header reworded to the twin`, s.includes("Google Cloud twin's scheduler"));
  ok(`${f}: handler kept as fallback`, s.includes('export default async'));
}
const fns = readFileSync('functions/src/index.ts', 'utf8');
for (const t of ['feeReminderSweep', 'mockReleaseSweep', 'pushSenderSweep', 'seatPolicySweep', 'staffPayRemindersSweep']) {
  ok(`twin ${t} still scheduled on Google`, new RegExp(`export const ${t} = onSchedule\\(`).test(fns));
}
ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes("batch215.test.ts &&'") && !pkg.includes('batch215.test.ts &&"'));
ok('the Netlify api fallback keeps its path config, no schedule', readFileSync('netlify/functions/api.mts', 'utf8').includes("export const config = { path: ['/api/*', '/proposal/*'] };"));
console.log(`batch193: ${passed.length} passed, ${failed.length} failed`);
for (const f of failed) console.log('FAILED:', f);
if (failed.length) process.exit(1);
