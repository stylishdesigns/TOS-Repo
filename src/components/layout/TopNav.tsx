import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { usePaymentsSummary } from '../../lib/centrePages';
import { isSectionInList } from '../../lib/roleAccess';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { useScrollLock } from '../../hooks/useScrollLock';
import { RetryButton } from '../common/RetryButton';
import { BranchSwitchLoader } from '../common/BranchSwitchLoader';
import {
  Search,
  Bell,
  Menu,
  ExternalLink,
  ChevronDown,
  User,
  Globe,
  LogOut,
  ShieldCheck,
  Clock,
  Sparkles,
  CheckCircle2,
  Sun,
  Moon,
  Shield,
  Wallet,
  MessageCircle,
  CalendarClock,
  GitBranch,
  Plus,
} from 'lucide-react';
import { api } from '../tos/tosShared';
import { computeNextPayDate, payDueStatus, overdueDays } from '../../lib/staffPay';
import { formatDateLong } from '../../lib/paymentDates';

interface TopNavProps {
  onToggleMobileMenu: () => void;
  onOpenNotifications?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({ onToggleMobileMenu, onOpenNotifications }) => {
  const {
    settings,
    adminSection,
    setAdminSection,
    globalSearch,
    setGlobalSearch,
    admissions,
    user,
    admins,
    adminAllowedSections,
    activeCentreId,
    activeUser,
    viewMode,
    setViewMode,
    activeCentre,
    addToast,
    bgTheme,
    toggleBgTheme,
    logout,
    switchableBranches,
    activeBranchId,
    canAddBranches,
    branchLoaderName,
    fetchBranches,
    switchBranch,
  } = useApp();

  // Batch 224: the bell reads the pending payment claims from the server's
  // payment summary instead of keeping the facility's whole payment book
  // alive in every session.
  const paySummary = usePaymentsSummary(activeCentreId, user, false);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showBranchMenu, setShowBranchMenu] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  useScrollLock(showLogoutConfirm);

  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const branchMenuRef = useRef<HTMLDivElement>(null);

  const pendingAdmissions = admissions.filter((a) => a.status === 'Pending');

  // Batch 328: the branch the caller is currently in, for the switcher chip
  // and the loader colour.
  const activeBranch = switchableBranches.find((b) => b.id === activeBranchId) || null;

  // ---------------------------------------------------------------------------
  // The bell is a notifications inbox, NOT an activity feed. The facility
  // activity log (with who did what and the exact time) lives on the dashboard
  // timeline card. The bell itself carries the things an admin must act on:
  //   1. a new request from the public landing page (pending admission)
  //   2. a new payment a student submitted and is waiting to be confirmed
  //   3. a staff salary due date (today or overdue)
  //   4. new messages in the chat channels this admin belongs to
  // ---------------------------------------------------------------------------

  type BellNotification = {
    id: string;
    kind: 'admission' | 'payment' | 'salary' | 'channel' | 'schedule' | 'feed';
    title: string;
    detail: string;
    when: string;
    section: string;
    at?: number;
  };

  // Channel names + latest message come from the same chat bootstrap the chat
  // screen uses, refreshed quietly while the admin works.
  interface ChannelLastMessage { text: string; at: number; removed: boolean; role: string }
  interface ChannelGroup { id: string; name: string; kind: string; lastMessage?: ChannelLastMessage | null }
  const [channelGroups, setChannelGroups] = useState<ChannelGroup[]>([]);

  const isAdminPortal = viewMode === 'portal' && !!activeCentreId;

  // Batch 328: the branch switcher loads its roster from the server, which
  // filters it by membership and by the open-branch rule, whenever a
  // facility dashboard is open. Fewer than two branches: no switcher at all.
  useEffect(() => {
    if (!isAdminPortal || !activeCentreId) return;
    fetchBranches();
  }, [isAdminPortal, activeCentreId]);
  useEffect(() => {
    if (!isAdminPortal || !activeCentreId) return;
    let alive = true;
    const pull = async () => {
      try {
        const res = await api(`/api/centre/chat/bootstrap?centreId=${encodeURIComponent(activeCentreId)}`);
        if (alive && res?.groups) setChannelGroups(res.groups as ChannelGroup[]);
      } catch { /* the bell stays quiet when chat is unreachable */ }
    };
    pull();
    const t = setInterval(pull, 90000);
    return () => { alive = false; clearInterval(t); };
  }, [isAdminPortal, activeCentreId]);

