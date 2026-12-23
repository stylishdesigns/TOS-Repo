// Batch 1051: every exam programme carries its own dot colour on the mock
// calendar. The dots used to colour by the programme's position in the
// registered list (batch 928's palette formula), and a day row whose label
// spelled the programme differently from the legend fell back to one shared
// grey, so on Dem Gang's account JAMB and NECO read as the same dot. Colours
// are now keyed on the programme name itself: registry exams pin fixed
// colours with the same prefix tolerance the programme matching uses ('JAMB
// 5 Months' reads as JAMB), any other name takes a stable picked colour, and
// a collision guard keeps two programmes on the same calendar from ever
// sharing a dot colour. The map is built over the legend programmes and
// every day's row labels together.
import { programmeDotColourMap } from '../../lib/programmeDotColours';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
let passed = 0;
let failed = 0;
const ok = (cond: unknown, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${msg}`); }
};

// 1. Registry exams pin fixed colours.
const three = programmeDotColourMap(['JAMB', 'WAEC', 'NECO']);
ok(three['JAMB'] === '#2563EB' && three['WAEC'] === '#7C3AED' && three['NECO'] === '#D97706', 'JAMB blue, WAEC violet, NECO amber, each its own fixed colour');
ok(three['JAMB'] !== three['WAEC'] && three['WAEC'] !== three['NECO'] && three['JAMB'] !== three['NECO'], 'no two registry exams share a colour');

// 2. The colour follows the programme name, never its position.
const reordered = programmeDotColourMap(['NECO', 'JAMB']);
ok(reordered['JAMB'] === three['JAMB'] && reordered['NECO'] === three['NECO'], 'the colour follows the programme name, never its list position');

// 3. The same prefix tolerance the programme matching uses.
const prefixed = programmeDotColourMap(['JAMB 5 Months', 'NECO SSS 3', 'waec_neco']);
ok(prefixed['JAMB 5 Months'] === '#2563EB' && prefixed['NECO SSS 3'] === '#D97706', "a 'JAMB 5 Months'-style name still reads as its registry exam");
ok(prefixed['waec_neco'] === '#7C3AED', 'the waec_neco combined name reads as its registry exam');

// 4. Other names take a stable, distinct colour.
const first = programmeDotColourMap(['GCE']);
const again = programmeDotColourMap(['GCE']);
ok(first['GCE'] === again['GCE'], 'an unregistered programme keeps the same colour every time');
ok(first['GCE'] !== '#94A3B8', 'an unregistered programme never wears the old shared grey');
const many = programmeDotColourMap(['Mock A', 'Mock B', 'Mock C', 'Mock D', 'Mock E', 'Mock F', 'Mock G', 'Mock H', 'Mock I', 'Mock J']);
ok(new Set(Object.values(many)).size === Object.keys(many).length, 'ten programmes on one calendar, ten distinct colours');

// 5. The calendar builds the map over the legend and every day's rows.
const studentTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(studentTab.includes("from '../../../lib/programmeDotColours'"), 'the calendar uses the shared programme colour helper');
ok(!studentTab.includes('CAL_DOT_COLOURS'), 'the position-based palette is gone');
ok(!studentTab.includes('programmes.indexOf(label)'), 'no dot colour comes from a list position any more');
ok(studentTab.includes('(Object.values(days || {}) as CalDayRow[][]).flat().map((r) => r.label)'), 'the map covers the legend programmes and every day row label together');
ok(studentTab.includes("style={{ background: colourMap[p] || '#94A3B8' }}"), 'the legend chips read the same map the dots do');
ok(studentTab.includes('const dotColour = (label: string) => colourMap[label]'), 'a grid dot is coloured by its own programme name');

// 6. The batch 927/928 guards pin the new mapping, not the old palette.
ok(read('src/components/tos/batch927.test.ts').includes('programmeDotColourMap'), 'batch 927 pins the name-keyed colour map');
ok(!read('src/components/tos/batch928.test.ts').includes('CAL_DOT_COLOURS'), 'batch 928 no longer pins the position palette');

console.log(`batch1051: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
