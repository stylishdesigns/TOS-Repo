// Batch 340: the fo-db-proxy door carries the bank's optional data table and
// stem groups end to end. The bulk insert validates a table with the same
// rules the console validator applies (batch 339): 2 to 6 headings, at most
// 14 rows, every row the heading's width, cells and the title within their
// caps, and a stem id capped at 80 characters. The written doc and the
// published practice file both carry the two fields, so practice and mocks
// render tables on questions that arrived through the door.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateBulkQbTable, BULK_STEM_GROUP_MAX } from '../../lib/qbBulk';

const root = join(import.meta.dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const passes: string[] = [];
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { (cond ? passes : fails).push(label); };

// 1. The pure validator behaves like the console's normalizeQbTable.
const table = { title: 'Cash book of Ama Traders', head: ['Dr', 'Dr', 'Cr', 'Cr'], rows: [['Date', 'Particulars', 'Date', 'Particulars'], ['Jan 3', 'Sales 40,000', 'Jan 9', 'Rent 12,000'], ['Jan 18', 'Kola 25,000', 'Jan 25', 'Wages 18,000']] };
let t = validateBulkQbTable(table);
ok(!!t && t.title === 'Cash book of Ama Traders' && t.head.length === 4 && t.rows.length === 3, 'a well-formed table passes through');
ok(validateBulkQbTable(null) === null, 'a missing table stays absent');
const bad = (mutate: (x: any) => void, label: string) => {
  const copy: any = JSON.parse(JSON.stringify(table));
  mutate(copy);
  try { validateBulkQbTable(copy); ok(false, label); } catch { ok(true, label); }
};
bad((x) => { x.title = ''; }, 'a table without a title fails');
bad((x) => { x.head = ['Dr']; }, 'a one-heading table fails');
bad((x) => { x.head = ['A', 'B', 'C', 'D', 'E', 'F', 'G']; }, 'a seven-heading table fails');
bad((x) => { x.rows = Array.from({ length: 15 }, () => ['a', 'b', 'c', 'd']); }, 'a fifteen-row table fails');
bad((x) => { x.rows[0] = ['a', 'b', 'c']; }, 'a short row fails');
bad((x) => { x.rows[1][0] = 'x'.repeat(61); }, 'an over-long cell fails');
ok(validateBulkQbTable({ title: 'T', head: ['A', 'B'], rows: [['a', 'b']] }) !== null, 'a minimal two-column table passes');
ok(BULK_STEM_GROUP_MAX === 80, 'the stem id cap stays 80 characters');

// 2. The bulk item contract carries both fields.
const lib = read('src/lib/qbBulk.ts');
ok(lib.includes('table: BulkQbTable | null;'), 'the item interface carries the table');
ok(lib.includes('stemGroup: string;'), 'the item interface carries the stem group');
ok(lib.includes('const table = validateBulkQbTable(body.table);'), 'items validate their table through the shared validator');
ok(lib.includes('table, stemGroup,'), 'validated items carry both fields onward');
ok(lib.includes('export const validateBulkQbTable = (raw: unknown): BulkQbTable | null => {'), 'the shared table validator is exported');
ok(lib.includes("'A table needs 2 to 6 headings.'"), 'the heading rule keeps its wording');
ok(lib.includes("'A table carries at most 14 rows.'"), 'the row-count rule keeps its wording');
ok(lib.includes("'Every table row must match the heading width.'"), 'the row-width rule keeps its wording');
ok(lib.includes("'A table cell is too long (max 60 characters).'"), 'the cell rule keeps its wording');

// 3. The door writes and publishes both fields.
const door = read('src/server/foDbProxy.ts');
ok((door.split('table: item.table ?? null, stemGroup: item.stemGroup || \'\',').length - 1) >= 2, 'both write maps carry the table and stem group');
ok(door.includes('table: d.table ?? null,'), 'the published file carries the table');
ok(door.includes('stemGroup: String(d.stemGroup || ""),'), 'the published file carries the stem group');

// 4. Chain guard: nothing newer than this batch lives in the touched files.
ok(!read('src/lib/qbBulk.ts').includes('batch341'), 'no batch 341 yet in qbBulk');
ok(!read('src/server/foDbProxy.ts').includes('batch341'), 'no batch 341 yet in the door');
ok(!read('src/server/questionBankRoutes.ts').includes('batch341'), 'no batch 341 yet in the console routes');
ok(existsSync('src/components/tos/batch342.test.ts') && !existsSync('src/components/tos/batch343.test.ts'), 'batch342 is the newest chain file');

console.log(`batch340: ${passes.length} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { console.error(`batch340: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log('batch340: checks complete');
