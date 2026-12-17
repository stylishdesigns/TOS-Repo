import React from 'react';

/**
 * Batch 339: the bank's optional question table, rendered as a real table.
 * The approved Principles of Accounts model draws ledger extracts, T-accounts
 * and schedules from one matrix shape (title, 2-6 headings, up to 14 rows of
 * the same width), so one component serves every reader: student practice,
 * the mock exam screen and the review views. Accounts money sits in its own
 * narrow amount columns right-aligned with tabular figures; a Total row is
 * emphasised; four-column tables get the T-account centre rule. The palette
 * follows the question card it sits in, so it stays quiet inside every
 * facility's brand.
 */
export interface QbTableData {
  title: string;
  head: string[];
  rows: string[][];
}

const AMOUNT = /^[(]?[₦N]?\s?[\d,]+(?:\.\d{1,2})?[)]?$/;

function isAmount(value: string): boolean {
  return /\d/.test(value) && AMOUNT.test(value.trim());
}

function isTotalRow(row: string[]): boolean {
  return /^total\b/i.test(String(row[0] || '').trim());
}

export function QbTable({ table }: { table?: QbTableData | null }) {
  if (!table || !Array.isArray(table.head) || table.head.length < 2) return null;
  const head = table.head;
  const rows = (Array.isArray(table.rows) ? table.rows : []).filter(
    (r) => Array.isArray(r) && r.length === head.length,
  );
  if (rows.length === 0) return null;
  // T-account centre rule: an even-width table splits label+amount pairs.
  const split = head.length % 2 === 0 ? head.length / 2 : -1;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-slate-50">
              {head.map((cell, i) => (
                <th
                  key={i}
                  className={[
                    'px-2.5 py-2 text-[13px] font-extrabold text-slate-600 border-b border-slate-200 whitespace-nowrap',
                    i === 0 ? 'text-left' : 'text-right',
                    i === split ? 'border-l border-slate-200' : '',
                  ].join(' ')}
                >
                  {cell || '\u00A0'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const total = isTotalRow(row);
              return (
                <tr key={r} className={total ? 'bg-slate-50' : r % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      className={[
                        'px-2.5 py-1.5 text-sm leading-snug text-slate-800',
                        c === 0 ? 'text-left font-semibold' : 'text-right tabular-nums',
                        total ? 'font-bold border-t-2 border-double border-slate-300' : '',
                        c === split && !total ? 'border-l border-slate-200' : '',
                      ].join(' ')}
                    >
                      {cell || '\u00A0'}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {table.title ? (
        <div className="px-3 py-2 text-[13px] font-bold text-slate-500 bg-white border-t border-slate-100">
          {table.title}
        </div>
      ) : null}
    </div>
  );
}
