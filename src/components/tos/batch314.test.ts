// Batch 314: the assessments screen enforces the subjects-only ruling.
//
// The user's Sat 12 Dec report: an Islamic Religious Studies assessment on
// Abegi Dalom High School showed for commercial-department students who
// never had the subject, let alone picked it. The assessments list ran
// "department OR subjects" and the creation form defaults the department to
// All, so every student passed the department half and the subject half
// never mattered. The list now runs the home card's rule (batch 211):
// department AND a picked subject, both required.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const cbt = readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8');
const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');

ok(!cbt.includes('matchesDept || matchesSubjects'), 'no OR site left on the assessments screen');
ok((cbt.match(/matchesDept && matchesSubjects/g) || []).length === 5, 'all five filter sites require department AND subjects');
ok(!cbt.includes('studentExamNames'), 'the batch 115 programme-name clause is retired');
ok((cbt.match(/const matchesDept = !ex\.department \|\| ex\.department === 'All' \|\|/g) || []).length === 2, 'both filter sites keep the All/missing-department pass');
ok((cbt.match(/const matchesSubjects = \(ex\.subjects \|\| \[\]\)\.some\(\(sub: string\) => registeredSubjects\.some/g) || []).length === 2, 'both filter sites keep the picked-subject check');

// regression: the home card keeps its own AND rule (batch 211)
ok(home.includes('matchesDept && matchesSubjects'), 'the home assessment card keeps its AND rule');

if (fails.length) { console.error(`batch314: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch314: ${pass} passed`);
