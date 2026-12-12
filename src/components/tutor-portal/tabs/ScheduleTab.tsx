import React, { useState, useEffect } from 'react';
import { useApp } from '../../../context/AppContext';
import { 
  Calendar, 
  Clock, 
  MapPin, 
  Users,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Info,
  X,
  User,
  GraduationCap,
  Bell,
  BookOpen,
  CheckCircle2,
} from 'lucide-react';
import { ModernSelect } from '../../ui/ModernSelect';
import { BrandDatePicker } from '../../ui/BrandDatePicker';
import { TimetableSlot, Tutor } from '../../../types';
import { useScrollLock } from '../../../hooks/useScrollLock';
import { TutorMaterialsSection } from './TutorMaterialsSection';
import { dayNameFromDate, weekRangeFromOffset, mondayOf } from '../../../lib/planner';
import { withStepTimeout } from '../../../lib/stepTimeout';

interface ScheduleTabProps {
  tutor: Tutor;
  initialSection?: string | null;
  /** Batch 179: the portal's theme, so the status pills can wear the
      Lessons/Shorts toggle's light and dark looks exactly. */
  dark?: boolean;
}

// Branded time dropdown options (batch 180): 15-minute steps from 06:00 to
// 22:00, matching the stored HH:MM slot times exactly.
const TIME_OPTIONS = Array.from({ length: 65 }, (_, i) => {
  const mins = 6 * 60 + i * 15;
  const v = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  return { value: v, label: v };
});

