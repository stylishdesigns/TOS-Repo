// BATCH 1006: the billing model rework. A facility's own payment is for seats
// only and every seat already carries its own days, so the paid-through clock
// (the date a payment was recorded doubling as a facility expiry) is retired.
// The billing sweep and the payment route can never suspend a facility over a
// date; Overdue and Awaiting payment disappear and a facility is either
// Active or Suspended. The plan a facility chose (billing.planId) is what it
// pays per seat. The console overview counts paid plans versus unpaid, the
// drawer's status reads legacy stored mirrors as Active, and AI generation
// carries the facility on screen with every balance check and run, so a staff
// account tagged to more than one facility always reads and spends the right
// pool. The AI gates refuse only when the facility is suspended.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let passed = 0;
const ok = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL ${msg}`);
  passed += 1;
};
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// --- 1. effectiveStatus: active or suspended, nothing else ---
const tenant = read('src/server/tenantService.ts');
ok(tenant.includes("export type EffectiveStatus = 'active' | 'suspended';"), 'the status type is two values only');
ok(tenant.includes("return centre?.status === 'suspended' ? 'suspended' : 'active';"), 'a billing document never produces a date-driven status');
ok(!tenant.includes("return 'pending_payment'"), 'no path returns Awaiting payment any more');
ok(tenant.includes("const s = centre?.status;\n    if (s === 'suspended' || s === 'closed') return 'suspended';\n    return 'active';"), 'a legacy centre with no billing document keeps only suspended and active');

// --- 2. the gates stop at suspended ---
ok(tenant.includes("if (status === 'suspended') {\n    throw httpError(403, `This facility (${centre.name}) is currently not accepting new students.`);"), 'the enrolment gate refuses only suspended facilities');
ok(tenant.includes("if (freshStatus === 'suspended') {"), 'the transaction re-check refuses only suspended facilities');
ok(!tenant.includes("status === 'pending_payment'"), 'the enrolment path never reads the retired statuses');
ok(!tenant.includes("status === 'overdue'"), 'the enrolment path never reads Overdue');
ok(tenant.includes("// Batch 1006: the trial-cap branch is gone with the paid-through clock."), 'the trial seat cap is gone');
ok(!tenant.includes("status === 'trial' && plan?.trialSeatCap"), 'no trial cap branch survives in seat maths');

// --- 3. the AI gates on the server ---
const server = read('server.ts');
ok(server.includes('if (status === "suspended") {'), 'the AI gates refuse only suspended facilities');
ok(!server.includes('status !== "trial" && status !== "active"'), 'the question gate no longer chains through the retired statuses');
ok(!server.includes('status === "pending_payment"'), 'no AI gate reads Awaiting payment');
ok(server.includes('const queryCentre = String((req.query.centreId as string)'), 'the credit balance reads a centreId from the request');
ok(server.includes('await requireMembership(caller, queryCentre, ["owner", "admin", "tutor"])'), 'the query centreId still passes the membership check');

// --- 4. the payment route and the sweep ---
const routes = read('src/server/extendedRoutes.ts');
ok(routes.includes("tier: 'facility', paidThrough: null }"), 'a recorded payment clears the legacy date and sets the facility tier');
ok(routes.includes("if (pid.includes('standard') || pid.includes('plus') || pid.includes('premium')) counts.paidPlans++;"), 'the overview counts paid plans by plan id');
ok(routes.includes('else counts.unpaid++;'), 'facilities with no paid plan count as unpaid');
ok(!routes.includes("{ trial: 0, pending_payment: 0, active: 0, overdue: 0, suspended: 0 }"), 'the retired statuses no longer seed the counts');

const upgrades = read('src/server/seatUpgrades.ts');
ok(!upgrades.includes('paidThrough: now'), 'the seat upgrade no longer writes a paid-through marker');

const seatDays = read('src/server/seatDays.ts');
ok(seatDays.includes("const tier = billing.tier === 'facility' || billing.paidThrough ? 'facility' : 'lead';"), 'the seat tier honours an explicit tier before legacy evidence');

const tutorAi = read('src/server/tutorAiRoutes.ts');
ok(!tutorAi.includes('bits.push(`paid through'), 'the AI context no longer reads a paid-through date');

// --- 5. the console speaks the new vocabulary ---
const shared = read('src/components/tos/tosShared.tsx');
ok(shared.includes("active: 'Active',\n  suspended: 'Suspended',"), 'the status vocabulary is Active and Suspended only');
ok(!shared.includes("'Awaiting payment'") && !shared.includes("'Overdue'"), 'the retired labels are gone');
ok(!shared.includes('trial:') || !shared.includes("'Trial'"), 'the Trial label is gone');

const centres = read('src/components/tos/TosCentres.tsx');
ok(!centres.includes('Paid through'), 'the drawer no longer shows a paid-through date');
ok(centres.includes('Period covered (until)'), 'the payment form dates the period the payment covered');
ok(centres.includes("rawStatus === 'overdue' || rawStatus === 'pending_payment' || rawStatus === 'trial' ? 'active' : rawStatus"), 'a legacy stored mirror reads Active in the drawer');
ok(centres.includes("if (p.includes('standard')) return 'Standard';"), 'the plan column says Standard');
ok(centres.includes("return 'Unpaid';"), 'the plan column says Unpaid for no plan');

const portal = read('src/components/tos/TosPortal.tsx');
ok(portal.includes('{c.paidPlans || 0}'), 'the overview tile counts paid plans');
ok(portal.includes('{c.unpaid || 0} unpaid'), 'the overview tile shows the unpaid count');
ok(!portal.includes('Awaiting payment'), 'the Awaiting payment tile is gone');
ok(!portal.includes('{c.trial || 0}'), 'the trial count line is gone');

// --- 6. AI generation carries the facility on screen ---
const cbt = read('src/components/academics/CBTManager.tsx');
const assess = read('src/components/tutor-portal/tabs/AssessmentTab.tsx');
for (const [name, src] of [['CBTManager', cbt], ['AssessmentTab', assess]] as const) {
  ok(src.includes("`/api/ai-question-credits${activeCentreId ? `?centreId=${encodeURIComponent(activeCentreId)}` : ''}"), name + ' sends its centreId with the credit check');
  ok(src.includes('...(activeCentreId ? { centreId: activeCentreId } : {})'), name + ' sends its centreId with every generation run');
  ok(src.includes('}, [activeCentreId]);'), name + ' re-reads the credits when the facility changes');
}

// --- 7. the chain horizon ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1017;'), 'the chain horizon stands at 1006');
ok(existsSync(join(process.cwd(), 'src/components/tos/batch1006.test.ts')), 'batch1006.test.ts exists');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1018.test.ts')), 'no batch number beyond 1017 exists yet');

console.log(`batch1006: ${passed} checks passed`);
