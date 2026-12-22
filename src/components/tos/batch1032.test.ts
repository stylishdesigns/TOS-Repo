// Batch 1032: the practice bank carried the same subject under two spellings
// (an old generated run wrote its subjects in block capitals beside the real
// Title Case banks), so the picker listed both and the stale single-topic run
// served beside the real bank; and the MCQ/Essay pick the agreed design calls
// for was never built, so essays just mixed into sessions. Every subject now
// folds onto the variant carrying the most questions, the all-capitals twin
// stops serving student practice without touching any stored data, and the
// MCQ/Essay chips appear above the topic search once a subject is picked,
// only for the WAEC/NECO family, only when the subject's pool carries both.
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1032;'), 'the horizon stands at 1032');
ok(!Array.from({ length: 20 }, (_, i) => 1033 + i).some((n) => {
  try { readFileSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`)); return true; } catch { return false; }
}), 'no batch number beyond 1032 exists yet');

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');

// The subject fold: spelled-out helper, all-caps twin dropped, real bank wins.
ok(sp.includes('function foldSubjectVariants(rows: BankQuestion[]): BankQuestion[]'), 'the subject-fold helper exists');
ok(sp.includes('const isAllCapsSubject'), 'the all-caps detector exists');
ok(sp.includes('else if (isAllCapsSubject(s)) return;'), 'an all-caps twin stops serving');
ok(sp.includes('else { row.subject = canonical; out.push(row); }'), 'other spellings fold onto the canonical name');
ok(sp.includes('clean.questions = foldSubjectVariants(clean.questions);'), 'the fold runs on every bank load, quiet refresh included');
ok(sp.includes("'TOS_practice_bank_cache_b1032'"), 'the cache key carries the b1032 salt so no device serves a pre-fold copy');

// The MCQ/Essay pick: above the topic search, WAEC/NECO family only.
ok(sp.includes("const [qKind, setQKind] = useState<'mcq' | 'essay'>('mcq');"), 'the kind pick exists and opens on MCQ');
ok(sp.includes("pipeline !== 'all' && ['waec', 'neco', 'waec_neco'].includes(pipeline)"), 'the chips only offer both for the WAEC/NECO family');
ok(sp.includes('offersBothKinds && subjectPoolKinds.essays > 0 && subjectPoolKinds.mcqs > 0'), 'the chips wait for a subject whose pool carries both kinds');
ok(sp.indexOf("stepHeader('Choose a topic'") < sp.indexOf("offersBothKinds && subjectPoolKinds.essays"), 'the chips sit above the topic search');
ok(sp.includes("[['mcq', 'MCQ'], ['essay', 'Essay']]"), 'the chips read MCQ and Essay');
ok(sp.includes('if (qKind !== kindKey) { setQKind(kindKey); setTopic(\'all\'); }'), 'switching the pick clears the topic');
ok(sp.includes("if (qKind === 'essay' && !isEssayRow(q)) return false;"), 'an essay pick draws essays only');
ok(sp.includes("if (qKind === 'mcq' && isEssayRow(q)) return false;"), 'an MCQ pick draws objective questions only');
ok(sp.includes("if (qKind === 'essay' ? !isEssayRow(q) : isEssayRow(q)) return;"), 'the topic list follows the pick');
ok(sp.includes("setSubject(sub); setTopic('all'); setQKind('mcq'); setStep(3);"), 'a fresh subject opens on MCQ');

console.log(`batch1032: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) process.exit(1);
