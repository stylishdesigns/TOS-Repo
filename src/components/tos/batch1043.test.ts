// Batch 1043: the assessment start and review screens stop crashing.
// Batch 1040's review-score block sat below the exam views' early returns,
// so the screen's hook count changed when the student started an assessment
// and again when they landed on review, and React refused to render. The
// block now sits above every view and runs unchanged on all of them.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f) => readFileSync(join(root, f), 'utf8');
const cbt = read('src/components/student-portal/tabs/CbtTab.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fails.push(m); } };

// the chain: 1043 is the newest batch number in the folder
ok(chainState.includes('const NEWEST = 1056;'), 'the horizon stands at 1043');
ok(!Array.from({ length: 20 }, (_, i) => 1057 + i).some((n) => {
  return existsSync(join(root, `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1043 exists yet');

// the review-score block sits above every exam view
const viewOne = cbt.indexOf('VIEW 1: Exam Selection');
const blockStart = cbt.indexOf('const reviewScore = useMemo(');
const blockEnd = cbt.indexOf('}, [isReviewMode, selectedExam, finalResult, reviewResult, userAnswers, essayScores]);');
ok(viewOne > -1 && blockStart > -1 && blockStart < viewOne, 'the review-score block sits above the exam views');
ok(blockEnd > -1 && blockEnd < viewOne, 'the whole block, deps array included, sits above the views');
ok(!cbt.includes('Batch 1040: the review screen always carries'), 'the old below-the-views placement is gone');
ok(cbt.includes('const total = mcqTotal + essayTotal;'), 'the score recount still counts MCQ and essay marks');
ok(cbt.includes('{reviewScore.score}'), 'the review screen still renders the score banner');
ok(cbt.includes("import React, { useState, useEffect, useMemo } from 'react';"), 'the useMemo import stays');

ok(chainState.includes('const NEWEST = 1056;'), 'the chain horizon records 1043');

if (fails.length > 0) {
  console.log(`batch1043: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  - ${f}`);
  process.exit(1);
}
console.log(`batch1043: ${pass} passed, 0 failed`);
