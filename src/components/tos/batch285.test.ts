// Batch 285: the Fo-authored essay path. The owner ruled (10 Dec 2026) that
// the in-app AI must not write the essay bank at all: Fo authors the essay
// blocks itself and ships them through the qb-essay-seed door, exactly the
// method the MCQ bank was filled with. seedEssaysForTopic gains a
// suppliedBlocks mode that rides the same validation, dedupe and insert flow
// without ever touching the AI client; the library's staff "Seed with AI"
// route keeps its own AI path untouched.

import { readFileSync } from 'fs';
import { validateEssayBlock } from '../../server/aiClient';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

// 1. The shared write path accepts caller-supplied blocks and skips the AI.
ok(routes.includes('suppliedBlocks?: string[];'), 'seedEssaysForTopic takes a suppliedBlocks option');
ok(routes.includes('const supplied = Array.isArray(opts.suppliedBlocks) ? opts.suppliedBlocks : null;'), 'the supplied mode is read once from the options');
ok(routes.includes('if (supplied) return supplied;'), 'supplied blocks return before any AI call');
ok(routes.includes('if (shortfall >= 2 && !supplied)'), 'the AI top-up loop is off in supplied mode');
ok(routes.includes('const ai = supplied ? null : await getAiClient();'), 'the AI client is not built when blocks are supplied');
ok(routes.includes('await getAiClient()'), 'the staff library route keeps its own AI path');

// 2. The door hands the caller's blocks to the same write path.
ok(proxy.includes('const suppliedBlocks = Array.isArray(body.blocks)'), 'the door reads a blocks array');
ok(proxy.includes('typeof b === "string" && b.trim().length > 0'), 'blank blocks are dropped at the door');
ok(proxy.includes('.slice(0, 40)'), 'the door caps the blocks per call');
ok(proxy.includes('suppliedBlocks.length ? { suppliedBlocks } : {}'), 'the blocks ride the same seed call');
ok(proxy.includes('actor: { uid: "fo-internal", email: "" }'), 'door-seeded drafts still audit under the fo actor');

// 3. The same block validator gates Fo-authored essays and AI output alike.
const good = [
  'Describe the maturity indices and post-harvest handling of cereal crops.',
  'a. State two observable signs indicating that a field of upland rice is mature for harvesting.',
  'Answer: The grains turn from green to straw-coloured and the panicle droops as the crop dries out.',
  'b. Mention two mechanical tools or machines used for harvesting cereal crops.',
  'Answer: The sickle and the combined harvester.',
  'c. Outline:',
  'i. The primary objective of winnowing cereal grains.',
  'Answer: To separate the lighter chaff and debris from the clean threshed grains.',
  'ii. One storage insect pest that infests rice grains in storage.',
  'Answer: The rice weevil.',
].join('\n');
ok(validateEssayBlock(good).valid, 'a hand-authored block in the WAEC/NECO shape validates');
ok(!validateEssayBlock('State one use of water.\na. Name one use of water.\nAnswer: Drinking and cooking.').valid, 'a block with fewer than two parts is rejected');
ok(!validateEssayBlock('Explain photosynthesis.\na. Define photosynthesis.\nb. State where photosynthesis happens.').valid, 'a block whose parts carry no answers is rejected');

// 4. Chain placement: batch 288 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 303 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 302 exists yet');

console.log(`batch285: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
