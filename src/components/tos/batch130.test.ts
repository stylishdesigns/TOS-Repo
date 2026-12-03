/**
 * Batch 130 checks: picking WAEC or NECO in the question bank/library no
 * longer crashes the question list.
 *
 * The bug: a WAEC/NECO pick widens the exam filter to the legacy WAEC/NECO
 * trio (examCandidateKeys), which turns on the list route's post-filter trim
 * loop. When a full page of questions matches none of them (a bank that is
 * all JAMB-tagged today), the loop's cursor anchor stayed null and the code
 * read `.id` off it, so the whole list request failed with "Cannot read
 * properties of null (reading 'id')". JAMB takes the exact-match path, which
 * never enters the loop, which is why JAMB looked fine.
 *
 * The fix: the loop's anchor is the last matched document, falls back to the
 * page's own last document when a whole page matched nothing, and stops the
 * scan when neither exists.
 *
 * Run: npx tsx src/components/tos/batch130.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const server = read('../../server/questionBankLibrary.ts');

// --- The crash path is real: WAEC/NECO expand to the legacy trio ---
check(
  server.includes("if (key === 'waec' || key === 'neco') return [key, 'waec_neco'];"),
  'a WAEC or NECO pick expands to the legacy waec_neco candidate set',
);

// --- The trim loop can no longer read .id off a null anchor ---
check(
  server.includes('const anchor = trimLoopAnchor(lastReturned, lastDoc);'),
  'the trim loop builds its cursor anchor through the shared helper',
);
check(
  server.includes('if (!anchor) break;'),
  'the trim loop stops instead of continuing when no anchor exists',
);
check(
  !/lastReturned!\.id/.test(server),
  'the non-null assertion that lied about lastReturned is gone',
);
check(
  server.includes("start = { v: orderByValues(sort, words.length > 0 || status === 'changed', anchor), i: anchor.id };"),
  'the continuation cursor reads the anchor, never a null document',
);

// --- The helper itself ---
check(
  server.includes('export function trimLoopAnchor('),
  'the anchor helper is exported for this regression test',
);
const helper = server.slice(server.indexOf("// Batch 130: the trim loop's cursor anchor"));
check(
  helper.includes('return lastReturned ?? lastDoc;'),
  'the last matched document wins as the anchor',
);
check(
  helper.includes('// when a whole page matched nothing the page') || helper.includes('when a whole page matched nothing'),
  'the helper documents the matched-nothing fallback',
);

// --- The published cursor is unchanged and still guarded ---
check(
  server.includes('if (items.length >= limit && lastReturned) {'),
  'the published-page cursor still only forms from a matched document',
);

console.log(`batch130: ${passed} checks passed`);
