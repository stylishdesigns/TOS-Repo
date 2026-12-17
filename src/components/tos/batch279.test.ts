// Batch 279: AI essay seeding. The AI writes the first essay questions,
// about 10 per existing WAEC/NECO topic (the same topics the MCQ bank
// already has), each tagged for practice AND assessments so the owner can
// test-run them. The library gets a bulk seed bar on the WAEC/NECO pool and
// a per-topic "Generate 10 with AI" button; the server route generates
// through the shared Vertex AI path, validates every block with the shared
// validator and saves the survivors as drafts. Nothing publishes here: the
// drafts wait for review and the next library publish. The shared AI
// machinery moved to src/server/aiClient.ts so route modules can reach it
// without importing the server entry.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const routes = readFileSync('src/server/questionBankRoutes.ts', 'utf8');
const aiClient = readFileSync('src/server/aiClient.ts', 'utf8');
const server = readFileSync('server.ts', 'utf8');
const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');

// 1. The shared AI machinery lives in its own module now.
ok(aiClient.includes('export const AI_MODEL = "gemini-3.8-flash";'), 'aiClient exports the model name');
ok(aiClient.includes('export async function getAiClient'), 'aiClient exports the client getter');
ok(aiClient.includes('export function splitEssayBlocks'), 'aiClient exports the block splitter');
ok(aiClient.includes('export function validateEssayBlock'), 'aiClient exports the block validator');
ok(aiClient.includes("from '../utils/essay'"), 'aiClient reuses the shared essay parser');
ok(!server.includes('const AI_MODEL = "gemini-3.8-flash";'), 'server.ts no longer holds the model name locally');
ok(server.includes('from "./src/server/aiClient"'), 'server.ts imports the shared AI machinery');
ok(server.includes('validateEssayBlock(block)'), 'the generator still validates essay blocks');

// 2. The seed route: one topic per call, WAEC/NECO only, drafts, both uses.
ok(routes.includes("app.post('/api/tos/questionbank/essay-seed'"), 'the essay-seed route exists');
ok(routes.includes("if (examType !== 'waec_neco')"), 'the route runs on the shared WAEC/NECO pool only');
ok(routes.includes("throw httpError(400, 'Subject is required.')"), 'the route requires a subject');
ok(routes.includes("throw httpError(400, 'Topic is required.')"), 'the route requires a topic');
ok(routes.includes('const askCount = Math.min(10,'), 'one call asks for at most 10 essays');
ok(routes.includes('const genCount = skipExisting ? askCount - existingEssays : askCount;'), 'skipExisting tops a topic up to the ask count');
ok(routes.includes(".where('kind', '==', 'practice')"), 'the scan reads the practice bank');
ok(routes.includes(".where('subjectKey', '==', mapKey(subject))"), 'the scan keys on the topic composite, so no new index');
ok(routes.includes('String(v.type || \'mcq\') === \'essay\''), 'existing essays are counted and their texts kept for dedup');
ok(routes.includes('scopeStems.length < 6'), 'up to six existing stems ground the generator in the topic scope');
ok(routes.includes('config: { maxOutputTokens: 16000 }'), 'the generation mirrors the question generator settings');
ok(routes.includes('const shortfall = genCount - kept.length;'), 'a short first pass triggers one retry');
ok(routes.includes('kind: \'practice\''), 'seeded essays save in the practice bank');
ok(routes.includes("examType: 'waec_neco'"), 'seeded essays carry the shared WAEC/NECO pool key');
ok(routes.includes("type: 'essay'"), 'seeded essays are essays');
ok(routes.includes("use: 'both'"), 'seeded essays serve practice AND assessments');
ok(routes.includes('difficulty: i % 2 === 0 ? \'easy\' : \'hard\''), 'difficulty alternates easy and hard');
ok(routes.includes('marks: 20'), 'each seeded essay carries 20 marks');
ok(routes.includes('status: \'draft\''), 'seeded essays land as drafts');
ok(routes.includes('publishedVersion: null'), 'drafts carry the null published version');
ok(routes.includes("action: 'QB_AI_ESSAY_SEED'"), 'the run is audited');
ok(routes.includes('validateQuestion(payload)'), 'every seeded essay passes the shared question validation');

// 3. The library UI: bulk bar, confirm modal, per-topic button.
ok(lib.includes('Seed essay questions with AI'), 'the bulk seed button is on the pool');
ok(lib.includes('Start seeding'), 'the confirm modal starts the run');
ok(lib.includes("seedState === 'running' ? ("), 'the bar switches to progress while running');
ok(lib.includes('seedCancelRef.current = true;'), 'the run is stoppable between topics');
ok(lib.includes("{examPick === 'waec_neco' && kind === 'practice' && ("), 'the bar only shows on the WAEC/NECO practice pool');
ok(lib.includes("skipExisting: true } })"), 'the bulk loop asks for top-ups');
ok(lib.includes('Generate 10 with AI'), 'the topic view carries its own one-topic seed button');
ok(lib.includes("subject: String(topicModal.sLabel || '')"), 'the per-topic call names the open topic');
ok(lib.includes('topicQState === \'ready\' && !(topicQuestions || []).some'), 'the per-topic button shows only while the topic has no essays');
ok(lib.includes('await fetchTopicQuestions(); loadTree();'), 'a seeded topic refreshes its list and the tree counts');

// 4. House rules.
ok(!/₦\d|\$\d/.test(routes), 'no prices hard-coded in the route');
ok(!lib.includes('window.confirm'), 'the confirm step is an app-branded modal, not a browser dialog');

// ---- guard: no newer batch in the guarded files
let newer = 0;
for (const d of [routes, server, aiClient, lib]) {
  if (/Batch\s*340|Batch\s*34[1-9]|Batch\s*3[5-9][0-9]|Batch\s*409|Batch\s*4[1-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 340+ refs');

if (fails.length) { console.error(fails.map((f) => `FAIL ${f}`).join('\n')); process.exit(1); }
console.log(`batch279: ${pass} passed, 0 failed`);
