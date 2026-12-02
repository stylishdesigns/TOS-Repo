/**
 * Batch 139 checks: six Fees & Payments fixes from the user's 2 Dec 2026 evening message.
 * 1. Exam program fee button: rides the same header row as Record Payment; on desktop it
 *    pushes to the right-hand edge of the screen, and its text is darker (was faded).
 * 2. Transaction Details: bigger text (especially the payment date "when to when"), and the
 *    evidence icon is replaced by a small thumbnail of the actual image (tap to open full).
 * 3. Record Tuition Payment amount field: explicit dark text so dark admin mode cannot
 *    make the typed amount invisible on the white field.
 * 4. "Covers which exam program?" dropdown removed: every balance is the COMBINED balance
 *    across the student's programmes, so a payment covers the whole balance.
 * 5. Cash payment info guide: empty by default, no placeholder, and nothing saves while empty.
 * 6. Automatic reminders toggle is ON by default for every facility (saved OFF still wins).
 * Run: npx tsx src/components/tos/batch139.test.ts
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
const feeRem = read('../../lib/feeReminders.ts');

// 1. Exam program fee button placement + darker text
ok(fin.includes('<div className="sm:flex-1">'),
  'the header title column stretches on desktop so its button row spans the full width');
ok(fin.includes('text-slate-900 bg-white hover:bg-orange-50'),
  'the Exam program fee button text is darker (text-slate-900, was faded slate-700)');
ok(fin.includes('text-slate-600 group-hover:text-orange-600 group-hover:rotate-90'),
  'the Exam program fee icon is darker too (was text-slate-400)');

// 2. Transaction Details: bigger text + real thumbnail
ok(fin.includes('<h5 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Payment history'),
  'the Payment history heading is bigger');
ok(fin.includes('<p className="text-[13px] font-bold text-slate-800">{formatDateLong(h.date)}</p>'),
  'the payment date line is bigger (13px)');
ok(fin.includes('<p className="text-[11px] text-slate-500 truncate">{h.method}{h.expiresAt'),
  'the "when to when" payment window line is bigger (11px)');
ok(fin.includes('<p className="text-[13px] font-black text-slate-900">{settings.currencySymbol}'),
  'the amount line is bigger (13px)');
ok(fin.includes("`text-[10px] font-bold ${h.status === 'Paid'"),
  'the status line is bigger (10px)');
ok(fin.includes('<img src={h.evidenceUrl} alt="Payment evidence" className="w-9 h-9 object-cover" />'),
  'the evidence icon is replaced by a small thumbnail of the actual image');
ok(fin.includes('title="Tap to view payment evidence"'),
  'tapping the thumbnail still opens the full evidence view');

// 3. Amount field dark-mode fix
ok(fin.includes('value={amountPaid}'),
  'the record modal amount field is present');
ok(fin.includes('className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:border-orange-500 outline-none"'),
  'the amount field carries explicit dark text (text-slate-900) so dark admin mode cannot hide it');

// 4. The payment-cover dropdown is gone
ok(!fin.includes('Covers which exam program?'),
  'the "Covers which exam program?" dropdown is removed');
ok(!fin.includes('payProgrammeId') && !fin.includes('recordNeedsPicker') && !fin.includes('recordPicks'),
  'the picker state, effect and candidate pickers are all gone');
ok(fin.includes('BATCH 139: no payment-cover picker'),
  'the code comment records why the dropdown was removed');

// 5. Cash payment info guide: empty by default, no placeholder, refuses an empty save
ok(fin.includes("const [cashPaymentGuide, setCashPaymentGuide] = useState(\n    settings.cashPaymentGuide || ''\n  );"),
  'the cash guide starts EMPTY (the built-in sample default is gone)');
ok(!fin.includes('placeholder="e.g. Please proceed'),
  'the cash guide placeholder is removed permanently');
ok(fin.includes('rows={3}\n                      value={cashPaymentGuide}'),
  'the cash guide textarea no longer carries a required attribute (app-branded validation instead)');
ok(fin.includes("if (!cashPaymentGuide.trim()) {"),
  'saving refuses while the cash guide is empty');
ok(fin.includes("title: 'Cash Payment Info Required'"),
  'the empty-save refusal shows an app-branded toast');

// 6. Reminders ON by default
ok(fin.includes('const [remEnabled, setRemEnabled] = useState(true);'),
  'the reminders toggle starts ON in the admin UI');
ok(feeRem.includes('  enabled: true,'),
  'the shared default turns reminders ON for every facility with no saved settings');
ok(feeRem.includes('enabled: v.enabled === true,'),
  'a facility that saved the toggle OFF keeps its own choice');

console.log(`--- batch139: ALL ${passed} CHECKS PASSED ---`);
