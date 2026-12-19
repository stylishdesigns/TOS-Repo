import React, { useEffect, useState } from 'react';
import { Plus, X, Eye, Heart, Loader2, MessageCircle, Lock, Image as ImageIcon, Film, Music, Volume2, VolumeX } from 'lucide-react';
import { Student } from '../../../types';
import { api } from '../../tos/tosShared';
import { loadLastGood, saveLastGood } from '../../../lib/lastGood';
import { statusVideoSrc, statusVideoPoster, statusVideoSources } from '../../../lib/statusMedia';
import { buildRingGroups, ringLayout } from '../../../lib/statusRing';
import type { RingGroup } from '../../../lib/statusRing';
import { useApp } from '../../../context/AppContext';
import { getAuth } from 'firebase/auth';
import { createPortal } from 'react-dom';

// ============================================================================
// Status, piece S1: the read-only Status screen.
//
// Matches the Status prototype: "Updates from your centre", the My status row,
// RECENT UPDATES and VIEWED. Every number here is server data: the screen
// renders what GET /api/student/chat/status/overview returned and invents
// nothing. The instant-open last-good copy opens the screen on old data while
// a fresh sync runs behind it, with no loading screen. Text posting (S2), the
// viewer (S3) and media statuses (S4) are built on top of it.
// ============================================================================

interface StatusEntry {
  uid: string;
  name: string;
  username: string;
  centreId?: string;
  avatar?: string;
  // How many live updates this person has up in the feed (more than one
  // when they posted several today); shown on the row as a small count.
  count?: number;
  statusId: string;
  kind: string;
  at: number;
  expiresAt: number;
  text: string;
  bg?: string;
  photoUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  durationSeconds?: number;
}

interface StatusReply {
  uid: string;
  name: string;
  username: string;
  avatar?: string;
  text: string;
  at: number;
  replyId?: string;
}

interface ViewerPerson {
  uid: string;
  name: string;
  username: string;
  avatar?: string;
  at: number;
}

interface ViewerStatus {
  // Batch 161: the owner locked messaging to Nobody, so replies on their
  // statuses are switched off (loves stay open).
  repliesLocked?: boolean;
  statusId: string;
  kind: string;
  at: number;
  expiresAt: number;
  text: string;
  bg?: string;
  photoUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  durationSeconds?: number;
  views?: number;
  replyCount?: number;
  replies?: StatusReply[];
  viewers?: ViewerPerson[];
  loves?: ViewerPerson[];
  lovedByMe?: boolean;
}

interface StatusOverview {
  ok: boolean;
  enabled: boolean;
  settings?: {
    allowText: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowMusic: boolean;
    allowReplies: boolean;
    lastsHours: number;
    statusesPerDay: number;
    maxTextChars: number;
    maxVideoSeconds: number;
    maxVideoMb: number;
    maxAudioMb: number;
    photoMaxKb: number;
    // Direct-upload details served with the overview so the composer can
    // start uploading the moment Share is tapped (no extra round trip).
    upload?: { cloud: string; preset: string; folder: string };
  };
  me?: {
    name: string;
    username: string;
    avatar?: string;
    latest: {
      statusId: string; kind: string; at: number; expiresAt: number; text: string;
      photoUrl?: string; videoUrl?: string; audioUrl?: string; durationSeconds?: number;
      centreId?: string;
      // The author's tracking numbers for their own latest update.
      views?: number; replyCount?: number;
    } | null;
  };
  recent?: StatusEntry[];
  viewed?: StatusEntry[];
  // The caller's own live updates, one entry each, with their own permanent
  // seen and reply counts straight from the server.
  mine?: MineEntry[];
}

interface MineEntry {
  statusId: string;
  kind: string;
  at: number;
  expiresAt: number;
  text: string;
  bg?: string;
  photoUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  durationSeconds?: number;
  centreId?: string;
  avatar?: string;
  views?: number;
  replyCount?: number;
}

function initials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const made = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('');
  return made || '?';
}

/** Timestamp labels in the prototype's voice: "12 minutes ago" for fresh
 *  ones, "Today, 8:40 AM" earlier the same day, then "Yesterday" and a short
 *  date. Computed from the status's own stored time, never invented. */
function statusTimeLabel(at: number, now = Date.now()): string {
  if (!Number.isFinite(at) || at <= 0) return '';
  const d = new Date(at);
  const age = now - at;
  if (age < 60 * 60 * 1000) {
    const m = Math.max(1, Math.floor(age / 60000));
    return `${m} minute${m === 1 ? '' : 's'} ago`;
  }
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(d)) / 86400000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Escape closes any status overlay, matching the fan menu's Escape behaviour. */
function useEscape(onEscape: () => void) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEscape]);
}

/** While a full-screen status overlay is open the page behind it must not
 *  scroll: the overlay locks the body, so a drag on the overlay never moves
 *  the list underneath. */
function useLockBodyScroll() {
  React.useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
}

/** Renders its children at the top of the document, outside every scroll and
 *  stacking context of the app shell, so a status overlay always covers the
 *  whole screen, bottom nav included. */
export const Overlay: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  createPortal(<>{children}</>, document.body);

/** The composer's background palette. This is screen furniture, not data:
 *  the update itself stores whichever colour was picked, and the settings
 *  (not this list) decide every limit. */
const STATUS_BG = [
  '#0F172A', '#7C3AED', '#2563EB', '#059669',
  '#CA8A04', '#DB2777', '#EA580C', '#0F766E',
];

/** A small preview of what an update holds, for the circles: the photo
 *  itself, a video frame, a music note, or the post's own background
 *  colour for text. */
const StatusThumb: React.FC<{ kind: string; photoUrl?: string; videoUrl?: string; bg?: string }> = ({ kind, photoUrl, videoUrl, bg }) => {
  if (kind === 'photo' && photoUrl) {
    return <img src={photoUrl} alt="" loading="lazy" className="w-full h-full object-cover" />;
  }
  if (kind === 'video' && videoUrl) {
    // Batch 246: cards show the video's first frame as a still poster
    // (kilobytes, instant) instead of a video element the phone must
    // download before anything shows.
    const poster = statusVideoPoster(videoUrl);
    if (poster) {
      return <img src={poster} alt="" loading="lazy" className="w-full h-full object-cover" />;
    }
    return (
      <video
        src={videoUrl.includes('#') ? videoUrl : `${videoUrl}#t=0.1`}
        preload="metadata"
        muted
        playsInline
        tabIndex={-1}
        aria-hidden="true"
        className="w-full h-full object-cover pointer-events-none"
      />
    );
  }
  if (kind === 'music') return <Music className="w-5 h-5" />;
  // A text update's icon is the exact background colour the poster picked
  // for it; the letter pair is gone.
  return <span className="w-full h-full rounded-full" style={{ backgroundColor: bg || '#334155' }} />;
};

/** The short word for an update's kind on the My status rows. Text rows
 *  show a snippet of the words instead. */
function statusKindWord(kind: string): string {
  if (kind === 'photo') return 'Photo';
  if (kind === 'video') return 'Video';
  if (kind === 'music') return 'Music';
  return 'Text';
}

function bgLuminance(hex: string): number {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export const TextComposer: React.FC<{
  call: (path: string, opts?: any) => Promise<any>;
  settings: NonNullable<StatusOverview['settings']>;
  onClose: () => void;
  onPosted: (status: Record<string, any>) => void;
}> = ({ call, settings, onClose, onPosted }) => {
  useEscape(onClose);
  const [bg, setBg] = useState(STATUS_BG[0]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const share = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      const d = await call('', { method: 'POST', body: { kind: 'text', text: text.trim(), bg } });
      if (d && d.ok && d.status) onPosted(d.status);
      else throw new Error(String(d?.error || 'The update could not be shared. Try again.'));
    } catch (e: any) {
      setErr(String(e?.message || 'The update could not be shared. Try again.'));
      setBusy(false);
    }
  };

  const dark = bgLuminance(bg) < 0.5;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ backgroundColor: bg }}
      role="dialog"
      aria-modal="true"
      aria-label="Add a text status"
    >
      <div className="flex items-center justify-between p-4">
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-95 transition"
          style={{ color: dark ? '#FFFFFF' : '#0F172A', backgroundColor: dark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.08)' }}
          aria-label="Discard update"
        >
          <X className="w-4 h-4" />
        </button>
        <button
          onClick={share}
          disabled={!text.trim() || busy}
          className="px-5 h-9 rounded-xl font-black text-sm active:scale-95 transition disabled:opacity-40"
          style={{ color: dark ? '#0F172A' : '#FFFFFF', backgroundColor: dark ? '#FFFFFF' : 'rgba(255,255,255,0.25)' }}
        >
          {busy ? 'Sharing...' : 'Share'}
        </button>
      </div>
      <div className="flex-1 flex items-center justify-center px-8">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, settings.maxTextChars))}
          placeholder="Type an update"
          rows={4}
          className="w-full bg-transparent text-center text-2xl font-black tracking-tight resize-none outline-none placeholder:opacity-40"
          style={{ color: '#FFFFFF' }}
        />
      </div>
      {err && (
        <p className="px-6 pb-2 text-xs font-bold text-center" style={{ color: dark ? '#FFFFFF' : '#B91C1C' }}>{err}</p>
      )}
      <div className="p-5 pb-8 space-y-3">
        <div className="flex items-center justify-center gap-2.5">
          {STATUS_BG.map((c) => (
            <button
              key={c}
              onClick={() => setBg(c)}
              className={`w-8 h-8 rounded-full transition ${bg === c ? 'ring-2 ring-white ring-offset-2 ring-offset-transparent' : ''}`}
              style={{ backgroundColor: c, outline: bg === c ? `2px solid ${dark ? '#FFFFFF' : '#0F172A'}` : 'none', outlineOffset: '2px' }}
              aria-label={`Background ${c}`}
              aria-pressed={bg === c}
            />
          ))}
        </div>
        <p className="text-center text-[11px] font-bold" style={{ color: dark ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.5)' }}>
          {text.length}/{settings.maxTextChars}
        </p>
      </div>
    </div>
  );
};

