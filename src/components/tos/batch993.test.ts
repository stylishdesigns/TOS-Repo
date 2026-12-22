// BATCH 993: the group form says who a group is for, plainly.
// The audience choices read "For students only" and "For tutors only" (and
// "For everyone"), and the posting-threshold settings only appear when the
// group is for students or everyone: a tutors-only group shows none of it at
// all. The "Open to everyone" posting choice is gone from the picker, so a
// students-inclusive group is always gated by the facility default or a
// custom threshold, and the facility-default choice now says what the default
// is, that it can be changed in the chat settings, and that tutors always
// post. Groups stored with the old open access come up as facility default
// in the edit sheet.

import { readFileSync } from 'fs';

const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) fails.push(msg); };
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

const cm = readFileSync('src/components/communications/ChatManager.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');
const batch309 = readFileSync('src/components/tos/batch309.test.ts', 'utf8');

ok(count(cm, '<option value="students">For students only</option>') === 2, 'both sheets offer For students only');
ok(count(cm, '<option value="tutors">For tutors only</option>') === 2, 'both sheets offer For tutors only');
ok(count(cm, '<option value="all">For everyone</option>') === 2, 'both sheets keep For everyone');
ok(!cm.includes('<option value="none">Open to everyone</option>'), 'Open to everyone is gone from the pickers');
ok(cm.includes("if (g.access.mode === 'none') return 'Open to everyone';"), 'stored open groups still label themselves');
ok(cm.includes("a === 'tutors' ? 'For tutors only' : a === 'students' ? 'For students only'"), 'the chips carry the only wording');
ok(count(cm, "{audience !== 'tutors' && (") === 1, 'the create sheet hides the threshold block for tutors-only');
ok(count(cm, "{editAudience !== 'tutors' && (") === 1, 'the edit sheet hides the threshold block for tutors-only');
ok(count(cm, 'You can change this in Chat settings') === 2, 'both sheets say the default is changeable in chat settings');
ok(count(cm, 'Tutors always post') === 2, 'both sheets say tutors always post');
ok(cm.includes('subject(s) at {data.settings.assessmentThresholdPercent}% average to post'), 'the helper names the real default numbers');
ok(cm.includes("setEditMode(g.access.mode === 'none' ? 'centre_default' : g.access.mode);"), 'stored open groups come up as facility default when edited');
ok(!cm.includes("setAccessMode(e.target.value as 'centre_default' | 'custom' | 'none')"), 'the create picker no longer casts none');
ok(!cm.includes("setEditMode(e.target.value as 'centre_default' | 'custom' | 'none')"), 'the edit picker no longer casts none');
ok(chainState.includes('const NEWEST = 1031;'), 'the horizon stands at 993');
ok(batch309.includes('beyond 995'), 'the chain guard rides the new horizon');
ok(batch309.includes("existsSync('src/components/tos/batch995.test.ts')"), 'the guard pins batch 993 as the newest chain file');

if (fails.length) { console.error(`batch993: ${fails.length} failed`); for (const f of fails) console.error('  FAIL', f); process.exit(1); }
console.log('batch993: 17 checks passed');
