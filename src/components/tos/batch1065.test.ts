// Batch 1065: the four Fo door recount writers (qb-restore-removed,
// qb-bulk-insert, qb-publish-practice/mock, qb-stamp-repair) rebuild the
// topic counters without the per-topic programme maps, so every door-based
// insert or publish wiped what the console recount had filled and the
// topic screens' programme chips dropped off until an admin ran a manual
// recount. The door writers now carry t.byExamType, the same field the
// console recount route writes, so the chips stay on no matter which
// route last rebuilt the counters.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const proxy = readFileSync('src/server/foDbProxy.ts', 'utf8');

const OLD_SHAPE = /byTopic\[t\.key\] = \{ label: t\.label, total: t\.total, byYear: t\.byYear \}/;
const NEW_SHAPE = /byTopic\[t\.key\] = \{ label: t\.label, total: t\.total, byYear: t\.byYear, byExamType: t\.byExamType \}/;

ok((proxy.match(new RegExp(NEW_SHAPE.source, 'g')) || []).length === 4, 'all four door recount writers carry the per-topic programme maps');
ok(!OLD_SHAPE.test(proxy), 'no door recount writer still writes the map-less counter shape');
ok(proxy.includes('byExamType: computed.byExamType'), 'the door summary row keeps its programme total');

const build = readFileSync('src/server/questionBankLibrary.ts', 'utf8');
ok(build.includes('byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType }'), 'the console recount route keeps writing the same shape');
ok(build.includes('t.byExamType[examType] = { total:'), 'buildCounters still computes the per-topic programme maps');

const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');
ok(lib.includes('topicExamMapsMissing'), 'the library still reports the gap while any counter lacks its map');
ok(lib.includes('every((t: any) => Object.keys(t.byExamType || {}).length > 0)'), 'the chips still wait for every topic map before showing');

console.log(`batch1065: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
