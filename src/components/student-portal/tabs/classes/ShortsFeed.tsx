import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAuth } from 'firebase/auth';
import { GraduationCap, RefreshCw, MonitorPlay, RotateCcw, ArrowLeft } from 'lucide-react';
import { tiktokPlayerUrl } from '../../../../lib/videoLinks';
import type { VideoResource } from '../../../../types';

/**
 * Shorts (batch 173): the vertical, TikTok-style feed of the shorts the TOS
 * admin adds in the console. One short per screen, swipe up for the next,
 * the active short plays and everything else pauses. A shield covers
 * everything that leads out of the app (title, channel row, timeline,
 * buttons, the end screen) so a tap on the uncovered middle strip only
 * pauses or plays. When a short ends the feed scrolls to the next one on
 * its own; on the last one it replays.
 *
 * Visibility is decided on the server: the shorts tagged for the exams on
 * the student's programme, the shorts tagged Generic (every student on the
 * programme) and the shorts tagged subjects the student actually registered.
 */

/** Player URL: no autoplay parameter, because several iframes are mounted
 *  at once and only the one in view may ever sound. Playback is driven by
 *  the JS API (playVideo / pauseVideo posted to the active slide) instead.
 *  Fullscreen is deliberately NOT allowed on the shorts player. */
const shortsPlayerUrl = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;

/** Batch 192: TikTok shorts play through TikTok's own hosted player, which
 *  drives itself (no YouTube JS API). The postMessage play/pause below is
 *  YouTube-only and simply never matches a TikTok frame; the uncovered
 *  middle strip still pauses or plays a TikTok with a tap, and the shield
 *  bands cover TikTok's title, caption and control stack exactly as they
 *  cover YouTube's. The feed still scrolls on by itself when a YouTube
 *  short ends; a TikTok short waits for the swipe like the feed's manual
 *  path. */
const tiktokShortPlayerUrl = (id: string) => tiktokPlayerUrl(id);

/** Batch 173 shield geometry for the vertical player, in percent of the
 *  slide height: the top band covers the title and the channel row, the
 *  bottom band covers the whole control stack including the timeline and
 *  the end screen. The uncovered middle strip is pause/play only, exactly
 *  what the user asked for on shorts. */
const SHORTS_TOP_BAND = 40;
const SHORTS_BOTTOM_BAND = 35;

/** The feed shows a bounded, freshly-shuffled slice each day (the platform
 *  does not need to read the whole library to fill a phone screen). */
const MAX_SLIDES = 30;

/** Module-level cache: re-opening the Shorts toggle renders the last feed
 *  instantly while a quiet refresh runs underneath, the same pattern the
 *  lesson list uses. */
let cache: VideoResource[] | null = null;

/** Stable daily shuffle: seeded by the date plus each short's id, so the
 *  order is fresh every day but stays put within the day. */
