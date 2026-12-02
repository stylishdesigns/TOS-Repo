/**
 * Batch 140 checks: darker supporting text inside the Exam Program Fee & Payment
 * Settings modal (user, 2 Dec 2026 evening: "the text under mode is still faded,
 * make it darker so it can appear bolder"). Every faded slate-400/500 supporting
 * line inside that one modal is darkened and/or bumped a size; the X close
 * buttons and the active orange tab keep their look.
 * Run: npx tsx src/components/tos/batch140.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const fin = read('../finance/FinanceManager.tsx');
const start = fin.indexOf('{showTariffModal && (');
const end = fin.indexOf('{/* Payment Review Modal');
ok(start > 0 && end > start, 'the tariff modal block is located in FinanceManager');
const modal = fin.slice(start, end);

// Anchored to nearby text, not bare className substrings (batch 131 lesson).
const around = (needle: string, span = 400) => {
  const i = modal.indexOf(needle);
  return i >= 0 ? modal.slice(Math.max(0, i - span), i + span) : '';
};

ok(around('Set up approved tuition fees').includes('text-[13px] font-semibold text-slate-800'),
  'the line under the modal title is bigger and darker');
ok(!modal.includes('border-transparent text-slate-500'),
  'the inactive tab labels are darker (no slate-500 left)');
ok(modal.includes('border-transparent text-slate-800 hover:text-slate-900'),
  'inactive tabs now carry text-slate-800');
ok(modal.includes('<p className="text-xs font-semibold text-slate-800">Duration:'),
  'the Duration line under each programme name is darker and bolder');
ok(around('Approved Fee').includes('text-[11px] uppercase font-black text-slate-700'),
  'the Approved Fee label is bigger and darker');
ok(around('Students with an outstanding balance are reminded automatically').includes('text-[13px] font-medium text-slate-800'),
  'the Automatic Reminders description is bigger and darker');
ok(!modal.includes('text-[10px] font-black text-slate-400'),
  'the Schedule / Channels / In-chat message headers are darker');
ok(modal.includes('text-[11px] font-black text-slate-700 uppercase tracking-widest mb-2'),
  'the section headers now carry text-slate-700 at 11px');
ok(!modal.includes('text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5'),
  'the Remind how early / Extra sweep labels are darker');
ok(modal.includes('text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5'),
  'the reminder field labels now carry text-slate-700 at 11px');
ok(!modal.includes('block text-[10px] text-slate-500'),
  'the channel captions (To the student\'s email etc.) are darker');
ok(modal.includes('block text-[11px] font-semibold text-slate-700'),
  'the channel captions now carry text-slate-700 at 11px');
ok(!modal.includes('text-[10px] text-slate-400'),
  'no faded slate-400 helper text is left inside the modal');
ok(modal.includes('text-[11px] font-medium text-slate-600'),
  'the small helper notes now carry text-slate-600 at 11px');

console.log(`--- batch140: ALL ${passed} CHECKS PASSED ---`);
