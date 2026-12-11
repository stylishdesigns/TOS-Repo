// Batch 289: the student portal class-card trio from the owner's Friday ask.
// (1) A finished class the student already rated no longer squeezes the
//     subject name behind a right-side Done pill: the pill drops to the
//     card's bottom row carrying the stars the student gave, so the name
//     shows in full.
// (2) The Next Class card's slot (today's live or next class) no longer
//     repeats in the day list below it; the classes that come after it are
//     what the list shows, and a day whose only slot moved up shows an
//     "All set" note instead of "No Lectures Scheduled".
// (3) Learning Resources' subject filter is now two independent picks:
//     Study materials and Video classes each remember their own last
//     subject under their own device key (the pre-split shared key still
//     seeds both once), so Commerce in materials no longer moves videos.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const src = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');

// 1. Rated class cards: the stars ride the bottom-row pill.
ok(src.includes("const ratedDone = finished && typeof rating === 'number'"), 'the rated-finished case is its own branch');
ok(src.includes('flex flex-col justify-center gap-2.5'), 'the card stacks into a column so the pill gets a bottom row');
ok(src.includes("<div className=\"flex items-center justify-between gap-4\">"), 'time, subject and tutor share one top row');
ok(src.includes('{!ratedDone && ('), 'the right-side tag only renders when the class is not rated-done');
ok(src.includes("Done · {rating} {rating === 1 ? 'star' : 'stars'}"), 'the bottom pill carries the stars the student gave');
ok(src.includes('<Star className="w-3.5 h-3.5 fill-emerald-600 text-emerald-600" />\n                          <span>Done ·'), 'the pill keeps the emerald Done look');
ok(!src.includes('<span>Done</span>'), 'the old right-side Done pill is gone');
ok(src.includes('{ratedDone && (\n                      <div className="flex justify-end">'), 'the rated pill is bottom-aligned on the card');

// 2. The Next Class card's slot leaves the list below.
ok(src.includes('const listSlots'), 'the list renders from its own slot set');
ok(src.includes('filteredSlots.filter((s) => s.id !== nextClassToday.slot.id)'), "today's live or next class is filtered out of the list");
ok(src.includes("{listSlots.length} {listSlots.length === 1 ? 'Period' : 'Periods'}"), 'the Periods count matches the deduped list');
ok(src.includes('listSlots.map((slot)'), 'the list maps the deduped slots');
ok(src.includes('Your next class is the card above'), "a day whose only slot moved up shows the All set note");
ok(!src.includes('{filteredSlots.length === 0 ?'), 'the old list condition is gone');

// 3. Study materials and Video classes pick subjects independently.
ok(src.includes('const [materialsSubject, setMaterialsSubjectState]'), 'materials has its own pick state');
ok(src.includes('const [videosSubject, setVideosSubjectState]'), 'videos has its own pick state');
ok(src.includes("useState<string>(() => readLearningSubject('materials'))"), 'materials restores its own saved pick');
ok(src.includes("useState<string>(() => readLearningSubject('videos'))"), 'videos restores its own saved pick');
ok(src.includes('tos:${area}-subject:'), 'each pick saves under its own device key');
ok(src.includes('legacyLearningSubjectKey'), 'the pre-split shared key still seeds both picks once');
ok(src.includes('subject={materialsSubject}') && src.includes('onSubjectChange={setMaterialsSubject}'), 'the materials section reads and sets its own pick');
ok(src.includes('subject={videosSubject}') && src.includes('onSubjectChange={setVideosSubject}'), 'the video classes section reads and sets its own pick');
ok(!src.includes('const [learningSubject, setLearningSubjectState]'), 'the old shared pick state is gone');
ok(src.includes("setMaterialsSubject('All')") && src.includes("setVideosSubject('All')") && !src.includes("setLearningSubject('All')"), 'both picks fall back to All when the registered subjects change');

// 4. Chain placement: batch 289 is the newest test in the chain.
for (const gn of ['276', '277', '281', '282', '283', '284', '285', '288']) {
  const g = readFileSync(`src/components/tos/batch${gn}.test.ts`, 'utf8');
  ok(g.includes('beyond 297 exists yet') && g.includes('298 + i'), `batch${gn} guard moved to 297`);
}
ok(!Array.from({ length: 24 }, (_, i) => 298 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 297 exists yet');

console.log(`batch289: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }
