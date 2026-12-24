// BATCH 965: the practice Submit sits centred and the Analytics "Practise
// this" handoff actually lands. The user asked Fri 18 Dec 2026: the practice
// submit button belongs in the middle of the page, not hugging the left
// edge; and clicking Practise this on an Analytics topic must carry the
// student into practice on that subject's topic list, not just flip the
// toggle. Root causes: the submit button was an inline-flex block at the
// left edge, and the P5b handoff ran behind a one-shot ref that only fired
// on the first mount — since batch 168 keeps both views mounted, every later
// click wrote the localStorage key and flipped the view while the handoff
// never re-ran. Now the handoff re-arms whenever the practice view becomes
// visible and lands on step 3, the topic list of the chosen subject, with
// no topic pre-picked, so the student chooses.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
const cbtWrapper = read('src/components/student-portal/tabs/CbtTabWrapper.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the Submit button is centred ----
ok(practice.includes('<div className="flex justify-center">'), 'the submit row is wrapped in a centring flex');
const submitIdx = practice.indexOf('onClick={() => setConfirmSubmit(true)}');
ok(submitIdx > -1, 'the submit button still opens the confirm sheet');
const wrapIdx = practice.lastIndexOf('<div className="flex justify-center">', submitIdx);
const commentIdx = practice.indexOf('Submit (batch 166)');
ok(wrapIdx > commentIdx && wrapIdx > -1, 'the centring wrapper opens right before the submit button');
ok(practice.includes('the button is centred instead of hugging the left edge'), 'the submit comment records the batch 965 ruling');

// ---- 2. the handoff re-arms and lands on the topic list ----
ok(!practice.includes('handoffDone'), 'the one-shot handoff gate is gone');
ok(practice.includes('active?: boolean'), 'StudentPractice accepts an active prop');
ok(practice.includes('({ student, active, '), 'the active prop is destructured');
ok(cbtWrapper.includes("active={practiceView === 'practice'}"), 'the CBT wrapper passes the practice view as active');
const ho = practice.indexOf('Analytics "Practise this" handoff (P5b)');
const saver = practice.indexOf('In-progress session saver');
ok(ho > -1 && saver > ho, 'the handoff block is locatable');
const handoff = practice.slice(ho, saver);
ok(handoff.includes('if (!active) return;'), 'the handoff waits for the practice view to be visible');
ok(handoff.includes("setTopic('all');"), 'the handoff clears any carried topic');
ok(handoff.includes('setStep(3);'), 'the handoff lands on the topic list (step 3)');
ok(!handoff.includes('setStep(4)'), 'the handoff no longer jumps the ready screen');
ok(handoff.includes('}, [active, screen, bank]);'), 'the handoff re-arms on activation, screen and bank');
ok(handoff.includes("localStorage.removeItem(PRACTISE_NOW_KEY);"), 'the handoff still consumes the key once');

// ---- 3. the chain horizon ----
ok(chainState.includes('const NEWEST = 1055;'), 'the chain horizon records batch 965');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');
ok(read('src/components/tos/batch963.test.ts').includes('NEWEST = 1055'), 'batch 963 rides the new horizon');
ok(existsSync('src/components/tos/batch965.test.ts'), 'the batch 965 test file exists');

console.log(`batch965: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('batch965: checks complete');
