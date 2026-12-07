import React, { useEffect, useMemo, useState } from 'react';
import { BellRing, X, User, Wallet, Clock, MessageCircle, CalendarClock, Inbox } from 'lucide-react';
import { api } from '../tos/tosShared';
import { useApp } from '../../context/AppContext';
import { isSectionInList } from '../../lib/roleAccess';
import { computeNextPayDate, payDueStatus, overdueDays } from '../../lib/staffPay';
import { formatDateLong } from '../../lib/paymentDates';

// Batch 182: the admin's notifications page. The bell dropdown truncates and
// only holds a week of schedule notes, so the full picture lives here: every
// schedule and staff notification from the last 30 days at full length, plus
// the live housekeeping items the bell watches (landing requests, pending
// payments, salary dates, channel messages). Opened from the bell's
// "View all notifications" button; read marks stay in step with the bell.

interface CentreItem {
  id: string;
  kind: 'schedule' | 'feed' | 'admission' | 'payment' | 'salary' | 'channel';
  title: string;
  detail: string;
  when: string;
  at: number;
  section?: string;
}

const kindChip = (kind: CentreItem['kind']) => {
  switch (kind) {
    case 'admission': return { label: 'Admission', tone: 'bg-orange-100 text-orange-600', Icon: User };
    case 'payment': return { label: 'Payment', tone: 'bg-emerald-100 text-emerald-600', Icon: Wallet };
    case 'salary': return { label: 'Salary', tone: 'bg-rose-100 text-rose-600', Icon: Clock };
    case 'channel': return { label: 'Channel', tone: 'bg-indigo-100 text-indigo-600', Icon: MessageCircle };
    case 'schedule': return { label: 'Timetable', tone: 'bg-amber-100 text-amber-600', Icon: CalendarClock };
    default: return { label: 'Notice', tone: 'bg-slate-100 text-slate-600', Icon: BellRing };
  }
};

