// Batch 951: one date can carry a mock for every programme, and every
// programme's tab now shows its own.
//
// The user's Fri 18 Dec report: the admin mock calendar read several days as
// free even though those days hold scheduled JAMB mocks (the server-side
// "could not load mock calendar" break was already fixed in batch 947). The
// component keyed its month map by date alone, so on a day that carries a
// mock for two programmes at once (JAMB and WAEC, JAMB and NECO) the last
// record the API returned overwrote the first: a waec record erased the
// jamb record, the batch-403 programme scoping then filtered the waec record
// out of the JAMB tab, and the day rendered free while the mock sat fully
// scheduled behind it. The map now keeps every mock per date and the
// scoping picks the picked programme's own record out of that day's list.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const mocks = readFileSync('src/components/tos/TosMocks.tsx', 'utf8');

// --- the month map keeps every mock per date ---
ok(mocks.includes('const [byDate, setByDate] = useState<Record<string, Json[]>>({});'), 'the month state holds a list of mocks per date');
ok(mocks.includes('const map: Record<string, Json[]> = {};'), 'the month map is built as lists');
ok(mocks.includes('list.push(m);'), 'each mock joins its date list');
ok(!mocks.includes('map[m.date] = m;'), 'the last-record-wins overwrite is gone');
ok(mocks.includes('// One date can carry a mock for every programme at once'), 'the overwrite trap is named at the fix');

// --- the programme scoping picks the picked programme's own record ---
ok(mocks.includes("const mk = (list as Json[]).find((m) => examKeyOf((m as any)?.examType) === examPick);"), 'the scoping picks the picked programme mock out of the day');
ok(mocks.includes('// Batch 403: the calendar (and everything that reads it) lists only the'), 'the batch-403 scoping rule stays named');
ok(mocks.includes('scopedByDate[c.date]'), 'the calendar grid still reads the scoped map');
ok(mocks.includes('scopedByDate[today]'), 'the today banner still reads the scoped map');
ok(mocks.includes('<UpcomingMocks byDate={scopedByDate}'), 'the upcoming list still reads the scoped map');
ok(mocks.includes('byDate: Record<string, Json>;'), 'the upcoming list still receives one scoped record per date');

// --- behaviour, mirroring the load loop and the scoping ---
const day: Record<string, any[]> = {};
for (const m of [
  { date: '2026-12-18', id: 'jamb', examType: 'jamb' },
  { date: '2026-12-18', id: 'waec', examType: 'waec' },
  { date: '2026-12-18', id: 'neco', examType: 'neco' },
]) {
  const list = day[m.date] || (day[m.date] = []);
  list.push(m);
}
const pick = (key: string) => {
  const out: Record<string, any> = {};
  for (const [d, list] of Object.entries(day)) {
    const mk = (list as any[]).find((m) => (m as any)?.examType === key);
    if (mk) out[d] = mk;
  }
  return out;
};
ok(pick('jamb')['2026-12-18']?.id === 'jamb' && pick('waec')['2026-12-18']?.id === 'waec' && pick('neco')['2026-12-18']?.id === 'neco', 'three programmes on one date each find their own mock');
ok(Object.keys(pick('jamb')).length === 1, 'the scoping still answers one record per date');

console.log(`batch951: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
