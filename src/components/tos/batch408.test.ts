// Batch 408: the mock bank takes bulk inserts and essay questions. The
// fo-db-proxy bulk door gains kind:"mock": mock items carry no year or
// difficulty, essay items carry a marking guide and one total mark, the plan
// skips subjects on their own mock counts, and the recount targets the mock
// stream. The console's save route accepts essays into the mock shelf, the
// library's essay form writes into the shelf it is open in, and the paper
// draw stays objective until the essay pipeline ships.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { validateBulkItems, dedupeBulkItems, planBulkPairs, bulkItemKey, bulkPairKey } from '../../lib/qbBulk';

const pass: string[] = [];
const fails: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) pass.push(label); else fails.push(label);
};

const goodMcq = (over: Record<string, unknown> = {}): any => ({
  examType: 'jamb', subject: 'Physics', topic: 'Motion', text: 'A body starts from rest and reaches 20 m/s in 4 s. Find the acceleration.',
  klass: '', type: 'mcq', difficulty: 'easy', year: 2026,
  options: [
    { key: 'A', text: '2 m/s2' }, { key: 'B', text: '4 m/s2' },
    { key: 'C', text: '5 m/s2' }, { key: 'D', text: '8 m/s2' },
  ],
  correct: 'C', explanation: 'a = v/t = 20/4 = 5 m/s2.', imageLink: '', markingGuide: '', marks: null, ...over,
});

// --- mock kind drops year and difficulty ---
const mockOnly = validateBulkItems([{ ...goodMcq(), year: undefined, difficulty: undefined }], 'mock');
ok(mockOnly.valid.length === 1 && mockOnly.valid[0].year === null && mockOnly.valid[0].difficulty === null, 'a mock MCQ needs no year or difficulty');
const mockIgnores = validateBulkItems([goodMcq()], 'mock');
ok(mockIgnores.valid.length === 1 && mockIgnores.valid[0].year === null, 'mock kind ignores a provided year');
const practiceNeeds = validateBulkItems([{ ...goodMcq(), difficulty: 'medium', year: 1000 }], 'practice');
ok(practiceNeeds.valid.length === 0 && practiceNeeds.errors.length === 1, 'practice kind still refuses a bad difficulty or year');
const practiceOk = validateBulkItems([goodMcq()], 'practice');
ok(practiceOk.valid.length === 1 && practiceOk.valid[0].difficulty === 'easy' && practiceOk.valid[0].year === 2026, 'practice kind validation is unchanged');

// --- essay items ---
const essay: any = {
  examType: 'waec', subject: 'Biology', topic: 'Ecology',
  text: 'Describe the carbon cycle and state two ways human activities disturb it.',
  klass: '', type: 'essay',
  markingGuide: 'Full marks cover the cycle stages and two named disturbances such as deforestation and fossil-fuel burning.',
  marks: 10, explanation: '', imageLink: '',
};
const essayMock = validateBulkItems([essay], 'mock');
ok(essayMock.valid.length === 1 && essayMock.valid[0].type === 'essay' && essayMock.valid[0].marks === 10 && essayMock.valid[0].options.length === 0, 'an essay item validates with a marking guide and one total mark');
const noGuide = validateBulkItems([{ ...essay, markingGuide: '' }], 'mock');
ok(noGuide.valid.length === 0 && noGuide.errors[0].message.includes('marking guide'), 'an essay without a marking guide is refused');
const badMarks = validateBulkItems([{ ...essay, marks: 101 }], 'mock');
ok(badMarks.valid.length === 0 && badMarks.errors[0].message.includes('Marks'), 'marks outside 1 to 100 are refused');
const essayPracticeDefault = validateBulkItems([{ ...essay, difficulty: undefined }], 'practice');
ok(essayPracticeDefault.valid.length === 1 && essayPracticeDefault.valid[0].difficulty === 'easy', 'an essay in the practice bank defaults to easy like MCQs');
const essayPracticeBad = validateBulkItems([{ ...essay, difficulty: 'medium' }], 'practice');
ok(essayPracticeBad.valid.length === 0 && essayPracticeBad.errors[0].message.includes('Difficulty'), 'an essay in the practice bank refuses a bad difficulty');
const essayPracticeOk = validateBulkItems([{ ...essay, difficulty: 'hard' }], 'practice');
ok(essayPracticeOk.valid.length === 1 && essayPracticeOk.valid[0].difficulty === 'hard', 'an essay in the practice bank validates with easy or hard');

