// Batch 952: the chain's horizon lives here, and only here. Until now every
// batch test carried its own "no batch N+1 yet" guard, so landing one batch
// meant bumping dozens of files before anything could run. From this batch on,
// landing a batch is two moves: drop your batchN.test.ts in this folder and
// raise NEWEST below to N. Nothing else in the chain gets renumbered.
import { existsSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const NEWEST = 1026;
ok(existsSync(`src/components/tos/batch${NEWEST}.test.ts`), `batch${NEWEST}.test.ts exists`);
ok(!existsSync(`src/components/tos/batch${NEWEST + 1}.test.ts`), `no batch ${NEWEST + 1} yet. If you just landed batch ${NEWEST + 1}, raise NEWEST in this file to ${NEWEST + 1}`);

console.log(`chainState: horizon ${NEWEST}, ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
