// Batch 953: the reminders toast says what actually happened. The sweep has
// always recorded reason lines (why a send was skipped, why an access lock
// failed) and the paused-seat count, but the "Run reminders now" toast only
// printed the send counts, so a run that sent nothing looked identical to one
// whose lock failed. FinanceManager now reads locked and reasons from
// /api/centre/reminders/run and prints them after the counts.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const fin = readFileSync('src/components/finance/FinanceManager.tsx', 'utf8');

ok(ctx.includes('locked: Number(r.locked) || 0'), 'runPaymentReminders passes the paused-seat count through');
ok(ctx.includes('reasons: Array.isArray(r.reasons)'), 'runPaymentReminders passes the sweep reasons through');
ok(ctx.includes('locked?: number; reasons?: string[]'), 'the runPaymentReminders type carries locked and reasons');
ok(fin.includes('lockedNote'), 'the toast reports paused seats');
ok(fin.includes("r.reasons.slice(0, 2).join('; ')"), 'the toast shows up to two sweep reasons');
ok(fin.includes('sent.${lockedNote}${pushNote}${reasonNote}'), 'the toast order is sent, paused, push note, reasons');

console.log(`batch953: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }
