// Batch 315: compulsory subjects lock into the mock picker, WAEC and NECO
// share one settings block on the TOS console, and the two "How this works"
// guides are gone.
//
// The user's Sun 13 Dec asks: (1) the subjects the TOS admin pinned
// compulsory on an exam come pre-selected and locked whenever a mock is
// created for that programme, server-side too; (2) WAEC and NECO share one
// settings block on the mock's exam settings and nothing else combines;
// (3) the instruction panel that opens first on the question bank and the
// mocks screens is removed entirely.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const mocks = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');
const portal = readFileSync('src/components/tos/TosPortal.tsx', 'utf8');
const mockRoutes = readFileSync('src/server/mockRoutes.ts', 'utf8');

// 1. The registry's compulsory pins drive the picker.
ok(mocks.includes("import { compulsorySubjectNames } from '../../lib/examSubjects';"), 'TosMocks imports the compulsory helper');
ok(mocks.includes('subjects: unknown[];'), 'RegistryExam carries the exam subjects');
ok((mocks.match(/subjects: Array\.isArray\(e\.subjects\) \? e\.subjects : \[\] /g) || []).length === 1, 'the registry hook maps subjects through');
ok(mocks.includes('export const compulsorySubjectsForExam'), 'compulsorySubjectsForExam is exported');
ok((mocks.match(/const compulsory = useMemo\(/g) || []).length === 1, 'MockForm computes the compulsory list');
ok(mocks.includes("const missing = compulsory.filter((name) => !cur.some((r) => sameSubject(r.subject, name)));"), 'only missing compulsory subjects prepend');
ok(mocks.includes('compulsory: true })), ...cur]'), 'compulsory rows land as locked rows');

// 2. The locked rows cannot be removed or renamed.
ok(mocks.includes("aria-label={`${r.subject}, compulsory`}"), 'the locked row announces itself');
ok(mocks.includes('>Compulsory</span>'), 'the locked row carries the Compulsory chip');
ok(mocks.includes('rows.length > 1 && !r.compulsory && ('), 'the remove button skips compulsory rows');
ok(mocks.includes('The compulsory subjects are locked in; add the others around them.'), 'the picker explains the locked rows');

// 3. WAEC and NECO share one settings block, nothing else combines.
ok(mocks.includes('WAEC and NECO share one settings block: what you set here runs both programmes.'), 'the settings line says the block is shared');
ok(mocks.includes("const blkLabel = examKey === 'jamb' ? 'JAMB mock' : 'WAEC & NECO mock (shared settings)';"), 'the settings block is labelled WAEC & NECO');
ok(!mocks.includes("Editing {EXAM_LABELS[examKey] || examKey} only"), 'the per-programme "Editing X only" line is retired');
ok(mocks.includes("Editing JAMB only. Switch the exam picker above to edit another programme"), 'JAMB keeps its own settings line');

// 4. Both guides are gone.
ok(!mocks.includes('MocksGuidePanel') && !mocks.includes('guideOpen'), 'the mocks guide is gone entirely');
ok(!mocks.includes('TOS_mocks_guide_seen'), 'the mocks guide flag is gone');
ok(!mocks.includes('HelpCircle') && !mocks.includes('How this works'), 'no guide button or title left on mocks');
ok(!portal.includes('QbGuidePanel') && !portal.includes('guideOpen'), 'the question bank guide is gone entirely');
ok(!portal.includes('QB_GUIDE_SEEN_KEY'), 'the question bank guide flag is gone');
ok(!portal.includes('HelpCircle') && !portal.includes('How this works'), 'no guide button or title left on the question bank');

// 5. Server: the pins gate every mock save.
ok(mockRoutes.includes("import { compulsorySubjectNames } from '../lib/examSubjects';"), 'mockRoutes imports the compulsory helper');
ok(mockRoutes.includes('async function assertCompulsorySubjects'), 'the server assertion exists');
ok((mockRoutes.match(/await assertCompulsorySubjects\(examType, subjects\);/g) || []).length === 2, 'create and edit both run the assertion');
ok(mockRoutes.includes('missing the compulsory subjects for'), 'the refusal names the missing subjects');
ok(mockRoutes.includes('subjects: Array.isArray(x?.subjects) ? x.subjects : [] }'), 'the registry loader carries the subjects');
ok(!mockRoutes.split("app.post('/api/tos/mocks/series'")[1].includes('assertCompulsorySubjects'), 'the series route keeps its own compulsory handling');

// 6. Regressions held.
const cbt = readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8');
ok((cbt.match(/matchesDept && matchesSubjects/g) || []).length === 5, 'batch 314 subjects-only rule still stands');
ok(existsSync('src/components/tos/batch318.test.ts') && !existsSync('src/components/tos/batch319.test.ts'), 'batch318 is the newest chain file');

if (fails.length) { console.error(`batch315: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch315: ${pass} passed`);
