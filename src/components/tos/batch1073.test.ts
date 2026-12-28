// Batch 1073: the two full ISO stamps the publish writes onto every bank row
// (batch 1072) cost 77 bytes a row, and at 19,268 waec/neco rows they pushed
// the rebuilt practice file to 10.1 MB, past the 9.5 guard and against
// Cloudinary's 10 MB free-plan file cap. The library reads only the updated
// sort from the file, so now only updatedAt rides the rows, in a 12-digit
// minute form that still sorts correctly as text; the rebuilt file lands
// near 9.2 MB.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const lib = readFileSync('src/server/questionBankLibrary.ts', 'utf8');

ok(proxy.includes('row.updatedAt = String(d.updatedAt).replace(/[^0-9]/g, "").slice(0, 12);'), 'the publish writes a 12-digit minute updatedAt');
ok(!proxy.includes('row.createdAt'), 'createdAt no longer rides the published rows');
ok(lib.includes("const stampOf = (r: any) => String(r.updatedAt || '');"), 'the updated sort still reads the row stamp');
ok(lib.includes("!matched.every((r) => r.updatedAt)) return null;"), 'rows without a stamp still fall back to the Firestore scan');
ok(proxy.includes('bodyBytes > 9.5 * 1024 * 1024'), 'the practice file guard stands unchanged at 9.5');

console.log(`batch1073: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
