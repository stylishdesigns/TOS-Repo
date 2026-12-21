import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const css = read('../../index.css');
const fin = read('../finance/FinanceManager.tsx');

// The sweep rule for text-slate-900 must exclude the same-element compound.
ok(/\.tos-canvas-dark \.text-slate-900:not\(\.bg-white\.text-slate-900, \.bg-slate-100\.text-slate-900, \.bg-white /.test(css),
  'the text-slate-900 sweep rule excludes same-element bg-white');
ok(/\.tos-canvas-dark \.text-slate-600:not\(\.bg-white\.text-slate-600, \.bg-slate-100\.text-slate-600, \.bg-white /.test(css),
  'the text-slate-600 sweep rule excludes same-element bg-white (the button icon)');

// The whole class is fixed: every sweep text rule with the ancestor-light
// exclusion list carries the compound exception for its own class.
const rules = css.match(/\.tos-canvas-dark \.text-[^\s:{]+:not\(/g) || [];
ok(rules.length >= 15, `the sweep has ${rules.length} text rules with exclusion lists (expected >= 15)`);
const missing = rules
  .map((r) => r.replace(/:not\($/, ''))
  .filter((sel) => {
    const cls = sel.split(' ').pop() as string;
    return !css.includes(`:not(.bg-white${cls}, .bg-slate-100${cls}, .bg-w`) ? true : false;
  });
ok(missing.length === 0, `every sweep text rule carries its compound exception; missing: ${missing.join(', ')}`);

// The button itself is unchanged: dark bold label on its own white pill.
ok(fin.includes('text-xs font-bold text-slate-900 bg-white hover:bg-orange-50'),
  'the Exam program fee button keeps its dark bold label on a white pill');

console.log(`--- batch141: ALL ${passed} CHECKS PASSED ---`);
