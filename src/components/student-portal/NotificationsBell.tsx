import React, { useState, useEffect, useCallback } from 'react';
import { Bell, CalendarDays, BookOpen, ClipboardList, Trophy, Star, Clock, X, ArrowLeft, Mail, MailCheck, Megaphone, Wallet} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../tos/tosShared';

// The student portal's notification bell (rebuilt Nov 19): unread badge in
// the header, and a tap-open panel listing everything the facility has sent
// them, each item tagged by type, with real per-item read state. Subject-based notifications (classes, materials, mocks) are filtered
// server-side to the subjects the student actually takes.

// Planner reminders: a reminder a member set on their academic schedule
// planner surfaces in this bell on the day it is due, and every reminder the
// sender actually pushes is also filed into this history as a `rem-<id>`
// notification, so a swiped-away push is never lost. Everything is computed
// in the browser from data the portal already loads (the member's own
// document carries plannerReminders), so no extra database reads: read state
// lives in localStorage on this device.
function parseTimeToMinutes(t: string): number | null {
  const raw = (t || '').trim().toLowerCase();
  if (!raw) return null;
  const m = raw.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3];
  if (Number.isNaN(h) || Number.isNaN(min) || min > 59) return null;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h * 60 + min;
}

function localToday(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function dayLabel(dateStr: string): string {
  const parts = dateStr.split('-').map((v) => parseInt(v, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const READ_KEY = 'tos:notification-read';
const UNREAD_KEY = 'tos:notification-unread';

function loadIdList(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : [];
  } catch { return []; }
}

function saveIdList(key: string, ids: string[]) {
  try { localStorage.setItem(key, JSON.stringify(ids.slice(-500))); } catch { /* private mode */ }
}

function loadRead(): string[] { return loadIdList(READ_KEY); }

function saveRead(ids: string[]) { saveIdList(READ_KEY, ids); }

const TYPE_STYLES: Record<string, { icon: React.ReactNode; chip: string }> = {
  class: { icon: <CalendarDays className="w-4 h-4" />, chip: 'bg-orange-100 text-orange-700', },
  schedule: { icon: <CalendarDays className="w-4 h-4" />, chip: 'bg-amber-100 text-amber-700', },
  material: { icon: <BookOpen className="w-4 h-4" />, chip: 'bg-orange-100 text-orange-700', },
  mock: { icon: <ClipboardList className="w-4 h-4" />, chip: 'bg-orange-100 text-orange-700', },
  leaderboard: { icon: <Trophy className="w-4 h-4" />, chip: 'bg-amber-100 text-amber-700', },
  announcement: { icon: <Megaphone className="w-4 h-4" />, chip: 'bg-sky-100 text-sky-700', },
  payment: { icon: <Wallet className="w-4 h-4" />, chip: 'bg-emerald-100 text-emerald-700', },
  welcome: { icon: <Star className="w-4 h-4" />, chip: 'bg-emerald-100 text-emerald-700', },
  reminder: { icon: <Clock className="w-4 h-4" />, chip: 'bg-amber-100 text-amber-700', },
};


const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reminder', label: 'Reminders' },
  { key: 'class', label: 'Classes' },
  { key: 'material', label: 'Materials' },
  { key: 'mock', label: 'Mocks' },
];

// Batch 1021: the tutor bell reads the same component but carries its own
// chips. Materials and mocks are student matters and drop out; assessments
// replace materials (assessment notes are written as mock-type, tagged to
// the tutor the exam belongs to). The look stays exactly as it is.
const TUTOR_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reminder', label: 'Reminders' },
  { key: 'class', label: 'Classes' },
  { key: 'assessment', label: 'Assessment' },
];

// Which notification types each chip covers. A tutor's class notes arrive as
// schedule-type items addressed to them alone, so the Classes chip covers
// both types; assessments are written as mock-type.
const FILTER_TYPES: Record<string, string[]> = {
  class: ['class', 'schedule'],
  material: ['material'],
  mock: ['mock'],
  assessment: ['mock'],
};

function timeAgo(at: number): string {
  const diff = Date.now() - at;
  if (diff < 60_000) return 'Just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(diff / 86_400_000);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// feed: 'student' (default) reads the student record's feed; 'tutor' reads the
// same facility history from the caller's membership, for the tutor portal bell.
export function NotificationsBell({ onOpenChange, feed = 'student' }: { onOpenChange?: (open: boolean) => void; feed?: 'student' | 'tutor' }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'splash' | 'history'>('splash');
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [readTick, setReadTick] = useState(0);
  // Batch 194: the badge starts from the account's real read position
  // (lastReadAt from the server) instead of this device's localStorage, so a
  // fresh login or a new phone no longer shows every past notification as
  // unread. The per-item read/unread toggles stay device-local: readRef marks
  // read, unreadRef marks unread, and both win over the server baseline.
  const [lastReadAt, setLastReadAt] = useState(0);
  const unreadRef = React.useRef<Set<string>>(new Set(loadIdList(UNREAD_KEY)));
  const [filter, setFilter] = useState('all');
  // Batch 1021: the chips follow the feed. Students keep the five they had;
  // tutors get All, Reminders, Classes and Assessment.
  const filters = feed === 'tutor' ? TUTOR_FILTERS : FILTERS;
  const { plannerReminders, addToast } = useApp() as any;

  const readRef = React.useRef<Set<string>>(new Set(loadRead()));
  if (readRef.current.size === 0 && loadRead().length > 0) readRef.current = new Set(loadRead());

  // The due/upcoming split depends on the wall clock, so it re-checks every
  // 30 seconds. Without this, a reminder whose time passes while the page
  // stays open keeps its old Upcoming badge until the reminder list itself
  // changes (fixed Nov 20).
  const [clockTick, setClockTick] = React.useState(0);
  React.useEffect(() => {
    const t = window.setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // A reminder the sender already delivered exists in the history as
  // rem-<reminderId>; the planner row then stands down so it never shows
  // twice (once as upcoming, once as delivered).
  const deliveredIds = React.useMemo(() => {
    const s = new Set<string>();
    for (const n of items) {
      const id = String(n?.id || '');
      if (id.startsWith('rem-')) s.add(id.slice(4));
    }
    return s;
  }, [items]);

  const dueReminders = React.useMemo(() => {
    const today = localToday();
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    return (Array.isArray(plannerReminders) ? plannerReminders : [])
      .filter((r: any) => {
        const date = String(r?.date || '');
        if (!date || !r?.title) return false;
        // Only today's arrived reminders count as due; older ones are history
        // and leave the bell instead of lingering with a stale label.
        if (date !== today) return false;
        const t = parseTimeToMinutes(String(r?.time || ''));
        return t === null ? true : t <= nowMin;
      })
      .filter((r: any) => !deliveredIds.has(String(r.id)));
  }, [plannerReminders, deliveredIds, clockTick]);

  // Upcoming reminders stay visible in the bell until they come due, so a
  // reminder the student just set is never a silent surprise.
  const upcomingReminders = React.useMemo(() => {
    const today = localToday();
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    return (Array.isArray(plannerReminders) ? plannerReminders : [])
      .filter((r: any) => {
        const date = String(r?.date || '');
        if (!date || !r?.title) return false;
        if (deliveredIds.has(String(r.id))) return false;
        if (date < today) return false;
        if (date > today) return true;
        const t = parseTimeToMinutes(String(r?.time || ''));
        return t !== null && t > nowMin;
      })
      .sort((a: any, b: any) =>
        String(a.date).localeCompare(String(b.date)) ||
        String(a.time || '').localeCompare(String(b.time || '')));
  }, [plannerReminders, deliveredIds, clockTick]);

  const toastRef = React.useRef<Set<string>>(new Set());

  // While the app is open, a reminder that comes due gets a toast so it does
  // not wait silently for the next bell check. No timer: this re-checks only
  // when the reminders change or the user returns to the app.
  React.useEffect(() => {
    const announce = () => {
      const latest = dueReminders[dueReminders.length - 1] as any;
      if (!latest || toastRef.current.has(String(latest.id))) return;
      toastRef.current.add(String(latest.id));
      const when = String(latest.date) === localToday()
        ? `today at ${latest.time || 'the set time'}`
        : `for ${dayLabel(String(latest.date))} at ${latest.time || 'the set time'}`;
      addToast({
        type: 'info',
        title: 'Planner reminder',
        description: `${String(latest.title)} ${when}. It is waiting in your notifications.`,
      });
    };
    announce();
    const onVis = () => { if (document.visibilityState === 'visible') announce(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [dueReminders, addToast]);

  const refresh = useCallback(async () => {
    try {
      const out = await api(feed === 'tutor' ? '/api/tutor/notifications' : '/api/student/notifications') as any;
      if (Array.isArray(out?.items)) setItems(out.items);
      const serverReadAt = Number(out?.lastReadAt) || 0;
      if (serverReadAt > 0) setLastReadAt((v) => Math.max(v, serverReadAt));
    } catch { /* the bell stays quiet when the feed can't load */ }
  }, []);

  // Per-item read/unread (Nov 19): one tap marks a notification read, and the
  // same control flips a read one back to unread on this device.
  const toggleRead = useCallback((id: string, at?: number) => {
    const read = new Set<string>(readRef.current);
    const unread = new Set<string>(unreadRef.current);
    // Current state: a device mark wins; otherwise the server baseline says.
    // Reminders pass no timestamp: they are unread until marked read.
    const isUnread = unread.has(id) || (!read.has(id) && (at === undefined || Number(at) > lastReadAt));
    if (isUnread) { unread.delete(id); read.add(id); }
    else { read.delete(id); unread.add(id); }
    readRef.current = read;
    unreadRef.current = unread;
    saveRead([...read]);
    saveIdList(UNREAD_KEY, [...unread]);
    setReadTick((t) => t + 1);
  }, [lastReadAt]);

  const markAllRead = useCallback(() => {
    const next = new Set<string>(readRef.current);
    let added = false;
    for (const n of items) {
      if (!next.has(String(n.id))) { next.add(String(n.id)); added = true; }
    }
    // Batch 194: opening the panel is the moment everything becomes read, on
    // this device and on the account.
    if (unreadRef.current.size > 0) { unreadRef.current = new Set(); saveIdList(UNREAD_KEY, []); }
    setLastReadAt(Date.now());
    if (added) { readRef.current = next; saveRead([...next]); }
    setReadTick((t) => t + 1);
  }, [items]);

  // Badge count on portal load, and a one-time welcome note for this student.
  useEffect(() => {
    void refresh();
    if (!sessionStorage.getItem('tos:welcome-asked')) {
      sessionStorage.setItem('tos:welcome-asked', '1');
      if (feed === 'student') void api('/api/student/notifications/welcome', { method: 'POST' }).catch(() => {});
    }
  }, [refresh]);

  const unreadCount = React.useMemo(
    () => items.filter((n) => {
      const id = String(n.id);
      if (unreadRef.current.has(id)) return true;
      if (readRef.current.has(id)) return false;
      return Number(n.at) > lastReadAt;
    }).length,
    [items, readTick, lastReadAt],
  );

  const closeSplash = () => {
    setOpen(false);
    setView('splash');
    onOpenChange?.(false);
  };

  const openPanel = async () => {
    setOpen(true);
    onOpenChange?.(true);
    setLoading(true);
    await refresh();
    setLoading(false);
    markAllRead();
    void api(feed === 'tutor' ? '/api/tutor/notifications/read' : '/api/student/notifications/read', { method: 'POST' }).catch(() => {});
  };

  const visibleReminders = React.useMemo(() => {
    const rows = [...dueReminders.map((r: any) => ({ ...r, isDue: true })), ...upcomingReminders.map((r: any) => ({ ...r, isDue: false }))];
    if (filter === 'all' || filter === 'reminder') return rows;
    return [];
  }, [dueReminders, upcomingReminders, filter]);

  // The splash shows only the first entry of the feed: a due reminder when
  // one exists, otherwise the newest notification.
  const latestEntry = React.useMemo(() => {
    if (dueReminders.length > 0) return { kind: 'reminder' as const, r: dueReminders[0] as any };
    if (items.length > 0) return { kind: 'item' as const, n: items[0] };
    return null;
  }, [dueReminders, items]);

  // The popup always carries the last 10 notifications, newest first.
  const latestItems = React.useMemo(() => items.slice(0, 10), [items]);

  const visibleItems = React.useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'reminder') return [];
    const types = FILTER_TYPES[filter] || [filter];
    return items.filter((n) => types.includes(String(n.type)));
  }, [items, filter]);

  return (
    <>
      <button
        onClick={openPanel}
        className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors relative"
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount + dueReminders.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-slate-950">
            {unreadCount + dueReminders.length > 9 ? '9+' : unreadCount + dueReminders.length}
          </span>
        )}
      </button>

      {open && (
        <style>{`@keyframes tosSplashUp{from{transform:translateY(100%)}to{transform:translateY(0)}}@keyframes tosHistoryIn{from{transform:translateX(28px);opacity:0}to{transform:translateX(0);opacity:1}}.tos-splash-up{animation:tosSplashUp .28s cubic-bezier(.22,1,.36,1)}.tos-history-in{animation:tosHistoryIn .22s ease-out}`}</style>
      )}

      {open && view === 'splash' && (
        <div className="fixed inset-0 z-[70]" role="dialog" aria-label="Notifications">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={closeSplash} />
          <div className="tos-splash-up absolute bottom-0 inset-x-0 bg-white rounded-t-3xl shadow-2xl overflow-hidden flex flex-col max-h-[70vh]">
            <div className="bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center justify-between shrink-0">
              <div>
                <p className="text-base font-black">Notifications</p>
              </div>
              <button onClick={closeSplash} className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors" aria-label="Close notifications">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-100">
              {loading && !latestEntry && (
                <div className="px-4 py-10 text-center text-sm text-slate-400 font-semibold">Loading notifications...</div>
              )}
              {!loading && !latestEntry && (
                <div className="px-4 py-10 text-center">
                  <Bell className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                  <p className="text-sm font-black text-slate-900">You're all caught up</p>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">New classes, materials, exams, reminders and leaderboard news will show up here.</p>
                </div>
              )}
              {latestEntry?.kind === 'reminder' && (() => {
                const r = latestEntry.r;
                const today = String(r.date) === localToday();
                const remKey = `rem-${r.id}`;
                const isUnread = unreadRef.current.has(remKey) || !readRef.current.has(remKey);
                return (
                  <div className={`px-4 py-3 flex items-start gap-3 ${r.isDue ? 'bg-amber-50/60' : ''}`}>
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${r.isDue ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isUnread && <span className="w-1.5 h-1.5 rounded-full bg-orange-600 shrink-0" aria-label="Unread" />}
                          <p className="text-[13px] font-black text-slate-900 leading-tight">{String(r.title)}</p>
                        </div>
                        <span className={`text-[10px] font-bold shrink-0 ${r.isDue ? 'text-amber-600' : 'text-slate-400'}`}>{r.isDue ? 'Reminder' : 'Upcoming'}</span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium mt-0.5 leading-relaxed break-words">
                        {r.isDue
                          ? (today
                            ? `Your planner reminder for today${r.time ? ` at ${r.time}` : ''}.`
                            : `Your planner reminder was set for ${dayLabel(String(r.date))}${r.time ? ` at ${r.time}` : ''}.`)
                          : `Scheduled for ${dayLabel(String(r.date))}${r.time ? ` at ${r.time}` : ''}.`}
                      </p>
                    </div>
                    <button
                      onClick={() => toggleRead(remKey)}
                      className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${isUnread ? 'text-orange-600 hover:bg-orange-50' : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'}`}
                      aria-label={isUnread ? 'Mark as read' : 'Mark as unread'}
                      title={isUnread ? 'Mark as read' : 'Mark as unread'}
                    >
                      {isUnread ? <MailCheck className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                    </button>
                  </div>
                );
              })()}
              {latestItems.map((n: any) => {
                const style = TYPE_STYLES[n.type] || TYPE_STYLES.mock;
                const isUnread = unreadRef.current.has(String(n.id))
                  || (!readRef.current.has(String(n.id)) && Number(n.at) > lastReadAt);
                return (
                  <div key={String(n.id)} className={`px-4 py-3 flex items-start gap-3 ${isUnread ? 'bg-orange-50/40' : ''}`}>
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${style.chip}`}>
                      {style.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isUnread && <span className="w-1.5 h-1.5 rounded-full bg-orange-600 shrink-0" aria-label="Unread" />}
                          <p className="text-[13px] font-black text-slate-900 leading-tight">{n.title}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 font-bold shrink-0">{timeAgo(Number(n.at) || 0)}</span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium mt-0.5 leading-relaxed break-words">{n.body}</p>
                    </div>
                    <button
                      onClick={() => toggleRead(String(n.id), Number(n.at) || 0)}
                      className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${isUnread ? 'text-orange-600 hover:bg-orange-50' : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'}`}
                      aria-label={isUnread ? 'Mark as read' : 'Mark as unread'}
                      title={isUnread ? 'Mark as read' : 'Mark as unread'}
                    >
                      {isUnread ? <MailCheck className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="shrink-0 border-t border-slate-100 p-3 bg-white flex justify-center">
              <button
                onClick={() => setView('history')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--brand,#0f172a)] text-white text-[13px] font-black hover:brightness-110 active:scale-[0.98] transition-all"
              >
                View more
              </button>
            </div>
          </div>
        </div>
      )}

      {open && view === 'history' && (
        <div className="tos-history-in fixed inset-0 z-[70] bg-white flex flex-col" role="dialog" aria-label="All notifications">
          <div className="bg-[var(--brand,#0f172a)] text-white px-4 py-3.5 flex items-center gap-3 shrink-0">
            <button onClick={() => setView('splash')} className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors" aria-label="Back to notifications">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <p className="text-base font-black">All notifications</p>
            </div>
          </div>
          <div className="shrink-0 border-b border-slate-100 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
            {filters.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-black whitespace-nowrap transition-colors ${filter === f.key ? 'bg-[var(--brand,#0f172a)] text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 && visibleReminders.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-slate-400 font-semibold">Loading notifications...</div>
            )}
            {!loading && items.length === 0 && visibleReminders.length === 0 && (
              <div className="px-4 py-10 text-center">
                <Bell className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                <p className="text-sm font-black text-slate-900">You're all caught up</p>
                <p className="text-xs text-slate-500 font-medium mt-0.5">New classes, materials, exams, reminders and leaderboard news will show up here.</p>
              </div>
            )}
            {visibleReminders.map((r: any) => {
              const today = String(r.date) === localToday();
              const remKey = `rem-${r.id}`;
              const isUnread = unreadRef.current.has(remKey) || !readRef.current.has(remKey);
              return (
                <div key={r.id} className={`px-4 py-3 flex items-start gap-3 ${r.isDue ? 'bg-amber-50/60' : ''}`}>
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${r.isDue ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isUnread && <span className="w-1.5 h-1.5 rounded-full bg-orange-600 shrink-0" aria-label="Unread" />}
                        <p className="text-[13px] font-black text-slate-900 leading-tight">{String(r.title)}</p>
                      </div>
                      <span className={`text-[10px] font-bold shrink-0 ${r.isDue ? 'text-amber-600' : 'text-slate-400'}`}>{r.isDue ? 'Reminder' : 'Upcoming'}</span>
                    </div>
                    <p className="text-xs text-slate-600 font-medium mt-0.5 leading-relaxed break-words">
                      {r.isDue
                        ? (today
                          ? `Your planner reminder for today${r.time ? ` at ${r.time}` : ''}.`
                          : `Your planner reminder was set for ${dayLabel(String(r.date))}${r.time ? ` at ${r.time}` : ''}.`)
                        : `Scheduled for ${dayLabel(String(r.date))}${r.time ? ` at ${r.time}` : ''}.`}
                    </p>
                  </div>
                </div>
              );
            })}
            {visibleItems.map((n) => {
              const style = TYPE_STYLES[n.type] || TYPE_STYLES.mock;
              const isUnread = unreadRef.current.has(String(n.id))
                || (!readRef.current.has(String(n.id)) && Number(n.at) > lastReadAt);
              return (
                <div key={n.id} className={`px-4 py-3 flex items-start gap-3 ${isUnread ? 'bg-orange-50/40' : ''}`}>
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${style.chip}`}>
                    {style.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isUnread && <span className="w-1.5 h-1.5 rounded-full bg-orange-600 shrink-0" aria-label="Unread" />}
                        <p className="text-[13px] font-black text-slate-900 leading-tight">{n.title}</p>
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold shrink-0">{timeAgo(Number(n.at) || 0)}</span>
                    </div>
                    <p className="text-xs text-slate-600 font-medium mt-0.5 leading-relaxed break-words">{n.body}</p>
                  </div>
                  <button
                    onClick={() => toggleRead(String(n.id), Number(n.at) || 0)}
                    className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${isUnread ? 'text-orange-600 hover:bg-orange-50' : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'}`}
                    aria-label={isUnread ? 'Mark as read' : 'Mark as unread'}
                    title={isUnread ? 'Mark as read' : 'Mark as unread'}
                  >
                    {isUnread ? <MailCheck className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
