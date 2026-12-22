// Batch 1029: the student Performance tab's Overall Average card goes back to
// the dark look. The user remembered the dark hero (dark navy gradient card,
// white numbers, orange sparkline, dates under the line) and asked for it
// back; the Nov 20 light sweep had switched the card to white. The card is
// restored verbatim from the pre-light design (8bfb5215^).
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const read = (p: string) => readFileSync(p, 'utf8');
const hero = read('src/components/student-portal/tabs/performance/PerformanceHero.tsx');

// The dark card is back
ok(hero.includes("background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #0B1224 100%)'"), 'the card paints the dark navy gradient again');
ok(hero.includes("boxShadow: '0 8px 24px rgba(2, 6, 23, 0.18)'"), 'the card carries the soft dark shadow');
ok(hero.includes('rounded-[20px] p-5 border border-[#334155] text-white'), 'the card frame is dark with a slate border and white text');
ok(hero.includes('text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#CBD5E1]'), 'the OVERALL AVERAGE eyebrow reads light slate');
ok(hero.includes('text-[56px] leading-none font-extrabold tabular-nums text-white'), 'the big average number is white again');
ok(hero.includes("text-[24px] leading-none font-extrabold text-orange-300"), 'the percent sign glows light orange');

// The thin-data waiting box is dark again
ok(hero.includes('border-white/20 bg-white/[0.06]'), 'the one-assessment waiting box sits on frosted dark glass');
ok(hero.includes('bg-orange-400 shrink-0'), 'the waiting box keeps its orange dot');

// The sparkline is the dark-era orange with the dark ring on the last dot
ok(hero.includes('stopColor="#FB923C" stopOpacity="0.35"'), 'the area fill glows light orange from the top');
ok(hero.includes('stroke="#FB923C"'), 'the trend line draws in the dark-era orange');
ok(hero.includes('r="5"') && hero.includes('stroke="#0F172A"'), 'the last point wears the dark ring, not a white one');

// Dates and stats row sit in the dark palette
ok(hero.includes('text-[10px] font-semibold text-[#94A3B8] px-1 font-mono'), 'the date range reads mono light slate under the line');
ok(hero.includes("borderTop: '1px solid rgba(255, 255, 255, 0.1)'"), 'the stats divider is the white hairline');
ok(hero.includes('text-[18px] leading-tight font-extrabold text-white tabular-nums block'), 'the three stat numbers are white');
ok(hero.includes('text-[10px] font-semibold text-[#94A3B8] block mt-0.5'), 'the three stat labels read muted slate');

// The light card is gone from this card
ok(!hero.includes('rounded-[20px] p-5 border border-slate-200 bg-white'), 'no white hero frame remains on the Overall Average card');

console.log(`batch1029: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
console.log('batch1029: checks complete');
