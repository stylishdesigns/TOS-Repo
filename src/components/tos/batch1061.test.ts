// Batch 1061: the student CBT practice session showed the easy/hard tag only
// above the Use of English panels (comprehension, cloze, reading text); every
// regular-topic question card carried no tag at all. Now each question card
// carries its own easy/hard chip beside the year, gated off when a passage or
// reading panel already shows the tag, so the level reads exactly once.
// The bank's own data carries difficulty on every row, so the chip fills
// straight from the served questions.
import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fails.push(m); } };
const read = (p: string) => readFileSync(p, 'utf8');

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');

// 1. the regular question card header carries the easy/hard chip beside the year
ok(sp.includes('!passageInfo && !readingInfo && q.difficulty'), 'the card chip renders only when no passage or reading panel is above');
ok(sp.includes('rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold capitalize">{String(q.difficulty)}</span>'), 'the card chip reads easy or hard in the passage-chip style');

// 2. the chip sits inside the Q-badge flex row, after the year chip
const row = sp.slice(sp.indexOf('Q {qIndex + 1}</span>'), sp.indexOf('Q {qIndex + 1}</span>') + 700);
ok(row.includes('Year {String(q.year)}') && row.includes('!passageInfo && !readingInfo && q.difficulty'), 'the year and difficulty chips ride beside the question number');

// 3. the earlier tag placements stay intact
ok(sp.includes('capitalize">{passageInfo.difficulty}</span>'), 'the passage panel keeps its easy/hard chip');
ok(sp.includes('capitalize">{String(q.difficulty)}</span> : null}'), 'the reading-text panel keeps its easy/hard chip');
ok(sp.includes('capitalize">{passage.difficulty}</span>'), 'the review rows keep their passage easy/hard chip');
ok(sp.includes("difficulty: String(head.difficulty || '').trim()"), 'the passage build still reads the bank difficulty');

// 4. the chain horizon
const cs = read('src/components/tos/chainState.test.ts');
ok(cs.includes('const NEWEST = 1061;'), 'chainState pins batch 1061 as the horizon');
ok(!/for \(let n = 106[01]; n <= 1078/.test(read('src/components/tos/batch1058.test.ts')), 'the stale guard starts past 1061');

console.log(`batch1061: ${pass} checks passed${fails.length ? `, ${fails.length} failed:\n - ` + fails.join('\n - ') : ''}`);
if (fails.length) process.exit(1);
