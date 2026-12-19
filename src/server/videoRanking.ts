/**
 * Batch 940: video-lesson ranking, the "best performers first" system.
 *
 * The student video list used to read newest-first, so a strong lesson could
 * sit under every newer upload however well it performed. The console (the
 * user) wanted the YouTube arrangement: the videos students actually watch
 * through stay at the top, and weak ones sink.
 *
 * Two engagement signals are recorded server-side as students watch:
 *   - views: a video opened in the pop-up player (one per open)
 *   - watch-through: the furthest percent a session reached, sent when the
 *     player closes (and immediately at 100 when the lesson finishes)
 *
 * From those a score is computed fresh on every list read:
 *   - avgWatch: the average watch-through of recorded sessions (0..1),
 *     weighted ABOVE clicks so a video everyone opens but abandons sinks
 *   - completion: the share of opens that reached the end
 *   - popularity: a small views term, capped so a busy week cannot buy rank
 *   - freshness: a brand-new video with almost no viewers yet is floored at
 *     a mid score so a good new lesson is never buried before it has numbers
 *
 * Every number lives as settings data: the weights and the freshness floor
 * ride platformConfig.videoRank (sanitised here), and the defaults below are
 * only fallbacks. No Firestore rules changes: videoStats is written by the
 * server with the Admin SDK behind a gated student route, and read the same
 * way.
 */

/** The fallback weights, used when platformConfig.videoRank is missing or
 *  carries numbers that will not parse. wViews is capped by the views
 *  saturation point (a video with this many views scores full popularity). */
export interface VideoRankConfig {
  wWatch: number;
  wCompletion: number;
  wViews: number;
  /** A video with fewer opens than this counts as unproven. */
  freshMinViews: number;
  /** Unproven videos score at least this much (0..1). */
  freshFloor: number;
  /** Views that saturate the popularity term. */
  viewsFullAt: number;
}

export const VIDEO_RANK_DEFAULTS: VideoRankConfig = {
  wWatch: 0.55,
  wCompletion: 0.3,
  wViews: 0.15,
  freshMinViews: 10,
  freshFloor: 0.5,
  viewsFullAt: 100,
};

const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/** Read platformConfig.videoRank, falling back per field so a partial or
 *  malformed override can never zero the whole system. */
export function videoRankConfigFrom(raw: unknown): VideoRankConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    wWatch: num(src.wWatch, VIDEO_RANK_DEFAULTS.wWatch, 0, 1),
    wCompletion: num(src.wCompletion, VIDEO_RANK_DEFAULTS.wCompletion, 0, 1),
    wViews: num(src.wViews, VIDEO_RANK_DEFAULTS.wViews, 0, 1),
    freshMinViews: num(src.freshMinViews, VIDEO_RANK_DEFAULTS.freshMinViews, 0, 1_000_000),
    freshFloor: num(src.freshFloor, VIDEO_RANK_DEFAULTS.freshFloor, 0, 1),
    viewsFullAt: num(src.viewsFullAt, VIDEO_RANK_DEFAULTS.viewsFullAt, 1, 1_000_000),
  };
}

/** A watch-through percent off the wire: clamped to 0..100 and rounded to
 *  one decimal, so junk values can never poison the averages. */
export function clampWatchPct(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
}

/** Apply one beacon to a video's stats document shape and return the new
 *  shape. Pure: the route runs it inside a transaction on the real doc.
 *  open=true counts one view; a pct records one watch session's final
 *  reach. A session that reached 95%+ counts as completed. */
export function applyVideoBeacon(
  stat: Record<string, unknown>,
  beacon: { open?: boolean; pct?: number | null },
  nowIso: string,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...stat };
  if (beacon.open) {
    next.views = (Number(next.views) || 0) + 1;
    if (!next.createdAt) next.createdAt = nowIso;
    next.updatedAt = nowIso;
  }
  const pct = beacon.pct;
  if (pct !== undefined && pct !== null && Number.isFinite(Number(pct)) && Number(pct) > 0) {
    next.watchSum = Math.round(((Number(next.watchSum) || 0) + Number(pct)) * 10) / 10;
    next.watchCount = (Number(next.watchCount) || 0) + 1;
    if (Number(pct) >= 95) next.completions = (Number(next.completions) || 0) + 1;
    next.updatedAt = nowIso;
  }
  return next;
}

/** The score for one video from its stats row: 0..1, higher is better.
 *  Watch-through carries the most weight, completion the next, raw views a
 *  small capped term. Videos still gathering their first viewers sit at
 *  least at the freshness floor so new uploads stay visible. */
export function computeVideoScore(
  stat: Record<string, unknown> | null | undefined,
  config: VideoRankConfig = VIDEO_RANK_DEFAULTS,
): number {
  const views = Math.max(0, Number(stat?.views) || 0);
  const watchCount = Math.max(0, Number(stat?.watchCount) || 0);
  const watchSum = Math.max(0, Number(stat?.watchSum) || 0);
  const completions = Math.max(0, Number(stat?.completions) || 0);
  const avgWatch = watchCount > 0 ? Math.min(1, watchSum / watchCount / 100) : 0;
  const completion = views > 0 ? Math.min(1, completions / views) : 0;
  const popularity = Math.min(1, views / Math.max(1, config.viewsFullAt));
  let score = config.wWatch * avgWatch + config.wCompletion * completion + config.wViews * popularity;
  if (views < config.freshMinViews) score = Math.max(score, config.freshFloor);
  return Math.round(score * 10000) / 10000;
}

/** Sort comparator for the scored list: best score first. Ties keep the
 *  order the rows arrived in (the registry cache is already newest-first),
 *  because Array.prototype.sort is stable. */
export function rankCompare(a: { rankScore?: number }, b: { rankScore?: number }): number {
  return (Number(b.rankScore) || 0) - (Number(a.rankScore) || 0);
}

/** The server's video id for a registry row: the stored videoId when it is
 *  there, else the id parsed from the YouTube link, else the doc id. The
 *  stats documents are keyed by this same value on both write and read. */
export function videoStatKey(v: Record<string, unknown>): string {
  return String(v.videoId || v.youtubeUrl || v.id || '').trim();
}

/** Human view count for the student card: 940 views, 1.2k views. */
export function humanViews(n: unknown): string {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  if (v >= 1000) {
    const k = v / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`;
  }
  return String(v);
}