  // Channels are read-only until the admin opens them or taps Mark all read.
  const channelSeenKey = activeUser ? `tos:bell:channelSeen:${activeUser.id || activeUser.email}` : '';
  const [channelSeenAt, setChannelSeenAt] = useState<number>(() => {
    try { return Number(localStorage.getItem(channelSeenKey) || 0); } catch { return 0; }
  });
  // Batch 179: timetable updates ride the same bell. They arrive through the
  // notifications feed (the endpoint the tutor bell already reads) and clear
  // with the same Mark all read button.
  const scheduleSeenKey = activeUser ? `tos:bell:scheduleSeen:${activeUser.id || activeUser.email}` : '';
  const [scheduleSeenAt, setScheduleSeenAt] = useState<number>(() => {
    try { return Number(localStorage.getItem(scheduleSeenKey) || 0); } catch { return 0; }
  });
  const [scheduleNotes, setScheduleNotes] = useState<{ id: string; title: string; body: string; at: number }[]>([]);
  // Batch 201: the same feed also fills the bell's history rows, every type
  // (class updates, postponements, welcomes), dimmed once the account has
  // read them instead of dropping out of the dropdown.
  const [feedItems, setFeedItems] = useState<{ id: string; type: string; title: string; body: string; at: number }[]>([]);
  const [feedLastReadAt, setFeedLastReadAt] = useState(0);