export function NotificationsCenter({ onClose }: { onClose: () => void }) {
  const app: any = useApp();
  const { pendingAdmissions = [], payments = [], admins = [], channelGroups = [], adminAllowedSections = [], activeUser, activeCentreId, setAdminSection } = app;

  const channelSeenKey = activeUser ? `tos:bell:channelSeen:${activeUser.id || activeUser.email}` : '';
  const scheduleSeenKey = activeUser ? `tos:bell:scheduleSeen:${activeUser.id || activeUser.email}` : '';
  const [channelSeenAt, setChannelSeenAt] = useState<number>(() => {
    try { return Number(localStorage.getItem(channelSeenKey) || 0); } catch { return 0; }
  });
  const [scheduleSeenAt, setScheduleSeenAt] = useState<number>(() => {
    try { return Number(localStorage.getItem(scheduleSeenKey) || 0); } catch { return 0; }
  });

  const [notes, setNotes] = useState<CentreItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api('/api/tutor/notifications')
      .then((res: any) => {
        const items = (((res as any)?.items as any[]) || [])
          .filter((x: any) => x && Number(x.at || 0) > Date.now() - 30 * 86400000)
          .map((x: any) => ({
            id: `sch-${String(x.id || x.at)}`,
            kind: String(x.type || 'schedule') === 'schedule' ? 'schedule' : 'feed',
            title: String(x.title || 'Notification'),
            detail: String(x.body || ''),
            when: new Date(Number(x.at || 0)).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
            at: Number(x.at || 0),
          } as CentreItem));
        if (alive) setNotes(items);
      })
      .catch(() => { /* the live bell items below still show */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCentreId]);

  const items = useMemo(() => {
    const list: CentreItem[] = [];
    // Staff notifications at full length: the detail is never truncated here.
    notes.forEach((n) => list.push(n));
    (pendingAdmissions as any[]).forEach((a) => list.push({
      id: `adm-${a.id}`,
      kind: 'admission',
      title: `New request from the landing page: ${a.applicantName}`,
      detail: `Applied for ${a.programmeName}. Review and approve.`,
      when: 'Pending review',
      at: 0,
      section: 'admissions',
    }));
    (payments as any[]).filter((p) => p.status === 'Pending').forEach((p) => list.push({
      id: `pay-${p.id}`,
      kind: 'payment',
      title: `New payment from ${p.studentName}`,
      detail: `${p.method} • ${Number(p.amountPaid || 0).toLocaleString()} claimed for ${p.programmeName}. Confirm or decline.`,
      when: String(p.date || ''),
      at: 0,
      section: 'payments',
    }));
    (admins as any[]).forEach((adm) => {
      if (!adm.payFrequency) return;
      const nextISO = computeNextPayDate(adm.payFrequency, adm.payDay, adm.lastPaidAt);
      const st = payDueStatus(nextISO);
      if (st === 'none') return;
      list.push({
        id: `sal-${adm.id}`,
        kind: 'salary',
        title: `Staff salary due: ${adm.name}`,
        detail: st === 'overdue'
          ? `Was due ${formatDateLong(nextISO)} (${overdueDays(nextISO)} day${overdueDays(nextISO) === 1 ? '' : 's'} overdue).`
          : `Due today, ${formatDateLong(nextISO)}.`,
        when: st === 'overdue' ? 'Overdue' : 'Due today',
        at: 0,
        section: 'staff-pay',
      });
    });
    (channelGroups as any[])
      .filter((g) => g.kind === 'tos_channel' && g.lastMessage && !g.lastMessage.removed && g.lastMessage.at > Date.now() - 7 * 86400000)
      .forEach((g) => list.push({
        id: `chn-${g.id}-${g.lastMessage!.at}`,
        kind: 'channel',
        title: `New message in ${g.name}`,
        detail: String(g.lastMessage!.text || ''),
        when: new Date(g.lastMessage!.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        at: Number(g.lastMessage!.at || 0),
        section: 'chat',
      }));
    // Timetable notes reach the page whatever the role; everything else
    // respects the sections this admin is allowed into, like the bell does.
    return list
      .filter((n) => n.kind === 'schedule' || n.kind === 'feed' || isSectionInList(adminAllowedSections, n.section as string))
      .sort((a, b) => b.at - a.at);
  }, [notes, pendingAdmissions, payments, admins, channelGroups, adminAllowedSections, channelSeenAt]);

  const isUnread = (n: CentreItem) => {
    if (n.kind === 'channel') return n.at > channelSeenAt;
    if (n.at <= 0) return true;
    return n.at > scheduleSeenAt;
  };

  const markAllRead = () => {
    const now = Date.now();
    try {
      if (channelSeenKey) localStorage.setItem(channelSeenKey, String(now));
      if (scheduleSeenKey) localStorage.setItem(scheduleSeenKey, String(now));
    } catch { /* private mode */ }
    setChannelSeenAt(now);
    setScheduleSeenAt(now);
    // Batch 194: the same mark lands on the account, so a new phone or a
    // fresh login starts from the real read position too.
    void api('/api/bell/seen', { method: 'POST', body: { scope: 'all' } }).catch(() => { /* local markers hold */ });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-stretch sm:items-start justify-center" role="dialog" aria-label="Notifications">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg h-full sm:h-auto sm:mt-10 sm:mb-6 bg-white sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200/70">
        <div className="px-5 py-4 bg-orange-600 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-5 h-5" />
            <div>
              <h2 className="text-sm font-black leading-tight">Notifications</h2>
              <p className="text-[11px] text-orange-100 font-medium">Everything the bell has seen, in full detail</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close notifications" className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{items.length} notification{items.length === 1 ? '' : 's'}</span>
          <button onClick={markAllRead} className="text-[11px] font-black uppercase tracking-wider text-orange-600 hover:text-orange-700">Mark all read</button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading && (
            <div className="p-6 text-center text-xs font-semibold text-slate-400">Loading notifications…</div>
          )}
          {!loading && items.length === 0 && (
            <div className="p-8 text-center">
              <Inbox className="w-9 h-9 text-slate-200 mx-auto mb-2" />
              <p className="text-sm font-black text-slate-800">Nothing here yet</p>
              <p className="text-xs text-slate-500 mt-1">Timetable changes, landing requests, payments, salary dates and channel messages will land here.</p>
            </div>
          )}
          {!loading && items.map((n) => {
            const chip = kindChip(n.kind);
            const Icon = chip.Icon;
            return (
              <div
                key={n.id}
                onClick={() => {
                  if (n.section && setAdminSection) {
                    setAdminSection(n.section);
                    onClose();
                  }
                }}
                className={`p-4 flex items-start gap-3 transition-colors ${n.section && setAdminSection ? 'cursor-pointer hover:bg-orange-50/40' : ''}`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${chip.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-2">
                    <p className="text-[13px] font-black text-slate-900 leading-snug flex-1">{n.title}</p>
                    {isUnread(n) && <span className="w-2 h-2 rounded-full bg-orange-500 mt-1.5 shrink-0" title="Unread" />}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed mt-0.5 whitespace-pre-wrap break-words">{n.detail}</p>
                  <p className="text-[10px] text-slate-400 mt-1 font-bold uppercase tracking-wide">{chip.label} · {n.when}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default NotificationsCenter;
