/**
 * Batch 134: the Oct 26 recount wrote the question bank's byExamType counter
 * maps in a flat shape ({jamb: 20}); the shelf's exam filter reads the nested
 * shape the live bump path writes ({jamb: {total: 20}}), so under a picked
 * exam programme every subject whose counter had not been re-bumped since
 * vanished: only Literature-in-English stayed visible under JAMB. The recount
 * now builds and writes the nested shape, and the Fo repair door can restore
 * soft-removed questions (dry run first) and recount both streams.
 */
import * as fs from 'fs';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const qb = fs.readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const proxy = fs.readFileSync('src/server/foDbProxy.ts', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

check('counters: buildCounters builds the nested {total} shape the shelf reads',
  qb.includes('byExamType[examType] = { total: (Number(byExamType[examType]?.total) || 0) + 1 }'));
check('counters: per-subject buildCounters maps nest the same way',
  qb.includes('entry.byExamType[examType] = { total: (Number(entry.byExamType[examType]?.total) || 0) + 1 }'));
check('counters: the recount route inherits the nested shape via buildCounters',
  qb.includes('byExamType: computed.byExamType') && qb.includes('byExamType: s.byExamType'));
check('counters: buildCounters is exported for the Fo repair door',
  qb.includes('export async function buildCounters(kind: Kind)'));
check('repair door: restore op exists behind the Fo key gate',
  proxy.includes('"/api/internal/fs/qb-restore-removed"'));
check('repair door: dry run is the default and nothing writes without the confirm token',
  proxy.includes('dryRun: true') && proxy.includes('confirm === "RESTORE-REMOVED"'));
check('repair door: restore flips removed to published and clears the removal fields',
  proxy.includes('status: "published"') && proxy.includes('removedAt: FieldValue.delete()'));
check('repair door: restore is capped like every proxy op',
  proxy.includes('.limit(MAX_DOCS)'));
check('repair door: both streams are recounted after a restore',
  proxy.includes('for (const kind of ["practice", "mock"] as const)'));
check('repair door: the answer reports what the JAMB shelf will show',
  proxy.includes('jambShelf'));
check('chain: batch134.test.ts joined the test chain',
  pkg.includes('batch134.test.ts'));

if (failures > 0) process.exit(1);
console.log('batch134: all checks passed');