  // Batch 196: per-item read marks for the bell. Timetable and channel items
  // clear by seen date, but requests, payments and salary dates carry no
  // timestamp, so each is marked read on its own, on this device, the same
  // way the student bell does it.
  const [bellReadIds, setBellReadIds] = useState<Set<string>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('tos:admin-bell-read') || '[]');
      return new Set<string>(Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : []);
    } catch { return new Set<string>(); }
  });
  const bellListRef = React.useRef<BellNotification[]>([]);
  const persistBellRead = (next: Set<string>) => {
    try { localStorage.setItem('tos:admin-bell-read', JSON.stringify([...next].slice(-500))); } catch { /* private mode */ }
  };
  const markBellItemRead = (id: string) => {
    setBellReadIds((prev) => {
      const next = new Set<string>(prev);
      next.add(id);
      persistBellRead(next);
      return next;
    });
  };
  useEffect(() => {
    if (!isAdminPortal || !activeCentreId) return;
    let alive = true;
    const pull = async () => {
      try {
        const res = await api('/api/tutor/notifications');
        const raw = (((res as any)?.items as any[]) || []);
        const items = raw
          .filter((x) => x && x.type === 'schedule' && Number(x.at || 0) > Date.now() - 7 * 86400000)
          .map((x) => ({ id: String(x.id || x.at), title: String(x.title || 'Schedule update'), body: String(x.body || ''), at: Number(x.at || 0) }));
        // Batch 201: keep the rest of the history too, newest first, so the
        // bell can show the latest notifications even when nothing here needs
        // action. Schedule rows already ride their own path above.
        const feed = raw
          .filter((x) => x && x.type !== 'schedule')
          .slice(0, 10)
          .map((x) => ({ id: String(x.id || x.at), type: String(x.type || ''), title: String(x.title || ''), body: String(x.body || ''), at: Number(x.at || 0) }));
        if (alive) {
          setScheduleNotes(items);
          setFeedItems(feed);
          setFeedLastReadAt(Number((res as any)?.lastReadAt) || 0);
        }
      } catch { /* the bell stays quiet when the feed is unreachable */ }
    };
    pull();
    const t = setInterval(pull, 90000);
    return () => { alive = false; clearInterval(t); };
  }, [isAdminPortal, activeCentreId]);

  const markChannelsRead = () => {
    const now = Date.now();
    try { if (channelSeenKey) localStorage.setItem(channelSeenKey, String(now)); } catch { /* ignore */ }
    setChannelSeenAt(now);
    try { if (scheduleSeenKey) localStorage.setItem(scheduleSeenKey, String(now)); } catch { /* ignore */ }
    setScheduleSeenAt(now);
    // Batch 201: history rows dim at once too; the same mark lands on the
    // account through the seen call below.
    setFeedLastReadAt(now);
    // Batch 194: the same mark lands on the account, so every other device
    // starts from here too.
    void api('/api/bell/seen', { method: 'POST', body: { scope: 'all' } }).catch(() => { /* local markers hold */ });
    // Batch 196: the timestamped items clear above; the rest are marked read
    // one by one so the badge empties completely.
    setBellReadIds((prev) => {
      const next = new Set<string>(prev);
      bellListRef.current.forEach((n) => next.add(n.id));
      persistBellRead(next);
      return next;
    });
  };

  // Batch 194: the read position travels with the account. The localStorage
  // markers stay as the instant cache, but the server's copy wins when it is
  // newer, so a fresh login or a new phone starts from the real position
  // instead of showing every past notification as unread until the bell is
  // opened once.
  useEffect(() => {
    if (!isAdminPortal) return;
    let alive = true;
    api('/api/bell/seen')
      .then((res: any) => {
        if (!alive) return;
        const ch = Number(res?.channelSeenAt) || 0;
        const sc = Number(res?.scheduleSeenAt) || 0;
        setChannelSeenAt((v) => Math.max(v, ch));
        setScheduleSeenAt((v) => Math.max(v, sc));
      })
      .catch(() => { /* the local markers still cover this device */ });
    return () => { alive = false; };
  }, [isAdminPortal]);

  // Batch 196: the browser tab on the admin dashboard carries the facility's
  // own icon, the same way phones already pick it up from the app manifest.
  // The stored logo is the Cloudinary original; the same square 512px variant
  // the landing page's install icon uses reads cleanly at tab size.
  const appliedIconHref = React.useRef<string>('');
  const applyFacilityIcon = React.useCallback((href: string) => {
    if (!href) return;
    appliedIconHref.current = href;
    Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')).forEach((ic) => {
      ic.href = href;
      ic.removeAttribute('sizes');
    });
  }, []);
  useEffect(() => {
    const raw = String((activeCentre as any)?.branding?.logo || (activeCentre as any)?.logo || '');
    if (!raw) return;
    const m = raw.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/);
    const href = m ? `${m[1]}w_512,h_512,c_pad,b_white,f_png/${m[2]}` : raw;
    applyFacilityIcon(href);
    // Batch 199: the user watched the facility icon appear on the desktop
    // tab and then fall back to the TOS orange mid-session. No code path
    // writes the TOS default back, so the tab now defends itself: the
    // applied href is remembered and re-asserted on focus, when the tab
    // becomes visible again, and whenever the head's icon links are
    // replaced or removed. A re-run without a logo never resets it.
    const reassertIcon = () => {
      if (!appliedIconHref.current) return;
      const current = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!current || current.getAttribute('href') !== appliedIconHref.current) applyFacilityIcon(appliedIconHref.current);
    };
    window.addEventListener('focus', reassertIcon);
    document.addEventListener('visibilitychange', reassertIcon);
    const headWatcher = new MutationObserver(reassertIcon);
    headWatcher.observe(document.head, { childList: true });
    return () => {
      window.removeEventListener('focus', reassertIcon);
      document.removeEventListener('visibilitychange', reassertIcon);
      headWatcher.disconnect();
    };
  }, [activeCentre, applyFacilityIcon]);

  const rawNotifications: BellNotification[] = React.useMemo(() => {
    const list: BellNotification[] = [];

    // 0. Timetable updates (batch 179): schedule changes reach the bell like
    // every other event, and tapping one opens the timetable.
    scheduleNotes.forEach((s) => {
      if (s.at <= scheduleSeenAt) return;
      list.push({
        id: `sch-${s.id}`,
        kind: 'schedule',
        title: s.title,
        detail: s.body.length > 90 ? `${s.body.slice(0, 90)}…` : s.body,
        when: new Date(s.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        section: 'timetable',
      });
    });

    // 1. New requests from the landing page
    pendingAdmissions.forEach((a) => list.push({
      id: `adm-${a.id}`,
      kind: 'admission',
      title: `New request from the landing page: ${a.applicantName}`,
      detail: `Applied for ${a.programmeName}. Review and approve.`,
      when: 'Pending review',
      section: 'admissions',
    }));

    // 2. New payments students submitted (awaiting confirmation)
    paySummary.pendingPayments
      .forEach((p) => list.push({
        id: `pay-${p.id}`,
        kind: 'payment',
        title: `New payment from ${p.studentName}`,
        detail: `${p.method} • ${p.amountPaid.toLocaleString()} claimed for ${p.programmeName}. Confirm or decline.`,
        when: p.date,
        section: 'payments',
      }));

    // 3. Staff salary due dates (today or overdue)
    admins.forEach((adm) => {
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
        section: 'staff-pay',
      });
    });

    // 4. New messages in the channels this admin belongs to
    channelGroups
      .filter((g) => g.kind === 'tos_channel'
        && g.lastMessage
        && !g.lastMessage.removed
        && g.lastMessage.at > channelSeenAt
        && g.lastMessage.at > Date.now() - 7 * 86400000)
      .forEach((g) => list.push({
        id: `chn-${g.id}-${g.lastMessage!.at}`,
        kind: 'channel',
        title: `New message in ${g.name}`,
        detail: g.lastMessage!.text.length > 90 ? `${g.lastMessage!.text.slice(0, 90)}…` : g.lastMessage!.text,
        when: new Date(g.lastMessage!.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        section: 'chat',
      }));

    // Batch 179: schedule notes bypass the role filter, so a timetable
    // change always reaches the bell it was sent to.
    return list.filter((n) => n.kind === 'schedule' || isSectionInList(adminAllowedSections, n.section));
  }, [pendingAdmissions, paySummary.pendingPayments, admins, channelGroups, channelSeenAt, adminAllowedSections, scheduleNotes, scheduleSeenAt]);

  // Read items leave the pool, so the badge and the dropdown count only what
  // this admin has not opened yet.
  const notifications = React.useMemo(
    () => rawNotifications.filter((n) => !bellReadIds.has(n.id)),
    [rawNotifications, bellReadIds],
  );

  // Batch 1021: the badge counts the notification feed too. Feed rows used to
  // show in the dropdown but never moved the badge, so a new notification
  // arrived with no number on the bell. Unread feed rows (anything newer
  // than the account's read stamp) join the action items.
  const feedUnread = React.useMemo(
    () => feedItems.filter((f) => Number(f.at || 0) > feedLastReadAt).length,
    [feedItems, feedLastReadAt],
  );
  const bellCount = notifications.length + feedUnread;

  useEffect(() => { bellListRef.current = rawNotifications; }, [rawNotifications]);

  // Batch 201: the bell also carries the facility's notification history (the
  // same feed the "View all notifications" panel reads), so the dropdown shows
  // the latest items even when the action feed above them is quiet. History
  // rows dim by the account-wide read stamp the panel uses, so they stay
  // visible after Mark all read instead of vanishing.
  const feedRows: BellNotification[] = React.useMemo(() => feedItems.map((f) => ({
    id: `feed-${f.id}`,
    kind: 'feed' as const,
    title: f.title,
    detail: f.body.length > 90 ? `${f.body.slice(0, 90)}…` : f.body,
    when: new Date(f.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    section: 'notifications',
    at: f.at,
  })), [feedItems]);
  const bellRows = React.useMemo(() => [...rawNotifications, ...feedRows], [rawNotifications, feedRows]);

  const handleLogout = async () => {
    setShowLogoutConfirm(false);
    setShowUserMenu(false);
    try {
      await logout();
      addToast({
        type: 'success',
        title: 'Logged Out',
        description: 'You have been successfully signed out.',
      });
    } catch (e) {
      addToast({
        type: 'error',
        title: 'Logout Failed',
        description: 'An error occurred while signing out.',
      });
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
      if (branchMenuRef.current && !branchMenuRef.current.contains(event.target as Node)) {
        setShowBranchMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header
      id="app-top-nav"
      className="h-16 bg-white border-b border-slate-100 px-4 md:px-8 flex items-center justify-between sticky top-0 z-30 shadow-2xs"
    >
      {/* Left: Mobile Menu Toggle & Global Search Bar */}
      <div className="flex items-center space-x-3 flex-1 max-w-xl">
        <button
          id="mobile-menu-toggle-btn"
          onClick={onToggleMobileMenu}
          className="lg:hidden p-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 active:scale-95 transition-all"
          aria-label="Toggle Navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Global Search (as in video 00:00: "Q Search schools, students...") */}
        <div className="relative hidden md:flex items-center bg-[#F8FAFC] border border-slate-200/80 rounded-xl px-3.5 py-1.5 w-full max-w-md focus-within:bg-white focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-500/10 transition-all">
          <Search className="w-4 h-4 text-slate-400 mr-2.5 shrink-0" />
          <input
            id="global-search-input"
            type="text"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search students, programmes..."
            className="bg-transparent text-xs outline-none w-full text-slate-800 placeholder:text-slate-400"
          />
          {globalSearch && (
            <button
              onClick={() => setGlobalSearch('')}
              className="text-[10px] font-bold text-slate-400 hover:text-slate-700 ml-1"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Right controls */}
      <div className="flex items-center space-x-2 md:space-x-4 shrink-0 ml-2 md:ml-4">
        {/* PWA Install Button */}
        <PWAInstallButton
          variant="compact"
          className="hidden lg:flex"
          centreName={activeCentre?.name || undefined}
          guideUrl={activeCentre ? `${window.location.origin}/${String(activeCentre.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}` : undefined}
        />

        {/* Batch 328: the branch switcher. It only appears when the caller
            belongs to more than one open branch; the roster comes from the
            server and a switch is a real reload behind the branch loader. */}
        {switchableBranches.length >= 2 && (
          <div className="relative" ref={branchMenuRef}>
            <button
              id="branch-switcher-btn"
              onClick={() => setShowBranchMenu(!showBranchMenu)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-2xs max-w-[110px] md:max-w-[160px] transition-all"
              aria-label="Switch branch"
            >
              {activeBranch?.logoUrl ? (
                <img src={activeBranch.logoUrl} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
              ) : (
                <GitBranch className="w-3.5 h-3.5 shrink-0" style={{ color: activeBranch?.accent || '#334155' }} />
              )}
              <span className="truncate">{activeBranch?.name || activeCentre?.name || 'Branch'}</span>
              <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
            </button>
            {showBranchMenu && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-xl z-40 py-1.5 overflow-hidden">
                <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Switch branch</p>
                {switchableBranches.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => { setShowBranchMenu(false); if (b.id !== activeBranchId) switchBranch(b.id); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    {b.logoUrl ? (
                      <img src={b.logoUrl} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
                    ) : (
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.accent || '#CBD5E1' }} />
                    )}
                    <span className="flex-1 text-left truncate">{b.name}</span>
                    {b.id === activeBranchId && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </button>
                ))}
                {canAddBranches && (
                  <button
                    onClick={() => { setShowBranchMenu(false); setAdminSection('branches'); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold text-slate-700 border-t border-slate-100 hover:bg-slate-50 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-slate-400" />
                    <span>Add a new branch</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Switcher Button: Public Website */}
        <button
          id="switch-to-website-btn"
          onClick={() => setViewMode(viewMode === 'portal' ? 'website' : 'portal')}
          className="hidden sm:flex items-center space-x-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-2xs"
        >
          <Globe className="w-3.5 h-3.5 text-orange-600" />
          <span>{viewMode === 'portal' ? 'Public Website' : 'Return to Admin'}</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </button>

        {/* Retry: one tap refreshes the whole app */}
        <RetryButton />

        {/* Notifications Bell (00:00, 02:15) */}
        <div className="relative" ref={notifRef}>
          <button
            id="notifications-bell-btn"
            onClick={() => {
              const next = !showNotifications;
              setShowNotifications(next);
              // Batch 1021: opening the bell is the moment the feed's unread
              // count clears, on this device and on the account.
              if (next) {
                setFeedLastReadAt((v) => Math.max(v, Date.now()));
                void api('/api/tutor/notifications/read', { method: 'POST' }).catch(() => {});
              }
            }}
            className="w-9 h-9 rounded-xl border border-slate-200/80 bg-white flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors relative shadow-2xs"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4 text-slate-600" />
            {bellCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-orange-600 rounded-full ring-2 ring-white text-white text-[9px] font-black flex items-center justify-center">
                {bellCount > 9 ? '9+' : bellCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div
              id="notifications-dropdown"
              className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl shadow-xl border border-slate-200/80 py-3 z-50 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-4 pb-2.5 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <h2 className="text-xs font-bold text-slate-900">Notifications</h2>
                  {bellCount > 0 && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-orange-50 text-orange-600 rounded-md">
                      {bellCount} New
                    </span>
                  )}
                </div>
                <button
                  onClick={markChannelsRead}
                  className="text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-orange-600"
                >
                  Mark all read
                </button>
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {bellRows.length === 0 && (
                  <div className="p-6 text-center">
                    <CheckCircle2 className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-700">You're all caught up</p>
                    <p className="text-[13px] text-slate-700 mt-0.5">New requests, payments, salary dates, timetable updates and channel messages will land here.</p>
                  </div>
                )}
                {bellRows.slice(0, 3).map((n) => {
                  const Icon = n.kind === 'admission' ? User
                    : n.kind === 'payment' ? Wallet
                    : n.kind === 'salary' ? Clock
                    : n.kind === 'schedule' ? CalendarClock
                    : n.kind === 'feed' ? Bell
                    : MessageCircle;
                  const tone = n.kind === 'admission' ? 'bg-orange-100 text-orange-600'
                    : n.kind === 'payment' ? 'bg-emerald-100 text-emerald-600'
                    : n.kind === 'salary' ? 'bg-rose-100 text-rose-600'
                    : n.kind === 'schedule' ? 'bg-amber-100 text-amber-600'
                    : n.kind === 'feed' ? 'bg-slate-100 text-slate-600'
                    : 'bg-indigo-100 text-indigo-600';
                  const isRead = n.kind === 'feed' ? (n.at || 0) <= feedLastReadAt : bellReadIds.has(n.id);
                  return (
                    <div
                      key={n.id}
                      onClick={() => {
                        markBellItemRead(n.id);
                        if (n.kind === 'feed') {
                          // Batch 201: history rows open the full panel.
                          if (onOpenNotifications) { setShowNotifications(false); onOpenNotifications(); }
                          else setShowNotifications(false);
                        } else {
                          setAdminSection(n.section as any);
                          setShowNotifications(false);
                        }
                      }}
                      className="p-3 hover:bg-orange-50/40 cursor-pointer transition-colors flex items-start space-x-3"
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold mt-0.5 ${tone}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs leading-snug ${isRead ? 'font-medium text-slate-500' : 'font-semibold text-slate-900'}`}>{n.title}</p>
                        <p className={`text-[11px] leading-snug ${isRead ? 'text-slate-400' : 'text-slate-500'}`}>{n.detail}</p>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-semibold">{n.when}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {onOpenNotifications && (
                <div className="px-4 pt-2.5">
                  <button
                    id="notifications-view-all-btn"
                    onClick={() => { setShowNotifications(false); onOpenNotifications(); }}
                    className="w-full py-2 rounded-xl bg-orange-50 text-orange-700 text-xs font-black hover:bg-orange-100 transition-colors"
                  >
                    View all notifications
                  </button>
                </div>
              )}

            </div>
          )}
        </div>

        {/* User Profile Avatar Dropdown (matches video 00:00, 02:10: PA circle in peach) */}
        {/* User Profile Avatar Dropdown (matches video 00:00, 02:10: PA circle in peach) */}
        <div className="relative" ref={userMenuRef}>
          <button
            id="user-profile-menu-btn"
            onClick={() => setShowUserMenu(!showUserMenu)}
            className="flex items-center space-x-2 p-1 pl-1.5 pr-2 rounded-full border border-slate-200/80 hover:border-slate-300 bg-white transition-all shadow-2xs cursor-pointer"
          >
            <div className="w-7 h-7 rounded-full bg-orange-200 text-orange-700 flex items-center justify-center font-bold text-xs overflow-hidden">
              {activeUser?.avatar ? (
                <img src={activeUser.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span>{activeUser?.name ? activeUser.name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'PA'}</span>
              )}
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {showUserMenu && (
            <div
              id="user-profile-dropdown"
              className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200/80 py-2 z-50 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-4 py-3 border-b border-slate-100">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-lg bg-orange-200 text-orange-700 flex items-center justify-center font-bold text-sm overflow-hidden">
                    {activeUser?.avatar ? (
                      <img src={activeUser.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span>{activeUser?.name ? activeUser.name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'PA'}</span>
                    )}
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {activeUser?.name || 'Platform Admin'}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{activeUser?.email}</p>
                  </div>
                </div>
                <div className="mt-2.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                    <ShieldCheck className="w-3 h-3 mr-1 text-purple-600" />
                    {activeUser?.role || 'Super Admin'}
                  </span>
                </div>
              </div>

              {/* Appearance: App Background (Light / Dark). Batch 58: the
                  control sits on the left of the row under its own caption,
                  lining up with the rest of the menu instead of hugging the
                  right edge. */}
              <div
                id="bg-theme-toggle-container"
                className="px-4 py-3 border-b border-slate-100 bg-slate-50/70"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Appearance</p>
                <div className="flex items-center gap-3">

                  <div className="flex items-center rounded-xl bg-white border border-slate-200 p-0.5 shadow-sm shrink-0">
                    {([
                      { key: 'light', label: 'Light', Icon: Sun },
                      { key: 'dark', label: 'Dark', Icon: Moon },
                    ] as const).map(({ key, label, Icon }) => {
                      const active = bgTheme === key;
                      return (
                        <button
                          key={key}
                          id={`profile-theme-${key}`}
                          type="button"
                          aria-pressed={active}
                          aria-label={`App background ${label} mode`}
                          onClick={() => {
                            if (bgTheme === key) return;
                            toggleBgTheme();
                            addToast({
                              type: 'info',
                              title: key === 'dark' ? 'Dark Background Activated' : 'Light Background Activated',
                            });
                          }}
                          className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-[10px] text-[11px] font-bold transition-all duration-200 ${
                            active
                              ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-sm'
                              : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="py-1">
                <button
                  onClick={() => {
                    setAdminSection('profile');
                    setShowUserMenu(false);
                  }}
                  className="w-full px-4 py-2 text-xs font-semibold text-orange-600 hover:bg-orange-50 flex items-center space-x-2.5"
                >
                  <User className="w-4 h-4 text-orange-600" />
                  <span>Go to Profile</span>
                </button>
              </div>

              <div className="pt-1 border-t border-slate-100">
                <button
                  onClick={() => setShowLogoutConfirm(true)}
                  className="w-full px-4 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center space-x-2.5"
                >
                  <LogOut className="w-4 h-4 text-rose-500" />
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="p-8 text-center">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
                style={{ background: 'color-mix(in srgb, var(--brand, #0F172A) 10%, white)', color: 'var(--brand, #0F172A)' }}
              >
                <LogOut className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Log out</h3>
              <p className="text-sm text-slate-500 mb-8 leading-relaxed">
                Are you sure you want to log out?
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setShowLogoutConfirm(false)}
                  className="py-3 px-4 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 transition-all"
                >
                  Stay signed in
                </button>
                <button
                  onClick={handleLogout}
                  className="py-3 px-4 rounded-xl bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] font-bold text-sm hover:bg-black shadow-lg shadow-black/10 transition-all active:scale-95"
                >
                  Log out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <BranchSwitchLoader name={branchLoaderName} accent={activeBranch?.accent || (activeCentre as any)?.accentColor || undefined} />
    </header>
  );
};
