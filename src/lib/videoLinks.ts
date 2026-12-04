/**
 * Batch 192: the video-link helpers the whole app shares. YouTube keeps its
 * own parsers (TosVideos mirrors the server's; MaterialViewer embeds); this
 * module adds TikTok to the same family so a TikTok link pasted anywhere in
 * the app parses the same way everywhere.
 *
 * TikTok links come in two shapes:
 *  - full: https://www.tiktok.com/@creator/video/1234567890123456789
 *    (m.tiktok.com works too). The numeric video id can be read offline.
 *  - share short links: https://vt.tiktok.com/XXXXXX/ (also vm.tiktok.com).
 *    These hide the video id behind a redirect, so they cannot be parsed
 *    offline; the server resolves them when the link is saved.
 */

/** Reads the numeric video id out of a full TikTok link. Returns null for
 *  short share links (vt.tiktok.com / vm.tiktok.com): those need resolving. */
export function parseTikTokId(raw: string): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'tiktok.com' && host !== 'm.tiktok.com') return null;
  const m = u.pathname.match(/\/video\/(\d{6,25})(?:[/?#]|$)/);
  return m ? m[1] : null;
}

/** True when the link is a TikTok share short link: the id is behind a
 *  redirect and only the server can follow it. */
export function isTikTokShortLink(raw: string): boolean {
  const url = String(raw || '').trim();
  if (!url) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  return host === 'vt.tiktok.com' || host === 'vm.tiktok.com';
}

/** The TikTok hosted player for one video id, the same iframe their own
 *  embed button produces. Vertical, self-driving: no YouTube-style JS API,
 *  the viewer taps the uncovered strip to play or pause. */
export const tiktokPlayerUrl = (id: string) =>
  `https://www.tiktok.com/player/v1/${id}`;
