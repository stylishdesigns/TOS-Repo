// Batch 1071: the practice publish stops paying a second full-collection scan
// just to rebuild the counter shelf. The counter accumulation moves into
// createCounterAccumulator (shared with buildCounters, whose behavior is
// unchanged), and the publish feeds it from the scan it already runs to build
// the files. Same numbers, one scan instead of two.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const lib = readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(lib.includes('export function createCounterAccumulator(publishedAt: string | null)'), 'the accumulator factory is exported');
ok(lib.includes('const acc = createCounterAccumulator(meta.currentPublishedAt ?? null);'), 'buildCounters delegates to the accumulator');
ok(lib.includes("if (publishedAt && String(d.updatedAt || '') > publishedAt) changed += 1;"), 'the changed count keeps its published-time rule');
ok(lib.includes('subjects: Array.from(subjects.values()).map((e) => ({ ...e, topics: Array.from(e.topics.values()) })),'), 'finalize emits the same subjects shape');
ok(lib.includes("if (!sKey) return;"), 'a doc without a subject is skipped exactly as before');

const publishBlock = proxy.slice(proxy.indexOf('app.post("/api/internal/fs/qb-publish-practice"'), proxy.indexOf('app.post("/api/internal/fs/qb-stamp-repair"'));
ok(publishBlock.includes('const acc = createCounterAccumulator(m.currentPublishedAt);'), 'the publish builds its accumulator from the meta read');
ok(publishBlock.includes('acc.add(d);'), 'every scanned doc feeds the accumulator');
ok(!publishBlock.includes('buildCounters('), 'the publish no longer runs a second full-collection scan');
ok(publishBlock.includes('const computed = acc.finalize();'), 'the shelf counters come from the accumulator');
ok(publishBlock.includes('countersMode: "stream"'), 'the response marks the stream-counted publish');
ok(proxy.includes('import { buildCounters, createCounterAccumulator,'), 'the proxy imports both counter helpers');

console.log(`batch1071: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
