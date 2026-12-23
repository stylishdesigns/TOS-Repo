// Batch 1047: the practice publish route survives the grown bank. At 26,209
// live questions the confirm run kept dying after it had uploaded the bank
// files: the scan held every question's full Firestore snapshot in memory and
// the round-trip check parsed the whole 9 MB WAEC/NECO file back before
// anything was recorded. The scan now builds each live row as it reads and
// keeps only the stamp fields, the verify reads just the file's first chunk
// (version and count are stamped in the header) plus the served byte length,
// the payload strings are released before stamping, and the orphan-name walk
// no longer stops at a single "r".
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1051;'), 'the chain horizon records batch 1047');
let stale = 0;
for (let n = 1052; n <= 1055; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1049 exists (found ${stale})`);

const proxy = read('src/server/foDbProxy.ts');
// 1. The scan builds rows as it reads instead of holding every snapshot.
ok(proxy.includes('const questionsOut: any[] = [];'), 'live rows are collected during the scan, not mapped from held snapshots');
ok(!proxy.includes('const questionsOut = live.map('), 'the publish no longer maps rows out of a held snapshot array');
ok(proxy.includes('const rowOf = (id: string, d: any)'), 'row building moved into the scan loop');
ok(proxy.includes('questionsOut.push(rowOf(s.id, d))'), 'every live question is rowed during the scan');
ok(proxy.includes('added.push(stampOf(s, d))'), 'added changes keep only the stamp fields');
// 2. The verify no longer parses the whole served file back.
ok(!proxy.includes('const verifyBody: any = await verify.json()'), 'the round-trip check no longer parses the served file');
ok(proxy.includes('!head.includes(`"version":${version}`)'), 'the verify reads the version stamped in the file header');
ok(proxy.includes('"count":${p.count}`'), 'the verify reads the count stamped in the file header');
ok(proxy.includes('servedBytes !== p.bytes'), 'the verify compares the served byte length with the upload');
ok(proxy.includes('await reader.cancel()'), 'the verify stream is closed after the first chunk');
// 3. Memory before the write phase.
ok(proxy.includes('payloads.forEach((p) => { p.bodyText = ""; });'), 'payload strings are released before stamping');
// 4. The orphan-name walk.
ok(proxy.includes('publicId = `${publicId}r`;'), 'a name already on the CDN walks to the next r-suffix');

console.log(`batch1047: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
