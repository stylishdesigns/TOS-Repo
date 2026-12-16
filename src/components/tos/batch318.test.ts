// Batch 318: the mock essay part draws from the shared practice bank.
//
// The user's Sun 13 Dec ruling: the mock never keeps a second essay bank.
// A subject's essay part draws published practice-bank essays (use=both or
// use=practice) at freeze time, rides the frozen paper with its own total,
// and the key carries the essay total plus marking guide for the AI marker.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const mocks = readFileSync('src/server/mockRoutes.ts', 'utf8');
const student = readFileSync('src/server/studentMockRoutes.ts', 'utf8');

// 1. The essay draw reads the practice bank, not a second mock bank.
ok(mocks.includes('async function pickEssays(subject: string, count: number, examKeys: string[])'), 'pickEssays exists');
ok(mocks.includes(".where('kind', '==', 'practice')") && mocks.includes(".where('type', '==', 'essay')"), 'the essay draw reads the practice bank essay rows');
ok(mocks.includes(".where('status', '==', 'published')"), 'only published essays draw');
ok(mocks.includes("use !== 'assessment'"), 'assessment-only essays stay out of mocks');
ok(mocks.includes('Not enough published essay questions in the practice bank'), 'a short essay bank fails loudly');
ok(mocks.includes('type: \'essay\''), 'essay rows are stamped essay');
ok(mocks.includes('markingGuide: String(d.markingGuide || \'\')'), 'the key carries the marking guide');
ok(mocks.includes("Number(d.marks) > 0 ? Number(d.marks) : 20"), 'the essay total rides the paper and key');

// 2. The freeze builds both parts; the count math covers essays.
ok(mocks.includes('if (essayCount > 0)'), 'a subject with essays draws its essay part');
ok(mocks.includes('const essays = await pickEssays(s.subject, essayCount, examKeys)'), 'the essay part draws at freeze');
ok(mocks.includes('sum + s.count + (Number(s.essay) || 0)'), 'the expected count includes essays');

// 3. Paper and key carry what the player and the marker need.
ok(mocks.includes("type?: 'mcq' | 'essay';"), 'PaperQuestion carries the essay type');
ok(mocks.includes('marks?: number;'), 'the essay total rides the shapes');
ok(mocks.includes('markingGuide?: string;'), 'KeyItem carries the marking guide');
ok(student.includes("String((item as any).type || 'mcq') !== 'essay'"), 'the MCQ marker skips essay rows');
ok(student.includes('const total = mcqItems.length || 1;'), 'the scaled score counts MCQ rows only');

// 4. Readiness counts the practice-bank essays.
ok(mocks.includes('essayCounts'), 'readiness reports essay availability');
ok(mocks.includes("code: 'not-enough-essays'"), 'a short essay bank blocks scheduling');
ok(mocks.includes("code: 'low-essay-margin'"), 'a thin essay margin warns');
ok(!mocks.includes("'essay-pending'"), 'the essay-pending warning is gone');
ok(!mocks.includes('Only the MCQ part builds into the paper until the essay pipeline ships.'), 'the pipeline-pending copy is gone');

// 5. The chain moved.
ok(existsSync('src/components/tos/batch318.test.ts'), 'batch318 exists');
ok(readFileSync('src/components/tos/batch292.test.ts', 'utf8').includes("'batch333 is the newest chain file'"), 'the chain guard moved to batch 319');

console.log(`batch318: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((m) => 'FAIL: ' + m).join('\n')); process.exit(1); }
