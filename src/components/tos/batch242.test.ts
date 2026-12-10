// Batch 242: the student video library is scoped to the subjects the
// student registered for. A student registered for four subjects sees only
// those four subjects' lessons, whatever else the library holds; the
// subject filter lists only registered subjects, alphabetical; and the
// topic filter stays off until a subject is picked. The scope is enforced
// on the server (the same rule as the batch 42 exam filter), never just in
// the browser.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const route = read('src/server/extendedRoutes.ts');
const tab = read('src/components/student-portal/tabs/TimetableTab.tsx');
const ui = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');

// ---- 1. the server reads the student's registered subjects
ok(route.includes('let subjectStrings: string[] = [];'), 'the route collects a registered-subjects scope list');
ok(route.includes("for (const sub of row.subjects) {"), 'the flat registered-subjects list feeds the scope');
ok(route.includes("if (Array.isArray(p?.subjects)) {"), 'every programme\u2019s own subject picks feed the scope too');
// Batch 242 realignment: the scope list reads each row's subject keys.
ok(route.includes("const v = String(row?.[key] || '').trim().toUpperCase();"), 'the scope list is read in uppercase');
// Batch 252 supersedes: the registered-subject scope now carries family keys (one key per subject exam bodies name two ways), not bare uppercase names.
ok(route.includes('const v = subjectKey(sub);'), 'the registered-subject scope is read through the subject-family key');
ok(route.includes("} catch { examStrings = []; subjectStrings = []; }"), 'a failed student read leaves both scope lists empty');

// ---- 2. the scope is enforced on the server, after the exam filter
ok(route.includes('const examScoped = videoClassesOff ? [] : all.filter((v) => {'), 'the exam filter keeps its own stage');
ok(route.includes('? examScoped.filter((v) => {'), 'subject scoping sits after the exam filter');
ok(route.includes('!!sv && subjectStrings.includes(sv);'), 'a video is kept only when its subject is one the student registered for');
ok(route.includes('if (!hit) hidden += 1;'), 'videos the scope removes count as hidden, like the exam filter');
ok(route.includes(': examScoped\n      );'), 'a caller with no registered subjects keeps the whole library (batch 276 removed the 300-video cap)');

// ---- 3. the filter options come from the registration, alphabetical
ok(tab.includes("(student?.programmes || []).forEach((p) => {"), 'the option list starts from every programme\u2019s subject picks');
ok(tab.includes("(student?.subjects || []).forEach((sub) => {"), 'the flat registered-subjects list feeds the options too');
ok(tab.includes('if (set.size === 0) {'), 'a profile with no subjects yet falls back to the timetable slots');
ok(/registeredSubjects = useMemo\(\(\) => \{[\s\S]*?\.sort\(\(a, b\) => a\.localeCompare\(b\)\);/.test(tab), 'the option list is arranged alphabetically');

// ---- 4. the video classes screen obeys the new filter rules
ok(ui.includes('.sort((a: string, b: string) => a.localeCompare(b))'), 'the subject dropdown sorts its options alphabetically');
ok(ui.includes("subjectFilter !== 'All' && topics.length > 0 ? ("), 'the topic filter stays off until a subject is picked');
ok(ui.includes('All topics</span>'), 'on All subjects only the quiet placeholder shows, no topic list');
ok(ui.includes('allLabel="All topics"'), 'a picked subject still gets its real topic dropdown');
ok(ui.includes("setTopicFilter('All');"), 'changing the subject resets the topic pick');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 242: ${passed} passed, 0 failed`);
