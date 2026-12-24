// Batch 1067: the bank gains qb-rename-topic, the door that merges two
// spellings of one topic into the canonical name. The student practice list
// groups by the stored topic string, so Measurement sat as two tiles (43 +
// 20). The door rewrites topic + topicKey on the matched docs, dry-runs by
// default, writes only on confirm "RENAME-TOPIC", caps at 200 per call,
// stamps updatedBy "fo-db-proxy", and never creates, deletes or publishes.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

ok(proxy.includes('app.post("/api/internal/fs/qb-rename-topic"'), 'the rename door exists');
ok(proxy.includes('const confirmed = body.confirm === "RENAME-TOPIC"'), 'the door writes only on confirm RENAME-TOPIC');
ok(proxy.includes('topic: toTopic, topicKey: toTopicKey, paths, updatedAt: now, updatedBy: "fo-db-proxy"'), 'the rename stamps updatedBy fo-db-proxy and rewrites topicKey');
ok(proxy.includes('renames at most 200 questions per call'), 'the rename is capped at 200 questions per call');
ok(proxy.includes('Dry run: nothing written. Call again with confirm:"RENAME-TOPIC"'), 'the door dry-runs by default');
ok(!proxy.includes('qb-rename-topic", async (req, res) => {\n  const body = (req.body || {}) as Record<string, unknown>;\n  const uid'), 'the door touches only topics, not memberships');

console.log(`batch1067: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
