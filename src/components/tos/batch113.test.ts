/**
 * Batch 113 checks: student ID card text legibility, the planner push
 * cross-account leak, and the never-fire-a-past-reminder rule.
 * Run: npx tsx src/components/tos/batch113.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

let passed = 0;
function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
}

const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const routes = read('src/server/notificationRoutes.ts');

// --- ID card: the facility name and the footer read bold and white ---
check('id card: facility name text carries the thickened weight 900 style (batch 128)', more.includes('font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.7" paint-order="stroke"'));
check('id card: the thickened style appears on all three facility-name texts (900 since batch 128)', (more.match(/font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.7"/g) || []).length === 3);
check('id card: facility name sizes bumped', more.includes('const centreSize = centreLines.length > 1 ? (centreLineLen > 18 ? 14 : 16) : 17;'));
check('id card: the grey "Issued by the facility" footer is gone', !more.includes('fill="#64748B" text-anchor="middle">Issued by the facility'));
check('id card: footer is white and bold', /<text x="220" y="684"[^>]*font-weight="900" fill="#FFFFFF"[^>]*>Issued by the facility<\/text>/.test(more));
check('id card: the old thin centreSize row is gone', !more.includes('(centreLineLen > 18 ? 13 : 15) : 15;'));

// --- queue: a reminder whose moment is past never queues ---
check('push queue: past reminders are refused at queue time', routes.includes("note: 'reminder time already passed; not queued'"));
check('push queue: past reminders clear their stale job ids', routes.includes(".doc(`prq_${id}`).delete().catch(() => {})") && routes.includes(".doc(`prq_${id}_pre`).delete().catch(() => {})"));
check('push queue: the guard sits before the job write', routes.indexOf('reminder time already passed; not queued') < routes.indexOf("doc(`prq_${id}`).set("));

// --- subscribe: one device belongs to one account ---
check('push subscribe: same-endpoint lookup across accounts exists', routes.includes('.where(`devices.${endpointHash(endpoint)}.endpoint`, \'==\', endpoint)'));
check('push subscribe: the endpoint is removed from other accounts', routes.includes("delete omap[endpointHash(endpoint)]"));
check('push subscribe: the current account is skipped', routes.includes('if (other.id === caller.uid) continue;'));

console.log(`ok batch 113: ${passed} checks passed BATCH113_GREEN`);
