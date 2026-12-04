import React from 'react';

// Batch 170: practice maths text keeps powers as plain caret strings in the
// bank ("x^5", "e^x", "x^(n-1)", "at^2"). This renders those as real
// superscripts everywhere a question, option or explanation is shown, so the
// review screen reads like worked maths instead of raw notation.

const SUP_RE = /\^\(([^()]{1,12})\)|\^([-+]?[0-9a-zA-Z]{1,6})/g;

type Piece = string | { sup: string };

function splitPowers(raw: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  SUP_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SUP_RE.exec(raw))) {
    if (m.index > last) out.push(raw.slice(last, m.index));
    out.push({ sup: m[1] ?? m[2] });
    last = m.index + m[0].length;
  }
  if (last < raw.length) out.push(raw.slice(last));
  return out;
}

export const MathText: React.FC<{
  text: string;
  className?: string;
  as?: 'p' | 'span';
}> = ({ text, className, as }) => {
  const Tag = (as || 'p') as 'p' | 'span';
  const raw = String(text ?? '');
  if (!raw.includes('^')) return <Tag className={className}>{raw}</Tag>;
  const pieces = splitPowers(raw);
  return (
    <Tag className={className}>
      {pieces.map((piece, i) =>
        typeof piece === 'string' ? (
          <React.Fragment key={i}>{piece}</React.Fragment>
        ) : (
          <sup key={i} className="text-[0.7em] leading-none">{piece.sup}</sup>
        ),
      )}
    </Tag>
  );
};
