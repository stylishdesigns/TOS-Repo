// Batch 1060: the bank's backslash-free maths runs printed raw with their
// dollars. "Factorise $x^{2}+7x+12$" and "$(x+6)(x+2)$" reached the screen
// untouched because the renderer only parsed $...$ runs that carry a
// backslash command and dumped the rest as plain text under its money
// fallback. Money still keeps its sign; every other run parses as maths,
// and brace powers render as superscripts in plain stretches too.
import { readFileSync } from 'fs';
import { parseMathNodes } from '../student-portal/tabs/MathText';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fails.push(m); } };
const read = (p: string) => readFileSync(p, 'utf8');

const tm = read('src/components/student-portal/tabs/MathText.tsx');

// 1. the renderer routes plain-algebra runs through the parser, not the
//    money fallback, and keeps a pure money amount as money
ok(tm.split('renderNodes(parseMathNodes(m[1])').length - 1 === 2, 'both command and plain-algebra runs render as maths');
ok(tm.includes('/^\\d[\\d,]*(?:\\.\\d+)?$/'), 'the money guard matches only a pure amount');
ok(!/^\d[\d,]*(?:\.\d+)?$/.test('x^{2}+7x+12'), 'the money guard cannot swallow algebra');
ok(tm.includes('MONEY_RUN.test(m[1].trim())'), 'the money check reads the trimmed run');

// 2. brace powers render in the plain stretches too
ok(tm.includes('\\^\\{([^{}]{1,12})\\}'), 'the plain-stretch power scan takes brace powers');

// 3. the parser turns the bank's algebra into a real superscript
const alg = JSON.stringify(parseMathNodes('x^{2}+7x+12'));
ok(alg === JSON.stringify([{ t: 'x' }, { sup: [{ t: '2' }] }, { t: '+7x+12' }]), 'the bank algebra parses to a superscript, never raw braces');
const opt = JSON.stringify(parseMathNodes('(x+6)(x+2)'));
ok(opt === JSON.stringify([{ t: '(x+6)(x+2)' }]), 'a plain product run parses clean');
const frac = JSON.stringify(parseMathNodes('\\frac{3}{ \\sqrt{3}}'));
ok(frac.includes('"frac"') && frac.includes('"root"'), 'fractions and roots still parse (batch 1057 path)');

// 4. the screens that show bank questions stay wired
const lib = read('src/components/tos/TosQuestionLibrary.tsx');
ok((lib.match(/<MathText /g) || []).length >= 4, 'the question library renders text, guide, options and explanations as maths');

console.log(`batch1060: ${pass} checks passed${fails.length ? `, ${fails.length} failed:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
