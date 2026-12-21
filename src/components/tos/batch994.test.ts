// BATCH 994: the landing FAQ stays exactly as the user left it. Four
// product questions were added unasked and the user ordered them off:
// the FAQ keeps only its original five questions, nothing more, nothing
// less. (Standing rule: nothing enters TOS without the user's ask.)

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };

const landing = readFileSync('src/components/public/TutorialOsLanding.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

// The four unasked items are gone.
ok(!landing.includes('real WAEC or NECO past questions'), 'the past-questions question is off the FAQ');
ok(!landing.includes('Can my students retake a mock?'), 'the retake question is off the FAQ');
ok(!landing.includes('Do mock limits differ per programme?'), 'the mock-limits question is off the FAQ');
ok(!landing.includes('calculator in a mock?'), 'the calculator question is off the FAQ');
ok(!landing.includes('fresh questions written in the WAEC/NECO style'), 'the fresh-questions answer is gone');
ok(!landing.includes('A retake reshuffles the same set of questions'), 'the retake answer is gone');
ok(!landing.includes('you set every cap per programme in the TOS console'), 'the mock-limits answer is gone');
ok(!landing.includes('the paper includes a calculation subject'), 'the calculator answer is gone');

// The original five questions are untouched, and nothing snuck back in.
const faqBlock = landing.slice(landing.indexOf('const FAQ_ITEMS'), landing.indexOf('];', landing.indexOf('const FAQ_ITEMS')));
const faqCount = (faqBlock.match(/q: '/g) || []).length;
ok(faqCount === 5, `the FAQ holds exactly 5 questions (found ${faqCount})`);
for (const q of [
  'Do students and tutors need to install anything?',
  'How does pricing work?',
  'Which exams does it support?',
  'What happens after I register my centre?',
  'Will my students see Tutorial OS branding?',
]) ok(landing.includes(`q: '${q}'`), `original question stays: ${q}`);

ok(chainState.includes('const NEWEST = 1009;'), 'the horizon stands at 994');

if (fails.length) { console.error(`batch994: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch994: 15 checks passed');
