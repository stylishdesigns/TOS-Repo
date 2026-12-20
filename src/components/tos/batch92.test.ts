/**
 * Batch 92 tests: leftover trial data can never drive a facility's status
 * again, and the trial-leftover repair lifts only the billing sweep's own
 * suspensions on facilities that never paid.
 * Source-of-truth checks (read the code, assert its shape).
 */
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const expect = (cond: boolean, label: string) => {
  if (cond) { pass++; console.log(`  ok ${label}`); }
  else { fail++; console.error(`  FAIL ${label}`); }
};

const tenant = readFileSync('src/server/tenantService.ts', 'utf8');
const provisioning = readFileSync('src/server/provisioning.ts', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const portal = readFileSync('src/components/tos/TosPortal.tsx', 'utf8');
const centres = readFileSync('src/components/tos/TosCentres.tsx', 'utf8');

console.log('Batch 92: leftover trial data is inert');
expect(
  !tenant.includes("billing.trialEndsAt ? new Date(billing.trialEndsAt)"),
  'effectiveStatus no longer reads billing.trialEndsAt'
);
// Batch 1006 retired the paid-through clock: effectiveStatus reads neither
// trial dates nor skippedTrial any more, and a facility is Active or
// Suspended, so leftover trial data drives no status at all.
expect(
  !tenant.includes('skippedTrial') && !tenant.includes('trialEndsAt'),
  'effectiveStatus reads no trial leftover any more'
);
expect(
  tenant.includes("export type EffectiveStatus = 'active' | 'suspended';"),
  'effectiveStatus keeps every non-suspended facility active'
);

console.log('Batch 92: the trial-leftover repair');
expect(provisioning.includes('export async function repairTrialLeftovers'), 'repairTrialLeftovers exported from provisioning');
expect(provisioning.includes("export const BILLING_SWEEP_SUSPENSION_REASON = 'Billing sweep: trial or paid period ended plus the grace days.'"), 'sweep reason is a shared constant');
expect(provisioning.includes("suspendedReason: BILLING_SWEEP_SUSPENSION_REASON"), 'runBillingSweep writes the shared reason');
expect(provisioning.includes("centre.status === 'suspended' &&") && provisioning.includes('neverPaid &&'), 'the repair lifts only never-paid suspended facilities');
expect(provisioning.includes("String(centre.suspendedReason || '') === BILLING_SWEEP_SUSPENSION_REASON"), 'the repair lifts only the sweep-recorded reason');
expect(!/suspendedReason:\s*FieldValue\.delete\(\)[\s\S]{0,200}never a suspension a person/.test(provisioning) && provisioning.includes('suspendedReason: FieldValue.delete()'), 'the lift clears the suspension reason field');
expect(['trialEndsAt', 'trialStartedAt', 'trialMaxSeats'].every((f) => provisioning.includes(`'${f}'`)), 'the repair clears the three leftover trial fields');
expect(provisioning.includes("String(billing.planId || '') === 'centre_trial'"), 'the repair clears the leftover trial plan id');
expect(provisioning.includes("action: 'TRIAL_LEFTOVER_REPAIR'"), 'applying is audited');

console.log('Batch 92: the console repair button (dry run first)');
expect(routes.includes("app.post('/api/tos/trial-leftovers/repair'"), 'the repair endpoint is registered');
expect(routes.includes('const apply = req.body?.apply === true'), 'the endpoint applies only on apply true');
expect(portal.includes("'Check trial leftovers'"), 'the check (dry-run) button exists');
expect(portal.includes("'Apply trial repair'"), 'the apply button appears after the dry run');
expect(portal.includes("api('/api/tos/trial-leftovers/repair', { method: 'POST', body: { apply } })"), 'the console calls the repair endpoint');
expect(portal.includes('Nothing to repair'), 'the dry run reports when there is nothing to repair');
expect(portal.includes('Suspends facilities whose paid period ended plus the grace days'), 'the sweep card copy no longer mentions trials');

console.log('Batch 92: the reactivate control still exists');
expect(centres.includes('Reactivate facility'), 'the suspended detail card still offers Reactivate facility');

console.log(`\nbatch92: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
