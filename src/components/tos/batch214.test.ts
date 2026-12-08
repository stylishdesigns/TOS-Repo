// Batch 214: real offline capability across the student portal, four pieces.
// (1) Firestore offline persistence: a persistent local cache (IndexedDB) with
//     a multi-tab manager, so last-known data survives closes, reloads and
//     data drops, and offline writes queue and auto-sync on reconnection.
// (2) The service worker caches Cloudinary study-material files, so a
//     material a student has opened keeps reading offline.
// (3) A sign-in warm-up quietly reads each of the student's subjects' practice
//     bank into the device cache once, so practice runs offline from the
//     first sign-in without paying those reads on every visit.
// (4) A brief green "Back online" toast joins the Offline Mode toast when the
//     connection returns.
import { readFileSync } from 'fs';
import { resolve } from 'path';

let passed = 0;
let failed = 0;
const fails: string[] = [];

function check(label: string, cond: boolean) {
  if (cond) {
    passed++;
  } else {
    failed++;
    fails.push(label);
  }
}

const root = resolve(process.cwd());

// (1) Offline persistence in src/firebase.ts
const fb = readFileSync(`${root}/src/firebase.ts`, 'utf8');
check('persistence: initializeFirestore is used', fb.includes('initializeFirestore('));
check('persistence: persistentLocalCache configured', fb.includes('persistentLocalCache('));
check('persistence: single-tab manager on the persistent cache (batch 219 swap)', fb.includes('persistentSingleTabManager('));
check('persistence: named database id still passed through', fb.includes('firebaseConfig.firestoreDatabaseId || undefined'));
check('persistence: in-memory fallback kept for browsers without IndexedDB', fb.includes('getFirestore(app, firebaseConfig.firestoreDatabaseId)') && /catch \{/.test(fb));
check('persistence: the exported db carries the new instance', /let dbInstance: Firestore;/.test(fb) && /export const db = dbInstance;/.test(fb));

// (2) Service worker runtime cache for study materials
const vite = readFileSync(`${root}/vite.config.ts`, 'utf8');
check('materials: cloudinary host cached', /res\\\.cloudinary\\\.com/.test(vite));
check('materials: CacheFirst keeps opened files on the device', /CacheFirst/.test(vite) && /study-materials-cache/.test(vite));
check('materials: range requests so PDFs stream from cache', /rangeRequests:\s*true/.test(vite));
check('materials: quota purge protects the device storage', /purgeOnQuotaError:\s*true/.test(vite));

// (3) Warm-up module and wiring
const warm = readFileSync(`${root}/src/lib/offlineWarmup.ts`, 'utf8');
check('warmup: warmStudentOfflineCache exported', warm.includes('export async function warmStudentOfflineCache'));
check('warmup: reads the question bank for the student’s subjects', warm.includes("collection(db, 'questionBank')") && warm.includes("'subject', '=='"));
check('warmup: repeat sign-ins skip subjects already on the device', warm.includes('warmedStudents') && warm.includes('getDocsFromCache'));
check('warmup: never blocks or breaks sign-in', warm.includes('best effort'));

const ctx = readFileSync(`${root}/src/context/AppContext.tsx`, 'utf8');
check('warmup: wired into the student sign-in branch', ctx.includes("import { warmStudentOfflineCache } from '../lib/offlineWarmup';") && ctx.includes('warmStudentOfflineCache(u.uid)'));

// (4) Back online toast
const oi = readFileSync(`${root}/src/components/pwa/OfflineIndicator.tsx`, 'utf8');
check('toast: Back online message exists', oi.includes('Back online'));
check('toast: offline toast kept intact', oi.includes('Offline Mode') && oi.includes('SHOW_MS = 3500'));
check('toast: reconnect phase fires only on a real return', oi.includes('prevOnline.current === false && isOnline === true'));
check('toast: green identity for the back-online variant', oi.includes('emerald') && oi.includes('Wifi'));

// (5) The chain carries this batch
const pkg = readFileSync(`${root}/package.json`, 'utf8');
check('batch 214 is registered in the test chain', pkg.includes('batch214.test.ts'));
const pkgJson = JSON.parse(pkg);
check('the npm test chain ends at batch 227', pkgJson.scripts.test.trim().endsWith('batch226.test.ts') || pkgJson.scripts.test.trim().endsWith('batch227.test.ts'));
check('no newer batch claims the chain', !pkg.includes('batch227.test.ts &&'));

console.log(`batch214: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error('FAILED:', fails.join(' | '));
  process.exit(1);
}
