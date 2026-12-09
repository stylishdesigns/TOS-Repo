// Batch 237: the assessment forms' bank picker reads the published public
// bank file instead of Firestore. The questionBank collection is closed to
// clients by the security rules, so batch 235's direct read failed with
// "Missing or insufficient permissions"; the practice engine's published-file
// route needs no permission, so the picker reads that file now. The publish
// pipeline also carries the use flag into the published file so the next
// publish marks practice-only questions for the pickers too.

import { readFileSync } from 'fs';
import { join } from 'path';
import { bankSubjectMatches, mapPublicBankQuestion } from '../../lib/bankLoader';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const loader = read('src/lib/bankLoader.ts');
const proxy = read('src/server/foDbProxy.ts');
const assessment = read('src/components/tutor-portal/tabs/AssessmentTab.tsx');
const cbt = read('src/components/academics/CBTManager.tsx');
const pkg = read('package.json');

// ---- 1. the bank loader no longer touches Firestore
ok(!loader.includes('firebase/firestore'), 'the bank loader no longer imports Firestore (the rules deny client reads there)');
ok(!loader.includes("from '../firebase'"), 'the bank loader has no firebase import left');
ok(!loader.includes('getDocs'), 'the bank loader has no direct Firestore read left');

// ---- 2. it reads the published public bank, like the practice engine
ok(loader.includes("'/api/public/questionbank/current?kind=practice'"), 'the loader reads the public bank pointer route');
ok(loader.includes('TOS_practice_bank_cache'), "the loader shares the practice engine's local bank cache");
ok(loader.includes("'tos-questionbank'"), 'the loader validates the published file format');

// ---- 3. the mapping and matching helpers behave
ok(bankSubjectMatches(' Arabic ', 'arabic'), 'subject matching ignores case and padding');
ok(!bankSubjectMatches('Arabic', 'Biology'), 'a different subject does not match');
const mapped = mapPublicBankQuestion({ id: 'q1', subject: 'Arabic', topic: 'Basic Arabic Grammar', text: 'What is 2 + 2?', options: { A: '3', B: '4', C: '5', D: '6' }, correct: 'b', use: 'assessment', examType: 'jamb' }, 0);
ok(!!mapped && mapped.id === 'q1' && mapped.topic === 'Basic Arabic Grammar' && mapped.correct === 'B' && mapped.use === 'assessment' && mapped.examType === 'jamb', 'a published question maps to the picker shape');
ok(!!mapped && mapped.options.length === 4 && mapped.options[1].key === 'B' && mapped.options[1].text === '4', 'record options become keyed options in order');
const both = mapPublicBankQuestion({ id: 'q2', text: 'x' }, 1);
ok(!!both && both.use === 'both' && both.topic === 'General', 'absent use reads as both and topic falls back to General');
ok(mapPublicBankQuestion({ id: 'q3', text: '   ' }, 2) === null, 'a question without text is skipped');

// ---- 4. the use filter stays with the callers
ok(assessment.includes("(q.use || 'both') !== 'practice'"), 'the tutor assessment form keeps practice-only questions out');
ok(cbt.includes("(q.use || 'both') !== 'practice'"), 'the admin assessment form keeps practice-only questions out');

// ---- 5. the publish pipeline carries the use flag into the published file
ok(proxy.includes('use: String(d.use || "both"),'), 'the publish pipeline writes the use flag into the published file');

// ---- 6. chain discipline
ok(pkg.includes('npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'batch 237 is registered in the npm test chain');
ok(!pkg.includes('batch238.test.ts &&'), 'no newer batch claims the chain');
ok(read('src/components/tos/batch233.test.ts').includes('23[8-9]'), 'older no-newer guards watch for batch 238 onward');

console.log(`batch237: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
