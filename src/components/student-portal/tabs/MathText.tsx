import React from 'react';

// Batch 170: practice maths text keeps powers as plain caret strings in the
// bank ("x^5", "e^x", "x^(n-1)", "at^2"). This renders those as real
// superscripts everywhere a question, option or explanation is shown.
// Batch 1057: the bank also stores real LaTeX inside $...$ runs ("$
// \\frac{3}{ \\sqrt{3}}$", the format the generation prompts and the paste
// parser deliberately keep). Those runs now render as proper maths too:
// stacked fractions, square and nth roots, superscripts and subscripts and
// the symbol set exam questions use. No typesetting dependency: the bank's
// maths is exam-level, and anything the reader cannot place stays as the
// raw text it came in as, never garbled.
// Batch 1060: brace powers ("x^{2}") render as superscripts in the plain
// stretches too, and backslash-free $...$ runs no longer print raw.

export type MathNode =
  | { t: string }
  | { sup: MathNode[] }
  | { sub: MathNode[] }
  | { frac: [MathNode[], MathNode[]] }
  | { root: MathNode[]; index: MathNode[] | null };

const MACROS: Record<string, string> = {
  times: '\u00d7', div: '\u00f7', pm: '\u00b1', cdot: '\u00b7', ast: '\u2217',
  leq: '\u2264', le: '\u2264', geq: '\u2265', ge: '\u2265', neq: '\u2260', ne: '\u2260',
  approx: '\u2248', equiv: '\u2261', propto: '\u221d', cong: '\u2245',
  pi: '\u03c0', theta: '\u03b8', alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3',
  delta: '\u03b4', epsilon: '\u03b5', mu: '\u03bc', rho: '\u03c1', sigma: '\u03c3',
  omega: '\u03c9', lambda: '\u03bb', phi: '\u03c6', tau: '\u03c4',
  Delta: '\u0394', Sigma: '\u03a3', Omega: '\u03a9', Phi: '\u03a6',
  sum: '\u2211', prod: '\u220f', infty: '\u221e', partial: '\u2202', nabla: '\u2207',
  Rightarrow: '\u21d2', rightarrow: '\u2192', to: '\u2192', leftarrow: '\u2190',
  Leftrightarrow: '\u21d4', mapsto: '\u21a6',
  angle: '\u2220', triangle: '\u25b3', parallel: '\u2225', perp: '\u22a5',
  in: '\u2208', notin: '\u2209', cup: '\u222a', cap: '\u2229', subset: '\u2282',
  emptyset: '\u2205', forall: '\u2200', exists: '\u2203', therefore: '\u2234', because: '\u2235',
  degree: '\u00b0', circ: '\u2218', prime: '\u2032', botslash: '\\',
  dots: '\u2026', cdots: '\u22ef', ldots: '\u2026', square: '\u25a1',
  log: 'log', ln: 'ln', lg: 'lg', exp: 'exp', lim: 'lim', mod: 'mod',
  sin: 'sin', cos: 'cos', tan: 'tan', sec: 'sec', csc: 'csc', cot: 'cot',
  arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
  max: 'max', min: 'min', gcd: 'gcd', lcm: 'lcm',
};

// Escapes that read as thin spacing, not glyphs.
const SPACERS = new Set([',', ';', ':', '!', ' ', 'quad', 'qquad']);

// Reads a {...} group (or the single character when no brace follows).
function readGroup(src: string, i: number): [string, number] {
  if (src[i] !== '{') return [src[i] ?? '', i + 1];
  let depth = 0;
  let j = i;
  for (; j < src.length; j += 1) {
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') { depth -= 1; if (depth === 0) break; }
  }
  return [src.slice(i + 1, j), j + 1];
}

// Turns one math run into a node tree. Unknown macros keep their word
// (\\angle1 stays readable), stray braces vanish, nothing throws.
export function parseMathNodes(src: string): MathNode[] {
  const out: MathNode[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: buf }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      const j = i + 1;
      if (src[j] === '\\') { flush(); buf += ' '; i = j + 1; continue; }
      let name = '';
      let k = j;
      while (k < src.length && /[a-zA-Z]/.test(src[k])) { name += src[k]; k += 1; }
      if (!name) {
        const c = src[j] ?? '';
        flush();
        if (SPACERS.has(c)) buf += ' ';
        else buf += c;
        i = j + 1;
        continue;
      }
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
        const [a, ia] = readGroup(src, k);
        const [b, ib] = readGroup(src, ia);
        flush();
        out.push({ frac: [parseMathNodes(a), parseMathNodes(b)] });
        i = ib;
        continue;
      }
      if (name === 'sqrt') {
        let idx: MathNode[] | null = null;
        let g = k;
        if (src[g] === '[') {
          const close = src.indexOf(']', g);
          if (close > g) { idx = parseMathNodes(src.slice(g + 1, close)); g = close + 1; }
        }
        const [b, ib] = readGroup(src, g);
        flush();
        out.push({ root: parseMathNodes(b), index: idx });
        i = ib;
        continue;
      }
      if (name === 'text' || name === 'mathrm' || name === 'mathbf' || name === 'mathit' || name === 'operatorname') {
        const [a, ia] = readGroup(src, k);
        flush();
        out.push({ t: a.replace(/\\[,;:!]/g, ' ') });
        i = ia;
        continue;
      }
      if (name === 'left' || name === 'right' || name === 'big' || name === 'Big' || name === 'bigl' || name === 'bigr' || name === 'displaystyle') {
        i = k; // the sizing words vanish; the delimiter after them renders
        continue;
      }
      if (SPACERS.has(name)) { flush(); buf += ' '; i = k; continue; }
      const sym = MACROS[name];
      flush();
      buf += sym !== undefined ? sym : name;
      i = k;
      continue;
    }
    if (ch === '^' || ch === '_') {
      const [grp, next] = readGroup(src, i + 1);
      flush();
      out.push(ch === '^' ? { sup: parseMathNodes(grp) } : { sub: parseMathNodes(grp) });
      i = next;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === '$') { i += 1; continue; }
    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

