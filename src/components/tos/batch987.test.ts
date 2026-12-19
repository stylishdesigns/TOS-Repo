// BATCH 987: two chat clean-ups. (1) The student chat settings no longer
// tell students that admins and tutors at their facility can always message
// them; the hint now covers only the choice the student is making, and the
// staff-side hint in the console keeps its wording. (2) A facility's own
// groups show to every student of that facility: the optional subject tag on
// a custom group is a label for the staff list, never a gate (the exact,
// case-sensitive subject match hid a group from every student whenever the
// admin typed anything that was not a subject). (3) The chat list wears its
// skeleton rows while the first sync runs whenever the visible list is
// empty, cached overview or not, and the empty states wait for the sync to
// settle before they claim nothing is there.
import { readFileSync } from 'fs';
import re;
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const chatTab = read('src/components/student-portal/tabs/ChatTab.tsx');
const chatRoutes = read('src/server/chatRoutes.ts');
const chatManager = read('src/components/communications/ChatManager.tsx');
const batch157 = read('src/components/tos/batch157.test.ts');
const chainState = read('src/components/tos/chainState.test.ts');
const guard309 = read('src/components/tos/batch309.test.ts');

// --- 1. the student settings hint ---
ok(!chatTab.includes('Admins and tutors at your facility can always message you.'), 'the staff-pass sentence is gone from the student settings');
ok(chatTab.includes("'Your choice covers new chats from anyone, in your facility and outside.'"), 'the hint keeps the choice it describes');
ok(chatManager.includes('Students at your facility can always reach you while it says Everybody.'), 'the staff-side hint keeps its wording');
ok(batch157.includes("!chatTab.includes('Admins and tutors at your facility can always message you.')"), 'batch157 asserts the sentence stays gone');

// --- 2. facility groups are not subject-gated ---
ok(!/if \(group\.subject\) return/.test(chatRoutes), 'the exact subject gate on facility groups is gone');
ok(chatRoutes.includes('The optional subject tag is a label for the staff list, never'), 'the batch 987 rule is on record in the server');
ok(chatRoutes.includes("const wanted = group.subject.trim().toUpperCase();"), 'TOS subject channels keep their own subject gate');
ok(chatRoutes.includes('if (!isPersonal && !studentInGroup(student.subjects, group)) throw'), 'the room-entry guard still runs through studentInGroup');

// --- 3. the skeleton rides the first sync, cached overview or not ---
ok(chatTab.includes('{!error && loading && listForView.length === 0 && ('), 'the skeleton shows while the first sync runs with an empty list');
ok(!chatTab.includes('{loading && !overview && !error && ('), 'the old cached-overview-only skeleton condition is gone');
ok(chatTab.includes("{!error && overview && !loading && (view === 'channels' || chatFilter === 'channels') && listForView.length === 0 && ("), 'the channels empty state waits for the sync to settle');

// --- 4. the chain horizon ---
ok(bool(re.search(r'const NEWEST = 98[78];', chainState)), 'the horizon stands at 987 or later');
ok(bool(re.search(r'beyond 98[78]', guard309)), 'the chain guard rides the new horizon');

console.log(`batch987: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
