import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { api } from '../tos/tosShared';
import { fireFirstLook } from '../../lib/welcome';
import { useFirebase } from '../../context/FirebaseContext';
import { HomeTab } from './tabs/HomeTab';
import { ScheduleTab } from './tabs/ScheduleTab';
import { RollCallTab } from './tabs/RollCallTab';
import { AssessmentTab } from './tabs/AssessmentTab';
import { MoreTab } from './tabs/MoreTab';
import { ChatManager } from '../communications/ChatManager';
import { StaffStatusScreen } from '../student-portal/tabs/StatusTab';
import { ExamCountdownSplash } from '../student-portal/ExamCountdownSplash';
import { ChatModeToggle, ChatMode } from '../communications/ChatSplash';
import TutorAiChat from '../tutor-ai/TutorAiChat';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { NotificationsBell } from '../student-portal/NotificationsBell';
import { PushPrompt } from '../student-portal/PushPrompt';
import { RetryButton } from '../common/RetryButton';
import {
  Home,
  Calendar,
  UserCheck,
  Award,
  Menu,
  Smartphone,
  Maximize2,
  LogOut,
  GraduationCap,
  Shield,
  Eye,
  EyeOff,
  Laptop,
  MessageSquare
} from 'lucide-react';

import { PasswordChangeOverlay } from '../auth/PasswordChangeOverlay';
import { useScrollLock } from '../../hooks/useScrollLock';
import { centreProgrammeList } from '../student-portal/examCountdown';

type TabType = 'home' | 'classes' | 'assessment' | 'chat' | 'more';

