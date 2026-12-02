/**
 * Batch 129 checks: the question LIBRARY is programme-first like the bank,
 * and student practice is scoped to the student's own exam programmes.
 *
 * (1) TosQuestionLibrary: no question, subject, search or import opens
 *     before an exam programme is picked. The pick is remembered under the
 *     same key the bank tab uses, so both halves of Question Bank follow one
 *     programme; a chips row names and switches the active programme on
 *     every screen.
 * (2) StudentPractice: the picker lists the student's own registered
 *     programmes (never whatever the bank happens to carry), so a student
 *     whose programme has no questions lands on the honest not-available
 *     card instead of another exam's questions. Subject matching, topics and
 *     the question list all scope to the picked programme, with the shared
 *     WAEC/WAEC-NECO keyword match.
 * Run: npx tsx src/components/tos/batch128.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const lib = read('TosQuestionLibrary.tsx');
const sp = read('../student-portal/tabs/StudentPractice.tsx');
const prac = read('../student-portal/tabs/classes/utils/practice.ts');

// --- Library: programme-first ---
check(lib.includes('Choose an exam programme'), 'library gate asks for an exam programme');
check(lib.includes("localStorage.getItem('TOS_qb_exam')"), 'library remembers the programme under the shared bank key');
check(lib.includes("localStorage.setItem('TOS_qb_exam', key)"), 'library persists the programme pick');
check(lib.includes("p.set('exam', examPick)"), 'library list pages carry the exam param');
check(lib.includes('questionbank/tree?kind=${kind}${examQ}'), 'library tree counts are exam-scoped');
check(lib.includes('Exam programme'), 'library shows which programme is active');
check(lib.includes("api('/api/tos/exam-types')"), 'library loads the exam registry');
check(lib.includes("t === 'mcq' ? 'MCQ only'"), 'library gate shows each exam question type');
check(lib.includes('[kind, examPick]'), 'switching programmes clears the library scope like a stream switch');
check(lib.indexOf("if (examPick === '') {") < lib.indexOf("if (tab === 'imports') {"), 'the gate sits above every library screen including Imports');
check(lib.includes('{examChipsRow}'), 'the chips row renders on the library screens');
check(lib.includes('onKindChange?.(k)'), 'stream switching still works');

// --- StudentPractice: scoped to the student's own programmes ---
check(sp.includes("import { examMatchesStudent, examKeyOf } from './classes/utils/practice';"), 'StudentPractice shares the exam match helpers');
check(sp.includes('programmeNames.map((n) => examKeyOf(n))'), "picker lists the student's own exam programmes");
check(sp.includes('matched.length > 0 ? matched : inBank'), 'students with no programme keep the bank-derived picker');
check(sp.includes('examLabels[et] || pipelineLabel(et)'), "chips show the student's own programme names");
check(/matchedSubjects = useMemo\(\s*\(\) => bankSubjects\.filter\(\(sub\) => registeredSubjects\.includes\(sub\.trim\(\)\.toLowerCase\(\)\)\s*&& questions\.some\(\(q\) => String\(q\.subject\) === sub && \(pipeline === 'all' \|\| examMatchesStudent\(q\.examType, pipeline\)\)\)/.test(sp), 'matched subjects are scoped to the picked programme');
check(sp.includes("if (pipeline !== 'all' && !examMatchesStudent(q.examType, pipeline)) return;"), 'topic choices scope to the picked programme');
check(sp.includes("if (pipeline !== 'all' && !examMatchesStudent(q.examType, pipeline)) return false;"), 'the question list scopes to the picked programme');
check(sp.includes("aren&apos;t available yet"), 'the honest not-available card still fires for empty programmes');
check(sp.includes('const [step, setStep] = useState<1 | 2 | 3 | 4>(1);'), 'the guided flow keeps its steps');

check(prac.includes('export const examKeyOf'), 'examKeyOf is shared from the practice utils');
check(prac.includes("if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];"), 'the WAEC/NECO keyword match still answers for both');

console.log(`ok batch129: ${passed} checks passed`);
