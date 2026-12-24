// Batch 1057: bank maths renders as maths, never as raw LaTeX. The user
// caught "$ \frac{3}{ \sqrt{3}}$" printing as text in the console's
// question library and asked why, remembering the earlier presentation
// fix. That earlier fix (batch 170) was superscripts on the student
// practice screens; full LaTeX runs had no renderer anywhere. Now
// MathText reads $...$ runs too: stacked fractions, square and nth roots,
// superscripts and subscripts and the symbol macros exam questions use,
// wired into the console library, mock bank and question bank. A dollar
// run without a LaTeX command stays money text, not maths.
import { strict as assert } from 'assert';
import { parseMathNodes } from '../../components/student-portal/tabs/MathText';
import * as fs from 'fs';

let n = 0;
const ok = (c: boolean, msg?: string) => { n += 1; assert.ok(c, msg); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

// The parser reads the exam-level subset.
const f = parseMathNodes('\\frac{3}{\\sqrt{3}}');
ok('frac' in f[0], 'frac parses');
if ('frac' in f[0]) {
  ok(f[0].frac[0].length === 1 && 't' in f[0].frac[0][0] && f[0].frac[0][0].t === '3', 'numerator');
  const den = f[0].frac[1];
  ok(den.length === 1 && 'root' in den[0], 'denominator is a root');
  if ('root' in den[0]) ok(den[0].root.length === 1 && 't' in den[0].root[0] && den[0].root[0].t === '3', 'root radicand');
}
const r = parseMathNodes('\\sqrt[3]{8}');
ok(r.length === 1 && 'root' in r[0] && r[0].index !== null, 'nth root with index');
const t = parseMathNodes('2\\times 3 \\div 4');
ok(t.some((x) => 't' in x && x.t.includes('\u00d7')), 'times macro');
ok(t.some((x) => 't' in x && x.t.includes('\u00f7')), 'div macro');
const pw = parseMathNodes('x^{2}+y_{1}');
ok(pw.some((x) => 'sup' in x), 'superscript');
ok(pw.some((x) => 'sub' in x), 'subscript');
ok(parseMathNodes('\\leq 5').some((x) => 't' in x && x.t.includes('\u2264')), 'leq');
ok(parseMathNodes('\\text{Answer }3').some((x) => 't' in x && x.t === 'Answer '), 'text macro');
ok(parseMathNodes('\\mystery{1}').some((x) => 't' in x && x.t.includes('mystery')), 'unknown macro keeps its word');

// The renderer and the money guard stay in the component.
const mt = src('src/components/student-portal/tabs/MathText.tsx');
ok(mt.includes('const MATH_RUN = /\\$([^$]+)\\$/g'), 'math-run split');
ok(mt.includes("m[1].includes('\\\\')"), 'a dollar run without a command stays money');
ok(mt.includes('SUP_RE'), 'batch 170 caret powers still ride the plain stretches');
ok(mt.includes("style={{ verticalAlign: '-0.45em' }}"), 'fractions stack inline');

// The console surfaces now render through it.
const lib = src('src/components/tos/TosQuestionLibrary.tsx');
ok(lib.includes("import { MathText } from '../student-portal/tabs/MathText';"), 'library import');
ok((lib.match(/<MathText as="span"/g) || []).length === 5, 'library stem, guide, options, explanation and the grouped passage');
const mocks = src('src/components/tos/TosMocks.tsx');
ok(mocks.includes("from '../student-portal/tabs/MathText'"), 'mock bank import');
ok((mocks.match(/<MathText as="span" text=\{q\.text\}/g) || []).length === 2, 'both mock bank rows');
const bank = src('src/components/tos/TosQuestionBank.tsx');
ok(bank.includes("from '../student-portal/tabs/MathText'"), 'question bank import');
ok(bank.includes('<MathText as="span" text={q.text} />'), 'question bank row');

console.log(`batch1057: ${n} passed, 0 failed`);