export const ScheduleTab: React.FC<ScheduleTabProps> = ({ tutor, initialSection, dark }) => {
  const { timetable, programmes, settings, consentToTimetableSlot, requestTimetablePostponement, rejectTimetableSlot, updateTimetableSlot, studyMaterials, currentUser, students, plannerReminders, addPlannerReminder, removePlannerReminder, updatePlannerReminder, addToast } = useApp();
  const [activeSection, setActiveSection] = useState<'classes' | 'materials'>(initialSection === 'materials' ? 'materials' : 'classes');

  // Batch 191: a schedule action that stalls unfreezes the page and names
  // the step that stalled, instead of hanging the portal forever.
  const stallToast = (err: unknown) => {
    const e = err as { step?: string };
    addToast({
      type: 'error',
      title: 'This took too long',
      description: e?.step
        ? `${e.step} The page is free again; check the schedule before trying once more.`
        : 'The action did not finish. The page is free again; try once more.',
    });
  };
  const [selectedDay, setSelectedDay] = useState<'All' | string>('All');
  const [selectedStatus, setSelectedStatus] = useState<string>('All');
  
  const [viewingSession, setViewingSession] = useState<TimetableSlot | null>(null);
  const [hasConsented, setHasConsented] = useState(false);
  const [tutorTopic, setTutorTopic] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [actionType, setActionType] = useState<'none' | 'postpone' | 'reject'>('none');
  // Batch 176: the postponement proposal — the tutor proposes the new time,
  // the facility confirms it before the class moves.
  const [proposedDate, setProposedDate] = useState('');
  const [proposedStart, setProposedStart] = useState('');
  const [proposedEnd, setProposedEnd] = useState('');
  useScrollLock(!!viewingSession);

  // Materials this tutor has already uploaded. Attaching a material to a
  // class only picks from these; uploads happen in Study Materials.
  const myMaterials = studyMaterials.filter((m) =>
    (m.tutorId && (m.tutorId === tutor.id || m.tutorId === currentUser?.uid)) ||
    (!m.tutorId && !!m.tutorName && m.tutorName.toLowerCase() === (tutor.name || '').toLowerCase())
  );
  const attachedIds = new Set((viewingSession?.materials || []).map((m) => m.id));
  const availableMaterials = myMaterials.filter((m) => !attachedIds.has(m.id));
  const canAttach = viewingSession?.status === 'pending_tutor_consent';
  const [attachOpen, setAttachOpen] = useState(false);
  useEffect(() => { setAttachOpen(false); }, [viewingSession?.id]);

  const handleAttachMaterial = async (materialId: string) => {
    if (!materialId || !viewingSession) return;
    const mat = myMaterials.find((m) => m.id === materialId);
    if (!mat || attachedIds.has(mat.id)) return;
    const next = [...(viewingSession.materials || []), { id: mat.id, title: mat.title }];
    setViewingSession({ ...viewingSession, materials: next });
    try {
      await withStepTimeout(updateTimetableSlot(viewingSession.id, { materials: next }), 'Attaching the material');
    } catch (err) {
      stallToast(err);
    }
  };

  const handleDetachMaterial = async (materialId: string) => {
    if (!viewingSession) return;
    const next = (viewingSession.materials || []).filter((m) => m.id !== materialId);
    setViewingSession({ ...viewingSession, materials: next });
    try {
      await withStepTimeout(updateTimetableSlot(viewingSession.id, { materials: next }), 'Removing the material');
    } catch (err) {
      stallToast(err);
    }
  };

  // Week navigation: a schedule repeated for every <weekday> of the month
  // writes each of those dates its own class, so the tutor flips weeks and
  // every repeated day shows on the week that actually holds it, not just
  // the current week.
  const [weekOffset, setWeekOffset] = useState(0);
  const weekRange = React.useMemo(
    () => weekRangeFromOffset(new Date(), weekOffset),
    [weekOffset]
  );

  // Batch 179: a homepage consent tap lands on the week actually holding
  // that class (focus is `class:<slotId>|<YYYY-MM-DD>`) and flashes its card.
  const [highlightSlot, setHighlightSlot] = useState('');
  useEffect(() => {
    if (!initialSection || !initialSection.startsWith('class:')) return;
    const ref = initialSection.slice('class:'.length);
    const [slotId, dateStr] = ref.split('|');
    if (dateStr) {
      const target = new Date(`${dateStr}T00:00:00`);
      if (!isNaN(target.getTime())) {
        setWeekOffset(Math.round((mondayOf(target).getTime() - mondayOf(new Date()).getTime()) / (7 * 86400000)));
      }
    }
    if (slotId) {
      setHighlightSlot(slotId);
      const t = window.setTimeout(() => setHighlightSlot(''), 6000);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getWeekDateForDay = (targetDay: string) => {
    const dayIndexMap: Record<string, number> = {
      Monday: 0,
      Tuesday: 1,
      Wednesday: 2,
      Thursday: 3,
      Friday: 4,
      Saturday: 5,
      Sunday: 6,
    };
    const offset = dayIndexMap[targetDay] ?? 0;
    const targetDate = new Date(weekRange.monday);
    targetDate.setDate(weekRange.monday.getDate() + offset);
    return targetDate.getDate();
  };

  // Filter timetable for this tutor and for the selected week (flip with the arrows)
  let myClasses = (timetable || []).filter(slot => {
    const isMySlot = slot.tutorId === tutor.id || 
      (slot.tutorName && slot.tutorName.toLowerCase() === tutor.name.toLowerCase());
    if (!isMySlot) return false;

    if (slot.date) {
      const slotDate = new Date(slot.date + 'T00:00:00');
      return slotDate >= weekRange.monday && slotDate <= weekRange.sunday;
    }
    return true;
  });

  // Apply Status & Day Filters
  // Batch 105: a pending-consent slot whose period has already passed is no
  // longer awaiting anything. It leaves the Pending bucket and shows a
  // distinct "Not consented to" state instead. Display-only: the stored
  // status is untouched, so history stays honest.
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
  if (selectedStatus === 'expired_consent') {
    myClasses = myClasses.filter((s: any) => consentExpired(s));
  } else if (selectedStatus !== 'All') {
    myClasses = myClasses.filter(s => (s.status === selectedStatus || (!s.status && selectedStatus === 'active')) && !(s.status === 'pending_tutor_consent' && consentExpired(s)));
  }
  if (selectedDay !== 'All') myClasses = myClasses.filter(s => s.date ? dayNameFromDate(s.date) === selectedDay : s.day === selectedDay);

  const pendingClasses = myClasses.filter(c => c.status === 'pending_tutor_consent' && !consentExpired(c));
  const notConsentedClasses = myClasses.filter((c: any) => consentExpired(c));
  const activeClasses = myClasses.filter(c => c.status === 'active' || !c.status || c.status === 'postponed');

  const daysList = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const tutorSubjects = React.useMemo(() => {
    const set = new Set<string>(tutor.subjects || []);
    (timetable || []).forEach(slot => {
      if (slot.tutorId === tutor.id || (slot.tutorName && slot.tutorName.toLowerCase() === tutor.name.toLowerCase())) {
        set.add(slot.subject);
      }
    });
    return Array.from(set);
  }, [timetable, tutor.id, tutor.name, tutor.subjects]);

  const formatTimeAMPM = (time: string) => {
    if (!time) return '';
    const [hours, minutes] = time.split(':').map(Number);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const hours12 = hours % 12 || 12;
    return `${hours12}:${minutes.toString().padStart(2, '0')} ${ampm}`;
  };

  const formatTimeRangeAMPM = (range: string) => {
    if (!range || !range.includes(' - ')) return range;
    const [start, end] = range.split(' - ');
    return `${formatTimeAMPM(start)} - ${formatTimeAMPM(end)}`;
  };

  const parseTo24H = (timeStr: string) => {
    if (!timeStr) return "00:00";
    const cleaned = timeStr.trim().toUpperCase();
    if (!cleaned.includes('AM') && !cleaned.includes('PM')) return cleaned;
    
    const [time, modifier] = cleaned.split(' ');
    let [hours, minutes] = time.split(':').map(Number);
    if (modifier === 'PM' && hours < 12) hours += 12;
    if (modifier === 'AM' && hours === 12) hours = 0;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
  };

  const getLocalDateTime = (dateStr: string, time24: string) => {
    if (!dateStr || !time24) return new Date();
    const [year, month, day] = dateStr.split('-').map(Number);
    const [hours, minutes] = time24.split(':').map(Number);
    return new Date(year, month - 1, day, hours, minutes);
  };

  const isFinished = (timeStr: string, date: string) => {
    if (!timeStr || !date) return false;
    const parts = timeStr.split(' - ');
    const endTime = parseTo24H(parts[1]);
    const endDateTime = getLocalDateTime(date, endTime);
    const now = new Date();
    return now.getTime() > endDateTime.getTime();
  };

  const isInSession = (timeStr: string, date: string) => {
    if (!timeStr || !date) return false;
    const parts = timeStr.split(' - ');
    const startTime = parseTo24H(parts[0]);
    const endTime = parseTo24H(parts[1]);
    const now = new Date();
    const startDateTime = getLocalDateTime(date, startTime);
    const endDateTime = getLocalDateTime(date, endTime);
    return now.getTime() >= startDateTime.getTime() && now.getTime() <= endDateTime.getTime();
  };

  const isNextUp = (timeStr: string, date: string) => {
    if (!timeStr || !date) return false;
    const parts = timeStr.split(' - ');
    const startTime = parseTo24H(parts[0]);
    const startDateTime = getLocalDateTime(date, startTime);
    const now = new Date();
    return now.getTime() < startDateTime.getTime();
  };

  const [isProcessing, setIsProcessing] = useState(false);

  const handleConsent = async () => {
    if (!viewingSession || !hasConsented) return;
    setIsProcessing(true);
    try {
      await withStepTimeout(consentToTimetableSlot(viewingSession.id, tutorTopic.trim() || undefined), 'Saving your consent');
      setViewingSession(null);
      setTutorTopic('');
      setHasConsented(false);
    } catch (err) {
      stallToast(err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleStatusAction = async () => {
    if (!viewingSession || !actionReason.trim() || actionType === 'none') return;
    if (actionType === 'postpone' && (!proposedDate.trim() || !proposedStart.trim() || !proposedEnd.trim())) return;
    setIsProcessing(true);
    try {
      if (actionType === 'postpone') {
        // Batch 176: the tutor proposes the new time; the admin confirms it.
        await withStepTimeout(requestTimetablePostponement(viewingSession.id, actionReason, proposedDate, `${proposedStart} - ${proposedEnd}`, viewingSession.status), 'Sending the postponement request');
      } else if (actionType === 'reject') {
        await withStepTimeout(rejectTimetableSlot(viewingSession.id, actionReason, viewingSession.status), 'Sending your decline');
      } else {
        await withStepTimeout(updateTimetableSlot(viewingSession.id, { status: 'postponed', postponedNote: actionReason }), 'Saving the postponement');
      }
      setViewingSession(null);
      setActionReason('');
      setProposedDate('');
      setProposedStart('');
      setProposedEnd('');
      setActionType('none');
    } catch (err) {
      stallToast(err);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="p-5 space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* 1. Switch at top: "My Classes | Study Materials" */}
      <div className="bg-white rounded-[14px] p-1 border border-slate-200 shadow-xs grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => setActiveSection('classes')}
          className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
            activeSection === 'classes'
              ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          My Classes
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('materials')}
          className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
            activeSection === 'materials'
              ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Study Materials
        </button>
      </div>

      {activeSection === 'materials' ? (
        <TutorMaterialsSection
          tutor={tutor}
          subjects={tutorSubjects}
        />
      ) : (
        <>

      {/* Status Filter Pills (All Exam filter removed per user instructions) */}
      {/* Batch 179: the toggled-on pill wears the Lessons/Shorts toggle's
          look from the student portal: a white knob with dark text on a
          quiet grey track, never the dark or facility brand fill. */}
      <div className={`p-1.5 rounded-2xl flex items-center justify-between overflow-hidden ${dark ? 'bg-slate-700/50' : 'bg-slate-200/70'}`}>
        <div className="flex flex-nowrap overflow-x-auto gap-1 scrollbar-none w-full">
          {/* Batch 206: Reschedule/Rejected/Not Consented pills removed; a class
              in one of those states stays visible under All Classes with its
              status label, the four everyday filters are all the tab needs. */}
          {[{ id: 'All', label: 'All Classes' }, { id: 'active', label: 'Approved' }, { id: 'pending_tutor_consent', label: 'Pending' }, { id: 'postponed', label: 'Postponed' }].map((status) => (
            <button
              key={status.id}
              onClick={() => setSelectedStatus(status.id)}
              className={`flex-1 min-w-[76px] px-2.5 py-2 text-[9px] font-black uppercase tracking-wider rounded-xl border transition-all text-center whitespace-nowrap cursor-pointer ${
                selectedStatus === status.id
                  ? 'bg-white border-black/5 text-[#0F172A] shadow-md'
                  : dark
                    ? 'bg-transparent border-transparent text-slate-400 hover:text-slate-200'
                    : 'bg-transparent border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {status.label}
            </button>
          ))}
        </div>
      </div>

      {/* Week Selector Strip with Dates for the Tutor */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <button
            onClick={() => setWeekOffset((w: number) => w - 1)}
            aria-label="Previous week"
            className="w-9 h-9 rounded-xl border-2 border-slate-100 bg-white text-slate-500 hover:border-slate-200 flex items-center justify-center cursor-pointer transition-all"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center">
            <p className="text-[11px] font-black text-slate-900 tracking-tight">
              {weekRange.monday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} - {weekRange.sunday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
            </p>
            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
              {weekOffset === 0 ? 'This week' : `Week ${weekOffset > 0 ? '+' : ''}${weekOffset}`}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {weekOffset !== 0 && (
              <button
                onClick={() => setWeekOffset(0)}
                className="px-2.5 h-9 rounded-xl border-2 border-orange-100 bg-orange-50 text-orange-600 text-[9px] font-black uppercase tracking-wider cursor-pointer hover:border-orange-200 transition-all"
              >
                This week
              </button>
            )}
            <button
              onClick={() => setWeekOffset((w: number) => w + 1)}
              aria-label="Next week"
              className="w-9 h-9 rounded-xl border-2 border-slate-100 bg-white text-slate-500 hover:border-slate-200 flex items-center justify-center cursor-pointer transition-all"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-2 scrollbar-none">
          <button
            onClick={() => setSelectedDay('All')}
            className={`px-3 py-2 text-[10px] font-black rounded-xl transition-all uppercase tracking-wider whitespace-nowrap border-2 cursor-pointer flex flex-col items-center justify-center min-w-[68px] ${
              selectedDay === 'All'
                ? 'bg-white border-black/5 text-[#0F172A] shadow-md'
                : 'bg-white border-slate-100 text-slate-500 hover:border-slate-200'
            }`}
          >
            <span>All</span>
            <span className={`text-[9px] font-bold mt-0.5 ${selectedDay === 'All' ? 'text-slate-500' : 'text-slate-400'}`}>
              Week
            </span>
          </button>
          {daysList.map((day) => {
            const daySessionsCount = activeClasses.filter(s => s.date ? dayNameFromDate(s.date) === day : s.day === day).length;
            const dateNum = getWeekDateForDay(day);
            const isSelected = selectedDay === day;

            return (
              <button
                key={day}
                onClick={() => setSelectedDay(day)}
                className={`px-2.5 py-2 rounded-xl transition-all border-2 cursor-pointer flex flex-col items-center justify-between min-w-[62px] ${
                  isSelected
                    ? 'bg-white border-black/5 shadow-md'
                    : 'bg-white border-slate-100 text-slate-600 hover:border-slate-200'
                }`}
              >
                <span className={`text-[9px] font-bold uppercase tracking-wider ${isSelected ? 'text-slate-500' : 'text-slate-400'}`}>
                  {day.slice(0, 3)}
                </span>
                <span className={`text-sm font-black font-mono my-0.5 ${isSelected ? 'text-[#0F172A]' : 'text-slate-900'}`}>
                  {dateNum}
                </span>
                <span className={`text-[8px] font-extrabold uppercase ${isSelected ? 'text-slate-500' : 'text-slate-400'}`}>
                  {daySessionsCount} {daySessionsCount === 1 ? 'Period' : 'Periods'}
                </span>
              </button>
            );
          })}
        </div>
      </div>


      {pendingClasses.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
             <div className="flex items-center space-x-2">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest">Approval Pending</h3>
             </div>
             <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-100">{pendingClasses.length} Action Required</span>
          </div>
          <div className="space-y-3">
            {pendingClasses.map((cls) => (
              <div key={cls.id} onClick={() => { setViewingSession(cls); setTutorTopic(cls.topic || ''); setActionType('none'); setHasConsented(false); }} className={`bg-amber-50/50 rounded-2xl border border-amber-100 p-5 relative overflow-hidden group hover:bg-amber-50 transition-all cursor-pointer shadow-sm active:scale-[0.99]${highlightSlot === cls.id ? ' ring-2 ring-amber-400 ring-offset-2' : ''}`}>
                 <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                       <div className="flex items-center space-x-2 mb-1.5">
                          <span className="text-[10px] font-black text-amber-700 uppercase">{cls.day}, {new Date(cls.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                          <span className="text-[10px] text-slate-400 font-bold">•</span>
                          <span className="text-[10px] font-black text-slate-500 uppercase">{formatTimeRangeAMPM(cls.time)}</span>
                       </div>
                       <h4 className="text-sm font-black text-slate-900 leading-tight">{cls.subject}</h4>
                       <div className="flex items-center space-x-2 mt-3">
                          <span className="text-[9px] font-black text-amber-600 bg-amber-100/50 px-2 py-0.5 rounded-lg uppercase tracking-widest">Awaiting Consent</span>
                       </div>
                    </div>
                    <div className="w-8 h-8 rounded-full bg-white border border-amber-200 flex items-center justify-center text-amber-500 group-hover:bg-amber-500 group-hover:text-white transition-all">
                       <ChevronRight strokeWidth={2.75} className="w-5 h-5" />
                    </div>
                 </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {myClasses.length === 0 ? (
        <div className="py-12 px-6 bg-orange-50 rounded-3xl border border-orange-100 text-center space-y-3">
          <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mx-auto shadow-sm">
            <Info className="w-8 h-8 text-orange-400" />
          </div>
          <h3 className="font-black text-slate-900">No Classes Found</h3>
          <p className="text-xs text-slate-500 font-medium max-w-[240px] mx-auto leading-relaxed">You haven't been assigned to any classes yet.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {daysList.filter((day) => selectedDay === 'All' || selectedDay === day).map((day) => {
            const daySessions = activeClasses.filter(s => s.date ? dayNameFromDate(s.date) === day : s.day === day);
            if (daySessions.length === 0) return null;
            return (
              <div key={day} className="space-y-3">
                <div className="flex items-center space-x-2 px-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                  <h3 className="text-[11px] font-black text-slate-900 uppercase tracking-widest">{day}</h3>
                </div>
                <div className="space-y-4">
                  {daySessions.map((cls) => {
                    const finished = isFinished(cls.time, cls.date);
                    const inSession = isInSession(cls.time, cls.date);
                    const isRequested = cls.status === 'postponed';

                    return (
                      <React.Fragment key={cls.id}>
                        {daySessions.indexOf(cls) > 0 && (
                          <div className="relative py-8">
                            <div className="absolute inset-0 flex items-center" aria-hidden="true">
                              <div className="w-full border-t-8 border-slate-200" />
                            </div>
                            <div className="relative flex justify-center">
                              <span className="bg-slate-900 px-6 text-[10px] font-black text-white uppercase tracking-[0.2em] rounded-full py-1.5 shadow-sm">Next Period</span>
                            </div>
                          </div>
                        )}
                        <div key={cls.id} onClick={() => { setViewingSession(cls); setTutorTopic(cls.topic || ''); setActionType('none'); }} className={`relative bg-white rounded-[24px] border border-slate-200 shadow-sm overflow-hidden group active:scale-[0.98] transition-all cursor-pointer${highlightSlot === cls.id ? ' ring-2 ring-amber-400 ring-offset-2' : ''}`}>
                          {/* Top Right Status Tags (Tutor Only) */}
                          {!finished && (inSession || isNextUp(cls.time, cls.date)) && (
                            <div className="absolute top-4 right-4 flex items-center space-x-1">
                              {cls.status === 'active' && (
                                <span className="px-2 py-0.5 rounded-lg text-[8px] font-black uppercase bg-emerald-100 text-emerald-700 border border-emerald-200 shadow-xs">
                                  Approval
                                </span>
                              )}
                              {cls.status === 'pending_tutor_consent' && (
                                <span className="px-2 py-0.5 rounded-lg text-[8px] font-black uppercase bg-amber-100 text-amber-700 border border-amber-200 shadow-xs">
                                  Pending
                                </span>
                              )}
                              {isRequested && (
                                <span className="px-2 py-0.5 rounded-lg text-[8px] font-black uppercase bg-orange-100 text-orange-700 border border-orange-200 shadow-xs">
                                  Postpone
                                </span>
                              )}
                            </div>
                          )}

                          <div className="p-5 flex flex-col space-y-4">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center space-x-2">
                                {inSession ? (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-500 text-white shadow-sm animate-pulse border-2 border-emerald-400">
                                    ● In-Session
                                  </span>
                                ) : finished ? (
                                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase text-slate-600">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    Completed
                                  </span>
                                ) : isNextUp(cls.time, cls.date) ? (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-blue-600 text-white border-2 border-blue-500 shadow-sm">
                                    Next Up
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          <div>
                            <div className="flex items-center space-x-2 mb-1.5 px-0.5">
                              <span className={`text-[10px] font-black uppercase ${finished ? 'text-slate-400' : 'text-orange-600'}`}>{new Date(cls.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                              {consentExpired(cls) && (
                                <span className="text-[9px] font-black text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg uppercase tracking-widest whitespace-nowrap">Not consented to</span>
                              )}
                            </div>
                            <h4 className={`text-lg font-black tracking-tight leading-tight ${finished ? 'text-slate-400' : 'text-slate-900'}`}>{cls.subject}</h4>
                            <div className="flex flex-wrap items-center gap-4 mt-3">
                              <div className={`flex items-center space-x-2 ${finished ? 'text-slate-400' : 'text-slate-600'}`}>
                                <Clock className={`w-3.5 h-3.5 ${finished ? 'text-slate-300' : 'text-orange-500'}`} />
                                <span className="text-xs font-black">{formatTimeRangeAMPM(cls.time)}</span>
                              </div>
                              <div className={`flex items-center space-x-2 ${finished ? 'text-slate-400' : 'text-slate-600'}`}>
                                <MapPin className={`w-3.5 h-3.5 ${finished ? 'text-slate-300' : 'text-blue-500'}`} />
                                <span className="text-xs font-black">{cls.room}</span>
                              </div>
                            </div>
                          </div>
                          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                            {cls.status === 'pending_tutor_consent' && !consentExpired(cls) && (
                              <button
                                onClick={(e) => { e.stopPropagation(); setViewingSession(cls); setTutorTopic(cls.topic || ''); setActionType('none'); setHasConsented(false); }}
                                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase tracking-widest hover:border-slate-300 transition-colors"
                              >
                                Add Material
                              </button>
                            )}
                            <button className="px-3 py-1 bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-orange-600 transition-colors">View Details</button>
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

        </>
      )}

      {viewingSession && (() => {
        const finished = isFinished(viewingSession.time, viewingSession.date);
        const inSession = isInSession(viewingSession.time, viewingSession.date);

        return (
          <div className="fixed inset-0 z-[110] overflow-y-auto p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="min-h-full flex items-center justify-center py-8">
            <div className="w-full max-w-sm bg-white rounded-[32px] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 flex flex-col relative">
               <div className="p-6 border-b border-slate-100 flex items-center justify-between shrink-0">
                  <div className="flex items-center space-x-3">
                     <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-500 flex items-center justify-center">
                        <Clock className="w-5 h-5" />
                     </div>
                     <div>
                        <h3 className="text-lg font-black text-slate-900 leading-tight">Class Details</h3>
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">{viewingSession.day}, {new Date(viewingSession.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                     </div>
                  </div>
                  <button onClick={() => setViewingSession(null)} className="p-2 hover:bg-slate-50 rounded-xl transition-all">
                     <X className="w-5 h-5 text-slate-400" />
                  </button>
               </div>

               <div className="flex-1 overflow-y-auto p-6 space-y-6">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-4">
                     <div>
                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Subject</span>
                        <p className="text-sm font-black text-slate-900">{viewingSession.subject}</p>
                     </div>
                     {viewingSession.status === 'pending_tutor_consent' && !viewingSession.topic && !consentExpired(viewingSession) ? (
                        <div>
                           <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Lesson Topic <span className="text-rose-500 font-black">* MANDATORY</span></label>
                           <input type="text" value={tutorTopic} onChange={(e) => setTutorTopic(e.target.value)} placeholder="What will you be teaching?" className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold focus:outline-none focus:border-orange-500" />
                        </div>
                     ) : (
                        <div>
                           <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Topic</span>
                           <p className="text-xs font-bold text-slate-700 bg-white/50 border border-slate-100 rounded-xl px-3 py-2 italic">{viewingSession.topic || tutorTopic || 'No topic specified.'}</p>
                        </div>
                     )}
                     <div className="flex items-center justify-between pt-2">
                        <div className="flex items-center space-x-2">
                           <Clock className="w-3.5 h-3.5 text-orange-500" />
                           <span className="text-xs font-black text-slate-700">{formatTimeRangeAMPM(viewingSession.time)}</span>
                        </div>
                        <div className="flex items-center space-x-2">
                           <MapPin className="w-3.5 h-3.5 text-blue-500" />
                           <span className="text-xs font-black text-slate-700">{viewingSession.room || 'No Room'}</span>
                        </div>
                     </div>
                  </div>

                  <div className="space-y-4">
                     <div className="pt-4 border-t border-slate-100">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Schedule Status</span>
                         <div className={`inline-flex w-fit items-center gap-2 px-3.5 py-2 rounded-full border-2 shadow-sm ${
                            inSession ? 'bg-emerald-600 border-emerald-500 text-white' : consentExpired(viewingSession) ? 'bg-slate-500 border-slate-400 text-white' : 
                            finished ? 'bg-transparent border-transparent text-slate-600 shadow-none' : 
                            isNextUp(viewingSession.time, viewingSession.date) ? 'bg-slate-50 border-slate-200 text-slate-700' : 
                            viewingSession.status === 'pending_tutor_consent' ? 'bg-amber-500 border-amber-400 text-white' : 
                            viewingSession.status === 'reschedule_requested' ? 'bg-amber-600 border-amber-500 text-white' : 
                            viewingSession.status === 'rejected' ? 'bg-rose-600 border-rose-500 text-white' : 
                            'bg-orange-600 border-orange-500 text-white'
                         }`}>
                            <div className="flex items-center space-x-2">
                               {isNextUp(viewingSession.time, viewingSession.date) ? (
                                  <Clock className="w-4 h-4 text-slate-500 shrink-0" />
                               ) : finished ? (
                                  /* Batch 227: the popup's Completed drops the grey
                                     pill for the plain check-icon style the cards use. */
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                               ) : (
                                  <div className={`w-2.5 h-2.5 rounded-full bg-white shadow-xs ${
                                     (inSession || (viewingSession.status === 'pending_tutor_consent' && !consentExpired(viewingSession))) ? 'animate-pulse' : ''
                                  }`} />
                               )}
                               <span className="text-[11px] font-black uppercase">
                                 {inSession ? 'In-Session' : consentExpired(viewingSession) ? 'Not consented to' : 
                                  finished ? 'Completed' : 
                                  isNextUp(viewingSession.time, viewingSession.date) ? 'Next Up' : 
                                  viewingSession.status === 'pending_tutor_consent' ? 'Pending Consent' : 
                                  viewingSession.status === 'reschedule_requested' ? 'Reschedule Requested' : 
                                  viewingSession.status === 'rejected' ? 'Rejected' : 
                                  'Postponed'}
                               </span>
                            </div>
                         </div>
                     </div>

                     {(canAttach || (viewingSession.materials || []).length > 0) && (
                     <div className="pt-4 border-t border-slate-100">
                        {(viewingSession.materials || []).length > 0 && <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Study Materials</span>}
                        {canAttach && (
                           <div className="relative">
                              <button
                                 type="button"
                                 onClick={() => setAttachOpen((o) => !o)}
                                 className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-left text-slate-700 focus:outline-none focus:border-orange-500 flex items-center justify-between"
                              >
                                 <span className={availableMaterials.length === 0 ? 'text-slate-400' : ''}>
                                    {availableMaterials.length === 0 ? 'No unattached materials yet' : 'Attach a material…'}
                                 </span>
                                 <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${attachOpen ? 'rotate-180' : ''}`} />
                              </button>
                              {attachOpen && availableMaterials.length > 0 && (
                                 <div className="absolute left-0 right-0 top-full mt-1 z-30 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl">
                                    {availableMaterials.map((m) => (
                                       <button
                                          key={m.id}
                                          type="button"
                                          onClick={() => { setAttachOpen(false); handleAttachMaterial(m.id); }}
                                          className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 border-b border-slate-100 last:border-0"
                                       >
                                          {m.title}
                                       </button>
                                    ))}
                                 </div>
                              )}
                           </div>
                        )}
                        {canAttach && myMaterials.length === 0 && (
                           <p className="text-[10px] text-slate-400 mt-1.5">Upload a material in Study Materials first, then attach it here.</p>
                        )}
                        {(viewingSession.materials || []).length > 0 && (
                           <div className="flex flex-wrap gap-1.5 mt-2.5">
                              {(viewingSession.materials || []).map((mat) => (
                                 <span key={mat.id} className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg pl-2.5 pr-1.5 py-1">
                                    <BookOpen className="w-3 h-3 text-orange-500 shrink-0" />
                                    <span className="text-[10px] font-bold text-slate-700">{mat.title}</span>
                                    {canAttach && (
                                       <button type="button" onClick={() => handleDetachMaterial(mat.id)} className="text-slate-300 hover:text-rose-500 transition-colors" aria-label={`Remove ${mat.title}`}>
                                          <X className="w-3 h-3" />
                                       </button>
                                    )}
                                 </span>
                              ))}
                           </div>
                        )}
                     </div>
                     )}

                     {consentExpired(viewingSession) && actionType === 'none' && (
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                           <p className="text-[11px] font-bold text-slate-500">This period has already passed without consent. It stays on record as not consented to.</p>
                        </div>
                     )}
                     {!isFinished(viewingSession.time, viewingSession.date) && actionType === 'none' && (
                        <div className="space-y-4">
                           {viewingSession.status === 'pending_tutor_consent' && (
                             <label className="flex items-center space-x-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 cursor-pointer">
                                <input type="checkbox" checked={hasConsented} onChange={(e) => setHasConsented(e.target.checked)} className="w-5 h-5 rounded border-slate-300 text-orange-500 focus:ring-orange-500" />
                                <span className="text-[11px] font-black text-slate-700 uppercase">I consent to this schedule</span>
                             </label>
                           )}
                           
                           {hasConsented && viewingSession.status === 'pending_tutor_consent' ? (
                              <button disabled={isProcessing || (!viewingSession.topic && !tutorTopic.trim())} onClick={handleConsent} className="w-full py-4 bg-orange-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-lg shadow-orange-200 disabled:opacity-50">
                                {isProcessing ? 'Processing...' : 'Approve Class'}
                              </button>
                           /* Batch 206: postpone and reject belong to a class still
                              awaiting consent. An approved (or already-decided) class
                              shows no action row at all. */
                           ) : viewingSession.status === 'pending_tutor_consent' && !inSession ? (
                              <div className="grid grid-cols-2 gap-3">
                                 <button disabled={isProcessing} onClick={() => setActionType('postpone')} className="py-3 bg-amber-50 border border-amber-200 text-amber-700 font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-amber-100 transition-all">Request a postponement</button>
                                 <button disabled={isProcessing} onClick={() => setActionType('reject')} className="py-3 bg-rose-50 border border-rose-200 text-rose-700 font-black text-[10px] uppercase tracking-widest rounded-xl hover:bg-rose-100 transition-all">Reject this class</button>
                              </div>
                           ) : null}
                        </div>
                     )}
                     {actionType !== 'none' && (
                        <div className="space-y-4 animate-in slide-in-from-top-2">
                           {actionType === 'postpone' && (
                              <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 space-y-3">
                                 <label className="block text-[9px] font-black text-amber-700 uppercase tracking-widest">Proposed new date</label>
                                 <BrandDatePicker value={proposedDate} onChange={setProposedDate} placeholder="Select new date" ariaLabel="Proposed new date" />
                                 <div className="grid grid-cols-2 gap-3">
                                    <div>
                                       <label className="block text-[9px] font-black text-amber-700 uppercase tracking-widest mb-2">New start</label>
                                       <ModernSelect value={proposedStart} onChange={(v: string) => setProposedStart(v)} options={TIME_OPTIONS} placeholder="Select start" />
                                    </div>
                                    <div>
                                       <label className="block text-[9px] font-black text-amber-700 uppercase tracking-widest mb-2">New end</label>
                                       <ModernSelect value={proposedEnd} onChange={(v: string) => setProposedEnd(v)} options={TIME_OPTIONS} placeholder="Select end" />
                                    </div>
                                 </div>
                                 <p className="text-[10px] font-bold text-amber-700">The facility confirms this proposed time before the class moves.</p>
                              </div>
                           )}
                           <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                              <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">{actionType === 'reject' ? 'Reason for rejection' : 'Reason for postponement'} <span className="text-rose-500">*</span></label>
                              <textarea value={actionReason || ''} onChange={(e) => setActionReason(e.target.value)} placeholder={actionType === 'reject' ? 'Why are you rejecting this class?' : 'Why are you requesting for a postponement?'} className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs font-bold focus:outline-none focus:border-orange-500 h-24 tos-note-field" />
                           </div>
                           <div className="grid grid-cols-2 gap-3">
                              <button onClick={() => setActionType('none')} className="py-3 text-slate-400 font-black text-[10px] uppercase tracking-widest">Back</button>
                              <button disabled={isProcessing || !actionReason.trim()} onClick={handleStatusAction} className="py-3 rounded-xl text-white font-black text-[10px] uppercase tracking-widest shadow-md bg-amber-500 shadow-amber-100 disabled:opacity-50">
                                {isProcessing ? 'Processing...' : 'Confirm Request'}
                              </button>
                           </div>
                        </div>
                     )}
                  </div>
               </div>
            </div>
          </div>
        </div>
      );
    })()}
    </div>
  );
};
