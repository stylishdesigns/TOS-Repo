// Batch 1068: the "One recount switches the topic screens programme chips
// on" amber card is gone. The user removed it by name on Dec 24: the chips
// still turn on through the recount itself (and the recount keeps the
// per-topic maps), but the shelf no longer nag with the nudge card. The
// setup-needed card and its own Preview recount button stay.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');

ok(!lib.includes('One recount switches the topic screens programme chips on'), 'the nudge card is gone');
ok(!lib.includes('topicExamMapsMissing'), 'its leftover check is gone too, nothing dangles');
ok(lib.includes("openSetupPreview('recount')"), 'the setup card keeps its own Preview recount button');
ok(lib.includes('examCovers(topicExamPick, t.byExamType)'), 'the topic list still filters by the picked programme');
ok(lib.includes('topicExamCountsReady'), 'the chips still wait for the recount before they show');
ok(lib.includes('Setup needed before the library can count your questions'), 'the setup-needed card survives untouched');

console.log(`batch1068: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
