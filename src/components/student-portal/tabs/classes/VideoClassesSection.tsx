import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { familyLabelOf, subjectKey } from '../../../../lib/subjectFamilies';
import { getAuth } from 'firebase/auth';
import {
  Search, Play, X, MonitorPlay, RefreshCw, BookOpen, WifiOff,
  ChevronLeft, ChevronRight, ChevronUp, ChevronDown, RotateCcw, Maximize, Minimize, Star, Eye,
} from 'lucide-react';
import { tiktokPlayerUrl } from '../../../../lib/videoLinks';
import type { VideoResource } from '../../../../types';
import { SubjectDropdown } from './SubjectDropdown';
import { ShortsFeed } from './ShortsFeed';
import { useApp } from '../../../../context/AppContext';

/**
 * Video classes (batch 42): the student side of the platform video library.
 * The TOS console adds the YouTube lesson videos once; every facility's
 * students find them here and watch them in a big pop-up player right in the
 * portal, never sent out to YouTube. Batch 42 changes: the list renders from
 * a local cache the moment the toggle is opened (no slow reload every time),
 * tapping a video opens a pop-up player instead of expanding inline, a small
 * arrow under the thumbnail reveals the topic and description, the YouTube
 * buttons that lead out of the app sit under a see-through shield (the
 * timeline, double-tap skip and fullscreen still work), subtitles default
 * on, and the server only sends videos tagged with the exams on the
 * student's own programme.
 */

