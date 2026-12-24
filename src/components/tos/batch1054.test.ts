// Batch 1054: the student payment history shows the five newest payments
// by default with a More button under the list that opens the rest (and a
// Show less to fold it back). The list keeps its newest-first order.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

ok(chainState.includes('const NEWEST = 1058;'), 'the chain horizon records batch 1055');
let stale = 0;
for (let n = 1059; n <= 1073; n++) { if (existsSync(join(root, `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, 'no batch number beyond 1057 exists yet');

ok(more.includes('const [showAllPayments, setShowAllPayments] = useState(false);'), 'the open/closed state exists');
ok(more.includes('.slice(0, showAllPayments ? undefined : 5)'), 'five newest by default, all when opened');
ok(more.includes('.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())'), 'the list still sorts newest first');
ok(more.includes('studentPayments.length > 5 && ('), 'the More button only appears past five');
ok(more.includes(`'Show less' : \`More (\${studentPayments.length - 5} earlier payments)\``), 'the button opens and folds the list');
ok(more.includes('onClick={() => setShowAllPayments((v) => !v)}'), 'the button toggles');
ok(more.includes('w-full py-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold'), 'the button is full width with a 44px touch target');

console.log(`batch1054: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
