// Batch 91: AI question generation gets its own credit pool, completely
// separate from the Tutor AI chat credits: one credit per generated question
// (theory or objective alike), spent by each tutor and admin from their own
// monthly allowance, refreshed on the 1st of every month. The balance and its
// reset date show on the generation screen's toggle bar, the cost of a
// generation shows before it runs, a failed generation never charges, and the
// TOS console sets each plan's monthly allowance (Free 0 / Standard 300 /
// Premium 1,000) and the cap on questions one generation may ask for.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const srv = readFileSync(`${root}/server.ts`, 'utf8');
check('the generate gate passes the centre and caller to the handler', srv.includes('(req as any).aiCentreId') && srv.includes('(req as any).aiCallerUid'));
check('question generation reads its own allowance, separate from chat credits', srv.includes('tutorAiQgAllowance') && srv.includes('QGEN_FALLBACK_ALLOWANCE'));
check('the Free plan is refused question generation', srv.includes('AI question generation is available on the Standard and Premium plans only'));
check('one generation cannot exceed the console cap', srv.includes('One generation can ask for at most'));
check('a short balance is refused with the reset date', srv.includes('Fresh credits arrive on the 1st of next month'));
check('the charge is the number of questions actually generated', srv.includes('const generatedCount = mcqQuestions.length + validEssayBlocks.length'));
check('question generation keeps its own usage collection', srv.includes('collection("aiQgenUsage")') && !srv.includes('collection("tutorAiUsage")'));
check('the charge is written in a transaction', srv.includes('adminDb.runTransaction'));
check('the generation response carries the new balance', srv.includes('credits: creditsState'));
check('the balance endpoint exists for the generation screen', srv.includes('app.get("/api/ai-question-credits"'));
check('the fallback allowances are Free 0, Standard 300, Premium 1,000', /centre_free: 0,/.test(srv) && /centre_standard: 300,/.test(srv) && /centre_plus: 1000,/.test(srv));

const ai = readFileSync(`${root}/src/server/tutorAiRoutes.ts`, 'utf8');
check('the chat allowance reads the real plan ids too', ai.includes('centre_standard: "standard"') && ai.includes('centre_plus: "premium"'));

const cbt = readFileSync(`${root}/src/components/academics/CBTManager.tsx`, 'utf8');
// Batch 1006: the credit check carries the facility on screen.
check('the admin CBT screen fetches the question credit balance', cbt.includes('/api/ai-question-credits') && cbt.includes('centreId: activeCentreId'));
check('the admin AI toggle bar shows the balance and reset date', cbt.includes('question credits left · resets'));
check('the admin cost preview shows before generating', cbt.includes('This generation will use'));
check('the admin balance updates after a generation', cbt.includes('if (data.credits) setQgenCredits'));
check('the admin toggle bar states the Free-plan lockout', cbt.includes('AI question generation is not available on the Free plan'));

const assess = readFileSync(`${root}/src/components/tutor-portal/tabs/AssessmentTab.tsx`, 'utf8');
// Batch 1006: the credit check carries the facility on screen.
check('the tutor assessment screen fetches the question credit balance', assess.includes('/api/ai-question-credits') && assess.includes('centreId: activeCentreId'));
check('the tutor toggle bar shows the balance and reset date', assess.includes('question credits left · resets'));
check('the tutor cost preview shows before generating', assess.includes('This generation will use'));
check('the tutor balance updates after a generation', assess.includes('if (data.credits) setQgenCredits'));

const tos = readFileSync(`${root}/src/components/tos/TosPortal.tsx`, 'utf8');
check('the console sets the per-plan generation allowances', tos.includes('tutorAiQgAllowance?.centre_standard ?? 300') && tos.includes('tutorAiQgAllowance?.centre_plus ?? 1000'));
check('the console caps the questions per generation', tos.includes('Max questions per single generation'));
check('the card states question generation is not on the Free plan', tos.includes('Question generation is not available on the Free plan'));
check('the chat allowance fields use the real plan ids', tos.includes('tutorAiAllowance?.centre_standard ?? 200') && tos.includes('tutorAiAllowance?.centre_plus ?? 500') && !tos.includes('tutorAiAllowance?.standard ??'));
check('the settings load folds older short plan names onto the real ids', tos.includes('const foldLegacy'));

const ext = readFileSync(`${root}/src/server/extendedRoutes.ts`, 'utf8');
check('the settings save accepts the generation cap', ext.includes('tutorAiQgMaxPerRun'));
check('the settings save validates the generation allowances', ext.includes('tutorAiQgAllowance'));
check('the dead single-pool setting is gone', !ext.includes('tutorAiQgPool'));
check('a Free-plan generation number above zero is refused', ext.includes('Question generation is not available on the Free plan'));
check('older short plan names are merged onto the real ids', ext.includes("standard: 'centre_standard'"));

const pkg = readFileSync(`${root}/package.json`, 'utf8');
if (failures) { console.log(`BATCH91 FAILED (${failures})`); process.exit(1); }
console.log('BATCH91 OK');
