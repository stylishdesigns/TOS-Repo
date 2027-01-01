// Batch 1079: Sentry error tracking for the app shell (login + the student,
// tutor and admin portals), matching PostHog's scope from batch 1077: public
// landing pages, the install page and the signup flow stay out, so facility
// websites never feed this project. The DSN is a public, write-only key:
// safe to ship in a public bundle.
import * as Sentry from '@sentry/react';

export const SENTRY_DSN = 'https://225c5c7874457fe43b4c4bb0515e61b2@o4512700513648640.ingest.us.sentry.io/4512700518301696';

let started = false;

export const sentryReady = () => started;

export function initSentry(): void {
  if (started) return;
  started = true;
  try {
    Sentry.init({
      dsn: SENTRY_DSN,
      // The ask was error capture, so tracing stays off (zero span volume on
      // the free plan) and there is no replay: PostHog already records
      // sessions. The free plan's 5,000 errors/month is the ceiling.
      tracesSampleRate: 0,
    });
  } catch {
    /* error tracking is a nice-to-have: a failure here changes nothing in the app */
  }
}

// Explicit capture for caught failures that would otherwise vanish (a failed
// API call, a bad row): the app stays quiet, Sentry keeps the trail.
export function tosReportError(err: unknown, context?: Record<string, unknown>): void {
  try {
    if (!started) return;
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
    /* error tracking is a nice-to-have */
  }
}
