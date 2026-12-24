// Batch 1062: the passage shows once on the topic screen. Cloze and
// comprehension questions each carry the passage on their own text, so the
// admin topic preview repeated the passage on every card. Questions now
// group into passage families: the passage renders once and the family's
// questions follow underneath (show/hide toggle). Grouping is display-only:
// stemGroup is the exact key when an import carries one, otherwise a family
// forms when every member shares a long verbatim leading block. The
// topic-questions payload now carries stemGroup so exact families group
// without guessing.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const lib = readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');
const srv = readFileSync('src/server/questionBankLibrary.ts', 'utf8');

ok(lib.includes('topicPassageGroups'), 'the topic screen builds passage families');
ok(lib.includes('longestCommonPrefix'), 'the family fallback reads the shared passage prefix');
ok(lib.includes('PASSAGE_MIN_CHARS = 80'), 'the prefix fallback needs a long shared block before it groups');
ok(lib.includes('Passage · {g.members.length} question'), 'the family card names the passage and its question count');
ok(lib.includes("passageHidden.includes(g.id) ? 'Show questions' : 'Hide questions'"), 'the family card can hide and show its questions');
ok(lib.includes('renderTopicQuestionCard(m.q, m.idx, m.stem, true'), 'family questions render under the passage with the passage stripped');
ok(srv.indexOf("stemGroup: String(d.stemGroup || '')", srv.indexOf('topic-questions')) !== -1, 'the topic-questions payload carries stemGroup');

console.log(`batch1062: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
