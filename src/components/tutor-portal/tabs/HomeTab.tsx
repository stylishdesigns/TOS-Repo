import React, { useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { Tutor } from '../../../types';
import {
  Calendar,
  Clock,
  BookOpen,
  ChevronRight,
  Star,
  X,
  ClipboardList,
  BarChart3,
  Wallet
} from 'lucide-react';
import { formatDateLong } from '../../../lib/paymentDates';
import { computeNextPayDate, payDueStatus } from '../../../lib/staffPay';
import { CalendarView } from '../../common/CalendarView';
import { TutorHistoryView } from './TutorHistoryView';
import { slotsToActivities, dayNameFromDate } from '../../../lib/planner';
import { useScrollLock } from '../../../hooks/useScrollLock';
import { NextPayDetails } from './NextPayDetails';

interface HomeTabProps {
  tutor: Tutor;
  onNavigateTab: (tab: string, focus?: string) => void;
}

// One-tap shortcuts from the homepage into the sections the bottom nav does
// not carry. focus is read by TutorPortal when the target tab mounts.
const QUICK_ACCESS = [
  { key: 'materials', label: 'Study Materials', caption: 'Upload & view', icon: BookOpen, tab: 'classes', focus: 'materials' },
  { key: 'assessment', label: 'Assessment', caption: 'CBT tests', icon: ClipboardList, tab: 'assessment', focus: 'assessment' },
  { key: 'performance', label: 'Performance', caption: 'Analytics', icon: BarChart3, tab: 'assessment', focus: 'performance' },
];

export const HomeTab: React.FC<HomeTabProps> = ({ tutor, onNavigateTab }) => {
  const { timetable, settings, plannerReminders, addPlannerReminder, removePlannerReminder, updatePlannerReminder, getTutorRatingStats } = useApp();

  // Batch 226: the rating card reads the live classRatings pool through
  // getTutorRatingStats, so the average shown is the real average of every
  // rating left on this tutor's classes. tutor.rating was a field nothing
  // ever updated, which is why the card stayed at 0.0 after a rating.
  const tutorRatingStats = getTutorRatingStats(tutor.id);
  const [showSchedule, setShowSchedule] = useState(false);
  const [consentSplash, setConsentSplash] = useState(false);
  const [nextPayOpen, setNextPayOpen] = useState(false);
  const [showRatings, setShowRatings] = useState(false);
  const [showGreeting, setShowGreeting] = useState(false);
  useScrollLock(showSchedule || consentSplash);
  useScrollLock(showRatings);
  useScrollLock(showGreeting);

  // Filter classes for this tutor
  const myClasses = timetable.filter(slot =>
    slot.tutorId === tutor.id ||
    slot.tutorName.toLowerCase() === tutor.name.toLowerCase()
  );

  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];

  // Current week range (Monday to Sunday), the same window the Classes tab uses
  const weekRange = (() => {
    const currentDayOfWeek = now.getDay();
    const mondayOffset = currentDayOfWeek === 0 ? -6 : 1 - currentDayOfWeek;
    const monday = new Date(now);
    monday.setDate(now.getDate() + mondayOffset);
    monday.setHours(0, 0, 0, 0);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    return { monday, sunday };
  })();

  // Get today's active classes
  const todayClasses = myClasses
    .filter(c => c.date === todayStr && (c.status === 'active' || !c.status))
    .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

  // Get upcoming classes if none today
  const upcomingClasses = myClasses
    .filter(c => c.date > todayStr && (c.status === 'active' || !c.status))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''))
    .slice(0, 3);

  const displayClasses = todayClasses.length > 0 ? todayClasses : upcomingClasses;
  const classSectionTitle = todayClasses.length > 0 ? "Today's Classes" : "Upcoming Classes";

  // Real count of this tutor's classes in the current week
  const weekCount = myClasses.filter(c => {
    if (!(c.status === 'active' || !c.status)) return false;
    if (!c.date) return true;
    const d = new Date(c.date + 'T00:00:00');
    return d >= weekRange.monday && d <= weekRange.sunday;
  }).length;

  // The next class still ahead of us today
  const nextClass = todayClasses.find(c => {
    const start = c.startTime || (c.time || '').split(' - ')[0];
    if (!start || !start.includes(':')) return false;
    const [h, m] = start.split(':').map(Number);
    const t = new Date();
    t.setHours(h, m || 0, 0, 0);
    return t.getTime() >= now.getTime() - 5 * 60 * 1000;
  });

  const timeOfDay = now.getHours() < 12 ? 'morning' : now.getHours() < 17 ? 'afternoon' : 'evening';

  // Classes still awaiting the tutor's consent. A slot whose period has
  // already passed without consent is no longer pending (batch 105): it reads
  // as not consented, the same rule the Classes tab applies.
  function consentExpired(c: any): boolean {
    if (!c || c.status !== 'pending_tutor_consent' || !c.date || !c.time) return false;
    try {
      const parts = String(c.time).split(' - ');
      if (!parts[1]) return false;
      const cleaned = String(parts[1]).trim().toUpperCase();
      let end24 = cleaned;
      if (cleaned.includes('AM') || cleaned.includes('PM')) {
        const [time, modifier] = cleaned.split(' ');
        const [hours, minutes] = time.split(':').map(Number);
        let h = hours;
        if (modifier === 'PM' && h < 12) h += 12;
        if (modifier === 'AM' && h === 12) h = 0;
        end24 = `${String(h).padStart(2, '0')}:${String(minutes || 0).padStart(2, '0')}`;
      }
      const [y, mo, d] = String(c.date).split('-').map(Number);
      const [eh, em] = end24.split(':').map(Number);
      return new Date().getTime() > new Date(y, (mo || 1) - 1, d || 1, eh || 0, em || 0).getTime();
    } catch {
      return false;
    }
  }
  const pendingCount = myClasses.filter(c => c.status === 'pending_tutor_consent' && !consentExpired(c)).length;
  // Batch 179: the consent tap needs the classes themselves, not just the count.
  const pendingClasses = myClasses.filter(c => c.status === 'pending_tutor_consent' && !consentExpired(c));
  // Batch 179: the consent tap carries the tapped class into the Classes tab,
  // which opens the week actually holding it.
  const openConsentClass = (c?: any) => {
    if (!c) return;
    setConsentSplash(false);
    onNavigateTab('classes', c.date ? `class:${c.id}|${c.date}` : undefined);
  };

  // Batch 203: today's and upcoming class cards jump to the class's own
  // calendar date in the Classes tab, the same jump the consent tap makes.
  const openClassOnCalendar = (cls?: any) => {
    if (!cls) return;
    onNavigateTab('classes', cls.date ? `class:${cls.id}|${cls.date}` : undefined);
  };

  const formatTimeAMPM = (time: string) => {
    if (!time) return '';
    const [hours, minutes] = time.split(':').map(Number);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const hours12 = hours % 12 || 12;
    return `${hours12}:${minutes.toString().padStart(2, '0')} ${ampm}`;
  };

  return (
    <div className="space-y-4 px-4 py-3 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* 1. Tutor Hero Welcome Card: the same design language as the student portal */}
      <div
        onClick={() => setShowGreeting(true)}
        className="relative overflow-hidden rounded-2xl bg-white text-slate-900 shadow-lg border border-slate-200 cursor-pointer active:scale-[0.99] transition-transform"
      >
        <div className="absolute top-0 right-0 w-36 h-36 bg-orange-500/15 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute bottom-0 left-10 w-24 h-24 bg-amber-500/10 rounded-full blur-xl pointer-events-none" />

        {/* Batch 230: the profile photo is a proper circle now (the old tall
            strip cropped every picture like a zoom) and every line of text
            sits centred; the department and session tag closes the card at
            the bottom centre. The card tap still opens the full greetings
            (Batch 112 kept). */}
        <div className="relative z-10 flex items-center gap-5 px-5 py-5">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-full overflow-hidden border-2 border-orange-500/70 bg-slate-50">
            {tutor.avatar ? (
              <img
                src={tutor.avatar}
                alt={tutor.name}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-slate-50 flex items-center justify-center text-2xl font-black text-slate-400">
                {tutor.name.split(' ').map(n => n[0]).slice(0, 2).join('')}
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="text-center">
              <span className="text-xs text-orange-400 font-semibold">{`Good ${timeOfDay},`}</span>
              <h2 className="text-lg font-black tracking-tight text-slate-900 line-clamp-1">
                {tutor.name}
              </h2>
              <p className="text-[10px] font-bold text-slate-500 mt-0.5 flex items-center justify-center gap-1">
                <Calendar className="w-3 h-3 text-orange-400" />
                <span>Day: {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              </p>
            </div>
            <div className="mt-auto pt-4 flex justify-center">
              <div className="inline-flex items-center space-x-1.5 text-slate-500 text-xs bg-slate-50 border border-slate-200 rounded-full px-3 py-1">
                <BookOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                <span className="font-semibold truncate">{tutor.department || 'Academics'} • {settings.academicSession}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 1b. Pay flash: next pay date and the amount, nothing else. Batch 112
          made it a steady display card. Batch 209: the text is white pinned on
          the facility's brand colour (inline, so no canvas sweep can flip it),
          and the card itself is the way in: a tap opens the next-pay details
          splash that used to sit behind the More tab's My Pay. The card still
          turns red while a pay is overdue. */}
      {(() => {
        const t = tutor as any;
        if (!t?.payFrequency) return null;
        const nextPay = computeNextPayDate(t.payFrequency, t.payDay, t.lastPaidAt);
        if (!nextPay) return null;
        const status = payDueStatus(nextPay);
        const rate = Number(t.ratePerPeriod);
        const amount = Number.isFinite(rate) && rate > 0 ? `₦${rate.toLocaleString('en-NG')}` : '';
        return (
          <button
            type="button"
            onClick={() => setNextPayOpen(true)}
            style={{ color: '#FFFFFF' }}
            className={`w-full rounded-2xl p-3.5 flex items-center space-x-2.5 border text-left active:scale-[0.99] transition-transform ${
              status === 'overdue'
                ? 'bg-rose-500 border-rose-400 text-white'
                : 'bg-[var(--brand,#EA580C)] border-black/10 text-white'
            }`}
          >
            <Wallet style={{ color: '#FFFFFF' }} className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <p style={{ color: '#FFFFFF' }} className="text-[10px] font-black uppercase tracking-widest opacity-90">Next Pay</p>
              <p style={{ color: '#FFFFFF' }} className="text-xs font-bold truncate">
                {formatDateLong(nextPay)}{amount ? ` · ${amount}` : ''}
              </p>
            </div>
            <ChevronRight style={{ color: '#FFFFFF' }} className="w-4 h-4 shrink-0 opacity-90" />
          </button>
        );
      })()}

      <NextPayDetails open={nextPayOpen} onClose={() => setNextPayOpen(false)} tutor={tutor as any} />

      {/* 2. Quick Stats: real numbers only, no student totals */}
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onNavigateTab('classes')}
          className="bg-white rounded-2xl p-5 text-slate-900 border border-slate-200 shadow-xs text-left relative overflow-hidden group hover:scale-[1.02] hover:border-slate-300 transition-all cursor-pointer"
        >
          <div className="absolute -right-4 -top-4 w-16 h-16 bg-slate-100 rounded-full blur-xl" />
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center">
              <BookOpen className="w-4 h-4 text-slate-700" />
            </div>
            <Calendar className="w-3.5 h-3.5 text-slate-300" />
          </div>
          <p className="text-3xl font-black tracking-tighter text-slate-900">{weekCount}</p>
          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">Classes This Week</p>
        </button>

        <button
          onClick={() => setShowRatings(true)}
          className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs text-left group hover:scale-[1.02] hover:border-amber-300 transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center">
              <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
            </div>
            <ChevronRight strokeWidth={2.75} className="w-3.5 h-3.5 text-slate-700" />
          </div>
          <p className="text-3xl font-black tracking-tighter text-slate-900">{tutorRatingStats.totalRatings > 0 ? tutorRatingStats.averageRating.toFixed(1) : (typeof tutor.rating === 'number' ? tutor.rating.toFixed(1) : '0.0')}</p>
          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">Tutor Rating</p>
        </button>
      </div>

      {/* 3. Quick Access: one-tap shortcuts into the sections the bottom nav does not carry */}
      <div className="space-y-2.5">
        <h3 className="font-black text-slate-900 text-sm uppercase tracking-wider px-1">Quick Access</h3>
        <div className="grid grid-cols-2 gap-3">
          {QUICK_ACCESS.map((s) => (
            <button
              key={s.key}
              onClick={() => onNavigateTab(s.tab, s.focus)}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 text-left group hover:border-[var(--brand,#EA580C)] hover:scale-[1.02] transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center">
                <s.icon className="w-4 h-4 text-[var(--brand,#EA580C)]" />
              </div>
              <p className="text-[13px] font-black text-slate-900 mt-2.5 leading-tight">{s.label}</p>
              <p className="text-[11px] font-bold text-slate-400 mt-0.5">{s.caption}</p>
            </button>
          ))}

          <button
            onClick={() => setShowSchedule(true)}
            className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 text-left group hover:border-[var(--brand,#EA580C)] hover:scale-[1.02] transition-all cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center">
              <Calendar className="w-4 h-4 text-[var(--brand,#EA580C)]" />
            </div>
            <p className="text-[13px] font-black text-slate-900 mt-2.5 leading-tight">My Planner</p>
            <p className="text-[11px] font-bold text-slate-400 mt-0.5">Your schedule</p>
          </button>
        </div>
      </div>

      {/* 4. Next Class Banner */}
      {nextClass && (
        <button
          onClick={() => openClassOnCalendar(nextClass)}
          className="w-full flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-200 text-slate-900 shadow-lg group hover:scale-[1.01] transition-all"
        >
          <div className="flex items-center space-x-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-slate-500" />
            </div>
            <div className="text-left min-w-0">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-500">Next Class Today</p>
              <p className="text-sm font-black truncate">
                {nextClass.subject} · {formatTimeAMPM(nextClass.startTime || nextClass.time.split(' - ')[0])}
              </p>
            </div>
          </div>
          <ChevronRight strokeWidth={2.75} className="w-5 h-5 text-slate-400 group-hover:text-slate-700 group-hover:translate-x-1 transition-all shrink-0" />
        </button>
      )}

      {/* 5. Consent needed banner (batch 179: one class opens its week; two or
          more first show the splash, and a tap there opens that week) */}
      {pendingCount > 0 && (
        <button
          onClick={() => { if (pendingClasses.length > 1) setConsentSplash(true); else openConsentClass(pendingClasses[0]); }}
          className="w-full flex items-center justify-between p-4 bg-amber-50 border border-amber-200 rounded-2xl group hover:scale-[1.01] transition-all"
        >
          <div className="flex items-center space-x-3 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <div className="text-left min-w-0">
              <p className="text-sm font-black text-amber-900">{pendingCount} {pendingCount === 1 ? 'class' : 'classes'} awaiting your consent</p>
              <p className="text-[10px] font-bold text-amber-700">Review the schedule and confirm</p>
            </div>
          </div>
          <ChevronRight strokeWidth={2.75} className="w-5 h-5 text-amber-600 group-hover:translate-x-1 transition-all shrink-0" />
        </button>
      )}

      {/* 6. Dynamic Classes Preview */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-black text-slate-900 text-sm uppercase tracking-wider">{classSectionTitle}</h3>
          <button
            onClick={() => onNavigateTab('classes')}
            className="text-[11px] font-bold text-[var(--brand,#EA580C)] hover:underline"
          >
            Full Timetable
          </button>
        </div>

        <div className="space-y-3">
          {displayClasses.length === 0 ? (
            <div className="bg-white p-6 rounded-2xl border border-slate-100 text-center space-y-2">
              <div className="w-10 h-10 bg-slate-50 rounded-full flex items-center justify-center mx-auto">
                <Calendar className="w-5 h-5 text-slate-300" />
              </div>
              <p className="text-xs font-bold text-slate-400">No scheduled classes found.</p>
            </div>
          ) : (
            displayClasses.map((cls) => (
              <div
                key={cls.id}
                onClick={() => openClassOnCalendar(cls)}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between group hover:border-[var(--brand,#EA580C)] transition-all cursor-pointer"
              >
                <div className="flex items-center space-x-4">
                  <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm font-black text-slate-900 leading-tight">{cls.subject}</p>
                    <div className="flex items-center space-x-2 mt-1">
                      <span className="text-[10px] font-bold text-slate-500 flex items-center">
                        <Clock className="w-3 h-3 mr-1" />
                        {formatTimeAMPM(cls.startTime || cls.time.split(' - ')[0])}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">•</span>
                      <span className="text-[10px] font-bold text-slate-500">{cls.room || 'No Room'}</span>
                      {cls.date !== todayStr && (
                        <>
                          <span className="text-[10px] font-bold text-slate-400">•</span>
                          <span className="text-[10px] font-black text-[var(--brand,#EA580C)] uppercase">
                            {new Date(cls.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <ChevronRight strokeWidth={2.75} className="w-5 h-5 text-slate-700 group-hover:text-[var(--brand,#EA580C)] group-hover:translate-x-1 transition-all" />
              </div>
            ))
          )}
        </div>
      </div>

      <CalendarView
        isOpen={showSchedule}
        onClose={() => setShowSchedule(false)}
        activities={[...slotsToActivities(myClasses), ...plannerReminders]}
        title="My Planner"
        onAddActivity={addPlannerReminder}
        onRemoveActivity={removePlannerReminder}
        onEditActivity={updatePlannerReminder}
      />

      {/* 6. Tutor Ratings splash: the full history opens as a bottom sheet */}
      <style>{`@keyframes tosSheetUp{from{transform:translateY(100%)}to{transform:translateY(0)}}.tos-sheet-up{animation:tosSheetUp .28s cubic-bezier(.22,1,.36,1)}`}</style>
      {showRatings && (
        <div className="fixed inset-0 z-[70]">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setShowRatings(false)} />
          <div className="absolute bottom-0 left-0 right-0 top-[8vh]">
            <div className="h-full max-w-md mx-auto bg-white rounded-t-[28px] overflow-hidden shadow-2xl tos-sheet-up flex flex-col">
              <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mt-2.5 shrink-0" />
              <div className="flex-1 overflow-y-auto">
                <TutorHistoryView tutor={tutor} onBack={() => setShowRatings(false)} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. Full greetings splash: the greeting card opens into a full page from the bottom */}
      {showGreeting && (
        <div className="fixed inset-0 z-[70]">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setShowGreeting(false)} />
          <div className="absolute bottom-0 left-0 right-0 top-[6vh]">
            <div className="h-full max-w-md mx-auto bg-white rounded-t-[28px] overflow-hidden shadow-2xl tos-sheet-up flex flex-col">
              <button
                onClick={() => setShowGreeting(false)}
                aria-label="Close greetings"
                className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/25 backdrop-blur-md border border-white/30 flex items-center justify-center text-white cursor-pointer active:scale-90 transition-transform"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="relative bg-[var(--brand,#EA580C)] text-[var(--on-brand,#fff)] px-6 pt-10 pb-9 overflow-hidden shrink-0">
                <div className="absolute top-0 right-0 w-40 h-40 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2 blur-2xl" />
                <div className="absolute bottom-0 left-0 w-28 h-28 bg-black/10 rounded-full translate-y-1/2 -translate-x-1/2 blur-xl" />
                <div className="relative z-10 flex items-center space-x-4">
                  {tutor.avatar ? (
                    <img src={tutor.avatar} alt={tutor.name} className="w-20 h-20 rounded-3xl object-cover border-2 border-white/40 shadow-xl shrink-0" />
                  ) : (
                    <div className="w-20 h-20 rounded-3xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center font-black text-3xl shadow-xl shrink-0">
                      {tutor.name.split(' ').map(n => n[0]).slice(0, 2).join('')}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-3xl font-black tracking-tight leading-tight">Good {timeOfDay},</p>
                    <p className="text-xl font-black tracking-tight leading-tight mt-0.5 truncate">{tutor.name}!</p>
                    <p className="text-[10px] font-black uppercase tracking-widest opacity-90 mt-2 flex items-center gap-1.5">
                      <Calendar className="w-3 h-3" />
                      <span>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                    </p>
                  </div>
                </div>
                <p className="relative z-10 text-[11px] font-medium opacity-75 mt-4">
                  {tutor.department || 'Academics'} • {settings.academicSession}
                </p>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-5 space-y-3">
                {[
                  { label: 'Classes today', value: `${todayClasses.length}` },
                  { label: 'Next class', value: nextClass ? `${nextClass.subject} · ${formatTimeAMPM(nextClass.startTime || nextClass.time.split(' - ')[0])}` : 'Nothing else today' },
                  { label: 'Awaiting your consent', value: `${pendingCount}` },
                  { label: 'Classes this week', value: `${weekCount}` },
                  { label: 'Tutor rating', value: tutorRatingStats.totalRatings > 0 ? tutorRatingStats.averageRating.toFixed(1) : (typeof tutor.rating === 'number' ? tutor.rating.toFixed(1) : '0.0') },
                ].map(row => (
                  <div key={row.label} className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-200">
                    <span className="text-xs font-black text-slate-500 uppercase tracking-wider">{row.label}</span>
                    <span className="text-sm font-black text-slate-900 text-right">{row.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Batch 179: with two or more classes awaiting consent, list each one
          here first; tapping one opens its own week on the schedule. */}
      {consentSplash && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setConsentSplash(false)} />
          <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-[28px] shadow-2xl animate-in slide-in-from-bottom-4 duration-300 max-h-[70vh] flex flex-col">
            <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <p className="text-sm font-black text-slate-900">{pendingCount} {pendingCount === 1 ? 'class' : 'classes'} awaiting your consent</p>
                <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Tap a class to open its week on the schedule</p>
              </div>
              <button onClick={() => setConsentSplash(false)} className="p-2 hover:bg-slate-50 rounded-xl transition-all" aria-label="Close">
                <X strokeWidth={2.5} className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
              {pendingClasses.map((c) => (
                <button
                  key={c.id}
                  onClick={() => openConsentClass(c)}
                  className="w-full text-left p-4 bg-amber-50/60 border border-amber-100 rounded-2xl hover:bg-amber-50 active:scale-[0.99] transition-all flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-black text-slate-900 truncate">{c.subject}</p>
                    <p className="text-[11px] font-bold text-amber-700 mt-0.5">
                      {[c.date ? dayNameFromDate(c.date) : '', c.date, c.time].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <ChevronRight strokeWidth={2.75} className="w-5 h-5 text-amber-500 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
