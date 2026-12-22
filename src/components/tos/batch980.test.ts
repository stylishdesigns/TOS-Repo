// BATCH 980: the mock exam renders again and its buttons show they are
// working. The user hit it Sat 19 Dec 2026: resuming a mock crashed with
// "cannot access P before initialization" because the batch 978 sheet block
// read idx above its useState line, and the start / resume / rules buttons
// only swapped their label while loading, no spinner, no disabled look.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the crash is gone: the sheet block sits below the state lines ----
const idxLine = tm.indexOf('const [idx, setIdx] = useState');
const gridLine = tm.indexOf('const gridBlock = blocks.find');
ok(idxLine > -1 && gridLine > idxLine, 'gridBlock reads idx only after idx is declared');
ok(tm.indexOf('const mockCalc = paper.questions.some') > idxLine, 'the calculator gate sits below the state lines too');
ok(!/const gridBlock[\s\S]*?const \[idx, setIdx\]/.test(tm), 'no sheet line precedes the idx declaration anymore');

// ---- 2. the three mock buttons carry a live spinner ----
ok(tm.includes('UserPlus, Loader2, Coffee, Zap } from \'lucide-react\';'), 'Loader2 is imported');
const spin = tm.split("{starting ? <Loader2 className=\"w-5 h-5 animate-spin\" /> : <Play className=\"w-5 h-5\" />}").length - 1;
ok(spin === 4, `all four mock buttons spin while starting (found ${spin})`);
ok(tm.includes("'Start the mock'") && tm.includes("'Resume the mock'"), 'the start and resume labels stay');
ok(tm.includes("I've read the rules, start"), 'the rules-sheet label stays');
ok(tm.includes("${starting ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white active:scale-[0.99]'}"), 'the disabled look rides the resume button too');

// ---- 3. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1041;'), 'the chain horizon records batch 980');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');
ok(read('src/components/tos/batch978.test.ts').includes('NEWEST = 1041'), 'the previous batch rides the new horizon');

console.log(`batch980: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
fails.forEach((m) => console.log(`  FAIL: ${m}`));
if (fails.length) process.exit(1);
