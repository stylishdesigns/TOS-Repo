// Batch 1069: qb-rename-topic gains an optional docIds subset move, so one
// exam programme inside a shared topic can move without dragging the others
// (the JAMB half of Number and Numeration joins Number Bases while the
// WAEC/NECO half stays). Fail-closed: every given id must exist and carry
// fromTopicKey, or the whole call is rejected. Confirmed writes now also swap
// the t:<topicKey> entry in each doc's paths so search paths follow the move.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(proxy.includes('const rawIds: unknown = body.docIds;'), 'the rename door accepts an optional docIds list');
ok(proxy.includes('docIds, when given, must list question document ids.'), 'an empty docIds list is rejected');
ok(proxy.includes('wanted = new Set(ids);'), 'the doc id set is built before the query');
ok(proxy.includes('wanted.has(d.id)'), 'the matched docs are narrowed to the given ids');
ok(proxy.includes('do not carry this topicKey.'), 'a missing or off-topic id rejects the whole call');
ok(proxy.includes('const oldPath = `t:${fromTopicKey}`;'), 'the old topic path entry is computed');
ok(proxy.includes('oldPaths.map((p) => (p === oldPath ? newPath : p))'), 'confirmed writes swap t:<topicKey> in paths');
ok(proxy.includes('topic: toTopic, topicKey: toTopicKey, paths, updatedAt: now, updatedBy: "fo-db-proxy"'), 'the rename stamps updatedBy fo-db-proxy and rewrites topicKey');
ok(proxy.includes('This door renames at most 200 questions per call.'), 'the 200-per-call cap still holds');
ok(proxy.includes('confirm === "RENAME-TOPIC"'), 'the door writes only on confirm RENAME-TOPIC');

console.log(`batch1069: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
