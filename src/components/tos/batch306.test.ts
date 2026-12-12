// Batch 306: the combined WAEC & NECO card saves again, and subjects get
// their own section on the TOS console sidebar.
//
// Bug: batch 249's combined-card saves PATCHed the bare ids "waec" and
// "neco", but the registry docs live at the exam- prefixed ids the GET
// seeds ("exam-waec", "exam-neco"), so every save from the combined card
// died with 404 "That exam is not registered." while JAMB's card (whose
// save targets its own real id) kept working. The user tagged JAMB fine
// on Fri 12 Dec and WAEC & NECO silently refused. Both saves now resolve
// the two docs' real ids from the loaded exam list (targetsForExam) and
// fall back to the card's own id when the list carries neither.
//
// Move: the exam registry leaves Settings for its own "Subjects" section
// in the console sidebar (the user asked for subjects to have a separate
// section so it reads clearly), with the same card and no Settings copy.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const reg = readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');
const portal = readFileSync('src/components/tos/TosPortal.tsx', 'utf8');

// --- the combined-card save targets resolve to the docs' real ids ---
ok(reg.includes('const targetsForExam = (ex: TosExamType): string[] => {'), 'the target resolver exists');
ok(reg.includes("if (String(ex.name).toUpperCase() !== 'WAEC & NECO') return [ex.id];"), 'non-combined cards still save to their own id');
ok(reg.includes(".toLowerCase().replace(/^exam-/, '')") && reg.includes("['WAEC', 'NECO'].includes(String(x.name || '').toUpperCase())"), 'the resolver matches the docs by normalised id or by name');
ok(reg.includes("return ids.length ? Array.from(new Set(ids)) : [ex.id];"), 'the resolver falls back to the card id when the list carries neither doc');
ok((reg.match(/const targets = targetsForExam\(ex\);/g) || []).length === 2, 'both the subject-list and the caps saves route through the resolver');
ok(!reg.includes("? ['waec', 'neco'] : [ex.id]"), 'no save targets the bare waec/neco ids any more');

// --- subjects have their own console section ---
ok(portal.includes("const GROUPS = ['Business', 'Subjects', 'Content', 'Settings', 'System'] as const;"), 'Subjects is its own sidebar group');
ok(portal.includes("{ id: 'subjects', label: 'Subjects', mlabel: 'Subjects', icon: GraduationCap, group: 'Subjects' },"), 'the sidebar carries a Subjects tab');
ok(portal.includes('GraduationCap,'), 'the GraduationCap icon is imported');
ok(portal.includes("{tab === 'subjects' && <TosExamRegistry />}"), 'the Subjects tab renders the exam registry');
ok(portal.split('<TosExamRegistry />').length - 1 === 1, 'the registry renders exactly once, from the Subjects tab');
ok(portal.includes("{tab === 'subjects' && \"The exams TOS runs and each exam's subject list facilities pick from.\"}"), 'the Subjects header copy is in place');
ok(portal.includes('Batch 306: the exam registry moved out of Settings into its own'), 'Settings carries the move note instead of the registry');
ok(!portal.includes('<TosExamRegistry />\n      <Card title="Seat policy">'), 'Settings no longer stacks the registry above the seat policy');

// --- the batch 305 editor fixes are intact ---
ok(reg.includes('{draftOf(ex).map((s, i) => ('), 'the editor rows still render from draftOf');
ok(reg.includes("aria-label={`Subject ${i + 1} tag ${d}`}"), 'the department tag buttons are untouched');

// 6. No batch number beyond 309 exists yet.
ok(existsSync('src/components/tos/batch309.test.ts') && !existsSync('src/components/tos/batch310.test.ts'), 'batch309 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 310 + i).some((n) => {
  const files = [n, n + 1, n + 2, n + 3, n + 4, n + 5].map((m) => `src/components/tos/batch${m}.test.ts`);
  return files.some((f) => existsSync(f));
}), 'no batch number beyond 309 exists yet');

console.log(`batch306: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }
