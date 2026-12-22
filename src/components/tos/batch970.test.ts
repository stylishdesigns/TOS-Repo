// BATCH 970: the done screen's top action is Practise again, and the length
// dropdown shows digits only.
// The user asked Sat 19 Dec 2026: the See my analytics button the top of the
// practice done screen carries should be a Practise again button instead, so
// the page has Practise again at both the top and the bottom; and when the
// student opens the question-count dropdown, only the digits show, with the
// word "questions" gone from every option.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
const cbtWrapper = read('src/components/student-portal/tabs/CbtTabWrapper.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. Practise again sits at the top and the bottom ----
ok(!practice.includes('See my analytics'), 'the See my analytics button is gone');
ok(!practice.includes('onSeeAnalytics'), 'the onSeeAnalytics prop is gone from StudentPractice');
ok((practice.match(/Practise again/g) || []).length >= 2, 'Practise again appears at the top and bottom of the done screen');
const topIdx = practice.indexOf('Practise again');
const scoreIdx = practice.indexOf('p-8 border border-slate-200/90 shadow-sm text-center space-y-2');
ok(topIdx > -1 && scoreIdx > topIdx, 'the top action sits above the score card');
const bottomIdx = practice.indexOf('Practise again', scoreIdx);
ok(bottomIdx > -1 && practice.indexOf('Choose another topic') > bottomIdx, 'the bottom action sits above Choose another topic');
const topClick = practice.lastIndexOf('onClick={startSession}', topIdx);
ok(topClick > -1 && topIdx - topClick < 400, 'the top action restarts the session');
ok(!cbtWrapper.includes('onSeeAnalytics'), 'the CBT wrapper no longer passes onSeeAnalytics');
ok(!practice.includes('Review wrong answers'), 'the review wrong answers button stays removed (batch 963)');

// ---- 2. the dropdown is digits only ----
ok(practice.includes('options={lengthDropdownOptions.map((n) => ({ value: String(n), label: String(n) }))}'), 'the length dropdown options render as bare digits');
ok(!practice.includes('${n} questions'), 'no option appends the word questions');
ok(practice.includes('const lengthDropdownOptions = useMemo('), 'the adaptive dropdown itself survives');

// ---- 3. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1043;'), 'the chain horizon records batch 971');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');
ok(existsSync('src/components/tos/batch967.test.ts'), 'the batch 967 test file exists');
ok(existsSync('src/components/tos/batch969.test.ts'), 'the batch 969 test file exists');

console.log(`batch970: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
console.log('batch970: checks complete');
