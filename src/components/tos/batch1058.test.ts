// Batch 1058: the TOS topic screen shows topics per programme, like the
// student's own list. The admin opened maths and saw 40+ topics while a
// student's WAEC/NECO list showed 20+: the drawer listed every programme's
// topics for the subject, the student's list only the programme's. The
// subject screen now carries the same programme chips the student sees,
// built from the exam tags the counter tree already holds for the subject,
// so switching chips costs no extra read. Under a chip a topic shows that
// programme's own count, the drawer header reads the filtered numbers, and
// an empty programme says so plainly. The counters learn which programme a
// topic's questions serve: the import bump writes byTopic.<t>.byExamType,
// the recount counts it, and the tree route hands it to the drawer.
import { strict as assert } from 'assert';
import * as fs from 'fs';

let checks = 0;
const ok = (c: boolean, msg?: string) => { checks += 1; assert.ok(c, msg); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

const qbl = src('src/server/questionBankLibrary.ts');
const lib = src('src/components/tos/TosQuestionLibrary.tsx');

// ---- 1. the counters know which programme a topic's questions serve ----
ok(qbl.includes('`byTopic.${raw.tKey}.byExamType.${raw.examType}.total`'), 'the import bump counts the topic per programme');
ok(qbl.includes('byExamType: {} as Record<string, { total: number }>'), 'the recount starts every topic with an exam map');
ok(qbl.includes('t.byExamType[examType] = { total: (Number(t.byExamType[examType]?.total) || 0) + 1 };'), 'the recount counts the topic per programme');
ok(qbl.includes('byExamType: t.byExamType'), 'the recount writes the per-programme topic counts');
ok(qbl.includes('byExamType: t.byExamType || {},'), 'the tree hands the drawer the per-programme topic counts');

// ---- 2. the drawer carries the student's chips ----
ok(lib.includes("const [topicExamPick, setTopicExamPick] = useState<string>('');"), 'the drawer holds a programme pick');
ok(lib.includes("if (k === 'waec_neco') return ['waec', 'neco', 'waec_neco'];"), 'the chips match with the legacy WAEC/NECO bridge');
ok(lib.includes('examCovers(topicExamPick, t.byExamType)'), 'the topic list filters by the picked programme');
ok(lib.includes('All programmes'), 'the all chip clears the filter');
ok(lib.includes('topicExamCountsReady'), 'the chips stay hidden until the recount fills the per-topic exam maps');
ok(lib.includes('topicExamMapsMissing'), 'the shelf says when a recount still has to fill the per-topic exam maps');
ok(lib.includes('One recount switches the topic screens programme chips on'), 'the shelf strip offers the recount with the plain wording');
ok(lib.includes("'WAEC / NECO' : (found ? String(found.name) : k.toUpperCase())"), 'unknown tags label in caps');
ok(lib.includes('drawerTopicCountOf(t)'), 'the row shows the programme own count');
ok(lib.includes('No ${drawerChipLabel} topics in this subject yet.'), 'an empty programme says so plainly');
ok(lib.includes('if (!topicExamPick) return all;'), 'the all chip keeps the full list');
ok(lib.includes('setOpenTopicsInScreen(new Set());\n    setTopicExamPick(\'\');'), 'a fresh screen opens unfiltered');
ok(lib.includes("setActiveSubject(null); setTopicExamPick('');"), 'a stream switch clears the pick too');
ok(lib.includes('${drawerQuestionTotal} question${drawerQuestionTotal === 1 ?'), 'the header reads the filtered question count');
ok(lib.includes('{topicExamPick ? `${drawerChipLabel} topics` : \'Topics\'}'), 'the list heading names the programme');

// ---- 3. the guard: nothing beyond this batch ----
let stale = 0;
for (let n = 1061; n <= 1078; n++) { if (fs.existsSync(join(n))) stale++; }
function join(n: number) { return `src/components/tos/batch${n}.test.ts`; }
ok(stale === 0, 'no batch beyond this one');

console.log(`batch1058: ${checks} passed, 0 failed`);
