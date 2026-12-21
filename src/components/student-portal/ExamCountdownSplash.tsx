import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { api } from '../tos/tosShared';
import { useApp } from '../../context/AppContext';
import {
  countdownMoves, markShownDay, readShownDay, shownKeyFor, todayKey, type CountdownMove,
} from './examCountdown';

// Batch 995: the countdown splash is animated now, so nobody has to guess
// which number is today's. When it opens it first shows YESTERDAY's countdown
// exactly as it read yesterday - the number sitting where the student always
// sees it - then that number shrinks and slides off to the left while today's
// number slides in from the right and lands in the middle, and an arrow fades
// in between the two. Yesterday's number is today's days-left plus one, since
// a day has passed. One push at a time, top row first, so the page reads the
// same way it counts down. Each registered exam keeps its own card with its
// name, the moving digits and its start date.
//
// Batch 995 also opens the splash to TUTORS and CENTRE ADMINS: same screen,
// same once-a-day rhythm and the same animation, but their rows are the exam
// programmes their facility registered for rather than a student's own, and
// they keep their own once-a-day marker so a portal cannot use up another's
// morning. Students keep everything batch 918, 919 and 935 gave them: the
// once-a-day window from 8:00 AM, the facility's name small at the top, the
// quiet single read, the X button and the swipe down to put it away.

interface Props { programmes: unknown; enabled: boolean; audience?: 'student' | 'staff'; }

