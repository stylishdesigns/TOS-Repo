// Batch 228: the student performance card decluttered and the empty
// performance feed fixed.
//
// (1) The student Performance tab went EMPTY: batch 225 rewired the results
//     listener to match the auth uid, but results are written with the
//     students-collection doc id, so the query matched nothing. The student's
//     own results now stream in a dedicated effect keyed on their
//     student-record id, with the auth uid kept in the same 'in' query.
// (2) The performance card: the exam title no longer repeats the programme
//     (the "{Programme} - " prefix is stripped for display), the title wraps
//     in full instead of truncating into dots, and the subject moved to the
//     bottom of the card (the Recent assessments row and the assessment
//     details sheet both).

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const context = p('src/context/AppContext.tsx');
const recentList = p('src/components/student-portal/tabs/performance/RecentList.tsx');
const sheet = p('src/components/student-portal/tabs/performance/AssessmentSheet.tsx');
const utils = p('src/components/student-portal/tabs/performance/utils/performance.ts');

// 1. displayExamTitle strips the programme prefix for display
ok(utils.includes('export const displayExamTitle'), 'the shared display helper exists');
ok(utils.includes("title.startsWith(`${name} - `)"), 'it strips only a matching "{Programme} - " prefix');
ok(utils.includes('return title;'), 'a title without the prefix comes back whole');

// 2. the empty performance feed: the student results listener
ok(context.includes("const unsubResults = () => {};"), 'the centre-scoped effect no longer subscribes to results');
ok(!context.includes("collection(db, 'results'), where('studentId', '==', user.uid)"), 'the auth-uid results query is gone');
ok(context.includes("where('studentId', 'in', ids)"), 'the own-results effect matches both record id and auth uid');
ok(context.includes('const ids = ownStudentId ? [ownStudentId, user.uid] : [user.uid];'), 'the query is keyed on the student-record id first');
ok(context.includes('}, [user, isAdmin, ownStudentId]);'), 'the own-results effect re-subscribes when the record id resolves');

// 3. the Recent assessments card
ok(recentList.includes('displayExamTitle(item.title, programmes)'), 'the row title renders without the programme prefix');
ok(!recentList.includes('truncate'), 'the card title never truncates into dots');
ok(recentList.includes('break-words'), 'the title wraps instead of truncating');
const subjectAt = recentList.indexOf('the subject lives at the bottom of the card');
const topRowAt = recentList.indexOf('Top row: initials tile, title, score');
ok(subjectAt !== -1 && topRowAt !== -1 && subjectAt > topRowAt, 'the subject now sits at the bottom of the card');

// 4. the assessment details sheet
ok(sheet.includes('displayExamTitle(result.examTitle, programmes)'), 'the sheet title renders without the programme prefix');
ok(!sheet.includes('line-clamp-1'), 'the sheet title never truncates into dots');
const chipCount = (sheet.match(/bg-slate-100 text-slate-700 font-mono/g) || []).length;
ok(chipCount === 1, 'the subject chip moved, it did not duplicate');
const reviewAt = sheet.indexOf('Review My Answers');
const chipAt = sheet.lastIndexOf('bg-slate-100 text-slate-700 font-mono');
ok(reviewAt !== -1 && chipAt > reviewAt - 700 && chipAt < reviewAt, 'the subject chip sits at the bottom, above the review button');

// 5. the npm test chain ends at batch 234
const pkg = p('package.json');
ok(pkg.includes('npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch((23[8-9]|[4-9]\d\d))\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

console.log(`\nbatch228: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
