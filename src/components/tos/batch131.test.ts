/**
 * Batch 131: the payment-review decline reason and the two amount inputs on
 * StudentDetailModal's white cards read in dark mode (dark text, visible
 * placeholder) - batch 128's fix had landed on the record-payment note field
 * and its substring check matched the wrong textarea.
 */
import * as fs from 'fs';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const read = (p: string) => fs.readFileSync(p, 'utf8');

const fin = read('src/components/finance/FinanceManager.tsx');
const sdm = read('src/components/modals/StudentDetailModal.tsx');
const pkg = read('package.json');

const after = (s: string, anchor: string, span = 600) => {
  const i = s.indexOf(anchor);
  return i < 0 ? '' : s.slice(i, i + span);
};

// 1. Review modal decline reason: dark text on the white field, visible placeholder.
check('finance: decline reason textarea carries text-slate-900',
  after(fin, 'Reason for declining (optional, shown to the student)').includes('text-slate-900'));
check('finance: decline reason keeps its white background',
  after(fin, 'Reason for declining (optional, shown to the student)').includes('bg-white'));
check('finance: decline reason placeholder is muted, not inherited white',
  after(fin, 'Reason for declining (optional, shown to the student)').includes('placeholder:text-slate-400'));

// 2. StudentDetailModal amount inputs read on their white cards.
check('sdm: payment amount input carries text-slate-900',
  after(sdm, 'placeholder={`Max ${liveBalance}`}', 400).includes('text-slate-900'));
check('sdm: fee amount input carries text-slate-900',
  after(sdm, 'placeholder="e.g. 50000"', 400).includes('text-slate-900'));

// 3. batch128's old substring check can no longer pass on the wrong field.
check('batch128: decline check is anchored to the label',
  read('src/components/tos/batch128.test.ts').includes('const declineIdx = fin.indexOf'));

check('pkg: batch131.test.ts in the chain', pkg.includes('batch131.test.ts'));

if (failures > 0) { console.log(`batch131: ${failures} checks failed`); process.exit(1); }
console.log('batch131: all checks passed');
