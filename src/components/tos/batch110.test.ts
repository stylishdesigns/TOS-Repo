/**
 * Batch 110: Tutor AI credits no longer crash for seats seeded before
 * batch 102. Those seats carry the old freshness token but never the
 * aiCreditsSeedAllowance field, so Number(undefined) poisoned the balance
 * with NaN and the spend write was rejected by Firestore, which is the
 * "Tutor AI could not be reached just now" error every student message
 * showed. The seat-credit math now lives in one NaN-safe helper used by
 * the read path and both spend transactions; a legacy seat keeps its
 * stored balance and nothing refills.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const tutorAi = read('src/server/tutorAiRoutes.ts');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

ok('the shared seat-credit helper exists',
  tutorAi.includes('function seatCreditNumbers('));
ok('the helper treats a missing seed allowance as the plan allowance, never NaN',
  tutorAi.includes('Number.isFinite(rawSeed) && rawSeed >= 1 ? rawSeed : allowance'));
ok('the helper keeps a legacy seat\u2019s stored balance instead of NaN',
  tutorAi.includes('Number.isFinite(rawLeft) ? Math.max(0, rawLeft) : allowance'));
ok('the helper keeps the fresh-seat rule: no token ever means the full pool',
  tutorAi.includes("const fresh = !seat || !String(seat.aiCreditsSeedToken || '');"));
ok('the helper can never emit NaN remaining credits',
  tutorAi.includes('const remaining = Math.max(0, Math.min(allowance - used, allowance));'));

ok('the credit read path uses the helper',
  /const m = seatCreditNumbers\(seat, allowance\);\s*\n\s*return \{\s*\n\s*kind: 'seat',/.test(tutorAi));
ok('no raw seed-allowance arithmetic is left in the route file',
  !/Number\(seat\.aiCreditsSeedAllowance\)/.test(tutorAi));

ok('the spend transaction gates the 429 on the helper\u2019s remaining',
  tutorAi.includes('if (m.remaining < cost) {'));
ok('the spend transaction still refuses a spent-out pool with the renewal message',
  tutorAi.includes('renews with a new payment.') && tutorAi.includes('Credits on a free seat do not renew.'));
ok('the charge write uses the helper\u2019s finite numbers, so Firestore never rejects NaN',
  tutorAi.includes('aiCreditsLeft: Math.max(0, m.remaining - cost)') &&
  tutorAi.includes('aiCreditsSeedAllowance: m.seedAllowance'));
ok('the charge still stamps the seeded marker, so field churn cannot refill',
  tutorAi.includes('aiCreditsSeedToken: AI_CREDITS_SEED_TOKEN'));

ok('batch 108\u2019s student centre fallback is still in place (no regression)',
  /const stu = await adminDb\.collection\('students'\)\.doc\(caller\.uid\)\.get\(\);/.test(tutorAi));

console.log(`batch 110: all checks pass (${passed})`);
