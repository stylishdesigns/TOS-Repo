// Batch 1064: a question's diagram shows everywhere the question itself is
// read. The TOS question library card draws the stored image (it only stored
// the link before), the student mock session and its review screen draw it
// like practice already does, and the TOS console's mock paper preview draws
// the real figure instead of the "Has an image" note.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');
const mockTab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');
const mocks = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const practice = readFileSync('src/components/student-portal/tabs/StudentPractice.tsx', 'utf8');

ok(lib.includes('{q.imageLink ? <img src={q.imageLink}'), 'the library card draws the stored diagram');
ok(lib.includes('alt="Question diagram"'), 'the library image names itself for readers');
ok(mockTab.includes('{(q as any).imageLink ? <img src={(q as any).imageLink}'), 'the mock session draws the diagram under the stem');
ok(mockTab.includes('{(r as any).imageLink ? <img src={(r as any).imageLink}'), 'the mock review keeps the diagram with the question');
ok(mockTab.includes('max-w-[360px] rounded-xl'), 'the mock image sits inside the white card, not full-bleed');
ok(mocks.includes('{q.imageLink ? <img src={q.imageLink}'), 'the console paper preview draws the real figure');
ok(!mocks.includes('Has an image'), 'the "Has an image" note is gone');
ok(practice.includes('sq.imageLink ? (') && practice.includes('q.imageLink ? ('), 'practice keeps its own two renders untouched');
ok(!lib.includes('Has an image') && !mockTab.includes('Has an image'), 'no screen fell back to the note again');

console.log(`batch1064: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
