/**
 * Seat-policy sweep, fired by its Google Cloud twin's scheduler once a day.
 *
 * Warns facility admins before seat enforcement lands (see
 * src/server/seatSweep.ts): a 7-day landing-page warning for facilities below
 * the paid-seat minimum, one notice when the page actually pauses, and a
 * seats-finishing digest for running seats with 5 or fewer days left.
 *
 * Netlify only fires scheduled functions from the site's production deploy,
 * so this becomes automatic once this branch reaches main. Until then
 * POST /api/centre/seats/sweep runs the same sweep for one facility on demand.
 */
import { runSeatPolicySweep } from '../../src/server/seatSweep';

export default async () => {
  const result = await runSeatPolicySweep({});
  console.log('[seat-policy-sweep]', JSON.stringify(result));
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};

// Batch 193: the Netlify schedule is retired. The same sweep runs as a Google
// Cloud Function twin (functions/src/index.ts), which fires on its own from
// Cloud Scheduler, so nothing on Netlify needs to run it anymore.
