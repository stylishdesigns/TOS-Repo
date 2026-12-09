// Batch 246: status videos are hosted on Cloudinary as raw uploads, and a raw
// phone recording is enormous (an 8-second clip has measured past 7 MB), so
// the viewer downloaded the whole file before the first frame could show and
// the video read as broken on a slow connection. Nothing about the stored
// file changes: Cloudinary generates a compressed copy and a poster frame on
// delivery, and the app asks for those.

const CLOUD_URL = /^(https?:\/\/res\.cloudinary\.com\/[^/]+)\/(image|video)\/upload\/(.+)$/;

export function cloudinaryTransformed(url: string, transforms: string): string {
  const m = CLOUD_URL.exec(url || '');
  if (!m) return url || '';
  return `${m[1]}/${m[2]}/upload/${transforms}/${m[3]}`;
}

// The playback copy: compressed, capped at 720 wide, same mp4 codec.
export function statusVideoSrc(url?: string): string {
  if (!url) return '';
  return cloudinaryTransformed(url, 'f_mp4,q_auto:eco,w_720');
}

// The poster: the video's first frame as a still jpg, ready in kilobytes.
export function statusVideoPoster(url?: string): string | undefined {
  if (!url) return undefined;
  const out = cloudinaryTransformed(url, 'so_0,f_jpg');
  return out && out !== url ? out : undefined;
}
