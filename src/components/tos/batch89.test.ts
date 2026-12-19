// Batch 89: AI credits set in the TOS console, the subscription gate is gone
// from Tutor AI, and dark AI text is white and bold.
import * as fs from 'fs';

let failed = false;
function check(name: string, cond: boolean) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name);
  if (!cond) failed = true;
}

const ai = fs.readFileSync('src/server/tutorAiRoutes.ts', 'utf8');
check('the Tutor AI subscription gate is gone', !ai.includes("subscription is not active"));
check('no subscription status check remains in the AI routes', !ai.includes('getCentreSubscriptionStatus'));
check('the plan allowance reads the console override first',
  ai.indexOf('const table = (config as any)?.tutorAiAllowance') < ai.indexOf('getPlatformPlan(planId)'));

const chat = fs.readFileSync('src/components/tutor-ai/TutorAiChat.tsx', 'utf8');
check('dark AI response text is white and bold', /aiText: 'text-white font-bold'/.test(chat));

const tos = fs.readFileSync('src/components/tos/TosPortal.tsx', 'utf8');
check('the sidebar has its Settings group', tos.includes("['Business', 'Subjects', 'Content', 'Settings', 'System']"));
check('the sidebar has a Subjects group', tos.includes("['Business', 'Subjects', 'Content', 'Settings', 'System']"));
check('the Settings tab sits in the Settings group', /id: 'settings'.*group: 'Settings'/.test(tos));
check('Facility types sits in the Settings group', /id: 'ftypes'.*group: 'Settings'/.test(tos));
check('the AI credits card has the per-message cost field', tos.includes('config.tutorAiCostMessage ?? 1'));
check('the AI credits card has the per-photo cost field', tos.includes('config.tutorAiCostImage ?? 5'));
check('the AI credits card sets the Standard question generation allowance', tos.includes('tutorAiQgAllowance?.centre_standard ?? 300'));
check('the AI credits card sets the Premium question generation allowance', tos.includes('tutorAiQgAllowance?.centre_plus ?? 1000'));
check('the AI credits card caps the questions per generation', tos.includes('config.tutorAiQgMaxPerRun ?? 30'));
check('the AI credits card has the Free plan allowance field', tos.includes('config.tutorAiAllowance?.centre_free ?? 50'));
check('the AI credits card has the Standard plan allowance field', tos.includes('config.tutorAiAllowance?.centre_standard ?? 200'));
check('the AI credits card has the Premium plan allowance field', tos.includes('config.tutorAiAllowance?.centre_plus ?? 500'));
check('loading the settings hydrates the AI credit defaults', tos.includes('tutorAiCostMessage: 1,'));

const srv = fs.readFileSync('src/server/extendedRoutes.ts', 'utf8');
check('the settings save accepts the per-message cost', srv.includes("'tutorAiCostMessage', 'tutorAiCostImage', 'tutorAiQgMaxPerRun'"));
check('the settings save accepts the plan allowances', srv.includes('tutorAiAllowance'));

const pkg = fs.readFileSync('package.json', 'utf8');
if (failed) { console.log('BATCH89 FAILED'); process.exit(1); }
console.log('BATCH89 OK');
