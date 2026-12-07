/**
 * The one video-link helper the whole app shares. Batch 192 briefly added
 * TikTok parsing here; batch 200 removed TikTok intake everywhere (the form,
 * the server routes and the materials embeds are YouTube-only again). The
 * hosted-player url stays because records saved while TikTok was live still
 * carry videoKind 'tiktok' and keep playing through it.
 */

/** The TikTok hosted player for one video id, the same iframe their own
 *  embed button produces. Vertical, self-driving: no YouTube-style JS API,
 *  the viewer taps the uncovered strip to play or pause. */
export const tiktokPlayerUrl = (id: string) =>
  `https://www.tiktok.com/player/v1/${id}`;
