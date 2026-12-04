// Batch 163: AI credits stop renewing themselves. A seat's pool is spent
// once and stays spent: free seats never renew at all, and a paid seat's
// credits come back only when a payment reopens the seat. Assigning a
// student, toggling access, switching a seat on and moving a student to a
// free seat all keep the seat's spent marker, and a student with no seat on
// file has no pool at all instead of a fresh monthly one.
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

const seatDays = readFileSync('src/server/seatDays.ts', 'utf8');
const tenant = readFileSync('src/server/tenantService.ts', 'utf8');
const ai = readFileSync('src/server/tutorAiRoutes.ts', 'utf8');
const batch102 = readFileSync('src/components/tos/batch102.test.ts', 'utf8');
const b155 = readFileSync('src/components/tos/batch155.test.ts', 'utf8');
const b156 = readFileSync('src/components/tos/batch156.test.ts', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test as string;

// The spent marker survives everything except a payment
ok(seatDays.split("aiCreditsSeedToken: ''").length - 1 === 1, 'seatDays clears the seed marker in exactly one place');
ok(seatDays.includes("a payment renews the seat's AI credits") && seatDays.includes('reopenedAt: nowIso,'), 'that one place is the payment reopen (a payment renews the seat)');
ok(!seatDays.includes("startedAt: nowIso,\n        aiCreditsSeedToken: ''"), 'the free-seat assignment no longer wipes the marker');
ok(!seatDays.includes("startedAt: nowIso,\n      aiCreditsSeedToken: ''"), 'the move-to-free-seat target no longer wipes the marker');
ok(tenant.split("aiCreditsSeedToken: ''").length - 1 === 0, 'tenantService never clears the seed marker');
ok(!tenant.includes('switchedOnAt: nowIso, aiCreditsSeedToken'), 'the switch-on path keeps the seat pool');
ok(ai.includes("!seat || !String(seat.aiCreditsSeedToken || '')"), 'the fresh-seed rule still guards the pool');

// No seat, no pool
ok(ai.includes("kind: 'none'") && ai.includes("return { kind: 'none', allowance, lowAt, remaining: 0 }"), 'a student with no seat has no pool instead of a monthly fallback');
ok(!ai.includes('fall back to the monthly pool'), 'the monthly fallback comment is gone');
ok(ai.includes("creditsKind === 'none'") && ai.includes("httpError(403, 'Your AI credits come with your seat"), 'the chat refuses a seatless student');
ok(ai.includes("kind: 'seat' | 'monthly' | 'none'"), 'creditsKind accepts the none kind');

// Renewal messages
ok(ai.includes('Credits on a free seat do not renew.'), 'a free seat never renews (exhausted message)');
ok(ai.includes('renews with a new payment.'), 'a paid seat renews with a new payment');
ok(ai.includes('aiCreditsSeedToken: AI_CREDITS_SEED_TOKEN'), 'the spend still writes the seed marker');

// Older checks match the new semantics
ok(batch102.includes('only a payment reopen clears the seed marker (seatDays)'), "batch 102's seatDays check matches the new semantics");
ok(batch102.includes('never clear the seed marker (tenantService)'), "batch 102's tenantService check matches the new semantics");

// Chain
ok(pkg.includes('batch162.test.ts && npx tsx src/components/tos/batch163.test.ts'), 'the npm test chain runs batch 163');
ok(b155.includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts'), "batch 155's chain check points at batch 170");
ok(b156.includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts'), "batch 156's chain check points at batch 170");

console.log(`batch 163: ${pass} checks, ${fail} failed`);
if (fail) process.exit(1);
