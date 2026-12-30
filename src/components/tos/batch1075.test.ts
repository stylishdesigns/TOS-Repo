// Batch 1075: the bulk insert stops paying a whole-bank scan per call just to
// count the rows each (exam, subject) pair already holds. The counter shelf
// (qbCounts) carries those counts, active rows only, per kind, so the insert
// reads a handful of one-document entries instead of paging up to 20 x 500
// bank rows per exam. The old bank scan stays as the fallback for a shelf
// that was never recounted; the pure half lives in qbBulk so the chain can
// load it directly.
import { readFileSync } from 'fs';
import { existingFromCounterShelf, bulkShelfReady, bulkPairKey } from '../../lib/qbBulk';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const bulkLib = readFileSync('src/lib/qbBulk.ts', 'utf8');

// The shelf readiness predicate: both kind summaries recounted, or nothing.
ok(bulkShelfReady({ setup: { recounted: true } }, { setup: { recounted: true } }) === true, 'a recounted shelf answers');
ok(bulkShelfReady({ setup: { recounted: true } }, null) === false, 'a missing mock summary refuses the shelf');
ok(bulkShelfReady({ setup: { recounted: false } }, { setup: { recounted: true } }) === false, 'an unrecounted shelf refuses');
ok(bulkShelfReady(null, null) === false, 'no shelf at all refuses');

// The mapping: practice, mock and any read off byExamType per exam.
const docs = [
  { kind: 'practice' as const, subjectKey: 'principles_of_accounts', byExamType: { jamb: { total: 258 }, waec_neco: { total: 12 } } },
  { kind: 'mock' as const, subjectKey: 'principles_of_accounts', byExamType: { jamb: { total: 7 } } },
];
const fast = existingFromCounterShelf(['jamb', 'waec_neco'], [{ subject: 'Principles of Accounts', subjectKey: 'principles_of_accounts' }], docs);
ok(fast.existing[bulkPairKey('jamb', 'Principles of Accounts')].practice === 258, 'practice counts come off the shelf');
ok(fast.existing[bulkPairKey('jamb', 'Principles of Accounts')].mock === 7, 'mock counts come off the mock shelf');
ok(fast.existing[bulkPairKey('jamb', 'Principles of Accounts')].any === 265, 'any is practice plus mock');
ok(fast.existing[bulkPairKey('waec_neco', 'Principles of Accounts')].mock === 0, 'an exam the mock shelf never saw counts zero');
ok(fast.covered.has(bulkPairKey('jamb', 'Principles of Accounts')), 'the covered set carries every pair the shelf answered');

// A subject with no shelf document of a kind holds zero of that kind.
const fresh = existingFromCounterShelf(['jamb'], [{ subject: 'Further Maths', subjectKey: 'further_maths' }], docs);
ok(fresh.existing[bulkPairKey('jamb', 'Further Maths')].practice === 0 && fresh.existing[bulkPairKey('jamb', 'Further Maths')].any === 0, 'an unshelved subject reads zero, not an error');

// The route reads the shelf before the scan, and the scan survives as fallback.
ok(proxy.includes('const shelfSubjects = Array.from('), 'the route builds its subject list from the payload');
ok(proxy.includes('bulkShelfReady(practiceSummary.data() as any, mockSummary.data() as any)'), 'the route gates the fast path on both summaries');
ok(proxy.includes('if (!shelfAnswered) for (const key of wanted)'), 'the bank scan stays as the fallback');
ok(proxy.includes('Object.assign(existing, existingFromCounterShelf(wanted, shelfSubjects, shelfDocs).existing)'), 'the shelf mapping feeds the existing map');
ok(bulkLib.includes('export const existingFromCounterShelf'), 'the mapping lives in the pure half');
ok(bulkLib.includes('export const bulkShelfReady'), 'the readiness predicate lives in the pure half');
ok(!proxy.slice(proxy.indexOf('app.post("/api/internal/fs/qb-bulk-insert"')).includes('existingFromCounterShelf(wanted, shelfSubjects, shelfDocs).covered'), 'coverage bookkeeping stays out of the route');

console.log(`batch1075: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
