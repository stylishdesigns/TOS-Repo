// Batch 160: chat colours that follow the facility's brand accent. Every
// facility picks its own colour at signup, so nothing here is one fixed
// shade: the helpers nudge the accent just enough to stay readable where it
// is used, and fall back to the platform defaults when no accent is set.

const HEX_RE = /^#([0-9a-fA-F]{6})$/;

function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: [number, number, number]): string {
  return '#' + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return toHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}

function distance(a: string, b: string): number {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

const ORANGE_BUBBLE = '#EA580C';

/** The colour a sender's name wears in group and channel messages: the
 *  facility's accent, nudged so it reads on both the light and the dark room
 *  background. Falls back to TOS orange when no accent is set. */
export function senderNameColor(accent?: string | null): string {
  const a = HEX_RE.test(String(accent || '').trim()) ? String(accent).trim().toUpperCase() : '#EA580C';
  const l = luminance(a);
  if (l > 0.72) return mix(a, '#000000', 0.35);
  if (l < 0.14) return mix(a, '#FFFFFF', 0.3);
  return a;
}

/** The colour the double tick turns when a message has been read: the
 *  facility's accent, kept clear of the orange bubble it sits on. Falls back
 *  to the previous amber when no accent is set. */
export function readTickColor(accent?: string | null): string {
  const a = HEX_RE.test(String(accent || '').trim()) ? String(accent).trim().toUpperCase() : '#FCD34D';
  if (distance(a, ORANGE_BUBBLE) < 110) return mix(a, '#FFFFFF', 0.6);
  return a;
}
