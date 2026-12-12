// Batch 904 (reserved band, essay session): the assessment composers stop
// showing the bank's size to facility users. (1) The bank topic dropdown in
// the admin and tutor composers lists bare topics, with no per-topic counts,
// so facility users never see how many questions the question bank holds;
// the counts stay a TOS-console privilege (the console's own library is
// untouched). (2) The topic list now follows the assessment mode: MCQ lists
// the topics holding objective questions, Essay lists the topics holding
// essays, Both lists everything, matching what a fetch from that mode can
// actually draw (the fetch itself already drew by mode since batch 901).
// (3) The subtitle under the admin assessments title ("Configure automated
// assessments & simulations") and the one under the tutor assessments title
// ("Manage CBT tests & simulations") are gone; the tutor Performance and
// Archive subtitles stay.

import { readFileSync, existsSync } from 'fs';
import { bankQuestionsForMode, isEssayBankQuestion, bankTopicCounts, type BankSourceQuestion } from '../../utils/bankPick';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

// 1. The mode filter helpers behave.
const rows: BankSourceQuestion[] = [
  { id: 'a', topic: 'Algebra', text: 'mcq one', options: [{ key: 'A', text: 'x' }], correct: 'A' },
  { id: 'b', topic: 'Algebra', text: 'mcq two', options: [{ key: 'A', text: 'y' }], correct: 'A' },
  { id: 'c', topic: 'Essays', text: 'essay one', options: [], correct: '', type: 'essay', markingGuide: 'guide' },
];
ok(!isEssayBankQuestion(rows[0]) && !isEssayBankQuestion(rows[1]), 'isEssayBankQuestion treats a missing type as mcq');
ok(isEssayBankQuestion(rows[2]), 'isEssayBankQuestion flags essay rows');
ok(bankQuestionsForMode(rows, 'Essay').length === 1 && bankQuestionsForMode(rows, 'Essay')[0].id === 'c', 'Essay mode keeps essays only');
ok(bankQuestionsForMode(rows, 'MCQ').length === 2, 'MCQ mode keeps objective rows only');
ok(bankQuestionsForMode(rows, 'Both').length === 3, 'Both mode keeps everything');
ok(bankTopicCounts(bankQuestionsForMode(rows, 'MCQ')).length === 1, 'MCQ-mode topics come from the filtered pool');

// 2. Both composers: the dropdown reads the mode-filtered pool, bare labels.
const FILES: [string, string][] = [
  ['CBTManager', 'src/components/academics/CBTManager.tsx'],
  ['AssessmentTab', 'src/components/tutor-portal/tabs/AssessmentTab.tsx'],
];
for (const [name, path] of FILES) {
  const src = readFileSync(path, 'utf8');
  ok(src.includes('bankQuestionsForMode, type BankSourceQuestion'), `${name}: the mode helper is imported`);
  ok(src.includes('bankTopicCounts(bankQuestionsForMode(bankQuestions, setupData.mode))'), `${name}: the topic list follows the assessment mode`);
  ok(src.includes('...bankTopics.map((t) => ({ value: t.topic, label: t.topic }))'), `${name}: topic options carry bare labels`);
  ok(!src.includes('(${t.count})'), `${name}: the count template is gone`);
}

// 3. The subtitles.
const admin = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
ok(!admin.includes('Configure automated assessments & simulations'), 'admin: the assessments subtitle is gone');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
ok(!tutor.includes('Manage CBT tests'), 'tutor: the assessments subtitle is gone');
ok(tutor.includes('In-depth student performance & class leaderboards'), 'tutor: the Performance subtitle stays');
ok(tutor.includes('Historical archive of completed tests'), 'tutor: the Archive subtitle stays');
ok(tutor.includes("(activeTab === 'Performance' || showArchive) && ("), 'tutor: the subtitle renders only where it still has text');

// 4. The band guards stay aligned.
const b901 = readFileSync('src/components/tos/batch901.test.ts', 'utf8');
const b902 = readFileSync('src/components/tos/batch902.test.ts', 'utf8');
const b903 = readFileSync('src/components/tos/batch903.test.ts', 'utf8');
for (const [n, src] of [['batch901', b901], ['batch902', b902], ['batch903', b903]] as [string, string][]) {
  ok(src.includes("'no batch 906 yet'"), `${n}: ahead-guard moved to 906`);
  ok(!src.includes("'no batch 904 yet'"), `${n}: no longer guards 904`);
}
ok(!existsSync('src/components/tos/batch906.test.ts'), 'no batch 906 yet');

console.log(`batch904: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }
