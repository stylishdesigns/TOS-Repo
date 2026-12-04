// Batch 175: study-material video links play INSIDE the app with the same
// see-through shield the video-resources player carries (batch 43 geometry,
// from the user's own phone screenshot). The top band covers the title,
// channel row, volume, CC and settings buttons; the bottom band covers the
// copy-link button, the suggested-video card and the YouTube logo, while
// play/pause, the timeline, double-tap 10-second skip and (through our own
// button, so the shield stays over the player) full screen stay live. The
// end screen, the suggested videos that lead out of the app, is covered the
// moment a video finishes, with a Watch again button in its place.
import React, { useEffect, useRef, useState } from 'react';
import { Maximize, Minimize, RotateCcw } from 'lucide-react';

// Full-screen shield geometry (batch 183): in full screen the bands close
// in around the player so the copy-link button is dead there too (the
// shorts action rail sits on the right edge in the band between the top
// and bottom bars). Top: the title, share and copy-link bar. Bottom: a
// full-width band over the taller full-screen bar, timeline, watermark and
// YouTube logo. Right: the action-rail column. Only the play/pause tap
// area and our own fullscreen button stay live.

const playerSrc = (embedUrl: string): string => {
  // enablejsapi is what lets this component hear YouTube's own "ended"
  // state; rel=0 keeps the suggested cards to the same channel.
  if (embedUrl.includes('enablejsapi=')) return embedUrl;
  const glue = embedUrl.includes('?') ? '&' : '?';
  return `${embedUrl}${glue}enablejsapi=1&rel=0`;
};

export const ShieldedVideoPlayer: React.FC<{ embedUrl: string; title: string }> = ({ embedUrl, title }) => {
  const [ended, setEnded] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [isFs, setIsFs] = useState(false);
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
      // The iframe carries no allowFullScreen, so YouTube's own fullscreen
      // button is gone and ours owns fullscreen. If the player still manages
      // to grab fullscreen for itself, hand it to our wrapper instead.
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
      } catch { /* messages that are not YouTube's are ignored */ }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const replay = () => {
    setEnded(false);
    const win = frameRef.current?.contentWindow;
    if (win) {
      win.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
      win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
    }
  };

  return (
    <div ref={wrapRef} className="video-fs-wrap relative w-full aspect-video max-h-full rounded-xl bg-black shadow-2xl overflow-hidden">
      <iframe
        ref={frameRef}
        src={playerSrc(embedUrl)}
        title={title}
        className="w-full h-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      />
      {/* Two see-through bands (batch 43 geometry). In full screen they
          close in around the player (batch 183), so the copy-link button
          and the shorts action rail are dead too and only play/pause stays
          live, alongside our own fullscreen button. */}
      {isFs ? (
        <>
          <span aria-hidden className="absolute left-0 top-0 w-full" style={{ height: '46%', pointerEvents: 'auto' }} />
          <span aria-hidden className="absolute left-0 bottom-0 w-full" style={{ height: '30%', pointerEvents: 'auto' }} />
          <span aria-hidden className="absolute" style={{ top: '46%', height: '24%', right: 0, width: '24%', pointerEvents: 'auto' }} />
        </>
      ) : (
        <>
          <span aria-hidden className="absolute left-0 top-0 w-full" style={{ height: '46%', pointerEvents: 'auto' }} />
          <span aria-hidden className="absolute left-0 bottom-0 w-full" style={{ height: '25%', pointerEvents: 'auto' }} />
        </>
      )}
      {fullscreenSupported && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}
          aria-label={isFs ? 'Exit full screen' : 'Open full screen'}
          className="absolute grid place-items-center rounded-lg bg-black/45 text-white/85 hover:text-white transition-colors"
          style={{ right: '1.5%', bottom: isFs ? '32%' : '25.8%', width: '12%', height: '11.5%', pointerEvents: 'auto', minWidth: 34, minHeight: 34 }}
        >
          {isFs ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
      )}
      {ended && (
        <div
          className="absolute inset-0 z-10 grid place-items-center"
          style={{ pointerEvents: 'auto', background: 'rgba(2, 6, 23, 0.72)' }}
        >
          <button
            type="button"
            onClick={replay}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold shadow-xl"
          >
            <RotateCcw className="w-4 h-4" /> Watch again
          </button>
        </div>
      )}
    </div>
  );
};
