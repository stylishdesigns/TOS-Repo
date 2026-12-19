// BATCH 994: the landing FAQ gains the four product questions the bank work
// settled tonight: the questions are fresh, not real WAEC/NECO past papers;
// a mock retake reshuffles the same set; every programme carries its own
// mock rhythm and caps; and the floating calculator only appears when the
// paper includes a calculation subject.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };

const landing = readFileSync('src/components/public/TutorialOsLanding.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

ok(landing.includes("q: 'Are the questions real WAEC or NECO past questions?'"), 'the past-questions question sits on the landing FAQ');
ok(landing.includes('fresh questions written in the WAEC/NECO style and standard'), 'the fresh-questions answer is in');
ok(landing.includes("q: 'Can my students retake a mock?'"), 'the retake question sits on the landing FAQ');
ok(landing.includes('A retake reshuffles the same set of questions'), 'the retake answer is in');
ok(landing.includes("q: 'Do mock limits differ per programme?'"), 'the mock-limits question sits on the landing FAQ');
ok(landing.includes('you set every cap per programme in the TOS console'), 'the mock-limits answer is in');
ok(landing.includes("q: 'Does every subject get a calculator in a mock?'"), 'the calculator question sits on the landing FAQ');
ok(landing.includes('the paper includes a calculation subject'), 'the calculator answer is in');
ok(landing.includes("q: 'Will my students see Tutorial OS branding?'"), 'the original five questions stay');
ok(chainState.includes('const NEWEST = 994;'), 'the horizon stands at 994');

if (fails.length) { console.error(`batch994: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch994: 10 checks passed');
