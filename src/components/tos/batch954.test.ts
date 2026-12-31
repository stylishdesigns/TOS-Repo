// BATCH 954: the overdue fee lock kept skipping with "Firestore transactions
// require all reads to be executed before all writes". The disable switch
// wrote the membership first and read the student's seat afterwards; Firestore
// refuses any read after the first write inside one transaction. Every read
// now runs first, then the writes, so the sweep's overdue lock and the admin
// Access switch (same path) both work for students holding seats.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const src = readFileSync('src/server/tenantService.ts', 'utf8');

const fnStart = src.indexOf('async function disableStudentAccessCore');
ok(fnStart !== -1, 'disableStudentAccessCore exists');
const fnEnd = src.indexOf('export async function toggleStudentAccessService', fnStart);
ok(fnEnd !== -1 && fnEnd > fnStart, 'disableStudentAccessCore span found');
if (fnStart !== -1 && fnEnd > fnStart) {
  const span = src.slice(fnStart, fnEnd);

  ok(span.includes('BATCH 954'), 'batch 954 comment present');
  ok(span.includes("const seatDoc = seatRef ? await tx.get(seatRef) : null;"), 'seat read sits with the other reads');

  // Core rule of this fix: inside the transaction, the last read comes before
  // the first write. Find the transaction body, then compare indexes.
  const txStart = span.indexOf('runTransaction');
  const txEnd = span.indexOf('return { wasActive', txStart);
  ok(txStart !== -1 && txEnd > txStart, 'transaction body found');
  if (txStart !== -1 && txEnd > txStart) {
    const body = span.slice(txStart, txEnd);
    let lastRead = -1;
    let firstWrite = -1;
    const readRe = /tx\.get\(/g;
    const writeRe = /tx\.set\(/g;
    for (const m of body.matchAll(readRe)) lastRead = m.index ?? -1;
    for (const m of body.matchAll(writeRe)) { firstWrite = m.index ?? -1; break; }
    ok(lastRead !== -1 && firstWrite !== -1, 'transaction has both reads and writes');
    ok(firstWrite === -1 || lastRead < firstWrite, 'every tx.get comes before the first tx.set');
    ok(!body.slice(firstWrite === -1 ? 0 : firstWrite).includes('tx.get('), 'no read after the first write');
  }

  // The seat write only fires through the non-null guard.
  ok(span.includes('if (wasActive && seatRef && seatDoc && seatDoc.exists)'), 'seat write guarded on the read result');

  // The old broken ordering is gone.
  ok(!span.includes('const [memDoc, billingDoc] = await Promise.all([tx.get(memRef), tx.get(billingRef)]);\n    if (!memDoc.exists) throw'), 'old interleaved header gone');
}

console.log(`batch954: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
