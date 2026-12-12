// Batch 305: the exam registry's Subject list editor shows the saved list.
// The batch 133 editor keeps a per-exam draft so switching between exams
// never loses work, but the render read the draft state alone. On first
// open (before any edit) the draft is empty, so the editor showed "No
// subjects yet" even when the exam's saved list carried its full set, and
// with no subject rows rendered there was no per-subject department tag
// row either. The user opened the editor looking for the batch 301 tag
// toggles and found nothing. All three render sites now read draftOf(ex),
// which falls back to the exam's saved subjects, so opening the editor
// shows the saved list and its tag toggles at once.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const src = readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');

// --- the fallback helper is intact ---
ok(src.includes("subjDrafts[ex.id] ?? (Array.isArray(ex.subjects) ? (ex.subjects as ExamSubject[]) : [])"), 'draftOf still falls back to the exam\'s saved subjects');

// --- the three render sites read the draft-or-saved list ---
ok(src.includes('{draftOf(ex).map((s, i) => ('), 'the subject rows render from draftOf, so a fresh editor shows the saved list');
ok(!src.includes('{(subjDrafts[ex.id] || []).map((s, i) => ('), 'the row render no longer reads the bare draft state');
ok(src.includes('{!draftOf(ex).length && (\n                      <p className="text-[10px] text-slate-500">'), 'the "No subjects yet" empty state only shows when there is genuinely nothing to show');
ok(!src.includes('{!(subjDrafts[ex.id] || []).length && (\n                      <p'), 'the empty-state check no longer reads the bare draft state');
ok(src.includes('{draftOf(ex).length} subject{draftOf(ex).length === 1 ? \'\' : \'s\'} · facilities pick from this list'), 'the count line reads draftOf, so the editor count matches the badge');
ok(!src.includes('{(subjDrafts[ex.id] || []).length} subject'), 'the count line no longer reads the bare draft state');

// --- the batch 301 tag toggles still sit on each subject row ---
ok(src.includes("aria-label={`Subject ${i + 1} tag ${d}`}"), 'each saved subject row still carries its department tag buttons');
ok(src.includes('draftToggleTag(ex, i, d)'), 'toggling a tag on a saved subject still routes through draftToggleTag');
ok(src.includes("aria-label={`New subject tag ${d}`}"), 'the new-subject tag chips are untouched');

// --- the draft writers are untouched ---
ok(src.includes('setSubjDrafts((d) => ({ ...d, [ex.id]: normalizeExamSubjects([...draftOf(ex),'), 'draftAdd still seeds the draft from the saved list');
ok(src.includes('draftRemove(ex, i)'), 'removing a subject still works from the draft');
ok(src.includes('const subjects = normalizeExamSubjects(draftOf(ex));'), 'save still normalises the draft-or-saved list');

// 6. No batch number beyond 310 exists yet.
ok(!Array.from({ length: 24 }, (_, i) => 311 + i).some((n) => {
  try {
    return readFileSync(`src/components/tos/batch${n}.test.ts`, 'utf8').length > 0;
  } catch {
    return false;
  }
}), 'no batch number beyond 310 exists yet');

if (fails.length) {
  console.log(`batch305: ${pass} passed, ${fails.length} failed`);
  fails.forEach((f) => console.log('FAIL:', f));
  process.exit(1);
}
console.log(`batch305: ${pass} passed, 0 failed`);
