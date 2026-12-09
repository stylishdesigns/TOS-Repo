// Batch 253: subject families — exam bodies that list the SAME subject under
// two names (JAMB's Principles of Accounts vs WAEC and NECO's Financial
// Accounting; JAMB's Use of English vs WAEC and NECO's English Language).
// One slashed dropdown entry, one family key compared on every side: the
// server scope, the server subject filter, the study-material filter and the
// screen's own filter all compare keys, so a stored subject's case or name
// variant can never drop the student's own videos after the server has
// already matched them.
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { familyLabelOf, subjectFamilyOf, subjectKey, SUBJECT_FAMILIES } from '../../lib/subjectFamilies';

let passed = 0;
let failed = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; fails.push(msg); }
};

// The family table
ok(SUBJECT_FAMILIES.length === 2, 'two families ship: accounting and english');
ok(SUBJECT_FAMILIES[0].key === 'accounting' && SUBJECT_FAMILIES[1].key === 'english', 'the families are ordered accounting then english');
ok(SUBJECT_FAMILIES[0].label === 'Financial Accounting / Principles of Accounts', 'the accounting family carries the slashed label');
ok(SUBJECT_FAMILIES[1].label === 'English Language / Use of English', 'the english family carries the slashed label');
ok(SUBJECT_FAMILIES[0].primary === 'FINANCIAL ACCOUNTING', 'the accounting family files its lessons under FINANCIAL ACCOUNTING');
ok(SUBJECT_FAMILIES[1].primary === 'ENGLISH LANGUAGE', 'the english family files its lessons under ENGLISH LANGUAGE');

// One key per subject, either name, either case
ok(subjectKey('PRINCIPLES OF ACCOUNTS') === 'family:accounting', "JAMB's Principles of Accounts resolves to the accounting family key");
ok(subjectKey('FINANCIAL ACCOUNTING') === 'family:accounting', "WAEC/NECO's Financial Accounting resolves to the same family key");
ok(subjectKey('financial accounting') === subjectKey('principles of accounts'), 'either accounting name in any case matches the same key');
ok(subjectKey('USE OF ENGLISH') === 'family:english', "JAMB's Use of English resolves to the english family key");
ok(subjectKey('ENGLISH LANGUAGE') === 'family:english', "WAEC/NECO's English Language resolves to the same family key");
ok(subjectKey('Financial Accounting / Principles of Accounts') === 'family:accounting', 'the slashed label itself resolves back to the accounting family');
ok(subjectKey('English Language / Use of English') === 'family:english', 'the slashed english label resolves back to the english family');
ok(subjectKey('PHYSICS') === 'physics', 'a subject outside the families keeps its lowercase name as the key');
ok(subjectFamilyOf('Principles of Accounts')?.key === 'accounting', 'subjectFamilyOf finds the accounting family');
ok(subjectFamilyOf('nothing subject') === null, 'an unknown subject belongs to no family');

// The slashed labels students see
ok(familyLabelOf('financial accounting') === 'Financial Accounting / Principles of Accounts', 'accounting rows carry the slashed label');
ok(familyLabelOf('Use of English') === 'English Language / Use of English', 'english rows carry the slashed label');
ok(familyLabelOf('Economics') === '', 'a normal subject carries no slashed label');

// The server compares family keys on the scope, the video filter and the
// study-material filter, and labels its rows
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
ok(routes.includes("from '../lib/subjectFamilies'"), 'the server reads the shared subject-families module');
ok(routes.includes('const v = subjectKey(sub);'), 'the flat registered-subject scope carries family keys');
ok(routes.includes('const sv = subjectKey(sub);'), 'the per-programme registered-subject scope carries family keys');
ok(routes.includes('const sv = subjectKey(v.subject);'), 'the video scope match compares family keys');
ok(routes.includes('subjectLabel: familyLabelOf(v.subject)'), 'every video row carries its slashed family label');
ok((routes.match(/const subjectQ = subjectKey\(String\(req\.query\.subject \|\| \'\'\)\)/g) || []).length === 2, 'the video and study-material subject filters both compare family keys');
ok(routes.includes('subjectKey(v.subject) === subjectQ'), 'the video subject filter compares the family key');
ok(routes.includes('subjectKey(m.subject) === subjectQ'), 'the study-material subject filter compares the family key');
ok(!routes.includes('ACCOUNTING_SUBJECT_ALIASES'), 'the batch 248 alias map is gone');
ok(!routes.includes("'PRINCIPLES OF ACCOUNTS': 'FINANCIAL ACCOUNTING'"), 'no bare alias map literal is left in the routes');

// The student screens collapse the family and match by key
const timetable = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');
ok(timetable.includes("import { subjectFamilyOf } from '../../../lib/subjectFamilies';"), 'the timetable reads the families module');
ok(timetable.includes('const fam = subjectFamilyOf(raw);'), 'registered subjects are resolved through their family');
ok(timetable.includes('collapsed.add(fam.label);'), 'a family collapses to ONE dropdown entry carrying the slashed label');

const videoClasses = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
ok(videoClasses.includes("import { familyLabelOf, subjectKey } from '../../../../lib/subjectFamilies';"), 'the video classes screen reads the families module');
ok(videoClasses.includes('subjectKey(v.subject) !== subjectKey(subjectFilter)'), "the screen's own filter compares family keys, never raw strings");
ok(videoClasses.includes('{video.subjectLabel || video.subject}'), 'the video card shows the slashed family label when it has one');
ok(videoClasses.includes('videos.map((v) => familyLabelOf(v.subject) || v.subject)'), "the fallback subject list collapses families to the slashed label too");

// The shared type carries the label
const types = readFileSync('src/types.ts', 'utf8');
ok(types.includes('subjectLabel?: string;'), 'VideoResource carries the optional slashed label');

console.log(`batch253: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
