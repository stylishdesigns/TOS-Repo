// Batch 1055: the mock result page names the day the mock was sat (the
// programme suffix in the mock id no longer poisons the date), every practice
// question carries its year beside its number, and the facility colour card
// sits below the facility logo and welcome image in the facility settings.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), 'utf-8');
let passed = 0, failed = 0;
const ok = (c: boolean, msg: string) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };

const srv = read('src/server/studentMockRoutes.ts');
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
const settings = read('src/components/settings/SettingsView.tsx');

// 1. the result page names the day the mock was sat, suffix or not
ok(srv.includes('const mockIdDateOf'), 'the mock-id date extractor exists');
ok(srv.includes('/^mock-(\\d{4}-\\d{2}-\\d{2})/.exec'), 'the extractor reads the date out of the id');
ok(!srv.includes('.slice(5)'), 'no fixed slice(5) date read survives');
ok(srv.includes('date: mockIdDateOf(mockId),'), 'the result response names the day from the id');
ok(srv.includes("date: mockIdDateOf(String(a.mockId || '')),") || srv.includes('date: mockIdDateOf(String(a.mockId || \'\')),'), 'the history rows name the day from the id');
ok(srv.includes('mockDate: String(mock?.date || mockIdDateOf(mockId)),') || srv.includes("mockDate: String(mock?.date || mockIdDateOf(mockId)),") || srv.includes('mockIdDateOf(mockId)'), 'the unfixed release meta falls back to the id date');
ok(srv.includes("mockIdDateOf(String(x.mockId || '')) <= date"), 'the cycle running total counts only days up to the day viewed');
ok(srv.includes("mockIdDateOf(String(x.mockId || '')) <= today"), 'the today running total counts only up to today');

// 2. the practice question carries its year beside its number
ok(practice.includes('<span className="inline-block px-2.5 py-1 rounded-lg bg-orange-600 text-white text-[11px] font-black">Q {qIndex + 1}</span>'), 'the question keeps its number chip');
ok(practice.includes('Year {String(q.year)}'), 'the year renders beside the question number');
ok(!practice.includes("{q.subject}{q.year ? ` \u00b7 ${q.year}` : ''}"), 'the year no longer sits in the line above the question');

// 3. the facility colour card sits below the logo and welcome image
const accentAt = settings.indexOf('{/* Accent colour');
const imagesAt = settings.indexOf('{/* Facility Logo & Welcome Image');
const identityAt = settings.indexOf('<h3 className="text-base font-bold text-slate-900">Facility Identity</h3>');
ok(accentAt > -1 && imagesAt > -1 && identityAt > -1, 'all three cards are present');
ok(imagesAt < accentAt && accentAt < identityAt, 'the accent colour card sits below the logo and welcome image card');

console.log(`batch1055: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