export const TutorPortal: React.FC = () => {
  const { tutors, settings, setViewMode, isAdmin, activeTutor: contextTutor, updateTutor, logout, bgTheme, activeCentre, brandAccent, activeCentreId, programmes } = useApp();
  const centreName = activeCentre?.name || (settings as any)?.centreName || 'Tutor Portal';
  const { updatePassword } = useFirebase();

  // Batch 934: the Chat tab wears its unread badge. Personal chats only
  // (groups and channels never count), kept live by a light poll every 15
  // seconds while the app is visible and at once on focus.
  const [chatUnread, setChatUnread] = useState(0);
  useEffect(() => {
    if (!activeCentreId || activeCentreId === 'none') return;
    let alive = true;
    const pull = async () => {
      try {
        const d: any = await api(`/api/centre/chat/unread-badge?centreId=${encodeURIComponent(activeCentreId)}`);
        if (alive && typeof d?.unread === 'number') setChatUnread(d.unread);
      } catch { /* keep the last good number */ }
    };
    pull();
    const tick = () => { if (document.visibilityState === 'visible') pull(); };
    const onVisible = () => { if (document.visibilityState === 'visible') pull(); };
    const t = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [activeCentreId]);
  // Batch 58: the welcome trio fires once, on the tutor's first look.
  useEffect(() => {
    fireFirstLook(contextTutor?.uid);
  }, [contextTutor?.uid]);


  const parseInitialTutorTab = (): TabType => {
    try {
      const hash = window.location.hash.toLowerCase();
      if (hash.startsWith('#tutor/')) {
        const tab = hash.replace('#tutor/', '') as TabType;
        if (['home', 'classes', 'assessment', 'more'].includes(tab)) {
          return tab;
        }
      }
    } catch { /* hash unavailable */ }
    // Refresh persistence: no usable hash, so reopen the saved tab.
    try {
      const saved = localStorage.getItem('EXCELLENCE_TUTORIAL_DATA_V1_tutorTab');
      if (['home', 'classes', 'assessment', 'more'].includes(saved || '')) return saved as TabType;
    } catch { /* storage unavailable */ }
    return 'home';
  };

  const [activeTab, setActiveTabState] = useState<TabType>(parseInitialTutorTab);
  const [chatThreadOpen, setChatThreadOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  // Which thing chat opens: the splash chooser first, then Status or Chat.
  const [chatMode, setChatMode] = useState<ChatMode>('status');
  // Batch 278: a status-reply quote in the staff chat hands over the status
  // it answers; the staff status screen opens it straight away.
  const [statusDeepLink, setStatusDeepLink] = useState<{ ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; nonce: number; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string } | null>(null);
  const [desktopViewMode, setDesktopViewMode] = useState<'mobile_frame' | 'expanded'>('mobile_frame');

  // Dark mode (Nov 21) is canvas-only, matching the admin portal: the page
  // background stays dark (it always is here) and cards and components keep
  // their normal look.

  const activeTutor = contextTutor || {
    id: 'loading',
    name: 'Loading Tutor Profile...',
    avatar: '',
    bio: '',
    phone: '',
    email: '',
    subjects: [],
    status: 'Active', // Default to Active so we don't show the overlay during loading
    rating: 0,
    hasChangedPassword: true
  };

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  useScrollLock(showLogoutConfirm);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (e) {
      console.error(e);
    }
  };

  const handlePasswordSuccess = async () => {
    await updateTutor(activeTutor.id, {
      status: 'Active',
      hasChangedPassword: true,
      temporaryPassword: null as any
    });
  };

  const setActiveTab = (tab: TabType) => {
    if (tab === 'chat') setChatMode('choose');
    setActiveTabState(tab);
    try {
      localStorage.setItem('EXCELLENCE_TUTORIAL_DATA_V1_tutorTab', tab);
      window.location.hash = `tutor/${tab}`;
    } catch (e) {
      console.error(e);
    }
  };

  // Shortcut targets handed over from the tutor homepage ('materials' opens
  // Classes on the Study Materials view, 'performance' opens Assessment on the
  // Performance view). Read once when the target tab mounts, then cleared.
  // Batch 205: the hand-off now rides state, not a ref wiped on every render.
  // A live snapshot re-render landing between the tap and the tab switch used
  // to erase the target before the Classes tab mounted, which is why homepage
  // jumps (upcoming cards, the consent splash, the next-class banner)
  // sometimes opened the wrong week. State survives interleaved renders; the
  // focus clears only when the tutor leaves the tab it points at.
  const [homeFocus, setHomeFocus] = useState<string | null>(null);
  const navigateFromHome = (tab: string, focus?: string) => {
    setHomeFocus(focus || null);
    setActiveTab(tab as TabType);
  };

  useEffect(() => {
    if (activeTab !== 'classes' && activeTab !== 'assessment') setHomeFocus(null);
  }, [activeTab]);

  useEffect(() => {
    const hash = window.location.hash.toLowerCase();
    if (hash.startsWith('#tutor/')) {
      const tab = hash.replace('#tutor/', '') as TabType;
      if (['home', 'classes', 'assessment', 'more'].includes(tab)) {
        setActiveTabState(tab);
      }
    } else if (hash === '#tutor' || !hash) {
      window.location.hash = `tutor/${activeTab}`;
    }

    const handleHash = () => {
      const currentHash = window.location.hash.toLowerCase();
      if (currentHash.startsWith('#tutor/')) {
        const tab = currentHash.replace('#tutor/', '') as TabType;
        if (['home', 'classes', 'assessment', 'more'].includes(tab)) {
          setActiveTabState(tab);
          try {
            localStorage.setItem('EXCELLENCE_TUTORIAL_DATA_V1_tutorTab', tab);
          } catch {}
        }
      }
    };

    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [activeTab]);

  return (
    <div className={`min-h-screen flex flex-col justify-between selection:bg-orange-500 selection:text-white ${bgTheme === 'dark' ? 'tos-canvas-dark bg-[#0B1220]' : 'bg-slate-50'}`}>
      {/* Password Change Overlay for Invited Tutors */}
      {activeTutor.status === 'Invited' && !activeTutor.hasChangedPassword && !isAdmin && (
        <PasswordChangeOverlay
          userName={activeTutor.name}
          userType="Tutor"
          userId={activeTutor.id}
          onSuccess={handlePasswordSuccess}
          onLogout={handleLogout}
          centre={{ name: centreName, accent: String(brandAccent || (activeCentre as any)?.accentColor || ''), logo: String((activeCentre as any)?.logoUrl || (activeCentre as any)?.branding?.logo || '') }}
        />
      )}

      {/* Batch 182: staff devices join push delivery. The banner asks once
          per device; a member who grants permission in browser settings
          later is subscribed silently on every return. */}
      <PushPrompt variant="staff" />

      {/* Batch 995: the tutor's once-a-day exam countdown. The same animated
          splash the students get, but its rows are the exam programmes this
          facility registered for, not a student's own, and it keeps its own
          once-a-day marker. It never covers an open chat thread or the
          notifications panel, never interrupts the invited tutor's password
          change, and never shows while an admin is previewing the portal. */}
      {!isAdmin && activeTutor.status !== 'Invited' && (
        <ExamCountdownSplash
          audience="staff"
          enabled={!chatThreadOpen && !bellOpen && !showLogoutConfirm}
          programmes={centreProgrammeList(programmes)}
        />
      )}

      {/* 1. Top Desktop Control Bar */}
      {/* Batch 101: while the Tutor AI screen is open the header steps aside, so
          it can never cover the AI's own top bar (name, back button, sidebar
          toggle, remaining credits).
          Batch 104: the header steps aside across the whole chat tab — status,
          personal/group chat and the AI screen — so it can never block what the
          chat shows. It returns on every other tab, and the bottom nav stays. */}
      {activeTab !== 'chat' && (
      <header className="bg-slate-950 text-white px-4 py-3 z-[55] sticky top-0 overflow-hidden shadow-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 relative">
          {/* Left side: the retry/refresh button, first thing in the header */}
          <div className="flex items-center justify-start gap-2 min-w-0">
            <RetryButton dark />
          </div>

          {/* Facility name, dead centre of the header menu, always shown in full.
              The 1fr side columns are equal, so the middle column — the name —
              sits on the true centre of the header whatever the buttons weigh.
              A very long name wraps into balanced centred lines (one part up,
              the rest down) instead of stretching toward the buttons. */}
          <span className="block text-center break-words text-balance leading-tight font-black text-sm uppercase tracking-[0.2em] pointer-events-none min-w-0 max-w-[24rem]">
            {centreName}
          </span>

          {/* Right side: notifications + install */}
          <div className="flex items-center justify-end gap-2 min-w-0">
            <NotificationsBell feed="tutor" onOpenChange={setBellOpen} />

            <PWAInstallButton
              variant="icon"
              className="!bg-white/10 !border-white/10 hover:!bg-white/20"
            />

            <button
              onClick={() =>
                setDesktopViewMode(desktopViewMode === 'mobile_frame' ? 'expanded' : 'mobile_frame')
              }
              className="hidden lg:flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:brightness-110 text-slate-300 text-xs font-semibold border border-slate-700 transition-all"
            >
              {desktopViewMode === 'mobile_frame' ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Wide View</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile Frame</span>
                </>
              )}
            </button>

          </div>
        </div>
      </header>
      )}

      {/* 2. Main Body: Shell Container */}
      <main className="flex-1 flex items-center justify-center p-0 sm:py-6 sm:px-4">
        <div
          className={`w-full transition-all duration-500 cubic-bezier(0.4, 0, 0.2, 1) ${
            desktopViewMode === 'mobile_frame'
              ? 'max-w-md mx-auto sm:rounded-[36px] sm:shadow-[0_0_60px_rgba(0,0,0,0.5)] sm:border-[8px] sm:border-slate-800'
              : 'max-w-4xl mx-auto sm:rounded-3xl sm:border sm:border-slate-800'
          } ${bgTheme === 'dark' ? 'bg-[#0B1220]' : 'bg-slate-50'} min-h-screen sm:min-h-[844px] flex flex-col relative overflow-hidden`}
        >
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto pb-24 relative scroll-smooth">
            {activeTab === 'home' && <HomeTab tutor={activeTutor} onNavigateTab={navigateFromHome} />}
            {activeTab === 'classes' && <ScheduleTab tutor={activeTutor} initialSection={activeTab === 'classes' ? homeFocus : null} dark={bgTheme === 'dark'} />}
            {activeTab === 'assessment' && <AssessmentTab tutor={activeTutor} initialView={activeTab === 'assessment' ? homeFocus : null} />}
            {activeTab === 'chat' && (
              <>
                <div className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur px-4 py-3 -mt-1">
                  <ChatModeToggle mode={chatMode === 'choose' ? 'status' : chatMode} onChange={(m) => setChatMode(m)} />
                </div>
                {chatMode !== 'chat' && chatMode !== 'tito' && <StaffStatusScreen deepLink={statusDeepLink} onDeepLinkConsumed={() => setStatusDeepLink(null)} />}
                {chatMode === 'chat' && <ChatManager onThreadOpenChange={setChatThreadOpen} onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setChatMode('status'); }} />}
              </>
            )}
            {activeTab === 'more' && (
              <MoreTab 
                tutor={activeTutor} 
                onExit={async () => {
                  if (isAdmin) {
                    setViewMode('portal');
                  } else {
                    setShowLogoutConfirm(true);
                  }
                }} 
              />
            )}
          </div>

          {/* Tutor AI: full screen over the frame like the student portal,
              composer pinned to the bottom; the header back button returns to
              the chat toggle. The bottom nav is already hidden in this mode.
              z-50 puts it above the sticky portal header (z-40): at z-30 the
              header covered the AI's own back button and trapped the portal. */}
          {activeTab === 'chat' && chatMode === 'tito' && (
            <div className="fixed inset-0 z-50 bg-white">
              <TutorAiChat mode="light" portal="tutor" onBack={() => setChatMode('chat')} />
            </div>
          )}

          {/* 3. Bottom Navigation (Mobile App Style) */}
          <nav className={`${chatThreadOpen || chatMode === 'tito' || bellOpen ? 'hidden' : ''} fixed bottom-0 left-0 right-0 sm:absolute z-40 bg-slate-950 border-t border-slate-800 py-2 px-3 shadow-[0_-4px_20px_rgba(0,0,0,0.25)] rounded-t-[24px]`}>
            <div className="max-w-md mx-auto grid grid-cols-5 gap-1 items-center">
              {/* Home */}
              <button
                onClick={() => setActiveTab('home')}
                className={`flex flex-col items-center justify-center py-1 transition-all ${
                  activeTab === 'home' ? 'text-[var(--brand,#EA580C)] scale-110' : 'text-slate-500'
                }`}
              >
                <Home className={`w-5 h-5 ${activeTab === 'home' ? 'fill-white/10' : ''}`} />
                <span className="text-[10px] mt-1 font-bold">Home</span>
                <div className="w-1 h-1 rounded-full mt-0.5" />
              </button>

              {/* Classes */}
              <button
                onClick={() => setActiveTab('classes')}
                className={`flex flex-col items-center justify-center py-1 transition-all ${
                  activeTab === 'classes' ? 'text-[var(--brand,#EA580C)] scale-110' : 'text-slate-500'
                }`}
              >
                <Calendar className={`w-5 h-5 ${activeTab === 'classes' ? 'fill-white/10' : ''}`} />
                <span className="text-[10px] mt-1 font-bold">Classes</span>
                <div className="w-1 h-1 rounded-full mt-0.5" />
              </button>

              {/* Chat */}
              <button
                onClick={() => setActiveTab('chat')}
                className={`relative flex flex-col items-center justify-center py-1 transition-all ${
                  activeTab === 'chat' ? 'text-[var(--brand,#EA580C)] scale-110' : 'text-slate-500'
                }`}
              >
                <MessageSquare className={`w-5 h-5 ${activeTab === 'chat' ? 'fill-white/10' : ''}`} />
                {chatUnread > 0 && (
                  <span className="absolute top-0 right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center shadow-sm">
                    {chatUnread > 99 ? '99+' : chatUnread}
                  </span>
                )}
                <span className="text-[10px] mt-1 font-bold">Chat</span>
                <div className="w-1 h-1 rounded-full mt-0.5" />
              </button>

              {/* Assessment */}
              <button
                onClick={() => setActiveTab('assessment')}
                className={`flex flex-col items-center justify-center py-1 transition-all ${
                  activeTab === 'assessment' ? 'text-[var(--brand,#EA580C)] scale-110' : 'text-slate-500'
                }`}
              >
                <Laptop className={`w-5 h-5 ${activeTab === 'assessment' ? 'fill-white/10' : ''}`} />
                <span className="text-[10px] mt-1 font-bold">Assessment</span>
                <div className="w-1 h-1 rounded-full mt-0.5" />
              </button>

              {/* More */}
              <button
                onClick={() => setActiveTab('more')}
                className={`flex flex-col items-center justify-center py-1 transition-all ${
                  activeTab === 'more' ? 'text-[var(--brand,#EA580C)] scale-110' : 'text-slate-500'
                }`}
              >
                <Menu className={`w-5 h-5 ${activeTab === 'more' ? 'fill-white/10' : ''}`} />
                <span className="text-[10px] mt-1 font-bold">More</span>
                <div className="w-1 h-1 rounded-full mt-0.5" />
              </button>
            </div>
          </nav>
        </div>
      </main>
      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-[32px] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="p-8 text-center">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
                style={{ background: 'color-mix(in srgb, var(--brand, #EA580C) 10%, white)', color: 'var(--brand, #EA580C)' }}
              >
                <LogOut className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-slate-900 mb-2">Log out</h3>
              <p className="text-sm text-slate-500 mb-8 leading-relaxed font-medium">
                Are you sure you want to log out?
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setShowLogoutConfirm(false)}
                  className="py-4 rounded-2xl border border-slate-200 text-slate-600 font-black text-[10px] uppercase tracking-widest hover:bg-slate-50 transition-all"
                >
                  Stay signed in
                </button>
                <button
                  onClick={handleLogout}
                  className="py-4 rounded-2xl bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] font-black text-[10px] uppercase tracking-widest hover:bg-black shadow-lg shadow-black/10 transition-all active:scale-95"
                >
                  Log out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
