// Batch 928: the calendar's colour legend. The timetable calendar shows a
// small colour key by default: one chip per exam programme the student is
// registered in, each chip carrying the same dot colour that programme's
// dots use on the grid, so the colour code explains itself even when a
// programme has no mock set yet. Reads only; nothing here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const studentTab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');

// 1. The legend exists and shows by default.
ok(studentTab.includes('flex flex-wrap gap-x-3 gap-y-1.5 mb-2.5'), 'the calendar carries a legend row');
const legIdx = studentTab.indexOf('flex flex-wrap gap-x-3 gap-y-1.5 mb-2.5');
const headIdx = studentTab.indexOf('>Mock timetable<');
const wdIdx = studentTab.indexOf('grid grid-cols-7 gap-1 mb-1');
ok(headIdx > -1 && legIdx > headIdx && legIdx < wdIdx, 'the legend sits under the month header, above the grid');
const legend = studentTab.slice(legIdx, legIdx + 700);
ok(studentTab.slice(Math.max(0, legIdx - 120), legIdx + 700).includes('programmes.length > 0 && ('), 'the legend shows whenever the student has programmes, no mock needed');
ok(!legend.includes('anyDots') && !legend.includes('days['), 'the legend never waits for a mock to exist');

// 2. The colour mapping is the dots' own mapping.
ok(studentTab.includes("style={{ background: colourMap[p] || '#94A3B8' }}"), 'legend chips read the same colour map the dots do');
const dotIdx = studentTab.indexOf('const dotColour');
ok(dotIdx > -1 && studentTab.slice(dotIdx, dotIdx + 400).includes("colourMap[label] || '#94A3B8'"), 'grid dots still map through the same colour map');
ok(studentTab.includes("from '../../../lib/programmeDotColours'"), 'the dot colours come from the shared programme helper');
ok(studentTab.slice(legIdx, legIdx + 500).includes('{programmes.map((p) => ('), 'the legend walks the student\'s programme list directly');

// 3. The legend reads the student's own registered programmes.
ok(studentTab.includes('programmes={progOptions.map((p) => p.name)}'), 'the calendar still receives the student\'s registered programmes');
ok(studentTab.slice(legIdx, legIdx + 700).includes('{p}</span>'), 'each chip carries its programme name');

// 4. The chips hold up on small screens and in dark mode.
ok(studentTab.slice(legIdx, legIdx + 500).includes('w-2 h-2 rounded-full shrink-0'), 'each chip leads with a small solid dot');
ok(studentTab.slice(legIdx, legIdx + 500).includes('truncate'), 'long programme names truncate inside the chip');
ok(studentTab.slice(legIdx, legIdx + 500).includes("dark ? 'text-slate-300' : 'text-slate-500'"), 'the chip label keeps dark-mode contrast');

// 5. Nothing else moved.
ok(studentTab.includes('No mocks on the calendar yet.'), 'the quiet empty note still stands');
ok(studentTab.includes('(days[d] || []).slice(0, 4).map'), 'the grid still caps its day dots the same way');
ok(studentTab.includes("app.get('/api/student/mock/calendar-days'") || studentTab.includes('calendar-days'), 'the calendar still reads its month from the server');

// 6. Chain guard.

console.log(`batch928: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { console.log('FAIL ' + fails.join(' | ')); process.exit(1); }
