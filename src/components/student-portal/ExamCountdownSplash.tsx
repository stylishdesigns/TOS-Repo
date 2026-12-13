import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../tos/tosShared';
import { useApp } from '../../context/AppContext';
import { countdownRows, markShownDay, readShownDay, todayKey, daysUntil, type CountdownRow } from './examCountdown';

// Batch 918: the exam countdown splash. The first thing a student sees when
// they open the app each day: a FULL-SCREEN sheet, by the user's ruling, that
// covers the whole app and lists every exam they registered for, each with
// the days left until its papers begin. It shows once a day, from 8:00 AM on
// the device's clock, and a swipe down or the Got it button keeps it away
// until the next morning, when the days have ticked down.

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
  const card = dark ? 'border-slate-700' : 'border-slate-200';
  const sub = dark ? 'text-slate-400' : 'text-slate-500';
  const faint = dark ? 'text-slate-500' : 'text-slate-400';
  return (
    <div
      className="fixed inset-0 z-[90]"
      style={{ background: 'rgba(15,23,42,0.55)' }}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
    >
      <div
        className={`absolute inset-x-0 top-0 bottom-0 ${shell} flex flex-col overflow-hidden`}
        style={{ transform: `translateY(${dragY}px)`, transition: dragStart.current == null ? 'transform .25s ease' : 'none' }}
      >
        <div
          className="px-6 pt-6 pb-5 shrink-0 text-white"
          style={{ background: `linear-gradient(135deg, ${accent}, color-mix(in oklab, ${accent} 72%, black))` }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-80">{centreName || 'Your facility'}</p>
              <h2 className="text-xl font-black mt-1">Exam countdown</h2>
            </div>
            <span className="text-[10px] font-black uppercase tracking-wider bg-white/15 rounded-full px-3 py-1 shrink-0">Once a day</span>
          </div>
          <p className="text-xs opacity-80 mt-2">Every exam you registered for, in days. Swipe down or tap Got it.</p>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
          {rows.map((r) => (
            <div key={r.name} className={`rounded-2xl border ${card} p-4 flex items-center justify-between gap-3`}>
              <div>
                <p className="text-base font-black">{r.name}</p>
                <p className={`text-xs ${sub} mt-0.5`}>Starts {fmtDate(r.date)}</p>
                {r.days === 0 && (
                  <span className="inline-block mt-2 text-[10px] font-black uppercase tracking-wider text-white rounded-full px-2.5 py-1" style={{ background: accent }}>
                    Your papers start today
                  </span>
                )}
              </div>
              {r.days > 0 && (
                <div className="text-right shrink-0">
                  <p className="text-4xl font-black leading-none">{r.days}</p>
                  <p className={`text-[10px] font-black uppercase tracking-wider ${faint} mt-1`}>days to go</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className={`px-6 pb-6 pt-3 shrink-0 border-t ${card}`}>
          <button type="button" onClick={close} className="w-full rounded-full py-3 text-sm font-black text-white" style={{ background: accent }}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExamCountdownSplash;
