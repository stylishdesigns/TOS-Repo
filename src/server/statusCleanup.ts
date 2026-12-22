// ============================================================================
// Status cleanup sweep (batch 1020): every status photo, video and music file
// rides Cloudinary under tos/status/, and each one stops mattering the moment
// its status expires. Until now the expiry only governed the VIEW: the feed
// filtered expired statuses out of every read, while the Cloudinary file and
// the status record itself stayed parked forever and bloated the hosting
// account. This sweep rides the hourly pushSenderSweep pass: it walks the
// chat/status tree, and once a node's expiresAt has passed by more than the
// grace window its media files are destroyed on Cloudinary first, and only a
// node whose files are all gone (or that never had any) is removed from the
// tree. A node whose destroy failed, or that arrives while the Cloudinary
// credentials are missing, stays put and is retried the next hour, so a file
// is never orphaned behind a deleted record.
//
// Cost: one Realtime-DB read of the status tree per pass (billed by
// bandwidth, not reads), no Firestore reads at all, and one signed
// Cloudinary destroy call per media file on its way out. The pass is capped
// so a first pass over an old backlog stays inside the function's ceiling;
// whatever does not fit is picked up the next hour.
// ============================================================================

import crypto from 'crypto';
import { adminRtdb } from './firebaseAdmin';

/** How long after expiry a status keeps its record before the sweep takes it. */
export const STATUS_CLEANUP_GRACE_MS = 2 * 60 * 60 * 1000;

/** The most status nodes one pass removes, so a backlog cannot stall the hour. */
export const STATUS_CLEANUP_CAP = 200;

/** Cloudinary public_id out of a delivery URL: the path after /upload/ (the
 *  leading version folder is optional), minus the file extension. */
export function cloudinaryPublicIdFromUrl(url: string): string {
  const m = /https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/(?:v\d+\/)?(.+)$/.exec(String(url || ''));
  if (!m) return '';
  let id = m[1];
  const dot = id.lastIndexOf('.');
  if (dot > id.lastIndexOf('/')) id = id.slice(0, dot);
  try { id = decodeURIComponent(id); } catch { /* keep the raw path */ }
  return id;
}

/** Signed destroy against Cloudinary's image or video API. 'ok' and
 *  'not found' both count as gone; anything else keeps the node alive. */
async function destroyStatusAsset(cloud: string, apiKey: string, apiSecret: string, publicId: string, resourceType: 'image' | 'video'): Promise<boolean> {
  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = `public_id=${publicId}&timestamp=${timestamp}` + apiSecret;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');
  const form = new FormData();
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('api_key', apiKey);
  form.append('signature', signature);
  try {
    const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resourceType}/destroy`, { method: 'POST', body: form });
    const data: any = await resp.json().catch(() => null);
    return Boolean(resp.ok && (data?.result === 'ok' || data?.result === 'not found'));
  } catch {
    return false;
  }
}

export async function runStatusCleanupSweep(): Promise<Record<string, number | string>> {
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '');
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '');
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '');
  if (!cloud || !apiKey || !apiSecret) {
    return { ok: 0, reason: 'cloudinary credentials missing', checked: 0, cleaned: 0, files: 0 };
  }
  const cutoff = Date.now() - STATUS_CLEANUP_GRACE_MS;
  const snap = await adminRtdb.ref('chat/status').get();
  const centres = (snap.val() || {}) as Record<string, Record<string, Record<string, any>>>;
  let checked = 0;
  let cleaned = 0;
  let files = 0;
  for (const centreId of Object.keys(centres)) {
    if (cleaned >= STATUS_CLEANUP_CAP) break;
    const members = centres[centreId] || {};
    for (const uid of Object.keys(members)) {
      if (cleaned >= STATUS_CLEANUP_CAP) break;
      const posts = members[uid] || {};
      for (const statusId of Object.keys(posts)) {
        const v = posts[statusId] || {};
        const expiresAt = Number(v.expiresAt) || 0;
        if (!expiresAt || expiresAt > cutoff) continue;
        checked++;
        if (cleaned >= STATUS_CLEANUP_CAP) break;
        const media: { id: string; type: 'image' | 'video' }[] = [];
        if (v.photoUrl) { const id = cloudinaryPublicIdFromUrl(v.photoUrl); if (id) media.push({ id, type: 'image' }); }
        if (v.videoUrl) { const id = cloudinaryPublicIdFromUrl(v.videoUrl); if (id) media.push({ id, type: 'video' }); }
        if (v.audioUrl) { const id = cloudinaryPublicIdFromUrl(v.audioUrl); if (id) media.push({ id, type: 'video' }); }
        let allGone = true;
        for (const m of media) {
          const gone = await destroyStatusAsset(cloud, apiKey, apiSecret, m.id, m.type);
          if (gone) files++;
          else allGone = false;
        }
        // The record only leaves the tree once every file is destroyed, so a
        // failed destroy is retried next hour instead of orphaning the file.
        if (!allGone) continue;
        await adminRtdb.ref(`chat/status/${centreId}/${uid}/${statusId}`).remove();
        cleaned++;
      }
    }
  }
  return { ok: 1, checked, cleaned, files };
}
