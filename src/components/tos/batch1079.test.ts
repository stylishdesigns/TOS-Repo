// Batch 1079: Sentry error tracking rides the app shell. Sentry.io was signed
// into with the owner's Google account, the TutorialOS org's javascript-react
// project created, and the DSN wired the same way PostHog was in batch 1077:
// app shell only (login + student, tutor and admin portals), public landing
// pages and the install/signup flow stay out so facility websites never feed
// this project. Errors only: tracing is off, and there is no replay because
// PostHog already records sessions.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const sentry = read('src/lib/sentry.ts');
const main = read('src/main.tsx');

// The DSN is the project's own public, write-only key.
ok(sentry.includes("SENTRY_DSN = 'https://225c5c7874457fe43b4c4bb0515e61b2@o4512700513648640.ingest.us.sentry.io/4512700518301696'"), 'the DSN is the TutorialOS project key');

// Init is guarded and errors-only.
ok(sentry.includes('if (started) return;'), 'initSentry runs once');
ok(sentry.includes("tracesSampleRate: 0,"), 'tracing is off: zero span volume on the free plan');
ok(!sentry.includes('sessionReplayIntegration'), 'no replay: PostHog already records sessions');
ok(sentry.includes('Sentry.captureException'), 'explicit capture helper exists');
ok(sentry.includes('nice-to-have'), 'a Sentry failure changes nothing in the app');

// The app shell wiring matches PostHog's.
ok(main.includes("import { initSentry } from './lib/sentry';"), 'main imports the Sentry module');
ok(main.includes('if (appShell) initSentry();'), 'Sentry rides the same app-shell guard as PostHog');
ok(main.indexOf('if (appShell) initSentry();') < main.indexOf('if (appShell) initPostHog();'), 'Sentry initializes before PostHog');

// The dependency is on file.
ok(read('package.json').includes('"@sentry/react"'), '@sentry/react is a dependency');

if (failed) { console.log(`batch1079 FAIL: ${failed} of ${passed + failed}`); process.exit(1); }
console.log(`batch1079 ok: ${passed} checks`);
