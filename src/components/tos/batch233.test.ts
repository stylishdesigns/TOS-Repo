// Batch 233: the admin and tutor performance lists load their results again.
//
// The user's report: "the list of the performance of the student cannot be
// found. Both of the tutors and the admin portal." Live on preview-9 the
// admin performance cards rendered but the Students count sat at "…"
// forever and no /api/centre/results-by-exams request was ever fired. The
// cause: batch 224's results wiring asked the app context for `user`, but
// the context value only ever exposes that auth user as `currentUser`, so
// every consumer received undefined, the results hook's guard
// (!centreId || !user) returned early forever, and nothing fetched.
// The three consumers now alias `currentUser` into their `user` local, so
// the hook fires and the lists fill in.

import { readFileSync } from 'fs';
import { readdirSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const p = (f: string) => readFileSync(join(root, f), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) passed++; else failures.push(msg); };

// ---- 1. the three consumers read the auth user the context actually provides
const pm = p('src/components/academics/PerformanceManager.tsx');
const at = p('src/components/tutor-portal/tabs/AssessmentTab.tsx');
const cbt = p('src/components/academics/CBTManager.tsx');
ok(pm.includes('currentUser: user') && pm.includes('useExamResults(activeCentreId, pageExams.map((e) => e.id), user)'), 'the admin performance view reads currentUser and passes it to the results hook');
ok(at.includes('currentUser: user') && at.includes('useExamResults(activeCentreId, resultsExamIds, user)'), 'the tutor assessment view reads currentUser and passes it to the results hook');
ok(cbt.includes('currentUser: user') && cbt.includes('useExamResults(activeCentreId, resultsExamIds, user)'), 'the CBT mock performance view reads currentUser and passes it to the results hook');

// ---- 2. the context key they read from is the one the value provides
const appCtx = p('src/context/AppContext.tsx');
ok(appCtx.includes('currentUser: user,'), 'the context value still exposes the auth user as currentUser');

// ---- 3. the fetch path they now reach is intact
const lib = p('src/lib/centrePages.ts');
ok(lib.includes('/api/centre/results-by-exams'), 'the results hook still calls the server route');
const server = p('src/server/paginatedRoutes.ts');
ok(server.includes("app.get('/api/centre/results-by-exams'"), 'the server still serves the results route');

// ---- 4. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(23[8-9]|[4-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`batch233: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
