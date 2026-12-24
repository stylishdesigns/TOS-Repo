// Batch 952: the chain's horizon lives here, and only here. Until now every
// batch test carried its own "no batch N+1 yet" guard, so landing one batch
// meant bumping dozens of files before anything could run. From this batch on,
// landing a batch is two moves: drop your batchN.test.ts in this folder and
// raise NEWEST below to N. Nothing else in the chain gets renumbered.
// Batch 1060: the leftover per-file horizon guards are gone for good —
// needles, "no newer batch" scans and the cross-file "rides the horizon"
// checks lived in dozens of batch tests, and each push left a different set
// stale, which is what kept CI red through batches 1056-1059. This file now
// fails the chain if any batch test grows its own horizon guard again.
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const NEWEST = 1066;
ok(existsSync(`src/components/tos/batch${NEWEST}.test.ts`), `batch${NEWEST}.test.ts exists`);
ok(!existsSync(`src/components/tos/batch${NEWEST + 1}.test.ts`), `no batch ${NEWEST + 1} yet. If you just landed batch ${NEWEST + 1}, raise NEWEST in this file to ${NEWEST + 1}`);

const strays = readdirSync('src/components/tos').filter((f) => /^batch\d+\.test\.ts$/.test(f)
  && /['"](?:const )?NEWEST = \d|no batch number beyond \d+ exists yet|horizon (?:records|rides|stands)/.test(readFileSync(join('src/components/tos', f), 'utf8')));
ok(strays.length === 0, `no batch test carries its own horizon guard (${strays.slice(0, 3).join(', ')})`);

console.log(`chainState: horizon ${NEWEST}, ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