const fmtDate = (date: string): string => {
  const p = String(date || '').split('-').map((x) => Number(x));
  if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return String(date || '');
  try {
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-NG', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  } catch { return String(date); }
};

// One size per exam count: the digit, the row's height, how far the old number
// travels left and how far the new one starts out to the right.
const SIZES: Record<number, { digit: string; stage: number; dx: number; from: number }> = {
  1: { digit: 'text-8xl', stage: 132, dx: 148, from: 220 },
  2: { digit: 'text-7xl', stage: 108, dx: 118, from: 180 },
  3: { digit: 'text-6xl', stage: 96, dx: 100, from: 156 },
};

// The three sets of keyframes, built from the sizes above. Each element's own
// style already sits at the settled end of the move, and the animation (with
// fill both) holds it at the start of the move until its turn comes. A device
// that asks for less motion gets the settled row and no animation at all.
const CD_CSS = (() => {
  const parts: string[] = [];
  for (const n of [1, 2, 3]) {
    const { dx, from } = SIZES[n];
    const mid = Math.round(dx / 2);
    parts.push(`@keyframes tosCdOld${n}{0%,12%{transform:translateX(0) scale(1);opacity:1}62%,100%{transform:translateX(-${dx}px) scale(.56);opacity:.5}}`);
    parts.push(`@keyframes tosCdNew${n}{0%,14%{transform:translateX(${from}px) scale(.82);opacity:0}32%{opacity:1}62%,100%{transform:translateX(0) scale(1);opacity:1}}`);
    parts.push(`@keyframes tosCdArrow${n}{0%,42%{transform:translateX(-${mid}px) scale(.6);opacity:0}62%,100%{transform:translateX(-${mid}px) scale(1);opacity:1}}`);
    parts.push(`.tos-cd-old${n}{transform:translateX(-${dx}px) scale(.56);opacity:.5;animation:tosCdOld${n} 2.1s cubic-bezier(.22,.9,.24,1) both}`);
    parts.push(`.tos-cd-new${n}{transform:translateX(0) scale(1);opacity:1;animation:tosCdNew${n} 2.1s cubic-bezier(.22,.9,.24,1) both}`);
    parts.push(`.tos-cd-arrow${n}{transform:translateX(-${mid}px) scale(1);opacity:1;animation:tosCdArrow${n} 2.1s ease both}`);
    parts.push(`@media (prefers-reduced-motion: reduce){.tos-cd-old${n},.tos-cd-new${n},.tos-cd-arrow${n}{animation:none}}`);
  }
  return parts.join('');
})();

export const ExamCountdownSplash: React.FC<Props> = ({ programmes, enabled, audience = 'student' }) => {
  const { centreName, brandAccent, bgTheme } = useApp();
  const dark = bgTheme === 'dark';
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(brandAccent || '')) ? String(brandAccent) : '#2563EB';
  const markerKey = shownKeyFor(audience);
  const [moves, setMoves] = useState<CountdownMove[] | null>(null);
  const [open, setOpen] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);
  const fetchedRef = useRef(false);

  // One quiet read per app open. No auto-refresh: the dates come from the
  // registry the platform owns, and a stale list for one day never matters.
  const fetchRows = useCallback(async () => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    try {
      const r: any = await api('/api/public/exam-countdown');
      setMoves(countdownMoves(r?.exams, programmes));
    } catch { setMoves([]); }
  }, [programmes]);

  const evaluate = useCallback(() => {
    if (!enabled || !moves || moves.length === 0) return;
    const now = new Date();
    if (readShownDay(markerKey) === todayKey(now)) return;
    // The daily window opens at 8:00 AM on the device's clock. An open made
    // before 8 waits for the first look after 8, including one later the
    // same session; the minute check below pops it right at 8:00 for a
    // student who left the app open overnight.
    if (now.getHours() < 8) return;
    setOpen(true);
  }, [enabled, moves, markerKey]);

  useEffect(() => { if (enabled) void fetchRows(); }, [enabled, fetchRows]);
  useEffect(() => { evaluate(); }, [evaluate]);
  useEffect(() => {
    if (!enabled) return;
    const wake = () => evaluate();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    const timer = window.setInterval(wake, 60000);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.clearInterval(timer);
    };
  }, [enabled, evaluate]);

  const close = useCallback(() => {
    setOpen(false);
    setDragY(0);
    markShownDay(todayKey(), markerKey);
  }, [markerKey]);

  const onTouchStart = (e: React.TouchEvent) => { dragStart.current = e.touches[0].clientY; };
  const onTouchMove = (e: React.TouchEvent) => {
    if (dragStart.current == null) return;
    const dy = e.touches[0].clientY - dragStart.current;
    if (dy > 0) setDragY(dy);
  };
  const onTouchEnd = () => {
    if (dragStart.current == null) return;
    const dy = dragY;
    dragStart.current = null;
    if (dy > 110) close(); else setDragY(0);
  };

  if (!open || !moves || moves.length === 0) return null;
  const shell = dark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900';
  const sub = dark ? 'text-slate-400' : 'text-slate-500';
  const card = dark ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-white';
  const cfg = SIZES[Math.min(moves.length, 3)];
  const oldNum = dark ? '#64748b' : '#94a3b8';
  const delayOf = (i: number) => `${i * 0.38}s`;
  return (
    <div
      className="fixed inset-0 z-[90]"
      style={{ background: 'rgba(15,23,42,0.55)' }}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
    >
      <style>{CD_CSS}</style>
      <div
        className={`absolute inset-0 ${shell} flex flex-col overflow-hidden`}
        style={{ transform: `translateY(${dragY}px)`, transition: dragStart.current == null ? 'transform .25s ease' : 'none' }}
      >
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); close(); }}
          aria-label="Close"
          className={`absolute top-3 right-3 z-10 w-11 h-11 rounded-full flex items-center justify-center active:scale-95 ${dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-500'}`}
        >
          <X className="w-5 h-5" />
        </button>
        <div className="shrink-0 pt-12 text-center">
          <p className="text-sm font-black uppercase tracking-[0.2em]" style={{ color: accent }}>
            {centreName || 'Your facility'}
          </p>
          {/* Batch 1008: the splash says what it is, so the animation is never
              mistaken for any other digital display. */}
          <h2 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight">Examination Countdown</h2>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center px-6 gap-3">
          {moves.map((m, i) => (
            <div key={m.name} className={`w-full max-w-sm rounded-2xl border px-4 pt-3 pb-2 ${card}`}>
              <p className="text-lg font-black tracking-tight text-center">{m.name}</p>
              {m.to === 0 ? (
                <p className="py-4 text-lg font-black text-center" style={{ color: accent }}>Your papers start today</p>
              ) : (
                <div className="relative" style={{ height: cfg.stage }}>
                  <div className={`absolute inset-0 flex flex-col items-center justify-center tos-cd-old${Math.min(moves.length, 3)}`} style={{ animationDelay: delayOf(i) }}>
                    <span className={`${cfg.digit} font-black leading-none`} style={{ color: oldNum, fontVariantNumeric: 'tabular-nums' }}>{m.from}</span>
                    <span className={`text-[10px] font-black uppercase tracking-[0.28em] mt-2.5 ${sub}`}>Yesterday</span>
                  </div>
                  <div className={`absolute inset-0 flex flex-col items-center justify-center tos-cd-new${Math.min(moves.length, 3)}`} style={{ animationDelay: delayOf(i) }}>
                    <span className={`${cfg.digit} font-black leading-none`} style={{ color: accent, fontVariantNumeric: 'tabular-nums' }}>{m.to}</span>
                    <span className="text-[10px] font-black uppercase tracking-[0.28em] mt-2.5" style={{ color: accent }}>Today</span>
                  </div>
                  <div className={`absolute inset-0 flex items-center justify-center tos-cd-arrow${Math.min(moves.length, 3)}`} style={{ animationDelay: delayOf(i) }}>
                    <ArrowLeft className="w-6 h-6" style={{ color: accent }} strokeWidth={3} />
                  </div>
                </div>
              )}
              <p className={`text-xs text-center ${sub}`}>Starts {fmtDate(m.date)}</p>
            </div>
          ))}
        </div>
        <div className="h-10 shrink-0" />
      </div>
    </div>
  );
};

export default ExamCountdownSplash;