// ============================================================================
// Status, piece S4: photo, video and music updates.
//
// One composer for all three media kinds. The stored settings decide every
// limit and the screen only reads them: a photo is downscaled toward the
// stored photo cap, a video is refused when it runs past the stored seconds
// or megabytes, a music file past the stored megabytes. Sharing uploads the
// file through the server's own upload route and then posts the status, so
// the server sees and checks both steps.
// ============================================================================

/** Direct browser-to-hosting upload for one media file: the server hands the
 *  composer the unsigned preset details after checking the stored caps, the
 *  file goes straight to the host with a progress percentage, and only the
 *  hosted URL comes back to ride the status POST. Large videos never travel
 *  through the app's own server as base64. */
function uploadToCloudinary(
  cloud: string,
  endpoint: string,
  preset: string,
  folder: string,
  blob: Blob,
  onProgress: (pct: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('upload_preset', preset);
    form.append('folder', folder);
    form.append('file', blob);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      let data: any = null;
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { data = null; }
      if (xhr.status >= 200 && xhr.status < 300 && data && typeof data.secure_url === 'string' && data.secure_url) {
        onProgress(100);
        resolve(String(data.secure_url));
      } else {
        const msg = String(data?.error?.message || '');
        reject(new Error(
          msg
            ? `The upload was refused: ${msg}`
            : 'The upload could not be completed. Try again.'
        ));
      }
    };
    xhr.onerror = () => reject(new Error('The upload did not go through. Check your connection and try again.'));
    xhr.send(form);
  });
}

export const MediaComposer: React.FC<{
  kind: 'photo' | 'video' | 'music';
  file: File;
  call: (path: string, opts?: any) => Promise<any>;
  settings: NonNullable<StatusOverview['settings']>;
  onClose: () => void;
  onPosted: (status: Record<string, any>) => void;
}> = ({ kind, file, call, settings, onClose, onPosted }) => {
  useEscape(onClose);
  const [preview, setPreview] = useState('');
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fatal, setFatal] = useState('');
  const [progress, setProgress] = useState(0);
  const durationRef = React.useRef(0);
  const previewVideoRef = React.useRef<HTMLVideoElement>(null);
  // The preview plays on its own with no player chrome: no play button, no
  // download control, nothing. A tap is the only control, pausing or
  // resuming. When the phone refuses sound before a tap the preview starts
  // silent instead of stalling on the first frame.
  React.useEffect(() => {
    if (kind !== 'video' || !preview) return;
    const el = previewVideoRef.current;
    if (!el) return;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        el.muted = true;
        el.play().catch(() => undefined);
      });
    }
  }, [preview, kind]);

  useEffect(() => {
    if (kind === 'photo') {
      // Same downscale the chat composer uses: long edge 1400px, then a
      // quality loop toward the stored photo cap in KB.
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const capBytes = Math.max(10, settings.photoMaxKb) * 1024;
          // Any photo shares: shrink the long edge step by step until even the
          // lowest quality step fits under the stored cap, so no picture is
          // ever refused and no size notice is ever shown.
          let out = '';
          for (const max of [1400, 1000, 700, 500, 350, 250]) {
            const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || max) * scale));
            const h = Math.max(1, Math.round((img.height || max) * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) { setFatal('That photo could not be read. Try another.'); return; }
            ctx.drawImage(img, 0, 0, w, h);
            let q = 0.82;
            out = canvas.toDataURL('image/jpeg', q);
            while (out.length * 0.75 > capBytes && q > 0.35) { q -= 0.15; out = canvas.toDataURL('image/jpeg', q); }
            if (out.length * 0.75 <= capBytes) break;
          }
          setPreview(out);
          setReady(true);
        };
        img.onerror = () => setFatal('That photo could not be read. Try another.');
        img.src = String(reader.result || '');
      };
      reader.onerror = () => setFatal('That photo could not be read. Try another.');
      reader.readAsDataURL(file);
      return;
    }
    if (kind === 'video') {
      if (file.size > settings.maxVideoMb * 1024 * 1024) {
        setFatal('That video could not be shared. Try a shorter one.');
        return;
      }
      const url = URL.createObjectURL(file);
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        const dur = Math.round(probe.duration || 0);
        if (dur <= 0) { URL.revokeObjectURL(url); setFatal('That video could not be read. Try another.'); return; }
        if (dur > settings.maxVideoSeconds) {
          URL.revokeObjectURL(url);
          setFatal('That video is too long to share here.');
          return;
        }
        durationRef.current = dur;
        setPreview(url);
        setReady(true);
      };
      probe.onerror = () => { URL.revokeObjectURL(url); setFatal('That video could not be read. Try another.'); };
      probe.src = url;
      return () => {
        URL.revokeObjectURL(url);
      };
    }
    // Music: an audio file on a colour background.
    if (file.size > settings.maxAudioMb * 1024 * 1024) {
      setFatal('That music file could not be shared. Try a smaller one.');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    setReady(true);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [kind, file, settings]);

  const share = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setErr('');
    setProgress(0);
    try {
      // The file that actually posts: photos as the downscaled copy, video and
      // music exactly as picked.
      const blob: Blob = kind === 'photo' ? await (await fetch(preview)).blob() : file;
      // Upload config comes with the overview, so the upload starts the
      // moment Share is tapped; the server-side route stays as the fallback
      // and re-checks the same stored limits when the overview had none.
      let cfg: any = settings.upload && settings.upload.cloud && settings.upload.preset
        ? { ok: true, ...settings.upload, endpoint: kind === 'photo' ? 'image' : 'video' }
        : null;
      if (!cfg) {
        cfg = await call('/upload-config', {
          method: 'POST',
          body: {
            kind,
            sizeBytes: blob.size,
            durationSeconds: kind === 'video' ? durationRef.current : undefined,
          },
        });
      }
      if (!(cfg && cfg.ok && cfg.cloud && cfg.preset)) {
        throw new Error(String(cfg?.error || 'The upload could not be started. Try again.'));
      }
      const url = await uploadToCloudinary(
        String(cfg.cloud),
        String(cfg.endpoint || (kind === 'photo' ? 'image' : 'video')),
        String(cfg.preset),
        String(cfg.folder || 'tos/status'),
        blob,
        setProgress,
      );
      const post = await call('', {
        method: 'POST',
        body: {
          kind,
          url,
          text: caption.trim() || undefined,
          durationSeconds: kind === 'video' ? durationRef.current : undefined,
          bg: kind === 'music' ? '#7C3AED' : undefined,
        },
      });
      if (post && post.ok && post.status) onPosted(post.status);
      else throw new Error(String(post?.error || 'The update could not be shared. Try again.'));
    } catch (e: any) {
      const msg = String(e?.message || '');
      setErr(
        msg.startsWith('Failed to fetch')
          ? 'The upload did not go through. If the file is large, try a smaller one.'
          : msg || 'The update could not be shared. Try again.'
      );
      setBusy(false);
    }
  };

  const bg = kind === 'music' ? '#7C3AED' : '#0F172A';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ backgroundColor: bg }}
      role="dialog"
      aria-modal="true"
      aria-label={kind === 'photo' ? 'Add a photo status' : kind === 'video' ? 'Add a video status' : 'Add a music status'}
    >
      <div className="flex items-center justify-between p-4">
        <button
          onClick={onClose}
          disabled={busy}
          className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-95 transition disabled:opacity-40"
          style={{ color: '#FFFFFF', backgroundColor: 'rgba(255,255,255,0.15)' }}
          aria-label="Discard update"
        >
          <X className="w-4 h-4" />
        </button>
        <button
          onClick={share}
          disabled={!ready || busy}
          className="px-5 h-9 rounded-xl font-black text-sm active:scale-95 transition disabled:opacity-40"
          style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}
        >
          {busy ? (progress > 0 && progress < 100 ? `Uploading ${progress}%...` : 'Sharing...') : 'Share'}
        </button>
      </div>
      <div className="flex-1 flex items-center justify-center px-6 min-h-0">
        {fatal ? (
          <div className="text-center space-y-3">
            <p className="text-sm font-bold" style={{ color: '#FFFFFF' }}>{fatal}</p>
            <button
              onClick={onClose}
              className="px-4 h-9 rounded-xl font-black text-sm active:scale-95 transition"
              style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}
            >
              Back
            </button>
          </div>
        ) : kind === 'photo' && preview ? (
          <img src={preview} alt="Status preview" className="max-h-full max-w-full rounded-2xl object-contain" />
        ) : kind === 'video' && preview ? (
          <video
            ref={previewVideoRef}
            src={preview}
            playsInline
            onClick={() => {
              const el = previewVideoRef.current;
              if (!el) return;
              if (el.paused) el.play().catch(() => undefined);
              else el.pause();
            }}
            className="max-h-full max-w-full rounded-2xl cursor-pointer"
          />
        ) : kind === 'music' ? (
          <div className="w-full max-w-sm rounded-3xl p-6 space-y-4" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
            <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}>
              <Music className="w-8 h-8 text-white" />
            </div>
            <p className="text-sm font-black text-white text-center truncate">{file.name}</p>
            {preview && <audio src={preview} controls className="w-full" />}
          </div>
        ) : (
          <p className="text-sm font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>Preparing...</p>
        )}
      </div>
      {err && (
        <p className="px-6 pb-2 text-xs font-bold text-center" style={{ color: '#FCA5A5' }}>{err}</p>
      )}
      <div className="p-5 pb-8">
        <input
          value={caption}
          onChange={(e) => setCaption(e.target.value.slice(0, settings.maxTextChars))}
          placeholder="Add a caption (optional)"
          className="w-full h-11 rounded-full px-4 text-sm font-medium outline-none"
          style={{ color: '#FFFFFF', backgroundColor: 'rgba(255,255,255,0.15)' }}
        />
        <p className="text-center text-[11px] font-bold mt-2" style={{ color: 'rgba(255,255,255,0.6)' }}>
          {caption.length}/{settings.maxTextChars}
        </p>
      </div>
    </div>
  );
};

// ============================================================================
// Status, piece S3: the full-screen status viewer.
//
// One person's statuses, one at a time, with tap-through navigation and the
// stored settings deciding what the viewer may do: replies appear only when
// allowReplies is on, and every view a non-owner makes is marked seen on the
// server. The owner's own viewer instead shows who has seen it and the
// replies, since replying to yourself makes no sense.
// ============================================================================

