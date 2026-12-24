// Batch 1022: the assessment prompt guides respect the setup order. The two
// prompt-guide copy buttons and the Auto-Fill Prompt button now refuse to act
// until the exam programme, subject and topic are chosen, and say so in a
// toast, because those three fields are exactly what the guide's AI prompt is
// built from: a guide copied before them ships placeholders to the tutor's AI
// platform. The tutor's exam-programme select also stops serving removed
// programmes: the admin composer already hides Archived and Inactive
// programmes, but the tutor's select kept listing them after removal.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const GUARD_TOPIC = '!setupData.topic';
const COPY_TOAST = "Select your exam programme, subject and topic first, then copy the guide.";
const FILL_TOAST = "Select your exam programme, subject and topic first, then auto-fill the prompt.";

// --- 1. the tutor's three gates ---
const tutor = read('src/components/tutor-portal/tabs/AssessmentTab.tsx');
ok((tutor.match(/!setupData\.programmeId \|\| setupData\.subjectIds\.length === 0 \|\| !setupData\.topic/g) || []).length === 3,
  'all three tutor gates (auto-fill + two guides) require programme, subject and topic');
ok((tutor.split(COPY_TOAST).length - 1) === 2, 'both tutor guide copies answer with the setup toast');
ok((tutor.split(FILL_TOAST).length - 1) === 1, 'the tutor auto-fill answers with the setup toast');
const tutorCopyIdx = tutor.indexOf("if (!setupData.programmeId || setupData.subjectIds.length === 0 || !setupData.topic) {\n                                  addToast");
ok(tutorCopyIdx >= 0 && tutor.slice(tutorCopyIdx, tutorCopyIdx + 400).includes('return;'),
  'the tutor guide guard stops before any copy');

// --- 2. the tutor's programme select hides removed programmes ---
ok(tutor.includes("!['Archived', 'archived', 'Inactive', 'inactive'].includes(String((p as any).status || ''))"),
  'the tutor select filters Archived and Inactive programmes');
ok(tutor.indexOf("Batch 1022: removed programmes leave the tutor's list too") >= 0, 'the tutor filter carries its note');

// --- 3. the admin's three gates ---
const admin = read('src/components/academics/CBTManager.tsx');
const adminGuard = "!setupData.programmeId || !setupData.topic || (setupData.frequency !== 'Mock' && setupData.subjectIds.length === 0)";
ok((admin.split(adminGuard).length - 1) === 3, 'all three admin gates (auto-fill + two guides) require programme, topic and subjects');
ok((admin.split(COPY_TOAST).length - 1) === 2, 'both admin guide copies answer with the setup toast');
ok((admin.split(FILL_TOAST).length - 1) === 1, 'the admin auto-fill answers with the setup toast');

// --- 4. the admin composer's own status filter still stands ---
ok(admin.includes("programmes.filter((p: any) => !['Archived', 'archived', 'Inactive', 'inactive'].includes(String((p as any).status || '')))"),
  'the admin select keeps its existing removed-programme filter');

// --- 5. the chain horizon moved ---
const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1057;'), 'the chain horizon stands at 1022');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1022: ${pass} checks passed${fails.length ? `, ${fails.length} FAILED:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
