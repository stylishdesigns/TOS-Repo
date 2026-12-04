// Batch 164: Tutor AI sees every exam the student registered for, and the
// bulk practice-question door ships validated drafts with a dry-run default.
import { readFileSync } from 'fs';
import { collectProgrammeNames } from '../../lib/tutorProgrammes';
import { validateBulkItems, dedupeBulkItems, planBulkPairs, bulkPairKey } from '../../lib/qbBulk';

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.error('FAIL', m); } };

const ai = readFileSync('src/server/tutorAiRoutes.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test as string;

// collectProgrammeNames reads every recorded shape and dedupes
ok(JSON.stringify(collectProgrammeNames({ programmeNames: ['NECO 2026', 'JAMB UTME 2027'] })) === JSON.stringify(['NECO 2026', 'JAMB UTME 2027']), 'programmeNames array passes through');
ok(JSON.stringify(collectProgrammeNames({ programmes: [{ programmeName: 'NECO 2026' }, { examToRegister: 'JAMB UTME 2027' }], programmeName: 'NECO 2026', examToRegister: 'JAMB UTME 2027' })) === JSON.stringify(['NECO 2026', 'JAMB UTME 2027']), 'programmes[] + single fields merge and dedupe');
ok(JSON.stringify(collectProgrammeNames({ programmeName: 'JAMB 2026', programmeNames: ['JAMB 2026'] })) === JSON.stringify(['JAMB 2026']), 'case-insensitive dedupe across shapes');
ok(collectProgrammeNames({}).length === 0 && collectProgrammeNames(null).length === 0, 'empty and null records yield no programmes');
ok(collectProgrammeNames({ programmes: ['WAEC', { name: 'NECO' }] }).join(',') === 'WAEC,NECO', 'plain strings and name objects both read');

// tutorAiRoutes uses the shared reader
ok(ai.includes("import { collectProgrammeNames } from '../lib/tutorProgrammes';"), 'tutorAiRoutes imports the shared reader');
ok(ai.includes('const progs = collectProgrammeNames(stu);'), 'the scope line builds from every recorded shape');
ok(!ai.includes('? [String(stu.programmeName)]'), 'the single-programme fallback is gone');

// qbBulk validation mirrors the console validator
const good = { examType: 'jamb', subject: 'Biology', topic: 'Genetics', text: 'What carries heredity?', klass: '', difficulty: 'easy', year: 2026, options: [{ text: 'Genes' }, { text: 'Bone' }, { text: 'Blood' }, { text: 'Skin' }], correct: 'A', explanation: 'Genes carry heredity.', imageLink: '' };
const v1 = validateBulkItems([good]);
ok(v1.valid.length === 1 && v1.errors.length === 0, 'a well-formed item validates');
const bad = [
  { ...good, options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }] },
  { ...good, year: 1899 },
  { ...good, correct: 'E' },
  { ...good, text: '  ' },
  { ...good, difficulty: 'medium' },
];
const v2 = validateBulkItems(bad);
ok(v2.valid.length === 0 && v2.errors.length === 5, 'five malformed items each raise one error');
ok(v2.errors.some((e) => e.message.includes('four options')) && v2.errors.some((e) => e.message.includes('1978')) && v2.errors.some((e) => e.message.includes('A, B, C or D')), 'the error messages name the real rule');

const dupes = dedupeBulkItems([v1.valid[0], { ...v1.valid[0], difficulty: 'hard' }, { ...v1.valid[0], subject: 'Chemistry' }]);
ok(dupes.unique.length === 2 && dupes.duplicates === 1, 'payload dedupe keeps the first copy per exam+subject+topic+text');

// planBulkPairs skips per mode
const items = [v1.valid[0], { ...v1.valid[0], subject: 'Chemistry' }];
const p1 = planBulkPairs(items, { [bulkPairKey('jamb', 'Chemistry')]: { practice: 20, any: 70 } }, 'practice');
ok(p1.wouldInsert === 1 && p1.skippedPairs === 1 && p1.pairs[1].skipReason.includes('20 practice') && p1.pairs[0].wouldInsert === 1, 'practice mode skips only subjects with practice questions');
const p2 = planBulkPairs(items, { [bulkPairKey('jamb', 'Chemistry')]: { practice: 0, any: 70 } }, 'any');
ok(p2.skippedPairs === 1 && p2.pairs[1].skipReason.includes('70 question'), 'any mode also skips mock-only subjects');
const p3 = planBulkPairs(items, { [bulkPairKey('jamb', 'Chemistry')]: { practice: 0, any: 70 } }, 'practice');
ok(p3.wouldInsert === 2 && p3.skippedPairs === 0, 'practice mode fills subjects holding only mocks');

// the op ships with its gates
ok(proxy.includes('"/api/internal/fs/qb-bulk-insert"'), 'the bulk insert op is registered');
ok(proxy.includes('confirm === "BULK-INSERT"'), 'the op requires confirm:"BULK-INSERT" to write');
ok(proxy.includes('dryRun: true, skipMode'), 'dry run is the default and reports the mode');
ok(proxy.includes('buildCounters("practice")'), 'a confirmed write recounts the practice counters only');
ok(proxy.includes('is not registered. Register it under Exams first.'), 'unregistered exams are refused');
ok(proxy.includes('theory questions only. Switch it to MCQ or Both'), 'theory-only exams are refused');
ok(proxy.includes('BULK_MAX_ITEMS'), 'the payload cap is enforced');

ok(pkg.includes('batch163.test.ts && npx tsx src/components/tos/batch164.test.ts'), 'batch164 runs in the test chain after batch163');

console.log(`ok batch164: ${pass} checks passed`);
if (fail > 0) process.exit(1);
