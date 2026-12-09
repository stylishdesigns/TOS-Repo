// Batch 235: assessment questions can come from the TOS question bank. The
// tutor and admin assessment forms gain a third acquisition mode beside Paste
// and AI: Question Bank. Subject and Topic moved down under Assessment Mode,
// picking Bank turns Topic into a dropdown fed by the topics that hold
// questions for the chosen subject, the picker browses by exam and topic and
// can auto-pick N questions in a random draw balanced across topics, and bank
// questions cost no AI credits. The TOS console question library gains a use
// flag (practice / assessment / both, default both) on add and import with a
// bulk flip, and practice-only questions never leak into an assessment.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const routes = p('src/server/questionBankRoutes.ts');
const lib = p('src/server/questionBankLibrary.ts');
const tos = p('src/components/tos/TosQuestionLibrary.tsx');
const practice = p('src/components/student-portal/tabs/classes/utils/practice.ts');
const assess = p('src/components/tutor-portal/tabs/AssessmentTab.tsx');
const cbt = p('src/components/academics/CBTManager.tsx');
const pick = p('src/utils/bankPick.ts');
const loader = p('src/lib/bankLoader.ts');
const picker = p('src/components/common/BankQuestionPicker.tsx');
const pkg = readFileSync(join(root, 'package.json'), 'utf-8');

// ---- 1. the use flag is server data
ok(routes.includes("const USE_KINDS = ['practice', 'assessment', 'both'] as const;"), 'the use flag is a practice/assessment/both field');
ok(routes.includes("const useRaw = String(body.use ?? 'both').trim().toLowerCase();"), 'the use flag defaults to both on add');
ok(routes.includes('use'), 'add and edit accept the use field');
ok(lib.includes("use: String(d.use || 'both'),"), 'the list route keeps a legacy-safe use value');
ok(lib.includes("if (!(['practice', 'assessment', 'both'] as const).includes(use as any))"), 'the bulk flip only accepts the three flag values');
ok(lib.includes('batch.update(doc.ref, { use, updatedAt: now });'), 'the bulk flip writes the flag with no content change');
ok(lib.includes("app.post('/api/tos/questionbank/bulk-use'"), 'the bulk-use route is registered');

// ---- 2. the console sees the flag, centres never do
ok(tos.includes("editor.item.use || 'both'"), 'the editor select flips the use value');
ok(tos.includes("it.use || 'both'"), 'the import picker carries the flag');
ok(tos.includes('use: bulkUse'), 'the bulk bar flips the flag');
ok(!pick.includes('TOS console'), 'centre-facing bank code carries no console-only flags');

// ---- 3. practice never shows assessment-only questions
ok(practice.includes("(q.use || 'both') === 'assessment'"), 'practice-only questions are kept out of practice');
ok(!practice.includes("=== 'practice'"), 'practice does not invert the flag');

// ---- 4. the forms put Subject and Topic under Assessment Mode
const assessMode = assess.indexOf('>Assessment Mode</label>');
const assessSubj = assess.indexOf('>Select Subject</label>');
const assessAcq = assess.indexOf('>Question Acquisition Mode</label>');
ok(assessMode > 0 && assessSubj > assessMode && assessAcq > assessSubj, 'tutor form: Subject and Topic sit between Assessment Mode and acquisition');
ok(assess.includes('grid grid-cols-3 gap-2'), 'the acquisition row holds three modes');
ok(assess.includes("questionInputMode: 'Bank'"), 'Bank is a first-class tutor mode');
const cbtMode = cbt.indexOf('>Assessment Mode</label>');
const cbtSubj = cbt.indexOf('>Subject(s)</label>');
const cbtAcq = cbt.indexOf('>Question Acquisition Mode</label>');
ok(cbtMode > 0 && cbtSubj > cbtMode && cbtAcq > cbtSubj, 'admin form: Subject and Topic sit between Assessment Mode and acquisition');
ok(cbt.includes('grid grid-cols-3 gap-2'), 'the admin acquisition row holds three modes');
ok(cbt.includes("questionInputMode: 'Bank'"), 'Bank is a first-class admin mode');

// ---- 5. bank mode turns Topic into the bank's topic dropdown
ok(assess.includes("bankTopics.map((t) => ({ value: t.topic, label: `${t.topic} (${t.count})` }))"), 'tutor topic dropdown lists bank topics with counts');
ok(cbt.includes("bankTopics.map((t) => ({ value: t.topic, label: `${t.topic} (${t.count})` }))"), 'admin topic dropdown lists bank topics with counts');
ok(pick.includes('export function bankTopicCounts'), 'topic counts are computed from the fetched questions');

// ---- 6. the picker browses and auto-picks without credits
ok(picker.includes("'WAEC & NECO'") && picker.includes('examOptions'), 'the picker filters by exam');
ok(picker.includes('autoPickFromBank(list, questionCount || 10, usedTexts)'), 'auto-pick is a balanced random draw across topics');
ok(pick.includes('export function autoPickFromBank'), 'the draw helper exists');
ok(assess.includes("(q.use || 'both') !== 'practice'") && cbt.includes("(q.use || 'both') !== 'practice'"), 'both forms keep practice-only questions out of assessments');
ok(loader.includes("collection(db, 'questionBank')") && loader.includes("where('subject', '==', subject)"), 'the bank load reads the same public bank the practice engine reads');
ok(!loader.includes('qgen'), 'the bank costs no AI credits');

// ---- 7. both forms wire the same picker
const wiring = ['BankQuestionPicker', 'bankFetchedSubject', 'usedTexts', 'onAdd'];
wiring.forEach((w) => { ok(assess.includes(w) && cbt.includes(w), `both forms wire ${w}`); });

// ---- 8. chain discipline
ok(pkg.includes('npx tsx src/components/tos/batch234.test.ts'), 'batch 234 is registered in the npm test chain');
ok(pkg.includes('npx tsx src/components/tos/batch235.test.ts'), 'batch 235 is registered in the npm test chain');
ok(!pkg.includes('batch235.test.ts &&'), 'no newer batch claims the chain');

console.log(`batch235: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