// --- dedupe keeps both types of the same text ---
const both = dedupeBulkItems([goodMcq(), { ...goodMcq(), type: 'essay' }, goodMcq()]);
ok(both.unique.length === 2 && both.duplicates === 1, 'dedupe keys on the question type too');
ok(bulkItemKey(goodMcq()) !== bulkItemKey({ ...goodMcq(), type: 'essay' }), 'the item key separates MCQ and essay text');

// --- plan skips mock subjects on their own counts ---
const key = bulkPairKey('jamb', 'Physics');
const pMock = planBulkPairs([goodMcq()], { [key]: { practice: 30, any: 70, mock: 12 } }, 'practice', 'mock');
ok(pMock.skippedPairs === 1 && pMock.pairs[0].skipReason.includes('12 mock'), 'a subject with mock questions is skipped in mock mode');
const pMockOpen = planBulkPairs([goodMcq()], { [key]: { practice: 30, any: 30, mock: 0 } }, 'practice', 'mock');
ok(pMockOpen.wouldInsert === 1 && pMockOpen.skippedPairs === 0, 'a subject holding only practice questions stays open in mock mode');
const pPractice = planBulkPairs([goodMcq()], { [key]: { practice: 30, any: 70, mock: 0 } }, 'practice', 'practice');
ok(pPractice.skippedPairs === 1 && pPractice.pairs[0].skipReason.includes('30 practice'), 'practice mode still skips on practice counts');
const pAny = planBulkPairs([goodMcq()], { [key]: { practice: 0, any: 70, mock: 70 } }, 'any', 'practice');
ok(pAny.skippedPairs === 1 && pAny.pairs[0].skipReason.includes('70 question'), 'any mode still skips mock-only subjects');
const legacy = planBulkPairs([goodMcq()], { [key]: { practice: 0, any: 5 } }, 'practice', 'mock');
ok(legacy.wouldInsert === 1, 'counters without mock counts read as zero');

// --- server and console files ---
const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
ok(!routes.includes('Essays serve practice and assessments. Save essay questions in the practice bank.'), 'the mock-shelf essay refusal is gone');
ok(routes.includes('Switch it to Both in Question types before saving essay questions.'), 'an MCQ-only exam still refuses essay questions');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
ok(proxy.includes('kind: "practice" | "mock" = kindRaw === "mock" ? "mock" : "practice"'), 'the bulk door reads the bank kind');
ok(proxy.includes('validateBulkItems(body.items, kind)'), 'the bulk door validates items against the kind');
ok(proxy.includes('is set to objective questions only. Switch it to Both in Question types before inserting essay questions.'), 'the bulk door refuses essays for MCQ-only exams');
ok(proxy.includes('markingGuide: item.markingGuide, marks: item.marks,'), 'essay items store their marking guide and marks');
ok(proxy.includes('await buildCounters(kind)'), 'the recount targets the stream the payload aimed at');
ok(proxy.includes('`${kind}__s__${s.key}`'), 'the recount writes per-subject counters for the right stream');
const mocks = readFileSync('src/server/mockRoutes.ts', 'utf8');
const pool = readFileSync('src/server/practiceBankPool.ts', 'utf8');
ok(pool.includes("String(v.type || 'mcq') !== 'essay'"), 'the paper draw skips essay questions');
ok(mocks.includes('Hand-picked ids stay tied to the MCQ part; the essay part draws from the practice bank.'), 'a hand-picked essay id is refused plainly');
const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');
ok(lib.includes("kind, type: 'essay', examType: examPick,"), 'the library essay form writes into the shelf it is open in');

// --- chain guards ---
ok(existsSync('src/components/tos/batch407.test.ts') && existsSync('src/components/tos/batch408.test.ts'), 'batch409 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 410 + i).some((n) => existsSync(join('src/components/tos', `batch${n}.test.ts`))), 'no batch number beyond 409 exists yet');

if (fails.length) {
  console.error(`batch408: ${pass.length} passed, ${fails.length} failed`);
  for (const f of fails) console.error(` - ${f}`);
  process.exit(1);
}
console.log(`batch408: ${pass.length} passed - all checks pass`);