function renderNodes(nodes: MathNode[], keyBase: string): React.ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${keyBase}-${i}`;
    if ('t' in n) return <React.Fragment key={key}>{n.t}</React.Fragment>;
    if ('sup' in n) return <sup key={key} className="text-[0.7em] leading-none">{renderNodes(n.sup, key)}</sup>;
    if ('sub' in n) return <sub key={key} className="text-[0.7em] leading-none">{renderNodes(n.sub, key)}</sub>;
    if ('frac' in n) {
      return (
        <span key={key} className="inline-flex flex-col items-center mx-0.5 leading-tight" style={{ verticalAlign: '-0.45em' }}>
          <span className="px-1 text-[0.9em]">{renderNodes(n.frac[0], `${key}n`)}</span>
          <span className="self-stretch border-t border-current" />
          <span className="px-1 text-[0.9em]">{renderNodes(n.frac[1], `${key}d`)}</span>
        </span>
      );
    }
    return (
      <span key={key} className="inline-flex items-start whitespace-nowrap">
        {n.index && <sup className="text-[0.6em] leading-none">{renderNodes(n.index, `${key}i`)}</sup>}
        <span className="leading-none">{'\u221a'}</span>
        <span className="border-t border-current pl-1 pr-0.5">{renderNodes(n.root, `${key}r`)}</span>
      </span>
    );
  });
}

// Batch 170's caret powers, unchanged, for the plain stretches.
const SUP_RE = /\^\(([^()]{1,12})\)|\^\{([^{}]{1,12})\}|\^([-+]?[0-9a-zA-Z]{1,6})/g;

type Piece = string | { sup: string };

function splitPowers(raw: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  SUP_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SUP_RE.exec(raw))) {
    if (m.index > last) out.push(raw.slice(last, m.index));
    out.push({ sup: m[1] ?? m[2] ?? m[3] });
    last = m.index + m[0].length;
  }
  if (last < raw.length) out.push(raw.slice(last));
  return out;
}

const PlainPiece: React.FC<{ raw: string }> = ({ raw }) => {
  const pieces = splitPowers(raw);
  return (
    <>
      {pieces.map((piece, i) => (
        typeof piece === 'string' ? (
          <React.Fragment key={i}>{piece}</React.Fragment>
        ) : (
          <sup key={i} className="text-[0.7em] leading-none">{piece.sup}</sup>
        )
      ))}
    </>
  );
};

// A $...$ run only counts as maths when it carries a LaTeX command; a lone
// dollar amount ("$5,000") keeps its sign and reads as money, not maths.
const MATH_RUN = /\$([^$]+)\$/g;

// Batch 1060: a $...$ run without a backslash command is maths too —
// "$x^{2}+7x+12$" and "$(x+6)(x+2)$" reached the screen raw because the
// old money fallback swallowed them. Only a pure money amount
// ("$5,000") keeps its dollar sign now; every other run parses.
const MONEY_RUN = /^\d[\d,]*(?:\.\d+)?$/;

export const MathText: React.FC<{
  text: string;
  className?: string;
  as?: 'p' | 'span';
}> = ({ text, className, as }) => {
  const Tag = (as || 'p') as 'p' | 'span';
  const raw = String(text ?? '');
  if (!raw.includes('^') && !raw.includes('$')) return <Tag className={className}>{raw}</Tag>;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let seq = 0;
  let m: RegExpExecArray | null;
  MATH_RUN.lastIndex = 0;
  while ((m = MATH_RUN.exec(raw))) {
    if (m.index > last) parts.push(<PlainPiece key={`p${seq}`} raw={raw.slice(last, m.index)} />);
    if (m[1].includes('\\')) {
      parts.push(
        <span key={`m${seq}`} className="whitespace-nowrap">
          {renderNodes(parseMathNodes(m[1]), `m${seq}`)}
        </span>,
      );
    } else if (MONEY_RUN.test(m[1].trim())) {
      parts.push(<PlainPiece key={`d${seq}`} raw={m[0]} />);
    } else {
      parts.push(
        <span key={`m${seq}`} className="whitespace-nowrap">
          {renderNodes(parseMathNodes(m[1]), `m${seq}`)}
        </span>,
      );
    }
    last = m.index + m[0].length;
    seq += 1;
  }
  if (last < raw.length) parts.push(<PlainPiece key={`p${seq}`} raw={raw.slice(last)} />);
  return <Tag className={className}>{parts}</Tag>;
};
