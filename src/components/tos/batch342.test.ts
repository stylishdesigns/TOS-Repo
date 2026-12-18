// Batch 342: the confirm path's overdue-lock release stops reaching the real
// Admin SDK.
//
// The user's ask (Thu 17 Dec 2026, "alright go on with the fix"): make the
// payment-release step testable without the live database, so the daily CI
// run stops hanging for minutes inside paymentService.test.ts and the
// release path finally gets real assertions instead of a silent catch.
//
// Shape:
//  - DecidePaymentInput gains an optional releaseLock seam: when set, the
//    confirm path calls it instead of lazily importing tenantService, whose
//    module pulls the real Admin SDK.
//  - Production routes never send releaseLock, so the lazy real-SDK import
//    stays the production path (batch 933's contract preserved verbatim).
//  - paymentService.test.ts and batch137.test.ts inject a stub, so neither
//    file touches live Firebase, in the chain or in CI.
//  - The runner's FIREBASE_ENV skip for paymentService.test.ts is retired:
//    the file runs everywhere now.

import { readFileSync, existsSync } from 'fs';

const pass: string[] = [];
const fails: string[] = [];
const ok = (msg: string, cond: any) => (cond ? pass.push(msg) : fails.push(msg));
const read = (f: string) => readFileSync(f, 'utf8');

const pay = read('src/server/paymentService.ts');
const testFile = read('src/server/paymentService.test.ts');
const b137 = read('src/components/tos/batch137.test.ts');
const runner = read('scripts/tos-tests.mjs');

// The seam: an optional releaseLock on the confirm input.
ok('the confirm input carries an optional releaseLock seam', pay.includes('releaseLock?:'));
ok('the seam documents itself as a test-only override', pay.includes('test seam for the post-confirmation overdue-lock release'));
ok('the seam types the release payload the service already sends', pay.includes('studentUid: string;') && pay.includes('newDue: string;'));

// Production path unchanged: the lazy real-SDK import stays the default.
ok('the release still lazily imports tenantService in production', pay.includes("await import('./tenantService')"));
ok('the seam only overrides the default, never replaces it', pay.includes("input.releaseLock ?? (await import('./tenantService')).releaseOverdueLock"));
ok('a restored lock still surfaces accessRestored on the result', pay.includes('accessRestored = true'));

// The tests now stub the release instead of reaching the live SDK.
ok('paymentService.test.ts injects the release stub in its decide helper', testFile.includes('releaseLock: releaseStub'));
ok('the stub records the calls it receives', testFile.includes('releaseCalls.push'));
ok('the release path asserts the confirmed window reaches the lock', testFile.includes('assert.equal(call.newDue, WIN.expiresAt)'));
ok('a restored lock surfaces accessRestored in the tests too', testFile.includes('assert.equal(out.accessRestored, true)'));
ok('batch137.test.ts gets the same isolation', b137.includes('releaseLock: releaseStub'));

// The runner skip is retired: the file runs everywhere now.
ok('the FIREBASE_ENV skip for paymentService.test.ts is retired', !runner.includes('NEEDS_FIREBASE_ENV'));

// Chain guards.
ok('batch341 is on the chain', existsSync('src/components/tos/batch341.test.ts'));
ok('no batch number beyond 343 exists yet', !existsSync('src/components/tos/batch344.test.ts'));

console.log(`batch342: ${pass.length} checks passed, ${fails.length} failed`);
if (fails.length) {
  fails.forEach((f) => console.log('  FAIL: ' + f));
  process.exit(1);
}
