// Batch 1026: the AI question-generation cap goes to 50 per run and the
// question-count field on the assessment forms stops trapping a zero. The
// server default, the TOS settings seed and the composers' client fallback
// all read 50 now, and the count field keeps its text as typed: deleting
// the digits leaves the field empty so a fresh number can go in, instead
// of a stuck zero the delete key cannot remove (tutor AssessmentTab and
// admin CBTManager).
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

// --- 1. the server default and the route's cap check ---
const server = read('server.ts');
ok(server.includes('const DEFAULT_QGEN_MAX_PER_RUN = 50;'), 'server default is 50 per run');
ok(server.includes('askCount > qg.maxPerRun'), 'route still refuses runs above the cap');
ok(server.includes('tutorAiQgMaxPerRun'), 'route still reads the platform setting first');

// --- 2. the TOS settings screen ---
const tosPortal = read('src/components/tos/TosPortal.tsx');
ok(tosPortal.includes('tutorAiQgMaxPerRun: 50,'), 'TOS settings seed is 50');
ok(tosPortal.includes('value={config.tutorAiQgMaxPerRun ?? 50}'), 'TOS settings input falls back to 50');

// --- 3. the composers: the field keeps its text as typed ---
for (const [name, path] of [['tutor', 'src/components/tutor-portal/tabs/AssessmentTab.tsx'], ['admin', 'src/components/academics/CBTManager.tsx']] as const) {
  const s = read(path);
  ok(s.includes("const [questionCountText, setQuestionCountText] = useState<string>('10');"), `${name} composer holds the count text as typed`);
  ok(s.includes('setQuestionCountText(String(setupData.questionCount ?? 10))'), `${name} composer syncs the text when the count is set programmatically`);
  ok(s.includes('value={questionCountText}'), `${name} composer count input reads the text state`);
  ok(s.includes('if (Number.isFinite(n) && n > 0) setSetupData({...setupData, questionCount: n});'), `${name} composer only commits a positive parsed count`);
  ok(!s.includes('questionCount: parseInt(e.target.value) || 0'), `${name} composer no longer writes a stuck zero`);
  ok(s.includes('qgenCredits?.maxPerRun || 50'), `${name} composer credit-chip fallback is 50`);
}

if (fails.length) { console.error(`batch1026: ${pass} checks passed, ${fails.length} FAILED:\n` + fails.map(f => `  - ${f}`).join('\n')); process.exit(1); }
console.log(`batch1026: ${pass} checks passed`);
