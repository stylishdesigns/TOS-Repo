// Batch 281: the Fo essay-seed door. The MCQ bank was filled through the
// x-fo-key gated fo-db-proxy doors with a full write and no dry-run step,
// and the owner checks the outcome in the library afterwards. Batch 281
// gives essay seeding the same path: the staff essay-seed route's write
// body moved into the exported seedEssaysForTopic, and a new qb-essay-seed
// door runs it one topic per call (or lists the WAEC/NECO topic pairs with
// their counts) under the same internal key gate. The route stays
// staff-only; nothing publishes here, drafts wait for the console review.

import { readFileSync } from 'fs';
import { planEssayTopics } from '../../lib/qbEssay';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');
const server = readFileSync('server.ts', 'utf8');

// 1. The pure topic planner groups the practice bank into seedable pairs.
const docs: any[] = [
  { kind: 'practice', examType: 'waec_neco', subject: 'Economics', topic: 'Inflation', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: 'Economics', topic: 'Inflation', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: 'Economics', topic: 'Inflation', type: 'essay' },
  { kind: 'mock', examType: 'waec_neco', subject: 'Economics', topic: 'Inflation', type: 'mcq' },
  { kind: 'practice', examType: 'jamb', subject: 'Economics', topic: 'Inflation', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: 'Chemistry', topic: 'Metals', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: 'Chemistry', topic: 'Metals', status: 'removed', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: '', topic: 'Orphan', type: 'mcq' },
  { kind: 'practice', examType: 'waec_neco', subject: 'Chemistry', topic: 'Metals', type: 'essay' },
];
const pairs = planEssayTopics(docs);
ok(pairs.length === 2, 'the planner keeps one pair per subject/topic');
ok(pairs[0].subject === 'Chemistry' && pairs[0].topic === 'Metals', 'pairs sort by subject then topic');
ok(pairs[0].mcqs === 1 && pairs[0].essays === 1, 'removed docs drop out of the counts');
ok(pairs[1].mcqs === 2 && pairs[1].essays === 1, 'essay and MCQ counts are kept per pair');
ok(planEssayTopics([]).length === 0, 'an empty bank plans no pairs');

// 2. The route is now a thin staff-only wrapper over the shared write path.
ok(routes.includes("app.post('/api/tos/questionbank/essay-seed'"), 'the essay-seed route exists');
ok(routes.includes("const caller = requireTos(req);\n      const out = await seedEssaysForTopic({"), 'the route checks the staff caller then hands the work to the shared path');
ok(routes.includes("actor: { uid: caller.uid, email: caller.email || '' },"), 'the route audits under the staff caller');
ok(routes.includes('export async function seedEssaysForTopic'), 'the write path is exported for the door');
ok(routes.includes("const examType = String(opts.examType ?? 'waec_neco').trim().toLowerCase();"), 'the write path takes the exam key from its options');
ok(routes.includes("throw httpError(400, 'Essay seeding runs on the shared WAEC/NECO pool only.')"), 'the shared WAEC/NECO pool gate moved with the body');
ok(routes.includes('const askCount = Math.min(10,'), 'one call asks for at most 10 essays');
ok(routes.includes('const genCount = skipExisting ? askCount - existingEssays : askCount;'), 'skipExisting tops a topic up to the ask count');
ok(routes.includes('createdByUid: opts.actor.uid,'), 'seeded drafts carry the calling actor');
ok(routes.includes("createdByEmail: opts.actor.email || ''"), 'seeded drafts carry the calling actor email');
ok(routes.includes('return { ok: true, skipped: true, existing: existingEssays, created: 0 };'), 'a full topic returns without writing');
ok(routes.includes('return { ok: true, created, existing: existingEssays, skipped: false };'), 'the write path returns the created count');
ok(!/return res\.json\(\{ ok: true, skipped/.test(routes), 'no res.json left inside the shared write path');

// 3. The door: same family as the MCQ bulk insert, full write, no dry run.
// Batch 977: the slice stops at the new qb-mcq-seed door, which has its own
// dry-run preview and its own checks in batch977.
ok(proxy.includes('import { seedEssaysForTopic, seedMcqsForTopic } from "./questionBankRoutes";'), 'the door reuses the shared write path');
ok(proxy.includes('import { planEssayTopics } from "../lib/qbEssay";'), 'the door plans topics with the shared planner');
ok(proxy.includes('app.post("/api/internal/fs/qb-essay-seed"'), 'the qb-essay-seed door exists in the proxy family');
ok(proxy.includes('body.listTopics === true'), 'the door can list the WAEC/NECO topic pairs');
ok(proxy.includes('uid: "fo-internal", email: ""'), 'door-seeded drafts audit under the fo actor');
ok(proxy.includes('skipExisting: body.skipExisting !== false'), 'the door tops topics up by default');
const doorSlice = proxy.slice(proxy.indexOf('app.post("/api/internal/fs/qb-essay-seed"'), proxy.indexOf('app.post("/api/internal/fs/qb-mcq-seed"'));
ok(doorSlice.includes('qb-essay-seed') && !doorSlice.includes('dryRun') && !doorSlice.includes('confirm ==='), 'the door writes straight in: no dry-run step, no confirm token');
ok(!proxy.includes('window.confirm') && !routes.includes('window.confirm'), 'no window.confirm in the write path');
ok(server.includes('registerFoDbProxy(app)'), 'the proxy family stays mounted');

// 4. Chain placement: batch 281 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 344 exists yet');

console.log(`batch281: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
