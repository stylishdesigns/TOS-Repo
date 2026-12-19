import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../tos/tosShared';
import { useApp } from '../../context/AppContext';
import { countdownRows, markShownDay, readShownDay, todayKey, type CountdownRow } from './examCountdown';

// Batch 919: the exam countdown splash now speaks to the student and only
// the student. The admin-facing furniture is gone: no daily-rhythm badge,
// no closing-instruction line, no dismiss button, no header title.
// What stays is the information itself: the facility's name small at the
// top, and one centered block per exam the student registered for - the
// exam name and its start date on top, the days-left number huge in the
// middle, and "days to go" beneath it. A single exam centers alone on the
// page; two or three stack and the whole group centers, the digits
// stepping down a size so everything fits. The once-a-day rhythm (from
// 8:00 AM on the device clock), the quiet single fetch and the
// swipe-down-to-put-it-away gesture are unchanged from batch 918.
// Batch 935: an X button sits at the top-right so the student can put it
// away with one tap (it stays away until the next morning's window), and
// the facility's name sits lower and reads bigger.

interface Props { programmes: unknown; enabled: boolean; }

const fmtDate = (date: string): string => {
  const p = String(date || '').split('-').map((x) => Number(x));
  if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return String(date || '');
  try {
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-NG', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  } catch { return String(date); }
};

export const ExamCountdownSplash: React.FC<Props> = ({ programmes, enabled }) => {
  const { centreName, brandAccent, bgTheme } = useApp();
  const dark = bgTheme === 'dark';
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(brandAccent || '')) ? String(brandAccent) : '#2563EB';
  const [rows, setRows] = useState<CountdownRow[] | null>(null);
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
      setRows(countdownRows(r?.exams, programmes));
    } catch { setRows([]); }
  }, [programmes]);

  const evaluate = useCallback(() => {
    if (!enabled || !rows || rows.length === 0) return;
    const now = new Date();
    if (readShownDay() === todayKey(now)) return;
    // The daily window opens at 8:00 AM on the device's clock. An open made
    // before 8 waits for the first look after 8, including one later the
    // same session; the minute check below pops it right at 8:00 for a
    // student who left the app open overnight.
    if (now.getHours() < 8) return;
    setOpen(true);
  }, [enabled, rows]);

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
    markShownDay(todayKey());
  }, []);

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

  if (!open || !rows || rows.length === 0) return null;
  const shell = dark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900';
  const sub = dark ? 'text-slate-400' : 'text-slate-500';
  const faint = dark ? 'text-slate-500' : 'text-slate-400';
  const divider = dark ? 'bg-slate-700' : 'bg-slate-200';
  const digit = rows.length === 1 ? 'text-8xl' : rows.length === 2 ? 'text-7xl' : 'text-6xl';
  return (
    <div
      className="fixed inset-0 z-[90]"
      style={{ background: 'rgba(15,23,42,0.55)' }}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
    >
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
        </div>
        <div className="flex-1 flex flex-col items-center justify-center px-8">
          {rows.map((r, i) => (
            <React.Fragment key={r.name}>
              {i > 0 && <div className={`h-px w-14 ${divider} my-6`} />}
              <div className="text-center">
                <p className="text-xl font-black tracking-tight">{r.name}</p>
                <p className={`text-xs ${sub} mt-1`}>Starts {fmtDate(r.date)}</p>
                {r.days === 0 ? (
                  <p className="mt-5 text-lg font-black" style={{ color: accent }}>Your papers start today</p>
                ) : (
                  <>
                    <p className={`${digit} font-black leading-none mt-5`} style={{ color: accent, fontVariantNumeric: 'tabular-nums' }}>{r.days}</p>
                    <p className={`text-[10px] font-black uppercase tracking-[0.25em] ${faint} mt-3`}>days to go</p>
                  </>
                )}
              </div>
            </React.Fragment>
          ))}
        </div>
        <div className="h-10 shrink-0" />
      </div>
    </div>
  );
};

export default ExamCountdownSplash;
