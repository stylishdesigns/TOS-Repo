// Batch 1037: an essay's marks come from ONE source - the question's own
// stored total. The user's test run (Tue 22 Dec 2026, the single Civic
// Education essay in practice) caught the marker marking against a bigger
// paper than the question holds. SUPERSEDED by batch 1039: the user then
// ruled one flat 10 per essay question, the AI dividing those 10 across the
// parts, so the stored total no longer decides anything; this file now pins
// the flat-10 shape the 1039 ruling left behind (the 1039 guard carries the
// full checks).
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1045;'), 'the horizon stands at 1041');
ok(!Array.from({ length: 20 }, (_, i) => 1045 + i).some((n) => {
  return existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1041 exists yet');

// the flat 10 still answers from one helper on the practice screen
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(sp.includes('const essayMarksOfRow'), 'practice reads an essay\'s worth from one helper');
ok(sp.includes('essayMarksOfRow(essayRowsAll[0])'), 'the summary line still reads the helper');

if (fails.length) {
  console.log(`batch1037: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exitCode = 1;
} else {
  console.log(`batch1037: ${pass} checks, all passed`);
}
