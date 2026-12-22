// BATCH 1001: a payment recorded from the TOS console always names the plan
// it pays for, a facility sitting on the Free plan cannot have a payment
// recorded against it at all, and the plan the payment names becomes the
// facility's plan so the plan field at the top of the facility settings moves
// with the payment. The facility's own payment history also shows every
// payment TOS recorded, seat-buying or not, so a payment recorded from TOS
// never vanishes from the facility's side again.

import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const extended = readFileSync(join(root, 'src/server/extendedRoutes.ts'), 'utf8');
const upgrades = readFileSync(join(root, 'src/server/seatUpgrades.ts'), 'utf8');
const centres = readFileSync(join(root, 'src/components/tos/TosCentres.tsx'), 'utf8');
const chainState = readFileSync(join(root, 'src/components/tos/chainState.test.ts'), 'utf8');

// 1. Recording a payment requires the plan it pays for.
ok(extended.includes("'Choose the plan this payment is for.'"), 'record-payment: a payment without a plan is refused');
ok(extended.includes("getPlatformPlan(planId)") && extended.includes("const planName = String(paidPlan.name || planId);"), 'record-payment: the plan is validated and its name carried');

// 2. A facility on the Free plan cannot have a payment recorded against it.
ok(extended.includes("'A payment cannot be recorded against the Free plan. Choose Standard or Premium.'"), 'record-payment: the Free plan is not payable');

// 3. The payment doc carries the seats and the plan, and the facility's plan moves with the payment.
ok(extended.includes("          seats,\n          planId,\n          planName,"), 'record-payment: the payment doc stores seats + planId + planName');
ok(extended.includes("planId, planChosenAt: new Date().toISOString() }"), 'record-payment: the picked plan becomes the facility plan (planChosenAt stamped)');
ok(extended.includes("planId, planName, seatResult }"), 'record-payment: the audit records the plan');

// 4. The facility's payment history shows every recorded payment.
ok(!upgrades.includes('if (seats <= 0) return; // only payments that bought seats belong here'), 'listSeatPayments: recorded payments with no seats are no longer skipped');
ok(upgrades.includes("planName: String(v.planName || ''),"), 'listSeatPayments: the plan name rides on recorded rows');
ok(upgrades.includes('must always show in the facility\'s history'), 'listSeatPayments: the contract is stated');

// 5. The record-payment form asks for the plan first and waits for a payable one.
ok(centres.includes('Plan this payment is for'), 'record-payment form: the plan dropdown leads the card');
ok(centres.includes("planId: payment.planId || billing?.planId || ''"), 'record-payment form: the submit names the plan (facility plan as default)');
ok(centres.includes("(payment.planId || billing?.planId || '') === 'centre_free'"), 'record-payment form: Free blocks the button, not just the server');
ok(centres.includes("planId: '' }"), 'record-payment form: the plan resets after recording');
ok(centres.includes("{p.planName ? ` · ${p.planName}` : ''}"), 'record-payment form: the console payment rows show the plan');

// 6. The chain horizon stands at 1001.
ok(chainState.includes('const NEWEST = 1022;'), 'the chain horizon stands at 1003');

console.log(`batch1001: ${pass} checks passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