export const StatusViewer: React.FC<{
  person: { uid: string; name: string; username: string; avatar?: string; centreId?: string };
  mine: boolean;
  call: (path: string, opts?: any) => Promise<any>;
  settings: NonNullable<StatusOverview['settings']>;
  onClose: () => void;
  onSeenUpdate: (ownerUid: string, statusId: string) => void;
  // When the owner opens one specific update of theirs from the My status
  // list, the viewer starts on that update instead of the first one.
  startStatusId?: string;
  // The updates as the status page already holds them, so the viewer paints
  // the moment it is tapped instead of waiting on the network.
  seed?: ViewerStatus[];
}> = ({ person, mine, call, settings, onClose, onSeenUpdate, startStatusId, seed }) => {
  useEscape(onClose);
  useLockBodyScroll();
  const [statuses, setStatuses] = useState<ViewerStatus[] | null>(seed && seed.length ? seed : null);
  // Batch 236: the viewer is anchored to the update it is showing by the
  // update's id, never by its position in the list. When the person's full
  // list arrives after the open, the viewer stays on exactly the update it
  // was showing instead of shuffling to wherever that update now sits.
  const [currentId, setCurrentId] = useState<string | null>(() => {
    if (startStatusId && seed && seed.length) {
      const at = seed.findIndex((x: ViewerStatus) => x.statusId === startStatusId);
      if (at >= 0) return seed[at].statusId;
    }
    return seed && seed.length ? seed[0].statusId : null;
  });
  // Batch 238: the pick happens once, at open. The overview carries every
  // live update the person has up, so the seed is the whole list and the
  // first-unseen pick made in openViewer is on complete information. The
  // viewer never moves again after that: when the /user fetch lands it only
  // refreshes replies and seen counts, and the id anchor holds the update
  // that is showing exactly where it is.
  const idx = statuses ? statuses.findIndex((s) => s.statusId === currentId) : -1;
  const statusesRef = React.useRef<ViewerStatus[] | null>(statuses);
  const currentIdRef = React.useRef<string | null>(currentId);
  React.useEffect(() => { statusesRef.current = statuses; }, [statuses]);
  React.useEffect(() => { currentIdRef.current = currentId; }, [currentId]);
  const [err, setErr] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNote, setReplyNote] = useState('');
  // Batch 161: the owner's privacy choice can switch replies off on their
  // statuses; the payload says so and the reply box locks. Batch 278: the
  // lock starts ON and resets when the viewer moves to the next person, so
  // a status whose owner allows replies never flashes the Comment button
  // for a split second before the owner's settings land - the action bar
  // paints the love button alone and Comment joins only when the settings
  // say it may.
  // Batch 282: start from the last known value for this owner when the
  // viewer has opened them before, so the action bar is right immediately; a
  // first-ever open still starts locked (batch 278) and the fetch decides.
  const [repliesLocked, setRepliesLocked] = useState<boolean>(() => {
    const known = statusLockCache.get(person.uid);
    return typeof known === 'boolean' ? !mine && known : true;
  });
  const seenFired = React.useRef<Set<string>>(new Set());
  const [ownerSheet, setOwnerSheet] = useState<'viewers' | 'replies' | null>(null);
  // Batch 228: the reply box opens through the Comment button now, and a
  // profile photo that fails to load falls back to the initials disc.
  const [replyOpen, setReplyOpen] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  React.useEffect(() => { setAvatarBroken(false); }, [person.uid, person.avatar]);

  // While an owner sheet (who saw it / replies and loves) is open, or the
  // reply box is open because the user is writing a reply, the update holds
  // still: the white progress line stops and a playing video pauses, and
  // both resume when the sheet closes. Batch 280: the reply box joins the
  // pause, and the line only moves again once the reply has actually been
  // sent (the box closes on send) or the user backs out of it.
  React.useEffect(() => {
    if (ownerSheet || replyOpen) {
      pausedRef.current = true;
      videoRef.current?.pause();
    } else {
      pausedRef.current = false;
      if (current?.kind === 'video') playVideo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerSheet, replyOpen]);

  useEffect(() => {
    let alive = true;
    // Batch 278: start locked for the new person; the fetch decides.
    // Batch 282: unless this person's lock is already known, then start right.
    const knownLock = statusLockCache.get(person.uid);
    setRepliesLocked(typeof knownLock === 'boolean' ? !mine && knownLock : true);
    call(`/user/${encodeURIComponent(person.uid)}${person.centreId ? `?centreId=${encodeURIComponent(person.centreId)}` : ''}`)
      .then((d: any) => {
        if (!alive) return;
        if (d && d.ok) {
          statusLockCache.set(person.uid, !!d.repliesLocked);
          setRepliesLocked(!mine && !!d.repliesLocked);
          const list = Array.isArray(d.statuses) ? d.statuses : [];
          // Merge into what is already on screen instead of replacing it:
          // the viewer never jumps back or re-shuffles while the replies
          // and seen counts finish loading. The shown update is anchored by
          // its id, so the re-sort cannot move the viewer off it.
          const prev = statusesRef.current;
          const merged: ViewerStatus[] = !prev || prev.length === 0
            ? (list as ViewerStatus[])
            : (() => {
                const byId = new Map<string, ViewerStatus>(
                  list.map((x: ViewerStatus): [string, ViewerStatus] => [x.statusId, x]),
                );
                const known = new Set(prev.map((st) => st.statusId));
                const out = prev.map((st) => {
                  const upd = byId.get(st.statusId);
                  return upd ? { ...st, ...upd } : st;
                });
                for (const st of list) if (!known.has(st.statusId)) out.push(st);
                out.sort((a, b) => a.at - b.at);
                return out;
              })();
          setStatuses(merged);
          if (!seed || !seed.length) {
            if (startStatusId) {
              const at = merged.findIndex((x: ViewerStatus) => x.statusId === startStatusId);
              if (at >= 0) setCurrentId(merged[at].statusId);
            }
          }
        } else setErr(String(d?.error || 'The status could not load. Try again.'));
      })
      .catch(() => {
        if (alive) setErr('The status could not load. Try again.');
      });
    return () => {
      alive = false;
    };
  }, [person.uid]);

  const current: ViewerStatus | null = statuses && idx >= 0 && idx < statuses.length ? statuses[idx] : null;

  // Marking seen: fire once per status the moment it is on screen. Errors are
  // ignored here on purpose; the next overview refresh settles the row's
  // place, and a missed ping only means the row stays RECENT.
  useEffect(() => {
    if (!current || mine) return;
    if (seenFired.current.has(current.statusId)) return;
    seenFired.current.add(current.statusId);
    onSeenUpdate(person.uid, current.statusId);
    call(`/seen${person.centreId ? `?centreId=${encodeURIComponent(person.centreId)}` : ''}`, {
      method: 'POST',
      body: { ownerUid: person.uid, statusId: current.statusId },
    }).catch(() => undefined);
  }, [current, mine, person.uid, onSeenUpdate]);

  const [lovingBusy, setLovingBusy] = useState(false);
  const toggleLove = async () => {
    if (!current || lovingBusy) return;
    const wasLoved = !!current.lovedByMe;
    setLovingBusy(true);
    setStatuses((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], lovedByMe: !wasLoved };
      return next;
    });
    try {
      const d = await call(`/love${person.centreId ? `?centreId=${encodeURIComponent(person.centreId)}` : ''}`, {
        method: 'POST',
        body: { ownerUid: person.uid, statusId: current.statusId },
      });
      if (!(d && d.ok)) throw new Error(String(d?.error || 'Could not love that. Try again.'));
    } catch (e: any) {
      setStatuses((prev) => {
        if (!prev) return prev;
        const next = [...prev];
        next[idx] = { ...next[idx], lovedByMe: wasLoved };
        return next;
      });
      setErr(String(e?.message || 'Could not love that. Try again.'));
    } finally {
      setLovingBusy(false);
    }
  };

  const sendReply = async () => {
    if (!replyText.trim() || replyBusy || !current) return;
    setReplyBusy(true);
    setErr('');
    try {
      const d = await call(`/reply${person.centreId ? `?centreId=${encodeURIComponent(person.centreId)}` : ''}`, {
        method: 'POST',
        body: { ownerUid: person.uid, statusId: current.statusId, text: replyText.trim() },
      });
      if (d && d.ok && d.reply) {
        setStatuses((prev) => {
          if (!prev) return prev;
          const next = [...prev];
          next[idx] = { ...next[idx], replies: [d.reply, ...(next[idx].replies || [])] };
          return next;
        });
        setReplyText('');
        setReplyNote('Reply sent');
        replyInputRef.current?.blur();
        // Batch 280: the box closes the moment the reply is out, so the
        // white line starts moving again exactly then.
        setReplyOpen(false);
        window.setTimeout(() => setReplyNote(''), 2500);
      } else {
        throw new Error(String(d?.error || 'The reply could not be sent. Try again.'));
      }
    } catch (e: any) {
      setErr(String(e?.message || 'The reply could not be sent. Try again.'));
    } finally {
      setReplyBusy(false);
    }
  };

  // Batch 228: the two viewer actions are big white circles with real
  // shadows, so they read clearly over any photo or colour background.
  const loveButton = (
    <button
      onClick={toggleLove}
      disabled={lovingBusy}
      aria-label={current?.lovedByMe ? 'Remove your love' : 'Love this update'}
      className="relative w-14 h-14 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition shrink-0 disabled:opacity-50"
    >
      <Heart className={`w-6 h-6 ${current?.lovedByMe ? 'text-red-500 fill-red-500' : 'text-[#0F172A]'}`} />
      {current && (current.loves || []).length > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[9px] font-black flex items-center justify-center">
          {(current.loves || []).length}
        </span>
      )}
    </button>
  );

  const bg =
    current && (current.kind === 'text' || current.kind === 'music') && /^#[0-9a-fA-F]{6}$/.test(String(current.bg || ''))
      ? String(current.bg)
      : '#0F172A';
  const dark = bgLuminance(bg) < 0.5;
  const total = statuses?.length || 0;

  // WhatsApp-style playback: the thin line at the top fills by itself and the
  // viewer moves to the next update when it fills; touching and holding the
  // update pauses it until the finger lifts. Video and music run on their own
  // clock instead and move on when the media ends. The end of the last update
  // closes the viewer, the way a status viewer closes itself.
  const [tick, setTick] = useState(0);
  const pausedRef = React.useRef(false);
  const replyInputRef = React.useRef<HTMLInputElement>(null);
  // Video updates play with their sound on. If the phone's autoplay rule
  // refuses sound before a tap, the update falls back to silent and the
  // sound button in the corner brings the sound back with one tap.
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [vidMuted, setVidMuted] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  // Batch 236: a video that cannot be fetched or played says so instead of
  // spinning forever, and a slow one admits it is still loading.
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoSlow, setVideoSlow] = useState(false);
  // Batch 251: the playback ladder. The compressed copy is tried first and
  // the stored original is the step-down before the failure message.
  const [videoSrcIdx, setVideoSrcIdx] = useState(0);
  React.useEffect(() => {
    setVidMuted(false);
    setMediaLoaded(false);
    setVideoFailed(false);
    setVideoSlow(false);
    setVideoSrcIdx(0);
  }, [current?.statusId]);
  React.useEffect(() => {
    if (!current || current.kind !== 'video' || mediaLoaded) return;
    const t = window.setTimeout(() => setVideoSlow(true), 8000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.statusId, mediaLoaded]);
  const mediaUrl = current
    ? current.kind === 'photo'
      ? current.photoUrl
      : current.kind === 'video'
        ? current.videoUrl
        : null
    : null;
  const mediaReady = !mediaUrl || mediaLoaded;
  // Batch 251: the ladder of playback addresses for the current video.
  const videoSources = current && current.videoUrl ? statusVideoSources(current.videoUrl) : [];
  const videoSrc = videoSources.length ? videoSources[Math.min(videoSrcIdx, videoSources.length - 1)] : '';
  const playVideo = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = vidMuted;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        setVidMuted(true);
        const el2 = videoRef.current;
        if (el2) {
          el2.muted = true;
          el2.play().catch(() => undefined);
        }
      });
    }
  };
  const toggleVideoSound = () => {
    const next = !vidMuted;
    setVidMuted(next);
    const el = videoRef.current;
    if (el) {
      el.muted = next;
      el.play().catch(() => undefined);
    }
  };
  // Swiping up on the update is the reply gesture for every status: it
  // opens (focuses) the reply box, the same move a reel uses.
  const swipeStartY = React.useRef(0);
  const swipeStartX = React.useRef(0);
  const swipeFired = React.useRef(false);
  const replyTouchOpen = () => {
    if (mine || !settings.allowReplies) return;
    replyInputRef.current?.focus();
  };
  const advance = (n: number) => {
    if (idx + n >= total) onClose();
    else {
      setCurrentId(statuses && statuses[idx + n] ? statuses[idx + n].statusId : null);
      setTick(0);
      pausedRef.current = false;
    }
  };
  // Video and music carry their own clock: every playback tick moves the
  // white line by how far the media actually is, instead of the line
  // standing still while the media plays.
  const mediaTime = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const el = e.currentTarget;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    setTick(Math.min(1000, Math.round((el.currentTime / el.duration) * 1000)));
  };
  // Batch 280: the owner found the clock too quick, so every kind runs a
  // step slower now: photos seven seconds, text at least five and a half
  // scaled by its length, videos still on their own media clock.
  const displayMs = (st: ViewerStatus | null): number => {
    if (!st) return 7000;
    if (st.kind === 'text') return Math.min(12000, Math.max(5500, 3000 + (st.text || '').length * 50));
    if (st.kind === 'photo') return 7000;
    return 0;
  };
  // Restart the white line only when the update itself changes, never when
  // the seen and reply counts load late: the line must never run backwards.
  const idsKey = statuses ? statuses.map((st) => st.statusId).join('|') : '';
  React.useEffect(() => {
    const cur = statuses && idx < statuses.length ? statuses[idx] : null;
    if (!cur) return;
    const ms = displayMs(cur);
    if (ms <= 0) return; // video and music advance when the media ends
    setTick(0);
    let acc = 0;
    let last = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      if (!pausedRef.current) acc += now - last;
      last = now;
      setTick(Math.min(1000, Math.round((acc / ms) * 1000)));
      if (acc >= ms) {
        window.clearInterval(id);
        advance(1);
      }
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, idsKey]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col select-none"
      style={{ backgroundColor: bg, userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      role="dialog"
      aria-modal="true"
      aria-label={`${person.name || person.username}'s status`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top bar: close, who, when, and the tap-through dots. */}
      <div className="p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            {person.avatar && !avatarBroken ? (
              <img src={person.avatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" onError={() => setAvatarBroken(true)} />
            ) : (
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-black shrink-0"
                style={{ color: dark ? '#FFFFFF' : '#0F172A', backgroundColor: dark ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.08)' }}
              >
                {initials(person.name || person.username)}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-black truncate" style={{ color: '#FFFFFF' }}>
                {mine ? 'My status' : person.name || (person.username ? `@${person.username}` : 'Student')}
              </p>
              <p className="text-[11px] font-medium truncate" style={{ color: 'rgba(255,255,255,0.75)' }}>
                {current ? statusTimeLabel(current.at) : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {current?.kind === 'video' && (
              <button
                onClick={toggleVideoSound}
                className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-95 transition shrink-0"
                style={{ color: dark ? '#FFFFFF' : '#0F172A', backgroundColor: dark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.08)' }}
                aria-label={vidMuted ? 'Turn the sound on' : 'Turn the sound off'}
              >
                {vidMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            )}
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-95 transition shrink-0"
              style={{ color: dark ? '#FFFFFF' : '#0F172A', backgroundColor: dark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.08)' }}
              aria-label="Close status"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {total > 0 && (
          <div className="flex items-center gap-1">
            {statuses!.map((st, i) => (
              <div
                key={st.statusId}
                className="h-1 flex-1 rounded-full overflow-hidden"
                style={{ backgroundColor: dark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.15)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: i < idx ? '100%' : i === idx ? `${Math.min(100, (tick / 1000) * 100)}%` : '0%',
                    backgroundColor: dark ? '#FFFFFF' : '#0F172A',
                    transition: 'width 100ms linear',
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* The update itself, with tap-through when there is more than one.
          Holding a finger on it pauses the progress line until it lifts. */}
      <div
        className="flex-1 flex items-center justify-center px-8 relative"
        onPointerDown={() => {
          pausedRef.current = true;
          if (current?.kind === 'video' && videoRef.current) videoRef.current.pause();
        }}
        onPointerUp={() => {
          if (!ownerSheet && !replyOpen) {
            pausedRef.current = false;
            if (current?.kind === 'video') playVideo();
          }
        }}
        onPointerLeave={() => {
          if (!ownerSheet && !replyOpen) {
            pausedRef.current = false;
            if (current?.kind === 'video') playVideo();
          }
        }}
        onPointerCancel={() => {
          if (!ownerSheet && !replyOpen) {
            pausedRef.current = false;
            if (current?.kind === 'video') playVideo();
          }
        }}
        onTouchStart={(e) => {
          swipeStartY.current = e.touches[0]?.clientY || 0;
          swipeStartX.current = e.touches[0]?.clientX || 0;
          swipeFired.current = false;
        }}
        onTouchMove={(e) => {
          if (swipeFired.current) return;
          const y = e.touches[0]?.clientY || 0;
          const x = e.touches[0]?.clientX || 0;
          // A downward drag past the threshold closes the viewer, the way a
          // WhatsApp status is dismissed; it must be clearly vertical so a
          // sideways drag still moves between updates.
          if (y - swipeStartY.current > 90 && y - swipeStartY.current > Math.abs(x - swipeStartX.current)) {
            swipeFired.current = true;
            onClose();
            return;
          }
          if (swipeStartY.current - y > 60) {
            swipeFired.current = true;
            replyTouchOpen();
          }
        }}
        onTouchEnd={() => { swipeFired.current = false; }}
        onTouchCancel={() => { swipeFired.current = false; }}
      >
        {current && current.kind === 'text' && (
          <p className="text-center text-2xl font-black tracking-tight" style={{ color: '#FFFFFF' }}>
            {current.text}
          </p>
        )}
        {current && current.kind === 'photo' && current.photoUrl && (
          <>
            <img
              src={current.photoUrl}
              alt="Status"
              draggable={false}
              onLoad={() => setMediaLoaded(true)}
              onError={() => setMediaLoaded(true)}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            {!mediaReady && (
              <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: dark ? 'rgba(255,255,255,0.8)' : 'rgba(15,23,42,0.6)' }} />
              </span>
            )}
          </>
        )}
        {current && current.kind === 'video' && current.videoUrl && (
          <video
            key={`${current.statusId}-${videoSrcIdx}`}
            ref={videoRef}
            src={videoSrc}
            poster={statusVideoPoster(current.videoUrl)}
            autoPlay
            playsInline
            preload="auto"
            muted={vidMuted}
            className="absolute inset-0 w-full h-full object-cover"
            onLoadedMetadata={playVideo}
            onCanPlay={() => setMediaLoaded(true)}
            onLoadedData={() => setMediaLoaded(true)}
            onError={() => { if (videoSrcIdx < videoSources.length - 1) setVideoSrcIdx(videoSrcIdx + 1); else setVideoFailed(true); }}
            onTimeUpdate={mediaTime}
            onEnded={() => advance(1)}
          />
        )}
        {current && current.kind === 'video' && current.videoUrl && !mediaReady && !videoFailed && (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Loader2 className="w-6 h-6 animate-spin text-white/80" />
            {videoSlow && (
              <span className="text-[11px] font-bold text-white/80">The video is still loading...</span>
            )}
          </span>
        )}
        {current && current.kind === 'video' && current.videoUrl && videoFailed && (
          <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="rounded-2xl px-4 py-2 text-xs font-bold text-white" style={{ backgroundColor: 'rgba(15,23,42,0.55)' }}>
              This video could not be played.
            </span>
          </span>
        )}
        {current && current.kind === 'music' && current.audioUrl && (
          <div className="w-full max-w-sm rounded-3xl p-6 space-y-4" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
            <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}>
              <Music className="w-8 h-8 text-white" />
            </div>
            <audio src={current.audioUrl} controls className="w-full" onEnded={() => advance(1)} />
          </div>
        )}
        {total > 1 && (
          <>
            {idx > 0 && (
              <button
                onClick={() => { if (statuses && idx > 0) { setCurrentId(statuses[idx - 1].statusId); } }}
                className="absolute left-0 top-0 bottom-0 w-1/4"
                aria-label="Previous update"
              />
            )}
            {idx < total - 1 && (
              <button
                onClick={() => { if (statuses && idx + 1 < total) { setCurrentId(statuses[idx + 1].statusId); } }}
                className="absolute right-0 top-0 bottom-0 w-1/4"
                aria-label="Next update"
              />
            )}
          </>
        )}
        {!current && statuses && statuses.length === 0 && (
          <div className="text-center space-y-2">
            <p className="text-sm font-bold" style={{ color: dark ? '#FFFFFF' : '#0F172A' }}>
              {mine ? 'You have no status up right now.' : 'This status is no longer available.'}
            </p>
            {mine && (
              <p className="text-xs font-medium" style={{ color: dark ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.55)' }}>
                The orange + button below adds one.
              </p>
            )}
          </div>
        )}
        {!statuses && !err && (
          <p className="text-center text-sm font-bold" style={{ color: dark ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.5)' }}>
            Loading...
          </p>
        )}
      </div>

      {/* Media updates can carry a caption; it rides above the bottom bar. */}
      {current && current.kind !== 'text' && current.text && (
        <div className="px-6 pb-2">
          <p
            className="mx-auto max-w-md rounded-2xl px-4 py-2 text-sm font-bold text-center"
            style={{ color: '#FFFFFF', backgroundColor: 'rgba(15,23,42,0.55)' }}
          >
            {current.text}
          </p>
        </div>
      )}

      {/* Bottom: the owner sees who has seen it and the replies; everyone
          else sees the reply box when replies are switched on. */}
      {err && (
        <p className="px-6 pb-2 text-xs font-bold text-center" style={{ color: dark ? '#FFFFFF' : '#B91C1C' }}>{err}</p>
      )}
      {mine && current && (
        <>
          <button
            onClick={() => setOwnerSheet('viewers')}
            aria-label="People who have seen this update"
            className="absolute bottom-7 left-4 w-12 h-12 rounded-full bg-white text-[#0F172A] shadow-xl flex items-center justify-center active:scale-95 transition z-10"
          >
            <Eye className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[9px] font-black flex items-center justify-center">
              {current.views || 0}
            </span>
          </button>
          <button
            onClick={() => setOwnerSheet('replies')}
            aria-label="Replies and loves on this update"
            className="absolute bottom-7 right-4 w-12 h-12 rounded-full bg-white text-[#0F172A] shadow-xl flex items-center justify-center active:scale-95 transition z-10"
          >
            <MessageCircle className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[9px] font-black flex items-center justify-center">
              {typeof current.replyCount === 'number' ? current.replyCount + (current.loves || []).length : (current.replies || []).length + (current.loves || []).length}
            </span>
          </button>
        </>
      )}
      {!mine && current && settings.allowReplies && (
        <div className="p-4 pb-8 space-y-3">
          {replyNote && (
            <p className="text-[11px] font-bold text-center" style={{ color: dark ? '#FFFFFF' : '#0F172A' }}>{replyNote}</p>
          )}
          {repliesLocked ? (
            /* Batch 278: replies are off on this update and the love button
               stands alone - no explanatory line under it. The owner's
               choice shows through what is missing, not through a caption. */
            <div className="flex flex-col items-center gap-2">{loveButton}</div>
          ) : replyOpen ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => { replyInputRef.current?.blur(); pausedRef.current = false; setReplyOpen(false); }}
                aria-label="Close the reply box"
                className="w-11 h-11 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition shrink-0"
              >
                <X className="w-5 h-5 text-[#0F172A]" />
              </button>
              <input
                ref={replyInputRef}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendReply();
                  }
                }}
                placeholder="Reply to status"
                className="flex-1 min-w-0 h-11 rounded-full px-4 text-base font-medium outline-none shadow-lg"
                style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}
              />
              <button
                onClick={sendReply}
                disabled={!replyText.trim() || replyBusy}
                className="shrink-0 px-4 h-11 rounded-full font-black text-sm active:scale-95 transition disabled:opacity-40 shadow-lg"
                style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}
              >
                {replyBusy ? 'Sending...' : 'Send'}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-6">
              {loveButton}
              <button
                onClick={() => { setReplyOpen(true); window.setTimeout(() => replyInputRef.current?.focus(), 60); }}
                aria-label="Reply to this update"
                className="relative w-14 h-14 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition shrink-0"
              >
                <MessageCircle className="w-6 h-6 text-[#0F172A]" />
                {(typeof current.replyCount === 'number' ? current.replyCount : (current.replies || []).length) > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[9px] font-black flex items-center justify-center">
                    {typeof current.replyCount === 'number' ? current.replyCount : (current.replies || []).length}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      )}
      {ownerSheet && mine && current && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 flex items-end justify-center" onClick={() => setOwnerSheet(null)}>
          <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-3 max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between shrink-0">
              <p className="text-sm font-black text-slate-900">
                {ownerSheet === 'viewers' ? `Seen by ${current.views || 0}` : 'Replies and loves'}
              </p>
              <button onClick={() => setOwnerSheet(null)} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 min-h-0">
              {ownerSheet === 'viewers' && (current.viewers || []).length === 0 && (
                <p className="text-xs text-slate-500 font-medium py-4 text-center">No one has seen it yet.</p>
              )}
              {ownerSheet === 'viewers' && (current.viewers || []).map((vp) => (
                <div key={vp.uid} className="flex items-center gap-3 py-1">
                  {vp.avatar ? (
                    <img src={vp.avatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0 border border-orange-600/30" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-orange-50 text-orange-700 border border-orange-600/30 flex items-center justify-center text-[10px] font-black shrink-0">
                      {initials(vp.name || (vp.username ? `@${vp.username}` : 'Student'))}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-slate-900 truncate">{vp.name || (vp.username ? `@${vp.username}` : 'Student')}</p>
                    {vp.username && <p className="text-[10px] text-slate-500 font-medium truncate">@{vp.username}</p>}
                  </div>
                  <p className="text-[10px] text-slate-400 font-bold shrink-0">{statusTimeLabel(vp.at)}</p>
                </div>
              ))}
              {ownerSheet === 'replies' && (() => {
                const lovedUids = new Set((current.loves || []).map((l) => l.uid));
                const rows: { key: string; name: string; username: string; avatar?: string; text: string; at: number; loved: boolean }[] = [
                  ...(current.replies || []).map((rp, i) => ({ key: `r-${rp.replyId || i}`, name: rp.name, username: rp.username, avatar: rp.avatar, text: rp.text, at: rp.at, loved: lovedUids.has(rp.uid) })),
                  ...(current.loves || []).filter((l) => !lovedUids.has(l.uid) && !(current.replies || []).some((rp) => rp.uid === l.uid)).map((l) => ({ key: `l-${l.uid}`, name: l.name, username: l.username, avatar: l.avatar, text: '', at: l.at, loved: true })),
                ];
                rows.sort((a, b) => b.at - a.at);
                if (rows.length === 0) {
                  return <p className="text-xs text-slate-500 font-medium py-4 text-center">No replies or loves yet.</p>;
                }
                return rows.map((row) => (
                  <div key={row.key} className="flex items-start gap-3 py-1.5">
                    {row.avatar ? (
                      <img src={row.avatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0 border border-orange-600/30" />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-orange-50 text-orange-700 border border-orange-600/30 flex items-center justify-center text-[10px] font-black shrink-0">
                        {initials(row.name || (row.username ? `@${row.username}` : 'Student'))}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-black text-slate-900">{row.name || (row.username ? `@${row.username}` : 'Student')}</p>
                      {row.text && <p className="text-xs text-slate-600 font-medium break-words">{row.text}</p>}
                    </div>
                    {row.loved && <Heart className="w-4 h-4 text-red-500 fill-red-500 shrink-0 mt-0.5" />}
                    <p className="text-[10px] text-slate-400 font-bold shrink-0 mt-0.5">{statusTimeLabel(row.at)}</p>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
      {!mine && current && !settings.allowReplies && (
        <div className="p-4 pb-8 flex justify-center">
          <button
            onClick={toggleLove}
            disabled={lovingBusy}
            aria-label={current.lovedByMe ? 'Remove your love' : 'Love this update'}
            className="w-12 h-12 rounded-full bg-white shadow-xl flex items-center justify-center active:scale-95 transition disabled:opacity-50"
          >
            <Heart className={`w-5 h-5 ${current.lovedByMe ? 'text-red-500 fill-red-500' : 'text-[#0F172A]'}`} />
          </button>
        </div>
      )}
    </div>
  );
};

// A helper shared by the bubbles: how the ring splits spent vs remaining.
const RING_C = 2 * Math.PI * 30;

const statusLeftLabel = (ms: number): string => {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return '<1m';
  if (m < 90) return `${m}m`;
  const h = Math.floor(m / 60);
  return h >= 24 ? '1d+' : `${h}h`;
};

const StatusBubble: React.FC<{ entry: StatusEntry; dimmed?: boolean; now: number; onPress: () => void; size?: number; showLabel?: boolean }> = ({ entry, dimmed, now, onPress, size = 56, showLabel = true }) => {
  const life = Math.max(1, entry.expiresAt - entry.at);
  const remain = Math.max(0, entry.expiresAt - now);
  if (remain <= 0) return null; // the 24h window ran out: gone at once.
  const f = Math.max(0, Math.min(1, remain / life));
  const inside = (
    <span className="w-full h-full flex items-center justify-center overflow-hidden rounded-full">
      <StatusThumb kind={entry.kind} photoUrl={entry.photoUrl} videoUrl={entry.videoUrl} bg={entry.bg} />
    </span>
  );
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={`Status, ${statusLeftLabel(remain)} left`}
      className="shrink-0 flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded-full"
    >
      <span className={`relative block ${dimmed ? 'opacity-70' : ''}`} style={{ width: size, height: size }}>
        <svg viewBox="0 0 64 64" style={{ width: size, height: size }} aria-hidden="true">
          <circle cx="32" cy="32" r="30" fill="none" stroke="#F1F5F9" strokeWidth="3.5" />
          <circle
            cx="32" cy="32" r="30" fill="none" strokeWidth="3.5"
            style={{ stroke: dimmed ? '#CBD5E1' : 'var(--brand, #EA580C)' }}
            strokeLinecap="round" strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - f)}
            transform="rotate(-90 32 32)"
          />
        </svg>
        <span className="absolute inset-[5px] rounded-full overflow-hidden bg-orange-50 text-orange-700 border border-orange-600/30 flex items-center justify-center">
          {inside}
        </span>
      </span>
      {showLabel && (
        <span className="text-[9px] font-black text-slate-500 leading-none">{statusLeftLabel(remain)}</span>
      )}
    </button>
  );
};

// Batch 248: one ring PER PERSON. Each person's own ring carries one circle
// per status they have, packed close together, and the rings line up two per
// row on the phone (three on wider screens). Tapping a circle opens that
// exact update; tapping the middle opens that person's first unseen one. The
// order is fixed by posting time and viewing only changes a circle's colour,
// never the layout. The viewer's own updates keep the rows above.
// Batch 264: the ring wears the poster's name. The name no longer sits under
// the picture in the middle: it rides a circular path around the outside of
// the whole ring, so every poster is recognisable at a glance. The name wears
// the facility colour while the person has anything unseen, ash once every
// update is seen, and the middle picture grows to fill the space the name
// left (initials only when they have no picture).
const RING_BOX = 116;
const RING_OUT = 148;
const RING_PAD = (RING_OUT - RING_BOX) / 2;
const RING_NAME_R = 64;
// The name's path: a 240-degree arc from the lower left, over the top, down
// to the lower right, so the name sits upright centred at 12 o'clock and a
// long name spills evenly down both sides. The band clears the circles'
// outer rim, so nothing ever covers the name.
const RING_MID = RING_OUT / 2;
const RING_NAME_PATH = `M ${(RING_MID - 55.4).toFixed(1)},${(RING_MID + 32).toFixed(1)} A ${RING_NAME_R},${RING_NAME_R} 0 1 1 ${(RING_MID + 55.4).toFixed(1)},${(RING_MID + 32).toFixed(1)}`;
const PersonRing: React.FC<{ group: RingGroup<StatusEntry>; now: number; onOpen: (e: StatusEntry, startStatusId?: string) => void }> = ({ group, now, onOpen }) => {
  const spots = ringLayout(group.entries.length, RING_BOX);
  const firstUnseen = group.entries.find((it) => !it.seen) || group.entries[0];
  const allSeen = !group.entries.some((it) => !it.seen);
  const pathId = `st-ring-name-${group.key.replace(/[^a-zA-Z0-9]/g, '-')}`;
  return (
    <div className="relative" style={{ width: RING_OUT, height: RING_OUT, maxWidth: '100%' }}>
      <svg viewBox={`0 0 ${RING_OUT} ${RING_OUT}`} className="absolute inset-0 w-full h-full" aria-hidden="true">
        <defs>
          <path id={pathId} d={RING_NAME_PATH} />
        </defs>
        <text textAnchor="middle" fontSize="12" fontWeight="900" letterSpacing="0.4" style={{ fill: allSeen ? '#CBD5E1' : 'var(--brand, #EA580C)' }}>
          <textPath href={`#${pathId}`} startOffset="50%">{group.name}</textPath>
        </text>
      </svg>
      <button
        type="button"
        onClick={() => onOpen(firstUnseen)}
        aria-label={`Open ${group.name}'s statuses`}
        title={group.name}
        className="absolute rounded-full flex items-center justify-center cursor-pointer focus:outline-none"
        style={{ left: RING_PAD, top: RING_PAD, width: RING_BOX, height: RING_BOX }}
      >
        {group.avatar ? (
          <img src={group.avatar} alt="" className="w-12 h-12 rounded-full object-cover shrink-0 border border-slate-200" />
        ) : (
          <div
            className="w-12 h-12 rounded-full bg-orange-50 text-orange-700 border border-orange-600/40 text-xs font-black flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            {initials(group.name)}
          </div>
        )}
      </button>
      {group.entries.map((it, i) => {
        const s = spots[i];
        return (
          <div
            key={it.statusId}
            className="absolute"
            style={{ left: s.x - s.size / 2 + RING_PAD, top: s.y - s.size / 2 + RING_PAD, width: s.size }}
          >
            <StatusBubble entry={it} dimmed={it.seen} now={now} size={s.size} showLabel={false} onPress={() => onOpen(it, it.statusId)} />
          </div>
        );
      })}
    </div>
  );
};

const StatusRing: React.FC<{ groups: RingGroup<StatusEntry>[]; onOpen: (e: StatusEntry, startStatusId?: string) => void }> = ({ groups, onOpen }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  // Expired updates leave their person's ring at once; a person whose every
  // update ran out leaves the grid entirely.
  const live = groups
    .map((g) => ({ ...g, entries: g.entries.filter((it) => it.expiresAt > now) }))
    .filter((g) => g.entries.length > 0);
  if (!live.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-1">Updates from your centre</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {live.map((g) => (
          <PersonRing key={g.key} group={g} now={now} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
};

// One component per poster: their updates sit side by side as circles inside
// the same card, the cards run horizontally, and more than fits scrolls
// sideways so nothing is ever stacked vertically.
const StatusRail: React.FC<{ label: string; groups: { key: string; name: string; username: string; avatar?: string; centreId?: string; statuses: StatusEntry[] }[]; dimmed?: boolean; onOpen: (e: StatusEntry) => void }> = ({ label, groups, dimmed, onOpen }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  // Expired updates drop out of their person's card at once; a person whose
  // every update ran out leaves the rail entirely.
  const live = groups
    .map((g) => ({ ...g, statuses: g.statuses.filter((it) => it.expiresAt > now) }))
    .filter((g) => g.statuses.length > 0);
  if (!live.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-1">{label}</p>
      <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
        {live.map((g) => (
          <div
            key={g.key}
            className={`shrink-0 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-3 ${dimmed ? 'opacity-75' : ''}`}
          >
            <div className="flex items-center gap-2 max-w-[168px]">
              {g.avatar ? (
                <img src={g.avatar} alt="" className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200" />
              ) : (
                <div
                  className={`w-7 h-7 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${dimmed ? 'bg-slate-100 text-slate-400 border border-slate-200' : 'bg-orange-50 text-orange-700 border border-orange-600/40'}`}
                  aria-hidden="true"
                >
                  {initials(g.name)}
                </div>
              )}
              <p className="text-[11px] font-black text-slate-900 truncate">{g.name}</p>
            </div>
            <div className="flex gap-2 mt-2.5">
              {g.statuses.map((st) => (
                <StatusBubble key={st.statusId} entry={st} dimmed={dimmed} now={now} onPress={() => onOpen(st)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// Batch 278: while the status page's first sync runs (and no cached copy
// exists yet) the page wears skeleton placeholders instead of a spinner or a
// premature "no updates" card, so it reads as on its way, never as empty.
const StatusSkeleton: React.FC = () => (
  <div className="space-y-5" role="status" aria-label="Loading statuses">
    <div className="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm flex items-center gap-3 animate-pulse">
      <span className="w-12 h-12 rounded-full bg-slate-200/80 shrink-0" />
      <span className="min-w-0 flex-1 space-y-2">
        <span className="block h-3 w-28 rounded bg-slate-200/80" />
        <span className="block h-2.5 w-40 rounded bg-slate-100" />
      </span>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="rounded-3xl bg-white border border-slate-200/90 shadow-sm p-4 flex items-center justify-center animate-pulse">
          <span className="w-16 h-16 rounded-full bg-slate-200/80" />
        </div>
      ))}
    </div>
  </div>
);

// Batch 278: a chat reply quote deep-links into the status viewer: the chat
// hands over the owner's uid and the exact status it answered.
export interface StatusDeepLink {
  ownerUid: string;
  statusId: string;
  ownerName?: string;
  ownerUsername?: string;
  nonce?: number;
  // Batch 282: the status's own content rides along from the chat quote, so
  // the viewer paints the tapped update the instant the quote is tapped,
  // before the overview lands (which is what made the chat open feel slow).
  kind?: string;
  text?: string;
  bg?: string;
  photoUrl?: string;
  videoUrl?: string;
}

// Batch 282: stand-in policy for a status opened straight from a chat quote
// before the overview lands. The mirror only exists because someone could
// reply to the status, so replies are assumed open; the real overview
// corrects everything once it arrives.
const STATUS_SEED_SETTINGS: NonNullable<StatusOverview['settings']> = {
  allowText: true, allowPhoto: true, allowVideo: true, allowMusic: true,
  allowReplies: true, lastsHours: 24, statusesPerDay: 50, maxTextChars: 500,
  maxVideoSeconds: 60, maxVideoMb: 50, maxAudioMb: 10, photoMaxKb: 5000,
};

// Batch 282: the last known replies-locked value for each status owner. The
// viewer's /user fetch fills it, so re-opening a status (or moving to the
// next person) starts with the right action bar instead of showing the love
// button alone until the fetch lands again.
const statusLockCache = new Map<string, boolean>();

export const StatusScreenCore: React.FC<{ call: (path: string, opts?: any) => Promise<any>; uid: string; cacheKey?: string; fallbackName?: string; variant?: 'student' | 'staff'; deepLink?: StatusDeepLink | null; onDeepLinkConsumed?: () => void; onDeepLinkExit?: () => void }> =
({ call, uid, cacheKey = 'chat:status', fallbackName = '', variant = 'student', deepLink, onDeepLinkConsumed, onDeepLinkExit }) => {
  const [data, setData] = useState<StatusOverview | null>(() => loadLastGood<StatusOverview>(cacheKey));
  const [failed, setFailed] = useState(false);
  const [fanOpen, setFanOpen] = useState(false);
  const photoInputRef = React.useRef<HTMLInputElement>(null);
  const videoInputRef = React.useRef<HTMLInputElement>(null);
  const prefersReducedMotion = React.useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const [composing, setComposing] = useState(false);
  const [media, setMedia] = useState<{ kind: 'photo' | 'video' | 'music'; file: File } | null>(null);
  const [viewer, setViewer] = useState<{ person: { uid: string; name: string; username: string; avatar?: string; centreId?: string }; mine: boolean; startStatusId?: string; seed?: ViewerStatus[] } | null>(null);

  useEscape(() => setFanOpen(false));

  // Batch 278: a status-reply quote in the chat opens the status it answers.
  // The link waits until the overview is in (the viewer needs its settings),
  // then opens this person with no seed: the /user fetch lands the viewer on
  // the exact update the chat quote pointed at, because the viewer already
  // anchors by id when it has no seed. The link is consumed once, so opening
  // the status page again later starts clean instead of replaying the link.
  // Batch 282: the quote carries the status's own content, so when the
  // overview has not landed yet the viewer opens straight away on the tapped
  // update as its seed - no loading step - and the person's full list merges
  // in behind it from the /user fetch, exactly like a ring tap. Music has no
  // content in the mirror, so it still waits for the overview.
  const dlKey = deepLink ? `${deepLink.ownerUid}:${deepLink.statusId}:${deepLink.nonce || 0}:${data ? 'ready' : 'wait'}` : '';
  // Batch 280: true while the viewer on screen was opened by a deep link,
  // so closing it can hand control back to the caller (the chat thread).
  const dlOpenedRef = React.useRef(false);
  React.useEffect(() => {
    if (!deepLink || !deepLink.ownerUid || !deepLink.statusId) return;
    const canSeed = !data?.settings && !!deepLink.kind && deepLink.kind !== 'music'
      && (deepLink.kind === 'text' || !!deepLink.photoUrl || !!deepLink.videoUrl);
    if (!data?.settings && !canSeed) return;
    setFanOpen(false);
    dlOpenedRef.current = true;
    setViewer({
      person: { uid: deepLink.ownerUid, name: deepLink.ownerName || 'Status', username: deepLink.ownerUsername || '' },
      mine: false,
      startStatusId: deepLink.statusId,
      ...(canSeed ? {
        seed: [{
          statusId: deepLink.statusId,
          kind: String(deepLink.kind),
          at: Date.now(),
          expiresAt: Date.now() + 86400000,
          text: deepLink.text || '',
          bg: deepLink.bg,
          photoUrl: deepLink.photoUrl || undefined,
          videoUrl: deepLink.videoUrl || undefined,
        } as ViewerStatus],
      } : {}),
    });
    onDeepLinkConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dlKey]);

  useEffect(() => {
    let alive = true;
    call('/overview')
      .then((d: StatusOverview) => {
        if (!alive) return;
        if (d && d.ok) {
          setData(d);
          saveLastGood(cacheKey, d);
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [cacheKey]);

  const me = data?.me || null;
  const recent = data?.recent || [];
  const viewed = data?.viewed || [];
  const showLists = recent.length > 0 || viewed.length > 0;
  // Batch 246: everyone else's updates in one ring, newest first, one circle
  // each; the seen flag only decides a circle's ring colour.
  const ringGroups = React.useMemo(() => buildRingGroups(recent, viewed, uid), [recent, viewed, uid]);
  // My status lists every update I have up, one row each, so each stays
  // individually viewable with its own permanent seen and reply counts.
  // Until the first sync lands, the latest update stands in alone.
  const mineRows: MineEntry[] =
    data?.mine && data.mine.length ? data.mine : me?.latest ? [me.latest] : [];

  // Any posted update (text, photo, video or music) lands in the My status
  // list the moment Share succeeds, and one overview sync fires right away
  // so the seen and reply counts follow within seconds, never a minute.
  const applyPosted = (status: Record<string, any>) => {
    setComposing(false);
    setMedia(null);
    setFanOpen(false);
    setData((prev) => {
      if (!prev) return prev;
      const sid = String(status?.statusId || '');
      const mine = (prev.mine || []).filter((m) => m.statusId !== sid);
      mine.push(status as unknown as MineEntry);
      mine.sort((a, b) => a.at - b.at);
      const next: StatusOverview = {
        ...prev,
        mine,
        me: { name: prev.me?.name || fallbackName, username: prev.me?.username || '', avatar: prev.me?.avatar || '', latest: status },
      };
      saveLastGood(cacheKey, next);
      return next;
    });
    call('/overview')
      .then((d: StatusOverview) => {
        if (d && d.ok) {
          setData(d);
          saveLastGood(cacheKey, d);
        }
      })
      .catch(() => undefined);
  };

  // Viewing a status moves its row to VIEWED straight away, and closing the
  // viewer re-syncs once so the counts and lists come back from the server.
  const toViewerStatus = (e: StatusEntry | MineEntry): ViewerStatus => ({
    statusId: e.statusId,
    kind: e.kind,
    at: e.at,
    expiresAt: e.expiresAt,
    text: e.text,
    bg: e.bg,
    photoUrl: e.photoUrl,
    videoUrl: e.videoUrl,
    audioUrl: e.audioUrl,
    durationSeconds: e.durationSeconds,
    views: (e as MineEntry).views,
    replyCount: (e as MineEntry).replyCount,
  });
  // One person, one sequence: their updates play in posting order (oldest
  // first) no matter which rail they were opened from, and the same update
  // never plays twice.
  const seedFor = (entry: StatusEntry): ViewerStatus[] => {
    const known = new Set<string>();
    const out: ViewerStatus[] = [];
    for (const o of [...recent, ...viewed]) {
      if (o.uid !== entry.uid || (o.centreId || '') !== (entry.centreId || '')) continue;
      if (known.has(o.statusId)) continue;
      known.add(o.statusId);
      out.push(toViewerStatus(o));
    }
    out.sort((a, b) => a.at - b.at);
    return out;
  };
  // Opening a person's statuses follows WhatsApp: the viewer starts on the
  // first update of theirs the viewer has not seen (for a viewer who has
  // seen none of them, that is the first one posted), and someone who has
  // seen everything replays from the first. The overview carries every live
  // update the person has up, so this pick is made once on the full list and
  // the viewer never moves afterwards.
  const openViewer = (entry: StatusEntry, startStatusId?: string) => {
    const seed = seedFor(entry);
    const seen = viewed
      .filter((o) => o.uid === entry.uid && (o.centreId || '') === (entry.centreId || ''))
      .map((o) => o.statusId);
    const firstUnseen = seed.find((s) => !seen.includes(s.statusId));
    // Batch 246: a ring tap opens the exact update that was tapped; without
    // an explicit pick the WhatsApp rule stands (first unseen, else first).
    const start = startStatusId && seed.some((s) => s.statusId === startStatusId)
      ? startStatusId
      : (firstUnseen || seed[0])?.statusId;
    setViewer({
      person: { uid: entry.uid, name: entry.name, username: entry.username, avatar: entry.avatar, centreId: entry.centreId },
      mine: false,
      startStatusId: start,
      seed,
    });
  };
  const closeViewer = () => {
    setViewer(null);
    // Batch 280: a viewer opened straight from a chat reply hands control
    // back when it closes, so the user lands back in the conversation they
    // came from instead of the fan page.
    if (dlOpenedRef.current) {
      dlOpenedRef.current = false;
      onDeepLinkExit?.();
    }
    call('/overview')
      .then((d: StatusOverview) => {
        if (d && d.ok) {
          setData(d);
          saveLastGood(cacheKey, d);
        }
      })
      .catch(() => undefined);
  };
  const moveToViewed = (ownerUid: string, statusId: string) => {
    setData((prev) => {
      if (!prev) return prev;
      const hit = prev.recent.find((o) => o.uid === ownerUid && o.statusId === statusId);
      if (!hit) return prev;
      const next: StatusOverview = {
        ...prev,
        recent: prev.recent.filter((o) => !(o.uid === ownerUid && o.statusId === statusId)),
        viewed: [hit, ...prev.viewed],
      };
      saveLastGood(cacheKey, next);
      return next;
    });
  };

  // The rails group by person, not by update: someone with an update you
  // have not seen sits in RECENT with ALL their live updates in posting
  // order; once everything of theirs is seen the whole person moves to
  // VIEWED. Nobody shows up in both rails and no update plays twice.
  const railGroups = (wanted: 'recent' | 'viewed') => {
    const groups: { key: string; name: string; username: string; avatar?: string; centreId?: string; statuses: StatusEntry[]; unseen: number }[] = [];
    const index = new Map<string, number>();
    const add = (e: StatusEntry, seen: boolean) => {
      const k = `${e.centreId || ''}:${e.uid}`;
      let gi = index.get(k);
      if (gi === undefined) {
        gi = groups.length;
        index.set(k, gi);
        groups.push({ key: k, name: e.name || (e.username ? `@${e.username}` : 'Student'), username: e.username, avatar: e.avatar, centreId: e.centreId, statuses: [], unseen: 0 });
      }
      groups[gi].statuses.push(e);
      if (!seen) groups[gi].unseen += 1;
    };
    for (const e of viewed) add(e, true);
    for (const e of recent) add(e, false);
    for (const g of groups) {
      const known = new Set<string>();
      g.statuses = g.statuses
        .filter((st) => (known.has(st.statusId) ? false : (known.add(st.statusId), true)))
        .sort((a, b) => a.at - b.at);
    }
    return groups.filter((g) => (wanted === 'recent' ? g.unseen > 0 : g.unseen === 0));
  };
  const staff = variant === 'staff';
  return (
    <div className={staff ? 'space-y-5 px-4 sm:px-5 animate-in fade-in duration-300' : 'space-y-5 animate-in fade-in duration-300'}>
      <div className={`flex items-center justify-between ${staff ? 'pt-2' : ''}`}>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">Status</h2>
        {staff && data?.settings && data.enabled !== false && (
          <button
            type="button"
            aria-label={fanOpen ? 'Close add menu' : 'Add a status update'}
            aria-expanded={fanOpen}
            onClick={() => setFanOpen((o) => !o)}
            className="relative z-10 w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shadow-md shrink-0 active:scale-95 transition"
          >
            {fanOpen ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
          </button>
        )}
      </div>

      {/* Batch 278: skeletons until the first sync lands (or admits it
          failed); the "no updates yet" card only speaks once real data is in. */}
      {!data && !failed && <StatusSkeleton />}

      {/* Batch 112: the chip text is pinned dark inline. In dark mode the
          shared canvas text flip turned the chip label light on these white
          chips, which read as faded; light mode was unaffected. */}
      {staff && fanOpen && data?.settings && data.enabled !== false && (
        <div className="flex justify-end gap-2">
          {([
            { key: 'text', label: 'Text', disabled: !data.settings.allowText, onPick: () => { setFanOpen(false); setComposing(true); } },
            { key: 'photo', label: 'Photo', disabled: !data.settings.allowPhoto, onPick: () => { setFanOpen(false); photoInputRef.current?.click(); } },
            { key: 'video', label: 'Video', disabled: !data.settings.allowVideo, onPick: () => { setFanOpen(false); videoInputRef.current?.click(); } },
          ] as const).map((it) => (
            <button
              key={it.key}
              type="button"
              disabled={it.disabled}
              onClick={it.disabled ? undefined : it.onPick}
              className={`px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 shadow-sm text-xs font-black flex items-center gap-1.5 active:scale-95 transition ${it.disabled ? 'opacity-40' : ''}`}
              style={{ color: '#1e293b' }}
            >
              {it.key === 'text' ? <span className="text-sm font-black leading-none">Aa</span> : it.key === 'photo' ? <ImageIcon className="w-4 h-4" /> : <Film className="w-4 h-4" />}
              {it.label}
            </button>
          ))}
        </div>
      )}

      {data && data.enabled === false && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm text-center space-y-2">
          <h3 className="text-base font-black text-slate-900 tracking-tight">Status is off</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Status updates are not turned on for now.
          </p>
        </div>
      )}

      {data && data.enabled !== false && (
        <>
          {/* My status: one row per update I have up, each opening that exact
              update with its own seen and reply counts. Posting happens
              through the orange + button in the corner, never here. */}
          {mineRows.length === 0 ? (
            <div className="w-full bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm flex items-center gap-3">
              {me?.avatar ? (
                <img src={me.avatar} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-orange-600 shrink-0" />
              ) : (
                <div className="w-12 h-12 rounded-full bg-orange-50 border-2 border-orange-600 flex items-center justify-center text-orange-700 text-sm font-black shrink-0">
                  {initials(me?.name || fallbackName)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-slate-900">My status</p>
                <p className="text-xs text-slate-500 font-medium truncate">No status up right now</p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {mineRows.map((m) => (
                <div
                  key={m.statusId}
                  onClick={() => setViewer({ person: { uid, name: me?.name || fallbackName, username: me?.username || '', avatar: me?.avatar, centreId: m.centreId }, mine: true, startStatusId: m.statusId, seed: mineRows.map(toViewerStatus) })}
                  role="button"
                  className="w-full text-left bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm flex items-center gap-3 active:scale-[0.99] transition cursor-pointer"
                >
                  {/* Batch 236: once there is a status up, the row icon shows
                    what was posted (the photo, a video frame, or the text's
                    own background colour); the profile picture only leads
                    when nothing is posted, which is the empty row above. */}
                  <span className="w-12 h-12 rounded-full overflow-hidden border-2 border-orange-600 shrink-0 bg-orange-50 text-orange-700 flex items-center justify-center">
                    <StatusThumb kind={m.kind} photoUrl={m.photoUrl} videoUrl={m.videoUrl} bg={m.bg} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black text-slate-900 truncate flex items-center gap-1.5">
                      {m.kind === 'text' && (
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                          style={{ backgroundColor: m.bg || '#334155' }}
                          aria-hidden="true"
                        />
                      )}
                      {statusKindWord(m.kind)}
                    </p>
                    <p className="text-xs text-slate-500 font-medium truncate">
                      {statusTimeLabel(m.at)} · {statusLeftLabel(m.expiresAt - Date.now())} left
                      {typeof m.views === 'number' ? ` · ${m.views} seen · ${m.replyCount || 0} replies` : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {data && !showLists && (
            <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm text-center">
              <p className="text-xs text-slate-500 font-medium">No updates from your facility yet.</p>
            </div>
          )}

          {/* Batch 249: the rails are gone; each person's updates sit in
              their own ring and a tap lands on the exact update tapped. */}
          {ringGroups.length > 0 && (
            <StatusRing groups={ringGroups} onOpen={openViewer} />
          )}
        </>
      )}

      {/* Add button, bottom right corner. Tapping it fans out the four
          status kinds from that same corner; each opens its own composer.
          Kinds turned off in TOS settings show dimmed and do nothing. */}
      {!staff && data?.settings && data.enabled !== false && (
        <div className="fixed inset-0 z-50 pointer-events-none" aria-hidden={!fanOpen}>
          {fanOpen && (
            <div
              className={`absolute inset-0 bg-slate-950/30 pointer-events-auto ${prefersReducedMotion ? '' : 'animate-in fade-in duration-200'}`}
              onClick={() => setFanOpen(false)}
            />
          )}
          {fanOpen && (
            <div className="absolute bottom-[168px] right-4 flex flex-col items-center gap-3 pointer-events-auto">
              {([
                { key: 'text', label: 'Text', disabled: !data.settings.allowText, render: () => <span className="text-sm font-black leading-none">Aa</span>, onPick: () => { setFanOpen(false); setComposing(true); } },
                { key: 'photo', label: 'Photo', disabled: !data.settings.allowPhoto, render: () => <ImageIcon className="w-5 h-5" />, onPick: () => { setFanOpen(false); photoInputRef.current?.click(); } },
                { key: 'video', label: 'Video', disabled: !data.settings.allowVideo, render: () => <Film className="w-5 h-5" />, onPick: () => { setFanOpen(false); videoInputRef.current?.click(); } },
              ] as const).map((it, i) => (
                <div key={it.key} className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-white drop-shadow whitespace-nowrap">{it.label}</span>
                  <button
                    type="button"
                    aria-label={`Add ${it.key} status`}
                    disabled={it.disabled}
                    title={it.disabled ? 'Off in TOS settings' : undefined}
                    onClick={it.disabled ? undefined : it.onPick}
                    className={`w-12 h-12 rounded-full bg-white text-slate-800 shadow-lg flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${it.disabled ? 'opacity-40' : 'active:scale-95 transition'} ${prefersReducedMotion ? '' : 'animate-in fade-in zoom-in-95 duration-200'}`}
                    style={prefersReducedMotion ? undefined : { animationDelay: `${i * 40}ms` }}
                  >
                    {it.render()}
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            aria-label={fanOpen ? 'Close add menu' : 'Add a status update'}
            aria-expanded={fanOpen}
            onClick={() => setFanOpen((o) => !o)}
            className={`absolute bottom-24 right-4 w-14 h-14 rounded-full text-white flex items-center justify-center shadow-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-200 pointer-events-auto active:scale-95 transition ${prefersReducedMotion ? '' : 'animate-in fade-in zoom-in-95 duration-200'}`}
            style={{ background: 'linear-gradient(145deg, var(--brand, #EA580C), color-mix(in oklab, var(--brand, #EA580C) 60%, black))' }}
          >
            {fanOpen ? <X className="w-7 h-7" /> : <Plus className="w-7 h-7" />}
          </button>
        </div>
      )}

      {/* Hidden pickers the fan buttons open. */}
      {data?.settings && data.enabled !== false && (
        <>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setMedia({ kind: 'photo', file: f }); }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setMedia({ kind: 'video', file: f }); }}
          />
        </>
      )}

      {viewer && (
        <Overlay>
          <StatusViewer
            person={viewer.person}
            mine={viewer.mine}
            startStatusId={viewer.startStatusId}
            seed={viewer.seed}
            call={call}
            settings={data.settings || STATUS_SEED_SETTINGS}
            onClose={closeViewer}
            onSeenUpdate={moveToViewed}
          />
        </Overlay>
      )}

      {composing && data?.settings && (
        <Overlay>
          <TextComposer call={call} settings={data.settings} onClose={() => setComposing(false)} onPosted={applyPosted} />
        </Overlay>
      )}

      {media && data?.settings && (
        <Overlay>
          <MediaComposer kind={media.kind} file={media.file} call={call} settings={data.settings} onClose={() => setMedia(null)} onPosted={applyPosted} />
        </Overlay>
      )}

      {!data && failed && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm text-center">
          <p className="text-xs text-slate-500 font-medium">Status could not load. Try again in a moment.</p>
        </div>
      )}
    </div>
  );
};

// Student entry point: the student's own endpoints.
export const StatusScreen: React.FC<{ student: Student; deepLink?: StatusDeepLink | null; onDeepLinkConsumed?: () => void; onDeepLinkExit?: () => void }> = ({ student, deepLink, onDeepLinkConsumed, onDeepLinkExit }) => {
  const call = React.useCallback(
    (path: string, opts?: any) => api('/api/student/chat/status' + path, opts),
    [],
  );
  return <StatusScreenCore call={call} uid={student.uid || ''} fallbackName={student.name}  deepLink={deepLink} onDeepLinkConsumed={onDeepLinkConsumed} onDeepLinkExit={onDeepLinkExit} />;
};

// Staff entry point (ST1): admins and tutors use the same screen against
// their centre's status endpoints; centreId comes from the shared app
// context, the same way ChatManager finds it.
export const StaffStatusScreen: React.FC<{ deepLink?: StatusDeepLink | null; onDeepLinkConsumed?: () => void; onDeepLinkExit?: () => void }> = ({ deepLink, onDeepLinkConsumed, onDeepLinkExit }) => {
  const { activeCentreId } = useApp();
  const myUid = getAuth().currentUser?.uid || '';
  const call = React.useCallback(
    (path: string, opts?: any) => {
      // A path that already names its centre (the status viewer does) keeps
      // it; a bare path gets this centre. Duplicating the query would garble
      // the value and fail the server's membership check.
      const centreQ = path.includes('centreId=')
        ? ''
        : `${path.includes('?') ? '&' : '?'}centreId=${encodeURIComponent(String(activeCentreId || ''))}`;
      return api('/api/centre/chat/status' + path + centreQ, opts);
    },
    [activeCentreId],
  );
  return <StatusScreenCore call={call} uid={myUid} cacheKey="chat:staff-status" variant="staff"  deepLink={deepLink} onDeepLinkConsumed={onDeepLinkConsumed} onDeepLinkExit={onDeepLinkExit} />;
};
