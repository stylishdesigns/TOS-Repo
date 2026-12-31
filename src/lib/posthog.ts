// Batch 1077: PostHog analytics for the app shell (login + the student,
// tutor and admin portals). Public landing pages and the install/signup
// flow stay untracked, so facility websites never feed this project.
// The token is a write-only project key: safe to ship in a public bundle.
import posthog from 'posthog-js';

export const POSTHOG_TOKEN = 'phc_A9nhoi6feoxvZaepmwWMywpQ3stp6nyftowdxcuwzMBY';

let started = false;

export const posthogReady = () => started;

export function initPostHog(): void {
  if (started) return;
  started = true;
  try {
    posthog.init(POSTHOG_TOKEN, {
      api_host: 'https://us.i.posthog.com',
      autocapture: true,
      capture_pageview: 'history_change',
      session_recording: {
        // Every typed value is masked in replays: the owner watches screens,
        // never anything a student or tutor typed.
        maskAllInputs: true,
      },
      // Analytics must never block or break the app.
      capture_exceptions: true,
    });
  } catch {
    /* analytics is a nice-to-have: a failure here changes nothing in the app */
  }
}

export function tosIdentify(distinctId: string, props: Record<string, unknown>): void {
  try {
    if (!started) return;
    posthog.identify(distinctId, props);
  } catch {
    /* analytics is a nice-to-have */
  }
}

export function tosFacility(centreId: string | null, centreName?: string): void {
  try {
    if (!started || !centreId) return;
    posthog.group('facility', centreId, centreName ? { name: centreName } : undefined);
  } catch {
    /* analytics is a nice-to-have */
  }
}

export function tosReset(): void {
  try {
    if (!started) return;
    posthog.reset();
  } catch {
    /* analytics is a nice-to-have */
  }
}