export const parseVideoId = (raw: string): string | null => {
  const url = String(raw || '').trim();
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const idOk = (v: string) => /^[A-Za-z0-9_-]{11}$/.test(v);
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return idOk(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && idOk(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (m) return m[1];
  }
  return null;
};

const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Player URL: captions on by default (cc_load_policy=1), suggestions
 *  limited to the same channel (rel=0), the JS API enabled so the end screen
 *  can be covered when the lesson finishes, playsinline for phones. */
/** Batch 940: the view count under each card reads the way people say it:
 *  940 views, 1.2k views. A video nobody has opened yet shows no count. */
const humanViews = (n: unknown): string => {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  if (v >= 1000) {
    const k = v / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`;
  }
  return String(v);
};

const playerUrl = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0&autoplay=1&playsinline=1&cc_load_policy=1&cc_lang_pref=en&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;

// Module-level cache: opening the Video classes toggle renders the last list
// instantly while a quiet refresh runs underneath, instead of a skeleton
// every single time.
/** One cached page: the videos the server sent for one subject at one
 *  page number, plus whether a next page exists. Pagination is decided on
 *  the server (batch 45); the browser only shows the page it was given. */
interface VideoCache { page: number; subject: string; topic: string; duration: string; topics: string[]; videos: VideoResource[]; hidden: number; hasMore: boolean; }
let cache: VideoCache | null = null;
const PAGE_SIZE = 10;

/** Batch 167: the duration filter options. A pick means "up to" those
 *  minutes; the server filters on the video's durationSeconds. */
const DURATION_OPTIONS = ['10 min', '20 min', '30 min', '40 min', '50 min'];

/** Batch 175 full-screen band geometry. In full screen the player keeps
 *  everything it owns at the bottom: the timeline sits just above the
 *  bottom strip, and the strip below it holds the extras the user called
 *  out (the copy-link button, the More-videos label and the YouTube
 *  logo). The bottom band runs from the very bottom edge up to just below
 *  the timeline, the same system as the pop-up player, so those extras
 *  stop responding while the timeline, pause/play and our own fullscreen
 *  button stay live. The batch 173/174 buttons-row band sat ON the
 *  timeline (that was what killed scrubbing) and is gone. If a control
 *  slips under a band or a band misses one, nudge these two numbers;
 *  they are percentages of the player height. */
const FS_BOTTOM_STRIP = 12; // percent of the player between the bottom edge and the timeline
const FS_LEFT_GAP = 16;     // percent kept clear on the left so pause/play stays live

/** The shield over the YouTube player (batch 43 geometry, from the user's
 *  own phone screenshot): TWO plain see-through bands, not pinpoint boxes.
 *  The top band runs from the top edge of the player down to just above the
 *  middle, so the title, channel row, volume, CC and settings buttons on the
 *  phone player sit under it and stop responding. The bottom band runs from
 *  the bottom edge up to just below the timeline row, so the copy-link
 *  button, the suggested-video card and the YouTube logo sit under it and
 *  stop responding, while the band never touches the timeline itself. The
 *  uncovered middle strip keeps play/pause, the timeline, double-tap 10
 *  second skip and the fullscreen button fully live. Batch 173: in full
 *  screen the pop-up player's system applies: the bottom band hugs the
 *  bottom edge and stops just below the timeline, so the copy-link
 *  button, the More-videos label and the YouTube logo are dead while the
 *  timeline, pause/play and our own fullscreen button stay live. */
const ShieldPatches: React.FC<{ ended: boolean; onReplay: () => void; onToggleFullscreen?: () => void; isFullscreen?: boolean }> = ({ ended, onReplay, onToggleFullscreen, isFullscreen }) => (
  <>
    {/* Batch 172: in full screen the two bands step aside entirely, so the
        native timeline, volume, settings and everything else work in full
        screen exactly as they do outside it. The exit button and the
        Watch-again overlay stay. */}
    {isFullscreen ? (
      /* Batch 175: the pop-up player's system, brought to full screen.
         The top band stays over the title, and the bottom band runs from
         the bottom edge up to just below the timeline, set in from the
         left so pause/play stays live, so the copy-link button, the
         More-videos label and the YouTube logo stop responding. The
         timeline scrubs, pause/play and our own fullscreen button work.

         Batch 944: the full-screen side also carries the right rail band (the
         batch 183 study-materials geometry), so the copy-link row that sits
         below the letterboxed video in full view stops responding too.

         Batch 945: a full-width band from 60% to 86% also covers the share
         and copy-link row below the video wherever it sits horizontally;
         the tap-to-pause zone above it and the timeline below stay live. */
      <>
        <span aria-hidden className="absolute left-0 top-0 w-full" style={{ height: '46%', pointerEvents: 'auto' }} />
        <span aria-hidden className="absolute" style={{ left: `${FS_LEFT_GAP}%`, right: 0, bottom: 0, height: `${FS_BOTTOM_STRIP}%`, pointerEvents: 'auto' }} />
        <span aria-hidden className="absolute" style={{ top: '46%', height: '24%', right: 0, width: '24%', pointerEvents: 'auto' }} />
        <span aria-hidden className="absolute left-0 w-full" style={{ top: '60%', height: '26%', pointerEvents: 'auto' }} />
      </>
    ) : (
      <>
        <span aria-hidden className="absolute left-0 top-0 w-full" style={{ height: '46%', pointerEvents: 'auto' }} />
        <span aria-hidden className="absolute left-0 bottom-0 w-full" style={{ height: '25%', pointerEvents: 'auto' }} />
      </>
    )}
    {onToggleFullscreen && (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggleFullscreen(); }}
        aria-label={isFullscreen ? 'Exit full screen' : 'Open full screen'}
        className="absolute grid place-items-center rounded-lg bg-black/45 text-white/85 hover:text-white transition-colors"
        style={{ right: '1.5%', bottom: isFullscreen ? '17%' : '25.8%', width: '12%', height: '11.5%', pointerEvents: 'auto', minWidth: 34, minHeight: 34 }}
      >
        {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
      </button>
    )}
    {ended && (
      <div
        className="absolute inset-0 z-10 grid place-items-center"
        style={{ pointerEvents: 'auto', background: 'rgba(2, 6, 23, 0.72)' }}
      >
        <button
          type="button"
          onClick={onReplay}
          className="inline-flex items-center gap-2 h-11 px-5 rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold shadow-xl"
        >
          <RotateCcw className="w-4 h-4" /> Watch again
        </button>
      </div>
    )}
  </>
);

/** The pop-up player: a big centred player over a dark backdrop, with the
 *  shield on top. Watches YouTube's own state messages so the end screen
 *  (the suggested videos that lead out of the app) gets covered the moment
 *  a lesson finishes. */
const VideoPlayerModal: React.FC<{ video: VideoResource; dark: boolean; onClose: () => void }> = ({ video, dark, onClose }) => {
  const [ended, setEnded] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [isFs, setIsFs] = useState(false);

  // Batch 940: the engagement beacon behind the best-performers-first list.
  // The server counts one view per open and, when the session closes (or the
  // lesson finishes), the furthest watch-through percent the player reached,
  // read off the same progress messages that already drive the end screen.
  // Fire-and-forget: a beacon that fails never disturbs the player, and the
  // percent only ever climbs, so a session reports itself at most once per
  // milestone. TikTok embeds carry no progress events, so they count opens
  // only.
  const videoKey = video.videoId || parseVideoId(video.youtubeUrl) || '';
  const bestPctRef = useRef(0);
  const sentPctRef = useRef(-1);
  const sendPct = useCallback((pct: number) => {
    const p = Math.round(pct);
    if (!videoKey || p <= 0 || sentPctRef.current >= p) return;
    sentPctRef.current = p;
    fetch('/api/student/video-stats', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId: videoKey, pct: p }),
    }).catch(() => {});
  }, [videoKey]);
  useEffect(() => {
    if (!videoKey) return;
    fetch('/api/student/video-stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId: videoKey, open: true }),
    }).catch(() => {});
    return () => sendPct(bestPctRef.current);
  }, [videoKey, sendPct]);

  // Full screen (batch 45, retargeted batch 172): YouTube's own button pulls
  // ONLY the video out of the page, which leaves the shield behind. So that
  // button is covered and this one opens full screen on the player box
  // itself, which then stretches edge to edge like the full-bleed full
  // screen the user asked to keep: video centred, the native timeline at the
  // very bottom of the screen and the title at the top. The shield bands do
  // not render in full screen (batch 172), so nothing rides down onto the
  // timeline and it scrubs exactly as it does outside full screen. Where the
  // browser cannot fullscreen a plain box (older iPhones), the YouTube
  // button stays uncovered as a fallback.
  const fullscreenSupported = typeof document !== 'undefined' && document.fullscreenEnabled !== false;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      wrapRef.current?.requestFullscreen?.().catch(() => {});
    }
  };
  useEffect(() => {
    const onFs = () => {
      // Batch 101: the iframe is no longer allowed fullscreen, so YouTube's
      // own fullscreen button is gone and our shield button owns fullscreen.
      // If the player still manages to grab fullscreen for itself, hand it to
      // our wrapper instead, so the shield keeps protecting the player.
      const fsEl = document.fullscreenElement;
      if (fsEl && wrapRef.current && fsEl !== wrapRef.current && wrapRef.current.contains(fsEl)) {
        document.exitFullscreen().catch(() => {});
        wrapRef.current.requestFullscreen?.().catch(() => {});
        return;
      }
      setIsFs(document.fullscreenElement === wrapRef.current);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      try {
        const data: any = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        const state = typeof data?.info?.playerState === 'number'
          ? data.info.playerState
          : (data?.event === 'onStateChange' && typeof data?.info === 'number' ? data.info : undefined);
        if (state === 0) setEnded(true);
        else if (state === 1 || state === 2 || state === 3) setEnded(false);
        // Batch 940: the progress feed rides the same messages. The furthest
        // point reached this session is what the ranking reads, scrubbing
        // ahead counts, but only what was actually reached is sent.
        const info = data?.info;
        if (info && typeof info === 'object') {
          const t = Number(info.currentTime);
          const d = Number(info.duration);
          if (Number.isFinite(t) && Number.isFinite(d) && d > 0) {
            const pct = Math.min(100, Math.max(0, (t / d) * 100));
            if (pct > bestPctRef.current) bestPctRef.current = pct;
          }
        }
        if (state === 0) sendPct(100);
      } catch { /* messages that are not YouTube's are ignored */ }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [sendPct]);

  const replay = () => {
    setEnded(false);
    const win = frameRef.current?.contentWindow;
    if (win) {
      win.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
      win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const subTone = dark ? 'text-slate-400' : 'text-white/70';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-3" onClick={onClose}>
      <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-1 pb-2">
          <div className="min-w-0">
            <h4 className="text-xs font-extrabold text-white truncate">{video.topic}</h4>
            <p className={`text-[11px] truncate ${subTone}`}>
              {video.subjectLabel || video.subject}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 w-9 h-9 rounded-xl grid place-items-center text-white/70 hover:text-white hover:bg-white/10"
            aria-label="Close the video"
          >
            <X className="w-4.5 h-4.5" style={{ width: 18, height: 18 }} />
          </button>
        </div>
        <div ref={wrapRef} className="video-fs-wrap relative w-full aspect-video rounded-2xl overflow-hidden bg-black shadow-2xl">
          <iframe
            ref={frameRef}
            key={video.videoId}
            src={video.videoKind === 'tiktok' ? tiktokPlayerUrl(video.videoId) : playerUrl(video.videoId)}
            title={video.topic}
            className="w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          />
          <ShieldPatches ended={ended} onReplay={replay} onToggleFullscreen={fullscreenSupported ? toggleFullscreen : undefined} isFullscreen={isFs} />
        </div>
        {video.description && (
          <p className={`px-1 pt-2 text-[11px] leading-relaxed ${subTone}`}>{video.description}</p>
        )}
      </div>
    </div>
  );
};

/** Batch 173: the Lessons / Shorts mode toggle. The same sliding-pill
 *  animation as the chat mode toggle in the portals, but the knob is plain
 *  white on a quiet grey track by the user's instruction: never the facility
 *  brand colour, never the app background, so the slide always reads. */
type LessonMode = 'lessons' | 'shorts';
const LessonsShortsToggle: React.FC<{ mode: LessonMode; onChange: (m: LessonMode) => void; dark: boolean }> = ({ mode, onChange, dark }) => {
  const items: { key: LessonMode; label: string }[] = [
    { key: 'lessons', label: 'Lessons' },
    { key: 'shorts', label: 'Shorts' },
  ];
  const idx = Math.max(0, items.findIndex((it) => it.key === mode));
  return (
    <div role="tablist" aria-label="Lessons or shorts" className={`relative w-full rounded-2xl p-1 flex ${dark ? 'bg-slate-700/50' : 'bg-slate-200/70'}`}>
      <div
        aria-hidden="true"
        className="absolute top-1 bottom-1 left-1 rounded-xl bg-white shadow-md border border-black/5 transition-transform duration-300 ease-out"
        style={{ width: 'calc((100% - 0.5rem) / 2)', transform: `translateX(${idx * 100}%)` }}
      />
      {items.map((it) => {
        const active = mode === it.key;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 h-9 rounded-xl text-xs font-black transition-colors duration-200 cursor-pointer ${
              active
                ? dark ? 'text-white' : 'text-[#0F172A]'
                : dark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
};

interface VideoClassesSectionProps {
  dark: boolean;
  /** Batch 43: the subject filter is one dropdown shared with Study
   *  materials. When the parent passes subject/onSubjectChange the two views
   *  stay in lockstep: a pick in either is the pick in both. */
  subject?: string;
  onSubjectChange?: (next: string) => void;
  /** The subjects the student is registered for; falls back to the subjects
   *  present on the videos when the parent supplies none. */
  registeredSubjects?: string[];
  /** Batch 175: the shorts feed hides the bottom navigation while a short
   *  plays and hands it back when the feed is left. */
  onHideBottomNav?: (hide: boolean) => void;
  /** Batch 183: the Classes tab hides its three section toggles for the
   *  whole shorts feed too, exactly like the bottom navigation; only the
   *  Lessons/Shorts pill stays visible. */
  onHideToggles?: (hide: boolean) => void;
  /** Batch 1003: whether the facility's video-classes switch allows the
   *  lesson videos. False opens the section straight into the shorts feed
   *  and the Lessons/Shorts pill steps aside; shorts never depend on the
   *  switch. Defaults to allowed. */
  lessonsAllowed?: boolean;
  /** Batch 1004: leaving the shorts feed in a facility with the lessons
   *  switched off returns the student to the Classes tab's timetable view,
   *  because there is no lesson list to fall back to. */
  onExitSection?: () => void;
}

export const VideoClassesSection: React.FC<VideoClassesSectionProps> = ({ dark, subject, onSubjectChange, registeredSubjects, onHideBottomNav, onHideToggles, lessonsAllowed = true, onExitSection }) => {
  const { addToast } = useApp();
  const [query, setQuery] = useState('');
  const [internalSubject, setInternalSubject] = useState('All');
  const subjectFilter = subject !== undefined ? subject : internalSubject;

  // Batch 163: the topic dropdown builds itself from the topics present on
  // the videos the student can watch for this subject; the server sends it.
  const seed = cache && cache.subject === subjectFilter && cache.topic === 'All' && cache.duration === 'All' ? cache : null;
  const [topicFilter, setTopicFilter] = useState('All');
  // Batch 167: the third filter, "up to N minutes". 'All' or a
  // DURATION_OPTIONS label.
  const [durationFilter, setDurationFilter] = useState('All');
  const [topics, setTopics] = useState<string[]>(seed?.topics || []);
  const [videos, setVideos] = useState<VideoResource[]>(seed?.videos || []);
  const [hiddenCount, setHiddenCount] = useState<number>(seed?.hidden || 0);
  const [page, setPage] = useState<number>(seed?.page || 1);
  const [hasMore, setHasMore] = useState<boolean>(!!seed?.hasMore);
  const [loading, setLoading] = useState(!seed);
  const [paging, setPaging] = useState(false);
  const [err, setErr] = useState('');
  const setSubjectFilter = (next: string) => {
    setTopicFilter('All');
    onSubjectChange ? onSubjectChange(next) : setInternalSubject(next);
  };
  const [watching, setWatching] = useState<VideoResource | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  // Batch 290: the student's own favourite videos, loaded once and toggled
  // optimistically with a toast on both directions.
  const [favVideos, setFavVideos] = useState<Set<string>>(new Set());
  const [favsOpen, setFavsOpen] = useState(false);

  // Batch 321: newest/oldest inside the favourites popup, so a student with
  // a long saved list can pull their latest saves up or walk back through them.
  const [favSort, setFavSort] = useState<'newest' | 'oldest'>('newest');
  // Batch 173: Lessons (the lesson videos already here) or Shorts (the
  // vertical swipe feed of the platform's shorts). Batch 1003: a facility
  // that switched the lessons off opens straight into the shorts feed, so
  // the starting mode follows the switch.
  const [mode, setMode] = useState<LessonMode>(lessonsAllowed ? 'lessons' : 'shorts');

  // Batch 175: leaving the shorts feed (toggling back to Lessons or
  // leaving the tab) hands the bottom navigation straight back; while the
  // feed is open the feed itself reports when a short is playing.
  // Batch 179: the bottom navigation stays hidden for the whole shorts feed,
  // not only while a short is playing, and comes straight back on leaving.
  useEffect(() => {
    onHideBottomNav?.(mode === 'shorts');
    onHideToggles?.(mode === 'shorts');
  }, [mode, onHideBottomNav, onHideToggles]);

  // Batch 1003: the admin switching the lessons off mid-visit drops a
  // student sitting in the lesson list straight into the shorts feed, and
  // the Lessons/Shorts pill stays aside until the lessons come back.
  useEffect(() => {
    if (!lessonsAllowed && mode === 'lessons') setMode('shorts');
  }, [lessonsAllowed, mode]);

  const loadFavourites = useCallback(async () => {
    const user = getAuth().currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const r = await fetch('/api/student/favourites', { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const d: any = await r.json().catch(() => null);
      setFavVideos(new Set((Array.isArray(d?.videos) ? d.videos : []).map(String)));
    } catch { /* the list still works without favourites */ }
  }, []);

  useEffect(() => { void loadFavourites(); }, [loadFavourites]);

  const toggleVideoFavourite = async (video: VideoResource) => {
    const id = String(video.id || '');
    if (!id) return;
    const saved = !favVideos.has(id);
    setFavVideos((prev) => {
      const next = new Set(prev);
      if (saved) next.add(id); else next.delete(id);
      return next;
    });
    addToast({
      type: 'success',
      title: saved ? 'Saved to favourites' : 'Removed from favourites',
      description: video.topic || 'Video class',
    });
    try {
      const user = getAuth().currentUser;
      if (!user) throw new Error('You are signed out.');
      const token = await user.getIdToken();
      const r = await fetch('/api/student/favourites', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'video', id, saved }),
      });
      if (!r.ok) throw new Error('save failed');
    } catch {
      setFavVideos((prev) => {
        const next = new Set(prev);
        if (saved) next.delete(id); else next.add(id);
        return next;
      });
      addToast({
        type: 'error',
        title: 'Could not update favourites',
        description: 'Check your connection and try again.',
      });
    }
  };

  const fetchPage = useCallback(async (nextPage: number, nextSubject: string, nextTopic: string, nextDuration: string, mode: 'full' | 'silent' | 'page') => {
    const user = getAuth().currentUser;
    if (!user) {
      if (mode !== 'silent') setErr('You are signed out. Sign in again to continue.');
      if (mode === 'full') setLoading(false);
      if (mode === 'page') setPaging(false);
      return;
    }
    if (mode === 'full') { setLoading(true); setErr(''); }
    if (mode === 'page') { setPaging(true); setErr(''); }
    try {
      const token = await user.getIdToken();
      const qs = new URLSearchParams({ page: String(nextPage), limit: String(PAGE_SIZE) });
      if (nextSubject && nextSubject !== 'All') qs.set('subject', nextSubject);
      if (nextTopic && nextTopic !== 'All') qs.set('topic', nextTopic);
      if (nextDuration && nextDuration !== 'All') qs.set('maxDuration', String(Number.parseInt(nextDuration, 10) || ''));
      const res = await fetch(`/api/student/video-resources?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Could not load the video classes. Pull down to retry.');
      const data: any = await res.json().catch(() => null);
      const list = Array.isArray(data?.videos) ? data.videos : [];
      const hasMoreNext = !!data?.hasMore;
      const topicList = Array.isArray(data?.topics) ? (data.topics as string[]) : [];
      cache = { page: nextPage, subject: nextSubject, topic: nextTopic, duration: nextDuration, topics: topicList, videos: list, hidden: Number(data?.hidden || 0), hasMore: hasMoreNext };
      setTopics(topicList);
      setVideos(list);
      setHiddenCount(cache.hidden);
      setPage(nextPage);
      setHasMore(hasMoreNext);
      setErr('');
    } catch (e: any) {
      if (mode !== 'silent') setErr(e?.message || 'Could not load the video classes. Pull down to retry.');
    } finally {
      if (mode === 'full') setLoading(false);
      if (mode === 'page') setPaging(false);
    }
  }, []);

  // First open: render the cached page instantly when it matches the current
  // subject, otherwise fetch. Any subject change re-queries from page 1.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      if (cache && cache.subject === subjectFilter && cache.topic === topicFilter && cache.duration === durationFilter) void fetchPage(cache.page, subjectFilter, topicFilter, durationFilter, 'silent');
      else void fetchPage(1, subjectFilter, topicFilter, durationFilter, 'full');
      return;
    }
    void fetchPage(1, subjectFilter, topicFilter, durationFilter, cache && cache.subject === subjectFilter && cache.topic === topicFilter && cache.duration === durationFilter ? 'silent' : 'full');
  }, [subjectFilter, topicFilter, durationFilter, fetchPage]);

  const gotoPage = (next: number) => {
    if (next < 1 || paging) return;
    void fetchPage(next, subjectFilter, topicFilter, durationFilter, 'page');
  };

  const subjects = useMemo(
    () => Array.from(new Set<string>(videos.map((v) => familyLabelOf(v.subject) || v.subject).filter(Boolean))).sort((a: string, b: string) => a.localeCompare(b)),
    [videos],
  );

  // Dropdown options: the student's registered subjects when the parent
  // supplies them, otherwise the subjects on the videos themselves.
  const dropdownSubjects = useMemo(
    // Batch 241: alphabetical, always, so the list reads the same whichever
    // side supplies it: the student's registered subjects first, the
    // subjects present on the videos otherwise.
    () => [...(registeredSubjects && registeredSubjects.length ? registeredSubjects : subjects)].sort((a: string, b: string) => a.localeCompare(b)),
    [registeredSubjects, subjects],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return videos.filter((v) => {
      // Batch 249: the screen's own filter compares family keys, never raw
      // strings, so a stored subject's case or name variant (Financial
      // Accounting vs Principles of Accounts, either case) can never drop
      // the student's own videos after the server has already matched them.
      if (subjectFilter !== 'All' && subjectKey(v.subject) !== subjectKey(subjectFilter)) return false;
      if (topicFilter !== 'All' && v.topic !== topicFilter) return false;
      if (!q) return true;
      return `${v.topic || ''} ${v.subjectLabel || v.subject} ${(v.examTypes || []).join(' ')} ${v.description || ''}`.toLowerCase().includes(q);
    });
  }, [videos, query, subjectFilter, topicFilter]);

  // Batch 290: the saved list, drawn from the loaded page.
  const favouriteVideos = useMemo(
    () => videos.filter((v) => favVideos.has(String(v.id || ''))),
    [videos, favVideos],
  );

  // Batch 321: the favourites popup honours the newest/oldest pick, sorted on
  // each video's addedAt date.
  const shownFavouriteVideos = useMemo(() => {
    const sorted = [...favouriteVideos].sort((a, b) =>
      String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    return favSort === 'newest' ? sorted : sorted.reverse();
  }, [favouriteVideos, favSort]);

  const toggleDetails = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const cardBg = dark ? 'bg-slate-800/70 border-slate-700' : 'bg-white border-[#E2E8F0]';
  const textMain = dark ? 'text-white' : 'text-[#0F172A]';
  const textSub = dark ? 'text-slate-400' : 'text-[#64748B]';

  // Branded skeleton: straight blocks in the facility colour family, never a
  // circular spinner. Only shown the very first time; afterwards the cached
  // list renders instantly.
  if (loading && mode === 'lessons') {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`rounded-[20px] border p-3 ${cardBg} animate-pulse`}>
            <div className="aspect-video w-full rounded-[14px]" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
            <div className="mt-3 space-y-2">
              <div className="h-3 w-3/4 rounded" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
              <div className="h-2.5 w-1/3 rounded" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-16">
      {/* Batch 945: the search and saved-videos row sits above the mode
          toggle, the same order the study materials section uses (search and
          favourites above the Personal/Library switch). Typing filters the
          shorts feed too. */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${textSub}`} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search video classes"
          className={`w-full h-11 pl-10 pr-3 rounded-[14px] text-xs font-semibold outline-none border transition-all ${
            dark
              ? 'bg-slate-800/80 border-slate-700 text-white placeholder:text-slate-500 focus:border-slate-500'
              : 'bg-white border-[#E2E8F0] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[var(--brand,#0F172A)]'
          }`}
          aria-label="Search video classes"
        />
        </div>
        <button
          type="button"
          onClick={() => setFavsOpen(true)}
          aria-label="Open saved videos"
          className={`w-11 h-11 shrink-0 rounded-[14px] border flex items-center justify-center cursor-pointer transition-colors ${
            dark
              ? 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500'
              : 'bg-white border-[#E2E8F0] text-slate-500 hover:border-slate-300'
          }`}
        >
          <Star className="w-4.5 h-4.5" />
        </button>
      </div>
      {lessonsAllowed && <LessonsShortsToggle mode={mode} onChange={setMode} dark={dark} />}
      {mode === 'shorts' ? (
        <ShortsFeed dark={dark} query={query} onHideBottomNav={onHideBottomNav} onHideToggles={onHideToggles} onExit={() => { if (lessonsAllowed) setMode('lessons'); else onExitSection?.(); }} />
      ) : (
      <>
      {/* Batch 167: the three filters sit side by side on one row — subjects
          on the left, topics in the middle, duration on the right. The
          subject dropdown is still the shared one that Study materials and
          Video classes keep in lockstep. When the subject has no topics yet
          the middle slot holds a quiet placeholder so the duration filter
          keeps its right-hand place. */}
      <div className="grid grid-cols-3 gap-2">
        <SubjectDropdown dark={dark} subjects={dropdownSubjects} value={subjectFilter} onChange={setSubjectFilter} />
        {/* Batch 241: the topic filter stays off until a subject is picked.
            On All subjects no topics render at all, only the quiet
            placeholder; picking a subject brings that subject's topics. */}
        {subjectFilter !== 'All' && topics.length > 0 ? (
          <SubjectDropdown
            dark={dark}
            subjects={topics}
            value={topicFilter}
            onChange={setTopicFilter}
            allLabel="All topics"
            ariaLabel="Choose a topic"
          />
        ) : (
          <div aria-hidden className={`h-11 px-3 rounded-[14px] border flex items-center gap-1.5 ${cardBg}`}>
            <span className={`text-xs font-extrabold truncate ${textSub}`}>All topics</span>
            <ChevronDown className={`w-4 h-4 shrink-0 ml-auto ${textSub}`} />
          </div>
        )}
        <SubjectDropdown
          dark={dark}
          subjects={DURATION_OPTIONS}
          value={durationFilter}
          onChange={setDurationFilter}
          allLabel="All durations"
          ariaLabel="Choose a duration"
        />
      </div>

      {err && (
        <div className={`rounded-[20px] border px-4 py-4 text-center ${cardBg}`}>
          <WifiOff className={`w-5 h-5 mx-auto mb-2 ${textSub}`} />
          <p className={`text-xs font-bold ${textMain}`}>{err}</p>
          <button
            onClick={() => fetchPage(page, subjectFilter, topicFilter, durationFilter, 'page')}
            className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-xs font-extrabold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Try again
          </button>
        </div>
      )}

      {/* Empty state: either nothing added yet, or everything on file is for
          a different exam than the one on this student's programme. */}
      {!err && videos.length === 0 && (
        <div className={`rounded-[20px] border px-4 py-10 text-center ${cardBg}`}>
          <div className="w-12 h-12 mx-auto rounded-2xl grid place-items-center mb-3" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.12))' }}>
            <MonitorPlay className="w-6 h-6" style={{ color: 'var(--brand,#0F172A)' }} />
          </div>
          <h4 className={`text-xs font-extrabold ${textMain}`}>No video classes yet</h4>
          <p className={`text-[11px] mt-1 max-w-[260px] mx-auto ${textSub}`}>
            Your learning resources will show video lessons here as soon as they are added. Check back soon.
          </p>
        </div>
      )}
      {!err && videos.length === 0 && hiddenCount > 0 && (
        <p className={`text-[11px] text-center ${textSub}`}>
          {hiddenCount} video{hiddenCount === 1 ? '' : 's'} exist{hiddenCount === 1 ? 's' : ''} for other exams.
        </p>
      )}

      {/* Video list: tap the thumbnail to open the big pop-up player; tap the
          small arrow under it to see the topic and description. */}
      {!err && shown.length > 0 && (
        <div className="space-y-3">
          {shown.map((v) => {
            const id = v.videoId || parseVideoId(v.youtubeUrl) || '';
            const open = openIds.has(v.id);
            return (
              <div key={v.id} className={`rounded-[20px] border p-3 ${cardBg}`}>
                <button
                  type="button"
                  onClick={() => setWatching(v)}
                  className="relative block w-full aspect-video rounded-[14px] overflow-hidden bg-slate-900"
                  title="Watch this video"
                >
                  <img
                    src={thumbUrl(id)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  />
                  <span className="absolute inset-0 grid place-items-center">
                    <span
                      className="w-11 h-11 rounded-full grid place-items-center shadow-lg"
                      style={{ background: 'var(--brand,#0F172A)' }}
                    >
                      <Play className="w-4.5 h-4.5 text-[var(--on-brand,#fff)] fill-[var(--on-brand,#fff)] ml-0.5" style={{ width: 18, height: 18 }} />
                    </span>
                  </span>
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 h-6 px-2 rounded-full bg-black/70 text-[10px] font-bold text-white">
                    <BookOpen className="w-3 h-3" /> {v.subject}
                  </span>
                  {(Number(v.views) || 0) >= 1 && (
                    <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 h-6 px-2 rounded-full bg-black/70 text-[10px] font-bold text-white">
                      <Eye className="w-3 h-3" /> {humanViews(v.views)}
                    </span>
                  )}
                </button>
                {/* Batch 184: the topic always shows. Batch 195: the arrow
                    points DOWN while closed so it reads as "there is more
                    here"; once the description opens, the arrow moves to the
                    BOTTOM of the card and points UP, so tapping it closes
                    the description and the arrow faces down again.
                    Exam tags stay server-side for filtering and no longer render
                    for the student. */}
                <div className="px-1 pt-1">
                  <h4 className={`text-xs font-extrabold leading-snug ${textMain}`}>{v.topic}</h4>
                </div>
                {open && v.description && (
                  <p className={`px-1 pb-1 text-[11px] leading-relaxed ${textSub}`}>{v.description}</p>
                )}
                {open && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleVideoFavourite(v); }}
                    className={`w-full flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-extrabold ${favVideos.has(v.id) ? 'text-amber-600' : textSub}`}
                  >
                    <Star className={`w-4 h-4 ${favVideos.has(v.id) ? 'fill-amber-400 text-amber-500' : ''}`} />
                    {favVideos.has(v.id) ? 'Saved to favourites' : 'Add to favourites'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleDetails(v.id)}
                  className={`w-full flex items-center justify-center gap-1 py-1.5 ${textSub}`}
                  aria-label={open ? 'Hide the video description' : 'Show the video description'}
                  aria-expanded={open}
                >
                  {open
                    ? <ChevronUp className="w-4 h-4" />
                    : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Pager (batch 45): the server sends one page at a time and decides
          whether a next page exists; the buttons only ask for it. */}
      {!err && videos.length > 0 && (hasMore || page > 1) && (
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => gotoPage(page - 1)}
            disabled={page <= 1 || paging}
            aria-label="Previous page"
            className={`w-9 h-9 rounded-xl border grid place-items-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${cardBg} ${textMain}`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className={`text-[11px] font-extrabold px-1 ${textSub}`}>{paging ? 'Loading' : `Page ${page}`}</span>
          <button
            type="button"
            onClick={() => gotoPage(page + 1)}
            disabled={!hasMore || paging}
            aria-label="Next page"
            className={`w-9 h-9 rounded-xl border grid place-items-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${cardBg} ${textMain}`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {!err && videos.length > 0 && shown.length === 0 && (
        <div className={`rounded-[20px] border px-4 py-8 text-center ${cardBg}`}>
          <p className={`text-xs font-extrabold ${textMain}`}>No video classes match</p>
          <p className={`text-[11px] mt-1 ${textSub}`}>Try another subject or clear the search.</p>
        </div>
      )}

      {/* Favourites modal (batch 290): the star beside the search bar lists
          the video classes the student saved. */}
      {favsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Saved video classes"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setFavsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 shadow-2xl animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col border ${dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-100'}`}
          >
            <div className={`flex items-center justify-between gap-3 pb-3 border-b ${dark ? 'border-slate-700' : 'border-slate-100'}`}>
              <div className="flex items-center gap-2">
                <Star className="w-4.5 h-4.5 fill-amber-400 text-amber-400" />
                <h3 className={`text-base font-black tracking-tight ${textMain}`}>Favourites</h3>
                <span className={`text-xs font-extrabold ${textSub}`}>({favouriteVideos.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setFavsOpen(false)}
                aria-label="Close"
                className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer shrink-0 transition-colors ${dark ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {favouriteVideos.length > 1 && (
              <div className={`flex items-center gap-2 py-3 border-b shrink-0 ${dark ? 'border-slate-700' : 'border-slate-100'}`}>
                <span className={`text-[10px] font-black uppercase tracking-wider ${textSub}`}>Sort</span>
                <button
                  type="button"
                  onClick={() => setFavSort('newest')}
                  aria-pressed={favSort === 'newest'}
                  style={favSort === 'newest' ? { background: 'var(--brand, #EA580C)' } : undefined}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${favSort === 'newest' ? 'text-white' : dark ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  Newest
                </button>
                <button
                  type="button"
                  onClick={() => setFavSort('oldest')}
                  aria-pressed={favSort === 'oldest'}
                  style={favSort === 'oldest' ? { background: 'var(--brand, #EA580C)' } : undefined}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${favSort === 'oldest' ? 'text-white' : dark ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  Oldest
                </button>
              </div>
            )}
            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {favouriteVideos.length === 0 ? (
                <div className="text-center py-10 space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl grid place-items-center" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.12))' }}>
                    <Star className="w-6 h-6" style={{ color: 'var(--brand,#0F172A)' }} />
                  </div>
                  <h4 className={`text-xs font-extrabold ${textMain}`}>No favourites yet</h4>
                  <p className={`text-[11px] mt-1 max-w-[260px] mx-auto ${textSub}`}>
                    Open a video's details and tap the star to save it here for next time.
                  </p>
                </div>
              ) : shownFavouriteVideos.map((v) => {
                const vid = v.videoId || parseVideoId(v.youtubeUrl) || '';
                return (
                  <div
                    key={v.id}
                    onClick={() => { setFavsOpen(false); setWatching(v); }}
                    className={`rounded-[16px] border p-3 flex items-center gap-3 cursor-pointer transition-all active:scale-[0.99] ${dark ? 'border-slate-700 bg-slate-800/50' : 'border-[#E2E8F0] bg-white'}`}
                  >
                    <div className="relative w-24 h-[54px] rounded-[10px] overflow-hidden bg-slate-900 shrink-0">
                      {vid && (
                        <img src={thumbUrl(vid)} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className={`text-xs font-extrabold leading-snug ${textMain}`}>{v.topic}</h4>
                      <p className={`text-[10px] font-bold mt-1 ${textSub}`}>{v.subject}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); toggleVideoFavourite(v); }}
                      aria-label="Remove from favourites"
                      className="p-1 cursor-pointer"
                    >
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {watching && (
        <VideoPlayerModal video={watching} dark={dark} onClose={() => setWatching(null)} />
      )}
      </>
      )}
    </div>
  );
};

export default VideoClassesSection;
