// Batch 339: the bank's optional data table + stem group, and the approved
// Principles of Accounts model. A question may carry one small table (a
// ledger extract, a T-account, a schedule, a statement) as structured data:
// a title, a 2-6 cell head row and up to 14 rows of the same width. Every
// reader renders it as a real table, never as a text paste: student practice
// (session and review), the mock exam screen and the mock review. A combined
// stem's questions share a stemGroup id and a session pulls them back
// together, so a group never shuffles apart. Validation is loud and shared:
// the create route and the import route both ride normalizeQbTable, the read
// shape and the published bank file carry both fields, and the two mock
// serving routes hand them to the runner.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');
let pass = 0;
const fails: string[] = [];
const ok = (cond: any, msg: string) => {
  if (cond) pass += 1;
  else fails.push(msg);
};
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// ---- Server: the shared table validator ------------------------------------
const routes = read('src/server/questionBankRoutes.ts');
ok(routes.includes('interface QbTableData { title: string; head: string[]; rows: string[][] }'), 'the table shape is one interface');
ok(routes.includes('function normalizeQbTable(raw: any): QbTableData'), 'one shared table validator');
ok(routes.includes("'A table needs 2 to 6 headings.'"), 'the head row is 2 to 6 cells');
ok(routes.includes('raw.rows.length > 14'), 'a table holds at most 14 rows');
ok(routes.includes('r.length !== head.length'), 'every row matches the heading width');
ok(routes.includes("'A table cell is too long (max 60 characters).'"), 'cells cap at 60 characters');
ok(routes.includes('stemGroup.length > 80'), 'the stem group id caps at 80 characters');
ok(routes.includes('const table = body.table != null ? normalizeQbTable(body.table) : null;'), 'the create route parses the table');
ok(routes.includes('markingGuide, marks, table, stemGroup };'), 'the validated question carries both fields');
ok(routes.includes('const itemTable = item?.table != null ? normalizeQbTable(item.table) : null;'), 'the import route parses the per-item table');
ok(routes.includes('table: v.itemTable ?? null, stemGroup: v.itemStemGroup,'), 'the import write carries both fields');
ok(routes.includes('table: d.table ?? null,'), 'the read shape rides the table');
ok(routes.includes('table: d.table ?? null,') && routes.includes('stemGroup: String(d.stemGroup || \'\'),'), 'the read shape rides the stem group');
ok(routes.split("table: d.table ?? null,").length >= 3, 'the published file and the read shape both carry the table');

// ---- The shared renderer ----------------------------------------------------
const tableComp = read('src/components/common/QbTable.tsx');
ok(tableComp.includes('<table'), 'tables render as a real table element');
ok(tableComp.includes('text-sm'), 'cells stay at the 14px floor');
ok(tableComp.includes('tabular-nums'), 'amounts use tabular figures');
ok(tableComp.includes('isTotalRow'), 'a Total row is emphasised');
ok(tableComp.includes('head.length / 2'), 'a four-column table gets the T-account centre rule');
ok(tableComp.includes('overflow-x-auto'), 'narrow screens scroll the table, never squash it');
ok(tableComp.includes('return null'), 'a missing table renders nothing');

// ---- Student practice ------------------------------------------------------
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes("import { QbTable, type QbTableData } from '../../common/QbTable';"), 'practice imports the shared renderer');
ok(practice.includes('table?: QbTableData | null;'), 'the practice row carries the table');
ok(practice.includes('{q.table ? <QbTable table={q.table} /> : null}'), 'the session card renders the table');
ok(practice.includes('{sq.table ? <QbTable table={sq.table} /> : null}'), 'the review card renders the table');
ok(read('src/lib/qbPassages.ts').includes('const stemMembers = new Map<string, T[]>();'), 'the stitch tracks stem groups');
ok(read('src/lib/qbPassages.ts').includes('while (picked.length < total && deferred.length > 0) {'), 'a combined stem never shuffles apart');

// ---- The mock surfaces -----------------------------------------------------
const mockRoutes = read('src/server/studentMockRoutes.ts');
ok(mockRoutes.split('table: q.table ?? null, stemGroup: String(q.stemGroup || \'\'),').length >= 3, 'both serving routes carry the table and the stem group');
const mockTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(mockTab.includes("import { QbTable } from '../../common/QbTable';"), 'the mock screen imports the shared renderer');
ok(mockTab.includes('{(q as any).table ? <QbTable table={(q as any).table} /> : null}'), 'the mock exam card renders the table');
ok(mockTab.includes('{(r as any).table ? <QbTable table={(r as any).table} /> : null}'), 'the mock review renders the table');

// ---- Chain horizon ---------------------------------------------------------
ok(!read('src/server/questionBankRoutes.ts').includes('batch341'), 'no batch 341 yet');
ok(!read('src/components/student-portal/tabs/StudentPractice.tsx').includes('batch341'), 'no batch 341 yet');
ok(!read('src/server/studentMockRoutes.ts').includes('batch341'), 'no batch 341 yet');

console.log(`batch339: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  fails.forEach((f) => console.log(`  FAIL: ${f}`));
  process.exit(1);
}
console.log('\nbatch339: checks complete');
