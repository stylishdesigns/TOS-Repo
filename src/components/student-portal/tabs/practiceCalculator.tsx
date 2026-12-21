import React, { useMemo, useState } from 'react';
import { Calculator as CalculatorIcon, Delete, X } from 'lucide-react';

// Batch 170: calculation subjects get a floating calculator during a practice
// session. The button sits at the bottom right of the screen and the panel
// opens above it, so it never blocks the question or the submit button.
// Batch 981: the mock exam lifts the button above its Next button with the
// bottomClass prop, and the keypad carries the basic exam symbols: root,
// square, pi and percent, on the mock and the practice side alike.

const CALC_SUBJECT_RE =
  /math|account|physic|chem|econom|commerce|book.?keep|further/i;

/** Calculation subjects ("mathematics and others") carry a calculator. */
export function isCalculationSubject(name: unknown): boolean {
  return CALC_SUBJECT_RE.test(String(name || ''));
}

/** Small safe expression evaluator: + - x ÷ ( ) ^ and decimals, parsed by hand. */
export function calcEvaluate(raw: string): number | null {
  const s = String(raw || '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/\s+/g, '');
  if (!s || !/^[0-9+\-*/().^√π%]+$/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];

  function parseExpr(): number | null {
    let v = parseTerm();
    if (v === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = s[i++];
      const r = parseTerm();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  function parseTerm(): number | null {
    let v = parsePower();
    if (v === null) return null;
    for (;;) {
      const c = peek();
      if (c === '*' || c === '/') {
        i++;
        const r = parsePower();
        if (r === null) return null;
        if (c === '/' && r === 0) return null;
        v = c === '*' ? v * r : v / r;
      } else if (c === '(' || c === 'π' || c === '√') {
        // Implicit multiplication: 2(3+4) reads as 2*(3+4).
        const r = parsePower();
        if (r === null) return null;
        v = v * r;
      } else {
        return v;
      }
    }
  }

  function parsePower(): number | null {
    const base = parseUnary();
    if (base === null) return null;
    if (peek() === '^') {
      i++;
      const exp = parsePower(); // right associative: 2^3^2 = 2^9
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number | null {
    // Batch 981: the root binds like a unary sign: √9 reads as 3 and a
    // negative root shows the error rather than a silent NaN.
    if (peek() === '√') {
      i++;
      const v = parseUnary();
      if (v === null || v < 0) return null;
      return Math.sqrt(v);
    }
    if (peek() === '-') {
      i++;
      const v = parseUnary();
      return v === null ? null : -v;
    }
    if (peek() === '+') {
      i++;
      return parseUnary();
    }
    return parseAtom();
  }

  function parseAtom(): number | null {
    // Batch 981: pi is an atom of its own, and a percent rides the number or
    // the pi before it: 50% reads as 0.5.
    if (peek() === 'π') {
      i++;
      let v = Math.PI;
      if (peek() === '%') { i++; v = v / 100; }
      return v;
    }
    if (peek() === '(') {
      i++;
      const v = parseExpr();
      if (v === null || peek() !== ')') return null;
      i++;
      return v;
    }
    const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    let v = parseFloat(m[0]);
    if (peek() === '%') { i++; v = v / 100; }
    return v;
  }

  const v = parseExpr();
  if (v === null || i !== s.length || !isFinite(v)) return null;
  return v;
}

function fmt(n: number): string {
  const r = Math.round(n * 1e10) / 1e10;
  return String(r);
}

const KEYS: string[][] = [
  ['C', '(', ')', 'del'],
  ['√', 'x²', 'π', '%'],
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '−'],
  ['0', '.', '^', '+'],
];

export const PracticeCalculator: React.FC<{ bottomClass?: string }> = ({ bottomClass = 'bottom-6' }) => {
  const [open, setOpen] = useState(false);
  const [expr, setExpr] = useState('');
  const [settled, setSettled] = useState(false);
  const [err, setErr] = useState(false);

  // Live preview: what the current expression evaluates to, shown under the
  // typing line so the student can see the result before pressing =.
  const preview = useMemo(() => {
    if (settled || err || !expr) return null;
    const v = calcEvaluate(expr);
    return v === null ? null : fmt(v);
  }, [expr, settled, err]);

  const press = (k: string) => {
    setErr(false);
    if (k === 'C') {
      setExpr('');
      setSettled(false);
      return;
    }
    if (k === 'del') {
      setExpr((e) => e.slice(0, -1));
      setSettled(false);
      return;
    }
    if (k === '=') {
      const v = calcEvaluate(expr);
      if (v === null) {
        setErr(true);
        return;
      }
      setExpr(fmt(v));
      setSettled(true);
      return;
    }
    setExpr((e) => (settled && /[0-9.]/.test(k) ? '' : e) + k);
    setSettled(false);
  };

  return (
    <div className={`fixed right-4 ${bottomClass} z-40`} data-testid="practice-calculator">
      {open ? (
        <div className="absolute bottom-16 right-0 w-64 bg-white rounded-3xl border border-slate-200 shadow-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-slate-400">Calculator</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close calculator"
              className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4 text-slate-500" />
            </button>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2 text-right">
            <p
              className={`text-xl font-black tracking-tight truncate ${err ? 'text-red-600' : 'text-[#0F172A]'}`}
            >
              {err ? 'Error' : expr || '0'}
            </p>
            {preview !== null ? (
              <p className="text-xs font-bold text-slate-400 truncate">= {preview}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            {KEYS.map((row, ri) => (
              <div key={ri} className="grid grid-cols-4 gap-2">
                {row.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => press(k)}
                    className={`h-11 rounded-xl text-base font-extrabold cursor-pointer transition-all active:scale-95 ${
                      k === 'C' || k === 'del'
                        ? 'bg-red-50 text-red-600'
                        : /[0-9.]/.test(k)
                          ? 'bg-slate-100 text-[#0F172A]'
                          : 'bg-slate-50 text-[var(--brand,#0F172A)]'
                    }`}
                  >
                    {k === 'del' ? <Delete className="w-5 h-5 mx-auto" /> : k}
                  </button>
                ))}
              </div>
            ))}
            <button
              type="button"
              onClick={() => press('=')}
              className="w-full h-11 rounded-xl bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-base font-extrabold cursor-pointer transition-all active:scale-95"
            >
              =
            </button>
          </div>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Calculator"
        data-testid="practice-calculator-button"
        className="w-14 h-14 rounded-full bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-lg flex items-center justify-center cursor-pointer transition-all active:scale-95"
      >
        <CalculatorIcon className="w-6 h-6" />
      </button>
    </div>
  );
};
