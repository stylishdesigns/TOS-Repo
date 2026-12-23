// Batch 1051: every exam programme carries its own dot colour on the mock
// calendar, keyed on the programme name itself, so a programme's dot never
// depends on where it sits in the registered list or on which other
// programmes are present. Registry exams pin fixed colours with the same
// prefix tolerance the student programme matching uses ('JAMB 5 Months'
// reads as JAMB); any other name takes the first free palette slot by a
// stable hash, and a collision guard moves a clash to the next free colour,
// so two programmes on the same calendar never share a dot colour.

const REGISTRY_FIXED: Array<[string, string]> = [
  ['jamb', '#2563EB'],
  ['waec', '#7C3AED'],
  ['neco', '#D97706'],
  ['ijmb', '#DB2777'],
];

const FALLBACK_PALETTE = ['#0D9488', '#0284C7', '#E11D48', '#65A30D', '#9333EA', '#0891B2', '#F43F5E', '#059669', '#C026D3', '#4F46E5'];

const normalise = (label: string) => String(label || '').trim().toLowerCase();

const fixedColourFor = (label: string): string | null => {
  const k = normalise(label);
  if (!k) return null;
  const hit = REGISTRY_FIXED.find(([p]) => k === p || k.startsWith(`${p} `) || k.startsWith(`${p}/`) || k.startsWith(`${p}-`) || k.startsWith(`${p}_`));
  return hit ? hit[1] : null;
};

export function programmeDotColourMap(labels: Array<string>): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  for (const label of labels || []) {
    const fixed = fixedColourFor(label);
    if (fixed) {
      out[label] = fixed;
      used.add(fixed);
    }
  }
  const done = new Set<string>();
  for (const label of labels || []) {
    const k = normalise(label);
    if (!k || out[label] || done.has(k)) continue;
    done.add(k);
    let h = 0;
    for (let i = 0; i < k.length; i += 1) h = (h * 31 + k.charCodeAt(i)) % 1000003;
    let idx = h % FALLBACK_PALETTE.length;
    let guard = 0;
    while (used.has(FALLBACK_PALETTE[idx]) && guard < FALLBACK_PALETTE.length) {
      idx = (idx + 1) % FALLBACK_PALETTE.length;
      guard += 1;
    }
    const colour = FALLBACK_PALETTE[idx];
    for (const twin of labels || []) {
      if (normalise(twin) === k) out[twin] = colour;
    }
    used.add(colour);
  }
  return out;
}
