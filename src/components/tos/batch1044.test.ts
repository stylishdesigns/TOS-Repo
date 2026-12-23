// Batch 1044: the practice review reads in question order, the essay
// review drops the 'marked by AI' line, a pure essay session's top card
// carries the AI's total mark instead of a question count, and the
// MCQ/Essay pop-up shows no pre-selected pick.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

ok(chainState.includes('const NEWEST = 1050;'), 'the chain horizon records batch 1044');
let stale = 0;
for (let n = 1050; n <= 1068; n++) { if (existsSync(join(root, `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, 'no batch number beyond 1045 exists yet');

ok(!sp.includes('rankOf'), 'the analytics review no longer ranks wrong answers first');
ok((sp.match(/\.sort\(\(a, b\) => a\.i - b\.i\)/g) || []).length === 2, 'both review blocks read in question order');
ok(!sp.includes('(a.essay ? 2 : (a.ok ? 1 : 0))'), 'the done screen sort no longer ranks wrong first');
ok(!sp.includes('Essays in this practice'), "the 'marked by AI' line under Review your answers is gone");
ok(sp.includes('essayOnly'), 'the review knows a pure essay session');
ok(sp.includes('essayAwarded'), 'the essay card carries the AI total');
ok(sp.includes('marks awarded'), 'the essay card reads marks awarded');
ok(sp.includes('{shownCorrect} of {shownAnswered} correct'), 'the MCQ card keeps its correct count');
ok((sp.match(/border-2 border-\[#E2E8F0\] bg-white px-4 flex items-center justify-between text-left hover:border-orange-600/g) || []).length === 2, 'both pop-up picks read neutral, none pre-selected');
ok(sp.includes('border-2 border-[#E2E8F0] bg-white px-4 flex items-center justify-between text-left hover:border-orange-600'), 'both pop-up picks read neutral');
ok(sp.includes('>MCQ</span>\n                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />'), 'the MCQ pick lost its selected chevron');

console.log(`batch1044: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
