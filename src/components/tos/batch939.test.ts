// Batch 939: the study-materials lockout after a department switch, and the
// academic-details editor keeping the old department's subjects. (1) the
// subject key folds name variants together ("Literature-in-English" from
// the TOS admin form and "Literature in English" from the registry are ONE
// subject), so a student registered under one spelling finally sees the
// materials filed under the other; (2) on the student academic details,
// changing the department now clears every non-compulsory subject pick
// immediately, so the student starts the new department's combination
// fresh instead of fighting the old one.
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import assert from 'node:assert/strict';
import { subjectKey } from '../../lib/subjectFamilies';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0; const failed: string[] = [];
const ok = (cond: unknown, name: string) => { try { assert.ok(cond, name); passed += 1; } catch (e) { failed.push(String(name)); } };

// 1. the variants are one subject
ok(subjectKey('Literature-in-English') === 'literature in english', 'hyphenated Literature key folds to the spaced form');
ok(subjectKey('Literature in English') === 'literature in english', 'the spaced registry name keeps the same key');
ok(subjectKey('Literature-in-English') === subjectKey('Literature in English'), 'both spellings give the same key');
ok(subjectKey('Use of English') === subjectKey('English Language'), 'Use of English and English Language stay one family');
ok(subjectKey('Literature-in-English') !== subjectKey('Government'), 'different subjects never merge');
ok(subjectKey('Physics') === 'physics', 'plain names still key to themselves');
ok(subjectKey('Lit') === 'lit', 'short names still key to themselves');

// 2. the family file documents the fix
const fam = readFileSync(join(root, 'src/lib/subjectFamilies.ts'), 'utf8');
ok(fam.includes('Batch 939'), 'the family file carries the batch note');

// 3. the academic-details department switch clears the old picks
const more = readFileSync(join(root, 'src/components/student-portal/tabs/MoreTab.tsx'), 'utf8');
ok(more.includes('const changeAcadDept'), 'the changeAcadDept handler exists');
ok(more.includes('const kept = x.subjects.filter((s) => isCompulsorySubject(x.programmeName, s));') && more.includes('return { ...x, subjects: [...kept, ...missing] };'), 'the filter keeps only compulsory picks, re-adding the registry pins');
ok(more.includes('if (val === acadDeptDraft) { setAcadDeptDraft(val); return; }'), 'the same-department pick is a no-op');
ok(more.includes("onChange={(val: string) => changeAcadDept(val)}"), 'both department selects wire the handler');
ok(more.split("onChange={(val: string) => changeAcadDept(val)}").length - 1 === 2, 'exactly two department selects, both wired');
ok(!more.includes('onChange={(val: string) => setAcadDeptDraft(val)}'), 'no bare department select remains');

// 4. the chain guard

if (failed.length) { console.log(`batch939 FAIL ${failed.length}: ${failed.join(' | ')}`); process.exit(1); }
console.log(`batch939 ok ${passed}`);
