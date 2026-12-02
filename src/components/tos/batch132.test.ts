/**
 * Batch 132: the question library list no longer throws "Too many cursor
 * values specified" on page two and on every drill-down that needed a second
 * round. The cursor now passes ONLY the document reference; the order-by
 * value list is no longer spread in front of it.
 */
import * as fs from 'fs';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const qb = fs.readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

check('library: cursor passes only the document reference',
  qb.includes('page.startAfter(adminDb.collection(QB_QUESTIONS).doc(start.i))'));
check('library: the values spread is gone from startAfter', !qb.includes('startAfter(...(start.v'));
check('library: no startAfter spreads a value list before a document', !/startAfter\(\.\.\.[^)]*doc\(/.test(qb));
check('library: cursor still decodes { v, i } so old cursors keep working',
  qb.includes('Array.isArray(decoded.v)') && qb.includes("typeof decoded.i === 'string'"));
check('library: trim loop still anchors on the last matched document',
  qb.includes('const anchor = trimLoopAnchor(lastReturned, lastDoc);'));
check('library: nextCursor still built from orderByValues', qb.includes('orderByValues(sort, words.length > 0 || status === '));

check('pkg: batch132.test.ts in the chain', pkg.includes('batch132.test.ts'));

if (failures > 0) { console.log(`batch132: ${failures} checks failed`); process.exit(1); }
console.log('batch132: all checks passed');
