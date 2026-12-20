// Batch 88: the facility's brand colour paints before anything renders.
// The colour arrives from the database after the page has already painted, so
// a facility portal used to show TOS orange first, then switch. Every facility
// door now remembers its colour on the device and paints it synchronously at
// boot: the first-ever visit still needs the lookup, every later visit paints
// the facility's own colour straight away.
import { isBrandHex } from './brand';

// The door this visit knocked on: the ?centre= query param, else the /c/<slug>
// path, else a single path segment (reserved words excluded). Mirrors the
// boot-splash door logic in index.html.
export function doorSlug(): string {
  try {
    const q = new URLSearchParams(window.location.search).get('centre') || '';
    if (q) return q;
    const path = window.location.pathname || '/';
    const c = path.match(/^\/c\/([A-Za-z0-9_-]+)\/?$/);
    if (c) return c[1];
    const seg = path.match(/^\/([A-Za-z0-9][A-Za-z0-9_-]{2,159})\/?$/);
    if (seg && ['app', 'start', 'api', 'tos', 'login', 'admin', 'support', 'preview', 'terms', 'privacy'].indexOf(seg[1].toLowerCase()) === -1) {
      return seg[1];
    }
  } catch { /* no location: no door */ }
  return '';
}

const accentKey = (slug: string) => `tos:accent:${String(slug).toLowerCase()}`;

export function cachedAccentFor(slug: string): string | null {
  if (!slug) return null;
  try {
    const v = localStorage.getItem(accentKey(slug));
    return isBrandHex(v) ? String(v).trim() : null;
  } catch { return null; }
}

export function rememberAccent(slug: string, accent: string): void {
  if (!slug || !isBrandHex(accent)) return;
  try { localStorage.setItem(accentKey(slug), String(accent).trim()); } catch { /* storage blocked: the lookup still paints */ }
}

// Batch 293: the launch-brand memory follows the live accent the moment it
// lands. The splash the phone paints before the lookup answers reads
// tos:launch-brand, so a saved brand change must reach it in the same
// moment, or the next cold start paints yesterday's colour first and swaps
// a second later.
export function rememberLaunchBrand(brand: { centreId?: string; logo?: string; name?: string; accent?: string | null }): void {
  const a = String(brand?.accent || '').trim();
  if (!isBrandHex(a) || /^#ea580c$/i.test(a)) return; // Tutorial OS orange is never a facility's launch brand
  const next = { centreId: String(brand?.centreId || ''), logo: String(brand?.logo || ''), name: String(brand?.name || ''), accent: a };
  try { localStorage.setItem('tos:launch-brand', JSON.stringify(next)); } catch { /* storage blocked: the live paint still happens */ }
}

// Batch 996: the door's own name, logo and colour are remembered per door,
// keyed by the same slug the boot splash reads, so a refresh on a facility
// door (?centre=, /c/<slug> or the facility's own path) paints the facility's
// name and colour on the very first frame instead of a neutral white spinner.
// Keyed per door on purpose: a device that uses two facilities never paints
// one facility's splash on the other's address, and a browser tab on the
// landing never writes here, so nothing leaks across surfaces.
const doorBrandKey = (slug: string) => `tos:door-brand:${String(slug).toLowerCase()}`;

export function rememberDoorBrand(slug: string, brand: { name?: string; logo?: string; accent?: string | null }): void {
  if (!slug) return;
  const next = { name: String(brand?.name || ''), logo: String(brand?.logo || ''), accent: String(brand?.accent || '').trim() };
  if (!next.name && !next.logo && !next.accent) return;
  try { localStorage.setItem(doorBrandKey(slug), JSON.stringify(next)); } catch { /* storage blocked: the lookup still paints */ }
}

export function cachedDoorBrand(slug: string): { name: string; logo: string; accent: string } | null {
  if (!slug) return null;
  try {
    const v = JSON.parse(localStorage.getItem(doorBrandKey(slug)) || 'null');
    if (!v || typeof v !== 'object') return null;
    return { name: String(v.name || ''), logo: String(v.logo || ''), accent: String(v.accent || '') };
  } catch { return null; }
}

// Paint the facility's colour on the document root before React renders. The
// same values brandVars() computes for a facility wrapper, so when the real
// centre record lands nothing shifts.
export function applyAccentToRoot(accent?: string | null): void {
  if (!isBrandHex(accent)) return;
  const a = String(accent).trim();
  const mix = (pct: number, other: string) => `color-mix(in oklab, ${a} ${pct}%, ${other})`;
  const n = parseInt(a.slice(1), 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  const vars: Record<string, string> = {
    '--brand': a,
    '--on-brand': lum > 0.45 ? '#0F172A' : '#FFFFFF',
    '--color-orange-50': mix(9, 'white'),
    '--color-orange-100': mix(18, 'white'),
    '--color-orange-200': mix(30, 'white'),
    '--color-orange-300': mix(48, 'white'),
    '--color-orange-400': mix(74, 'white'),
    '--color-orange-500': a,
    '--color-orange-600': a,
    '--color-orange-700': mix(74, 'black'),
    '--color-orange-800': mix(60, 'black'),
    '--color-orange-900': mix(46, 'black'),
    '--color-orange-950': mix(30, 'black'),
  };
  try {
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  } catch { /* no document: nothing to paint */ }
}
