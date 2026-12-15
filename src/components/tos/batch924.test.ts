// Batch 924: the past day answers for itself, every result it holds, and no
// screen sits still while it loads. On the student end a past day carries no
// programme chips, so the day lists every result the student took that day,
// separated and labelled by exam programme - present and future days keep
// their chip, and the gate only scopes what is coming, so a mock whose
// programme has since been archived still shows on the day it was sat. The
// admin end keeps its chips but never reads as a dead end: a skeleton stands
// in while a section fetch or a board fetch runs, the same way the student
// app holds its place. And on both ends the strip's date reads as tappable,
// a dotted underline and a chevron, so every user sees the calendar is one
// tap away. Reads only; nothing here writes.

import { readFileSync } from 'fs';
import { join } from 'path';
import { existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const student = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const admin = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');

// 1. A past day bypasses the exam-programme gate: the gate only scopes what
//    is coming, so what the student already sat shows irrespective of the
//    exam type.
ok(routes.includes('usable && (past || (!ctx.mockGate || ctx.mockGate(String(m.examType || \'\'))))'),
  'the past day answers without the programme gate');
ok(routes.includes("&& (past || !qProg || examMatchesProgramme(String(m.examType || ''), qProg))"),
  'today and upcoming keep the pick scoping');

// 2. The past day's listing is built from the student's attempts for that
//    date, with the single attempt read as the fallback, and every entry
//    carries its exam programme.
ok(routes.includes(".where('uid', '==', ctx.caller.uid)"), 'the listing queries the student\u2019s attempts');
ok(routes.includes(".where('mockDate', '==', date)"), 'the query is scoped to the day asked for');
ok(routes.includes("if (a && String(a.status || '') === 'submitted' && m && !found.some((f) => f.mockId === String(m.id)))"),
  'the single attempt read rides the listing as the fallback');
ok(routes.includes("programme: labelFor(examType)"), 'every entry is labelled with its exam programme');
ok(routes.includes("...(past ? { pastResults } : {})"), 'pastResults rides the day\u2019s response');
ok(!routes.includes("...(past ? { pastResults } : {}),\n      released") , 'pastResults rides at the tail, not over an existing field');

// 3. The student's past-day card lists the results, separated and labelled.
ok(student.includes('Results from that day'), 'the past day\u2019s listing has its own caption');
ok(student.includes('r.programme || r.examType || \'Mock\''), 'each result names its exam programme');
ok(student.includes("openReview(String(r.mockId || ''))"), 'each released result opens its own answers');
ok(student.includes("r.released ? 'Released' : 'Waiting on release'"), 'an unreleased result says it is waiting');
ok(student.includes("(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'missed'"),
  'the missed card stays for a day whose listing is empty');
ok(student.includes("(!Array.isArray((dayInfo as any).pastResults) || (dayInfo as any).pastResults.length === 0) && dayInfo.state === 'submitted'"),
  'the single-result card stays for a response without the listing');

// 4. The admin end never sits still: skeletons on the section fetch and the
//    board fetch.
ok(admin.includes('const [sectionBusy, setSectionBusy] = useState(false);'), 'the section carries its own busy flag');
ok(admin.includes('setSectionBusy(true);'), 'the section fetch raises the flag');
ok(admin.includes("} finally {\n      setSectionBusy(false);\n    }"), 'the flag falls in the finally, errors included');
ok(admin.includes("mode === 'mock' && sectionBusy && ("), 'the mock view shows the skeleton while the section loads');
ok(admin.includes('{day && mode === \'mock\' && !sectionBusy && ('), 'the day card holds behind the skeleton');
ok(admin.includes('[0, 1, 2, 3].map((i) =>'), 'the board loads as skeleton bars, not a Loading line');
ok(!admin.includes("{boardBusy ? 'Loading…'"), 'the Loading line is gone');

// 5. The date reads as tappable on both ends.
ok(student.includes('underline decoration-slate-300 decoration-dotted underline-offset-4') && student.includes('<ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />'),
  'the student strip\u2019s date carries the dotted underline and the chevron');
ok(admin.includes('underline decoration-slate-300 decoration-dotted underline-offset-4') && admin.includes('<ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />'),
  'the admin strip\u2019s date carries the dotted underline and the chevron');

// 6. The ahead-guard sits on 925.
ok(!existsSync(join(root, 'src/components/tos/batch927.test.ts')), 'no batch 925 yet');

if (fails.length) { console.error(`FAIL (${fails.length}):\n  - ${fails.join('\n  - ')}`); process.exit(1); }
console.log(`batch924: ${pass} checks passed`);
