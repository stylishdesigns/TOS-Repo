// Batch 219: the tutor portal's empty data screens. Data, rules and queries
// were all fine: Firestore REST returned the 11 timetable rows for the tutor,
// the security rules allow them, and one-shot reads (greeting, Next Pay)
// worked. The drop was client-side: batch 214 turned on the Firestore
// multi-tab cache manager, and on firebase 12.19.0 that setup kills the
// page's Firestore client once a listener is refused by the security rules
// (tutors and students are refused the admins feed), so every live listener
// went silent and listener-fed screens came up empty. Batch 214's offline
// persistence itself stays; the multi-tab manager is swapped for the
// single-tab manager.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));
let pass = 0, fail = 0;
const ok = (cond: any, label: string) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const fb = readFileSync(join(root, 'src/firebase.ts'), 'utf8');
ok(fb.includes('persistentSingleTabManager('), 'Firestore uses the single-tab manager');
ok(!fb.includes('persistentMultipleTabManager'), 'the multi-tab manager is gone');
ok(fb.includes('persistentLocalCache({'), 'offline persistence (batch 214) stays');
ok(fb.includes('getFirestore(app,'), 'the IndexedDB-less fallback is intact');
ok(fb.includes('Batch 219: batch 214'), 'the batch note explains the swap');

const pkg = readFileSync(join(root, 'package.json'), 'utf8');
const pkgJson = JSON.parse(pkg);
const chain = pkgJson.scripts.test;
const b216 = readFileSync(join(root, 'src/components/tos/batch216.test.ts'), 'utf8');
const b218 = readFileSync(join(root, 'src/components/tos/batch218.test.ts'), 'utf8');
const newer = readdirSync(join(root, 'src/components/tos'))
console.log(`batch219: ${pass} passed, ${fail} failed`);
if (fail > 0) throw new Error(`FAIL: batch219 has ${fail} failing checks`);
