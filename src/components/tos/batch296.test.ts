// Batch 296: the class info popup's In-Session row goes plain. In the student
// timetable popup, a class already in session showed "In-Session" on a solid
// green block (bg-emerald-600, emerald border, white text and a white dot).
// The owner asked for the green background gone: the row is now text-based with
// a nice icon - a pulsing emerald dot beside emerald In-Session text on a
// transparent background with no shadow, matching the plain Completed row
// beside it. The Completed (check icon, slate text) and Next Up (slate-50
// fill, clock icon) states are untouched.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const tt = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');

// 1. The In-Session row: green fill gone, text plus icon remains.
ok('the in-session row no longer carries the green fill and white text', !tt.includes("bg-emerald-600 border-emerald-500 text-white"));
ok('the in-session row is transparent with emerald text and no shadow', tt.includes("'bg-transparent border-transparent text-emerald-600 shadow-none'"));
ok('the in-session icon is a pulsing emerald dot', tt.includes('bg-emerald-500 shadow-xs animate-pulse'));
ok('the old white dot is gone', !tt.includes('bg-white shadow-xs animate-pulse'));
ok('the In-Session label text stays', tt.includes("'In-Session'"));
ok('the row keeps its layout classes (p-3 rounded-xl border-2)', tt.includes('p-3 rounded-xl border-2 flex items-center justify-between'));
ok('the popup keeps its Schedule Status heading', tt.includes('Schedule Status'));

// 2. The sibling states are untouched.
ok('the Completed row keeps its check icon and slate text', tt.includes('<CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />'));
ok('the Next Up row keeps its slate fill and clock icon', tt.includes("'bg-slate-50 border-slate-200 text-slate-700'"));
ok('the Next Up and Completed labels stay', tt.includes("'Completed'") && tt.includes("'Next Up'"));
ok('the card-level Live tag is untouched (batch 177)', tt.includes(': live ? ('));

// 3. Chain placement: batch 296 is the newest test in the chain.
const GUARDS = ['batch276', 'batch277', 'batch281', 'batch282', 'batch283', 'batch284', 'batch285', 'batch288', 'batch289', 'batch290', 'batch291', 'batch292'];
for (const g of GUARDS) {
  const f = `src/components/tos/${g}.test.ts`;
  const src = readFileSync(f, 'utf8');
  const gn = g.replace('batch', '');
  ok(`batch${gn} guard moved to 311`, src.includes('beyond 311 exists yet') && src.includes('312 + i'));
}
ok('no batch number beyond 311 exists yet', !Array.from({ length: 24 }, (_, i) => 312 + i).some((n) => {
  const f = join('src/components/tos', `batch${n}.test.ts`);
  return existsSync(f) && readFileSync(f, 'utf8').includes(`batch${n}`);
}));
ok('batch311 is the newest chain file', existsSync('src/components/tos/batch311.test.ts') && !existsSync('src/components/tos/batch312.test.ts'));

if (fails.length) { console.error(`batch293: ${fails.length} failed\n- ` + fails.join('\n- ')); process.exit(1); }
console.log(`batch293: ${pass} passed`);