const daySeed = () => new Date().toISOString().slice(0, 10);
const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const ShortsFeed: React.FC<{ dark: boolean; query?: string; onHideBottomNav?: (hide: boolean) => void; onHideToggles?: (hide: boolean) => void; onExit?: () => void }> = ({ dark, query = '', onHideBottomNav, onHideToggles, onExit }) => {
  const [allShorts, setAllShorts] = useState<VideoResource[]>(cache || []);
  const [loading, setLoading] = useState(!cache);
  const [err, setErr] = useState('');
  const [active, setActive] = useState(0);
  const [ended, setEnded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const framesRef = useRef<(HTMLIFrameElement | null)[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastEndedAt = useRef(0);
  const activeRef = useRef(0);

  // Batch 945: the search box above the mode toggle filters the feed too,
  // the way the lessons list and the study materials search do.
  const shorts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allShorts;
    return allShorts.filter((v) => `${v.topic || ''} ${v.subject || ''} ${v.title || ''}`.toLowerCase().includes(q));
  }, [allShorts, query]);

  // A new query restarts the feed from the top.
  useEffect(() => {
    setActive(0);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [query]);

  const load = useCallback(async () => {
    const user = getAuth().currentUser;
    if (!user) {
      setErr('You are signed out. Sign in again to continue.');
      setLoading(false);
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/student/short-resources', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Could not load the shorts. Pull down to retry.');
      const data: any = await res.json().catch(() => null);
      const list: VideoResource[] = Array.isArray(data?.shorts) ? data.shorts : [];
      const seed = daySeed();
      const ordered = list.slice().sort((a, b) => hashStr(seed + a.id) - hashStr(seed + b.id));
      cache = ordered;
      setAllShorts(ordered);
      setErr('');
    } catch (e: any) {
      setErr(e?.message || 'Could not load the shorts. Pull down to retry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const post = (i: number, func: string) => {
    const win = framesRef.current[i]?.contentWindow;
    if (win) win.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  };

  // Only the slide in view plays; every other short pauses the moment the
  // active slide changes (or the feed first opens).
  useEffect(() => {
    if (!shorts.length) return;
    setEnded(false);
    for (let i = 0; i < Math.min(shorts.length, MAX_SLIDES); i++) {
      post(i, i === active ? 'playVideo' : 'pauseVideo');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, shorts]);

  // Swipe tracking: the slide nearest the middle of the screen is the one
  // that plays.
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || !shorts.length) return;
    const next = Math.min(shorts.length - 1, Math.max(0, Math.round(el.scrollTop / Math.max(1, el.clientHeight))));
    setActive((prev) => (prev === next ? prev : next));
  };

  // End screen: cover it with our own overlay (the shield already sits
  // there), then move to the next short on our own; the last one replays.
  // Batch 175: the same messages also track whether the short in view is
  // really playing, so the bottom navigation can hide while it plays and
  // come back the moment it is paused. Only the slide in view may move
  // the play state.
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      try {
        const data: any = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        const state = typeof data?.info?.playerState === 'number'
          ? data.info.playerState
          : (data?.event === 'onStateChange' && typeof data?.info === 'number' ? data.info : undefined);
        if (typeof state !== 'number') return;
        const activeWin = framesRef.current[activeRef.current]?.contentWindow;
        if (ev.source && activeWin && ev.source !== activeWin) return;
        if (state === 1) {
          setPlaying(true);
          setEnded(false);
        } else if (state === 2) {
          setPlaying(false);
        } else if (state === 0 && Date.now() - lastEndedAt.current > 1500) {
          lastEndedAt.current = Date.now();
          setEnded(true);
        }
      } catch { /* messages that are not YouTube's are ignored */ }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => { activeRef.current = active; }, [active]);

  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(() => {
      if (active < shorts.length - 1) {
        const el = scrollRef.current;
        const next = active + 1;
        if (el) el.scrollTo({ top: next * Math.max(1, el.clientHeight), behavior: 'smooth' });
        setActive(next);
      } else {
        const win = framesRef.current[active]?.contentWindow;
        if (win) {
          win.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
          win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
        }
        setEnded(false);
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [ended, active, shorts.length]);

  // Batch 175: the bottom navigation hides while a short really plays and
  // comes back the moment it pauses; leaving the feed restores it too.
  const onHideRef = useRef(onHideBottomNav);
  onHideRef.current = onHideBottomNav;
  // Batch 179: hold the navigation hidden for the whole feed (paused shorts
  // included); the section restores it when the feed is left.
  useEffect(() => {
    onHideRef.current?.(true);
    return () => { onHideRef.current?.(false); };
  }, []);
  // Batch 183: the Classes tab's section toggles hide with the feed too.
  const onHideTogglesRef = useRef(onHideToggles);
  onHideTogglesRef.current = onHideToggles;
  useEffect(() => {
    onHideTogglesRef.current?.(true);
    return () => { onHideTogglesRef.current?.(false); };
  }, []);

  const cardBg = dark ? 'bg-slate-800/70 border-slate-700' : 'bg-white border-[#E2E8F0]';
  const textMain = dark ? 'text-white' : 'text-[#0F172A]';
  const textSub = dark ? 'text-slate-400' : 'text-[#64748B]';

  // Batch 1004: the way out. The feed holds the Classes tab's switch row and
  // the bottom navigation while it plays, and a facility with the lessons
  // switched off has no Lessons pill to leave by, so the feed carries its own
  // back control in every state it renders.
  const backRow = onExit ? (
    <button
      type="button"
      onClick={onExit}
      aria-label="Back"
      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[12px] border text-[11px] font-extrabold cursor-pointer active:scale-95 transition-transform ${dark ? 'bg-slate-800/80 border-slate-700 text-slate-200' : 'bg-white border-[#E2E8F0] text-[#0F172A]'}`}
    >
      <ArrowLeft className="w-4 h-4" /> Back
    </button>
  ) : null;

  if (loading) {
    return (
      <div className="space-y-3">
        {backRow}
        <div className={`relative rounded-[24px] overflow-hidden ${cardBg}`} style={{ height: '78vh', minHeight: 480 }}>
          <div className="absolute inset-0 grid place-items-center">
            <div className="w-10 h-10 rounded-2xl animate-pulse" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.2))' }} />
          </div>
        </div>
      </div>
    );
  }

  if (err) {
    return (
      <div className="space-y-2">
        {backRow}
      <div className={`rounded-[20px] border px-4 py-4 text-center ${cardBg}`}>
        <RefreshCw className={`w-5 h-5 mx-auto mb-2 ${textSub}`} />
        <p className={`text-xs font-bold ${textMain}`}>{err}</p>
        <button
          onClick={() => { setErr(''); setLoading(!cache); void load(); }}
          className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-xs font-extrabold"
        >
          Try again
        </button>
      </div>
      </div>
    );
  }

  if (!shorts.length) {
    return (
      <div className="space-y-2">
        {backRow}
      <div className={`rounded-[20px] border px-4 py-10 text-center ${cardBg}`}>
        <div className="w-12 h-12 mx-auto rounded-2xl grid place-items-center mb-3" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.12))' }}>
          <MonitorPlay className="w-6 h-6" style={{ color: 'var(--brand,#0F172A)' }} />
        </div>
        <h4 className={`text-xs font-extrabold ${textMain}`}>No video classes yet</h4>
        <p className={`text-[11px] mt-1 max-w-[260px] mx-auto ${textSub}`}>
          Your learning resources will show video lessons here as soon as they are added. Check back soon.
        </p>
      </div>
      </div>
    );
  }

  const slides = shorts.slice(0, MAX_SLIDES);

  return (
    <div className="relative rounded-[24px] overflow-hidden bg-black" style={{ height: '78vh', minHeight: 480 }}>
      <div ref={scrollRef} onScroll={onScroll} className="shorts-feed h-full overflow-y-scroll overscroll-y-contain snap-y snap-mandatory">
        {slides.map((s, i) => {
          const generic = String(s.subject || '').trim().toLowerCase() === 'generic';
          return (
            <div key={s.id} className="relative h-full w-full snap-start snap-always bg-black">
              <iframe
                ref={(el) => { framesRef.current[i] = el; }}
                src={s.videoKind === 'tiktok' ? tiktokShortPlayerUrl(s.videoId) : shortsPlayerUrl(s.videoId)}
                title={s.topic}
                className="absolute inset-0 w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              />
              {/* The shield: everything that leads out of the app is
                  covered; the uncovered middle strip is pause/play only. */}
              <span aria-hidden className="absolute left-0 top-0 w-full" style={{ height: `${SHORTS_TOP_BAND}%`, pointerEvents: 'auto' }} />
              <span aria-hidden className="absolute left-0 bottom-0 w-full" style={{ height: `${SHORTS_BOTTOM_BAND}%`, pointerEvents: 'auto' }} />
              {/* Our own caption sits inside the covered band, pointer-events
                  none, so the student always knows what they are watching. */}
              <div className="absolute left-3 right-16 z-10 pointer-events-none" style={{ bottom: '5%' }}>
                <p className="text-white text-xs font-extrabold leading-snug drop-shadow-md line-clamp-2">{s.topic}</p>
                <div className="flex gap-1.5 mt-1.5 flex-wrap">
                  {!generic && String(s.subject || '').trim() && (
                    <span className="inline-flex items-center gap-1 h-5 px-2 rounded-full bg-black/60 text-[10px] font-extrabold text-white">
                      <GraduationCap className="w-3 h-3" /> {s.subject}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {/* Batch 1004: the back chip rides the covered top band (40% of the
          feed), above the shield and the iframe, so it is tappable no matter
          what the player is doing underneath. */}
      {onExit && (
        <button
          type="button"
          onClick={onExit}
          aria-label="Back"
          className="absolute left-3 top-3 z-30 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/70 text-white text-[11px] font-extrabold shadow-lg cursor-pointer active:scale-95 transition-transform"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
      )}
      {ended && (
        <div className="absolute inset-0 z-20 grid place-items-center pointer-events-none" style={{ background: 'rgba(2, 6, 23, 0.55)' }}>
          <div className="inline-flex items-center gap-2 h-10 px-4 rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold shadow-xl pointer-events-none">
            <RotateCcw className="w-4 h-4" /> {active < slides.length - 1 ? 'Next one coming up' : 'Watch again'}
          </div>
        </div>
      )}
    </div>
  );
};

export default ShortsFeed;
