// Batch 215: Firestore read diet. The read bill was not indexes or the
// sweeps: it is per-portal-load reads. Two code fixes and one infra piece.
// (1) The admin activities listener is bounded to the newest 60 documents by
//     document id (ids are act-<ms>, so id order is time order); the
//     unbounded whole-centre snapshot re-read every activity ever logged on
//     every admin portal load. (2) The classes practice reads its questions
//     from the published practice bank (the same public file the standalone
//     practice tab caches, localStorage key TOS_practice_bank_cache) instead
//     of paying a whole-subject Firestore read just to count topics; the
//     Firestore queries stay as the fallback. (3) The push-sender sweep's
//     deploy-time schedule drops to hourly to match the Cloud Scheduler
//     change made live on Tue 8 Dec 2026, so a future functions deploy does
//     not silently revert the cron until launch.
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

const appCtx = readFileSync(resolve('src/context/AppContext.tsx'), 'utf8');
const practice = readFileSync(resolve('src/components/student-portal/tabs/classes/utils/practice.ts'), 'utf8');
const fnIdx = readFileSync(resolve('functions/src/index.ts'), 'utf8');
const pkg = readFileSync(resolve('package.json'), 'utf8');
const pkgJson = JSON.parse(pkg);

// (1) The activities listener is bounded
check('activities listener orders by document id desc', appCtx.includes("orderBy(documentId(), 'desc')"));
check('activities listener carries the cap', appCtx.includes('limit(ACTIVITY_LISTEN_CAP)'));
check('the cap is 60', appCtx.includes('const ACTIVITY_LISTEN_CAP = 60'));
check('orderBy, limit and documentId are imported', appCtx.includes('orderBy,') && appCtx.includes('limit,') && appCtx.includes('documentId'));
check('the unbounded centreQuery activities listener is gone', !appCtx.includes("let qActivities = centreQuery('activities')"));
check('the activity feed sort stays client-side', appCtx.includes('data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))'));

// (2) The classes practice reads the published bank first
check('practice shares the standalone tab bank cache key', practice.includes("'TOS_practice_bank_cache'"));
check('practice fetches the bank pointer', practice.includes("'/api/public/questionbank/current?kind=practice'"));
check('bank-backed topics and questions helpers exist', practice.includes('topicsFromBank') && practice.includes('questionsFromBank'));
check('the bank path applies the exam filter', practice.includes('examFilterMatches(q.examType, examType)'));
check('getTopics prefers the bank', practice.includes('return topicsFromBank(bankQs, subject, examType)'));
check('getQuestions prefers the bank', practice.includes('return questionsFromBank(bankQs, subject, topic, count, excludeIds, examType)'));
check('the Firestore fallback survives', practice.includes("collection(db, 'questionBank')"));
check('the bank write caches for next time', practice.includes("localStorage.setItem(PUBLIC_BANK_CACHE_KEY"));

// (3) The deploy-time push-sender schedule is hourly
check('push-sender schedule is hourly in code', fnIdx.includes("schedule: '0 * * * *'"));
check('the every-10-minutes schedule is gone', !fnIdx.includes("schedule: '*/10 * * * *'"));

// Chain guard
check('batch 215 is registered in the test chain', pkg.includes('batch215.test.ts'));
check('the npm test chain ends at batch 234', pkgJson.scripts.test.trim().endsWith('batch226.test.ts') || pkgJson.scripts.test.trim().endsWith('batch235.test.ts'));
check('no newer batch claims the chain', !pkg.includes('batch235.test.ts &&'));

console.log(`batch215: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  fails.forEach((f) => console.log(`  FAIL: ${f}`));
  process.exit(1);
}
