import { initialsAvatar } from '../../lib/avatar';
import { fireFirstLook } from '../../lib/welcome';
import { loadLastGood, loadLastGoodFlag, saveLastGoodFlag } from '../../lib/lastGood';
import { LaunchSplash } from './LaunchSplash';
import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { useFirebase } from '../../context/FirebaseContext';
import { db, auth } from '../../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { StudentLogin } from './StudentLogin';
import { StudentSignupFlow } from '../auth/StudentSignupFlow';
import { brandVars } from '../../lib/brand';
import { HomeTab } from './tabs/HomeTab';
import { ClassesTabWrapper } from './tabs/ClassesTabWrapper';
import { ChatTab } from './tabs/ChatTab';
import { StatusScreen } from './tabs/StatusTab';
import TutorAiChat from '../tutor-ai/TutorAiChat';
import { CbtTabWrapper } from './tabs/CbtTabWrapper';
import { ExamCountdownSplash } from './ExamCountdownSplash';
import { MoreTab } from './tabs/MoreTab';
import { ActionSheetModal, ActionSheetItem } from './tabs/ActionSheetModal';
import { StudentResult } from '../../types';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { NotificationsBell } from './NotificationsBell';
import { PushPrompt } from './PushPrompt';
import { RetryButton } from '../common/RetryButton';
import {
  Bell,
  Home,
  Calendar,
  Laptop,
  Menu,
  ShieldCheck,
  MessageSquare,
  FileText,
  Sparkles,
  Monitor,
  ChevronLeft,
  MessageCircle,
  X,
  ShieldAlert,
  Armchair,
} from 'lucide-react';
import { evaluateAccessGate } from '../../lib/access';

import { api } from '../tos/tosShared';
import { orbBadgeLabel, personalUnread } from './tabs/chatNav';

// Phase 1 chat orb icon: bubble with a plus and a small sparkle (design spec).
const ChatOrbIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 32 32"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 14.5C5 9.8 9.4 6 14.8 6h2.4C22.6 6 27 9.8 27 14.5S22.6 23 17.2 23h-2.6L9 27v-4.6C6.6 21 5 18 5 14.5z" />
    <path d="M16 11.5v6M13 14.5h6" />
    <path d="M27 1.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" fill="currentColor" stroke="none" />
  </svg>
);

export type TabType = 'home' | 'classes' | 'chat' | 'cbt' | 'results' | 'more';

export const StudentPortal: React.FC = () => {
  const { students, settings, isAdmin, attendanceSettings, attendanceLogs, entitlements, centreName, bgTheme, activeCentre, brandAccent } = useApp();
  // BATCH 956: the facility's WhatsApp number for the blocked screens'
  // contact button, digits only for the wa.me link.
  const adminWhatsApp = String(
    (settings as any)?.whatsapp ||
      (activeCentre as any)?.whatsappNumber ||
      (activeCentre as any)?.whatsapp ||
      ''
  ).replace(/\D/g, '');

  // The facility's own accent drives the orb and fan menu; orange only where
  // the facility has saved no brand color of its own.
  const orbAccent = /^#[0-9a-fA-F]{6}$/.test(String(brandAccent || ''))
    ? String(brandAccent)
    : '#EA580C';
  const orbGradient = `linear-gradient(145deg, ${orbAccent}, color-mix(in oklab, ${orbAccent} 60%, black))`;
  const orbShadowClosed = `0 0 0 5px color-mix(in srgb, ${orbAccent} 22%, transparent), 0 10px 24px color-mix(in srgb, ${orbAccent} 50%, transparent), inset 0 2px 0 rgba(255,255,255,.35)`;

  const { user, loading: authLoading } = useFirebase();

  // Batch 58: the welcome trio fires once, on the student's first look.
  useEffect(() => {
    if (user && !authLoading) fireFirstLook(user.uid);
  }, [user?.uid, authLoading]);
  const [profileLoading, setProfileLoading] = useState(true);
  const [hasProfile, setHasProfile] = useState(false);
  // Batch 906: why the profile gate is closed. 'skeleton' is a half-finished
  // registration that now completes inside the three-step flow; 'missing' is
  // an account with no student record here, which signs out to the welcome
  // screen; 'error' keeps the session and offers a retry.
  const [profileGate, setProfileGate] = useState<'loading' | 'ok' | 'skeleton' | 'missing' | 'error'>('loading');
  const [profileSeed, setProfileSeed] = useState<Record<string, any> | null>(null);
  const [signedOutForMissing, setSignedOutForMissing] = useState(false);
  const [profileRetry, setProfileRetry] = useState(0);
  const [accessOff, setAccessOff] = useState(false);
  // Batch 96: a student without a seat (new or existing) sees the
  // ask-your-facility screen instead of the dashboard.
  const [needSeat, setNeedSeat] = useState(false);
  const [portalMode, setPortalMode] = useState<'student' | 'parent'>('student');
  const [desktopViewMode] = useState<'mobile_frame' | 'expanded'>('mobile_frame');
  const [hideBottomNav, setHideBottomNav] = useState(false);
  // Batch 211: the top bar (facility name + bell) stands down while an
  // assessment is running, same trigger as the bottom nav.
  const [hideTopBar, setHideTopBar] = useState(false);
  // Batch 1056: the mock result page hides the facility name in the header.
  const [mockReviewActive, setMockReviewActive] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  // Orb badge: seeded from the chat overview's last good copy (no new reads);
  // ChatTab reports each fresh total through onUnreadTotal after its loads.
  const [orbUnread, setOrbUnread] = useState(0);
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Seat gate, checked when the profile lands and re-checked only when the
  // student taps Check again (no auto-refresh, batch 96). Batch 97: the tap
  // shows a checking state while it runs, so the button visibly responds.
  const [seatChecking, setSeatChecking] = useState(false);
  const checkSeatGate = React.useCallback(async () => {
    setSeatChecking(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/centre/my-access', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await res.json();
      const verdict = evaluateAccessGate(data.memberships || []);
      setNeedSeat(verdict.blocked === 'no-seat');
    } catch {
      /* keep the current state; the screen has a manual Check again */
    } finally {
      setSeatChecking(false);
    }
  }, []);
  React.useEffect(() => {
    if (user && hasProfile && !isAdmin) checkSeatGate();
  }, [user?.uid, hasProfile, isAdmin, checkSeatGate]);

  useEffect(() => {
    let unsubscribe: () => void;

    const checkProfile = () => {
      if (user) {
        // A saved "profile exists" flag for this account lets the portal open
        // straight away on later visits; the live snapshot still confirms or
        // corrects it behind the scenes.
        if (loadLastGoodFlag(`hasProfile:${user.uid}`)) {
          setHasProfile(true);
          setProfileLoading(false);
        }
        const docRef = doc(db, 'students', user.uid);
        unsubscribe = onSnapshot(
          docRef,
          (docSnap) => {
            const exists = docSnap.exists();
            const data: any = exists ? docSnap.data() : null;
            const skeleton = exists && data?.skeleton === true;
            const profiled = exists && !skeleton;
            setProfileGate(exists ? (skeleton ? 'skeleton' : 'ok') : 'missing');
            setProfileSeed(skeleton ? data : null);
            saveLastGoodFlag(`hasProfile:${user.uid}`, profiled);
            setHasProfile(profiled);
            // Live access gate: the server stamps this field when the facility
            // admin switches the student off, so the banner appears at once
            // (and clears itself when access returns) without a reload.
            setAccessOff(
              profiled && String((docSnap.data() as any)?.accessStatus || 'active') === 'off'
            );
            setProfileLoading(false);
          },
          (error) => {
            console.error('Profile check error:', error);
            setProfileGate('error');
            setProfileLoading(false);
          }
        );
      } else {
        setProfileLoading(false);
      }
    };

    if (!authLoading) {
      checkProfile();
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [user, authLoading, profileRetry]);

  // Batch 906: an account with no student record here is not a student of
  // this facility. Sign the session out and let the facility's welcome
  // screen take over, where they can log in again or get started.
  useEffect(() => {
    if (isAdmin || profileGate !== 'missing' || signedOutForMissing || !user) return;
    setSignedOutForMissing(true);
    signOut(auth).catch(() => undefined);
  }, [isAdmin, profileGate, signedOutForMissing, user]);

  // Session-remembered sub-pages
  const [classesSubPage, setClassesSubPage] = useState<'timetable' | 'assessment'>(() => {
    try {
      const saved = sessionStorage.getItem('EXCELLENCE_student_classes_subpage');
      return saved === 'assessment' ? 'assessment' : 'timetable';
    } catch {
      return 'timetable';
    }
  });

  const [assessmentView, setAssessmentView] = useState<'assessments' | 'performance'>('assessments');

  const [cbtSubPage, setCbtSubPage] = useState<'mock' | 'practice'>(() => {
    try {
      const saved = sessionStorage.getItem('EXCELLENCE_student_cbt_subpage');
      return saved === 'practice' ? 'practice' : 'mock';
    } catch {
      return 'mock';
    }
  });

  const [mockView, setMockView] = useState<'mock' | 'leaderboard'>('mock');
  const [practiceView, setPracticeView] = useState<'practice' | 'analytics'>('practice');

  // Sheet opening state (tapping nav item opens sheet)
  const [isClassesSheetOpen, setIsClassesSheetOpen] = useState(false);
  const [isCbtSheetOpen, setIsCbtSheetOpen] = useState(false);

  // Parse initial tab & subpage from hash
  const parseInitialHash = (): TabType => {
    try {
      const hash = window.location.hash.toLowerCase();
      if (hash.startsWith('#student/')) {
        const path = hash.replace('#student/', '');
        const segments = path.split('/').filter(Boolean);
        const primary = segments[0];
        const sub = segments[1];

        if (primary === 'results' || primary === 'performance') {
          setClassesSubPage('assessment');
          setAssessmentView('performance');
          try {
            sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
          } catch {}
          return 'classes';
        }

        if (primary === 'classes') {
          if (sub === 'assessment') {
            setClassesSubPage('assessment');
            try {
              sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
            } catch {}
            if (segments[2] === 'performance') {
              setAssessmentView('performance');
            }
          } else if (sub === 'timetable') {
            setClassesSubPage('timetable');
            try {
              sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'timetable');
            } catch {}
          }
          return 'classes';
        }

        if (primary === 'cbt') {
          if (sub === 'practice') {
            setCbtSubPage('practice');
            try {
              sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'practice');
            } catch {}
          } else if (sub === 'mock') {
            setCbtSubPage('mock');
            try {
              sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'mock');
            } catch {}
          }
          return 'cbt';
        }

        if (primary === 'chat') return 'chat';
        if (primary === 'home') return 'home';
        if (primary === 'more') return 'more';
      }
    } catch { /* hash unavailable */ }
    // Refresh persistence: no usable hash, so reopen the saved tab.
    try {
      const saved = localStorage.getItem('EXCELLENCE_TUTORIAL_DATA_V1_studentTab');
      if (['home', 'classes', 'chat', 'cbt', 'more'].includes(saved || '')) return saved as TabType;
    } catch { /* storage unavailable */ }
    return 'home';
  };

  const [activeTab, setActiveTabState] = useState<TabType>(parseInitialHash);
  const [cbtSubjectFilter, setCbtSubjectFilter] = useState<string | undefined>(undefined);
  const [cbtReviewTarget, setCbtReviewTarget] = useState<{
    result: StudentResult;
    source: 'performance_assessment';
  } | null>(null);
  const [returnToAssessmentResult, setReturnToAssessmentResult] = useState<StudentResult | null>(null);

  const setActiveTab = (tab: TabType) => {
    if (tab === 'results') {
      setActiveTabState('classes');
      setClassesSubPage('assessment');
      setAssessmentView('performance');
      try {
        sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
        localStorage.setItem('EXCELLENCE_TUTORIAL_DATA_V1_studentTab', 'classes');
        window.location.hash = 'student/classes';
      } catch (e) {
        console.error(e);
      }
      return;
    }

    setActiveTabState(tab);
    try {
      localStorage.setItem('EXCELLENCE_TUTORIAL_DATA_V1_studentTab', tab);
      window.location.hash = `student/${tab}`;
    } catch (e) {
      console.error(e);
    }
  };

  // Sync tab with URL hash on mount and hash changes
  useEffect(() => {
    const handleHash = () => {
      const currentHash = window.location.hash.toLowerCase();
      if (currentHash.startsWith('#student/')) {
        const path = currentHash.replace('#student/', '');
        const segments = path.split('/').filter(Boolean);
        const primary = segments[0];
        const sub = segments[1];

        if (primary === 'results' || primary === 'performance') {
          setActiveTabState('classes');
          setClassesSubPage('assessment');
          setAssessmentView('performance');
          try {
            sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
          } catch {}
          return;
        }

        if (primary === 'classes') {
          setActiveTabState('classes');
          if (sub === 'assessment') {
            setClassesSubPage('assessment');
            if (segments[2] === 'performance') {
              setAssessmentView('performance');
            }
          } else if (sub === 'timetable') {
            setClassesSubPage('timetable');
          } else {
            // No sub-segment: remember session's choice or default timetable
            const saved = sessionStorage.getItem('EXCELLENCE_student_classes_subpage');
            if (saved === 'assessment' || saved === 'timetable') {
              setClassesSubPage(saved);
            } else {
              setClassesSubPage('timetable');
            }
          }
          return;
        }

        if (primary === 'cbt') {
          setActiveTabState('cbt');
          if (sub === 'practice') {
            setCbtSubPage('practice');
          } else if (sub === 'mock') {
            setCbtSubPage('mock');
          } else {
            const saved = sessionStorage.getItem('EXCELLENCE_student_cbt_subpage');
            if (saved === 'practice' || saved === 'mock') {
              setCbtSubPage(saved);
            } else {
              setCbtSubPage('mock');
            }
          }
          return;
        }

        if (['home', 'chat', 'more'].includes(primary)) {
          setActiveTabState(primary as TabType);
        }
      } else if (currentHash === '#student' || !currentHash) {
        window.location.hash = `student/${activeTab}`;
      }
    };

    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [activeTab]);

  // Phase 1 B: the chat orb opens a fan menu (Status / Chats / Channels).
  // Escape, the dimmed page and the orb's X all close it; focus moves to
  // Chats on open and returns to the orb on close. Reduced-motion users
  // get no entrance animation.
  const [chatFanOpen, setChatFanOpen] = useState(false);
  const [chatView, setChatView] = useState<'chats' | 'channels'>('chats');
  const [statusScreenOpen, setStatusScreenOpen] = useState(false);
  // Batch 278: a status-reply quote in the chat hands over the status it
  // answers; the status page opens it straight away in the viewer.
  const [statusDeepLink, setStatusDeepLink] = useState<{ ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; nonce: number; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string } | null>(null);
  // Batch 280: true while the status screen was opened straight from a chat
  // reply quote; it then shows over the open thread even though the thread
  // keeps the bottom nav hidden, and it hands the user back to the thread
  // when the status closes.
  const [statusOverChat, setStatusOverChat] = useState(false);
  const [titoOpen, setTitoOpen] = useState(false);
  const fanOpenedAtRef = React.useRef(0);
  const fanWing = (open: () => void) => () => {
    if (Date.now() - fanOpenedAtRef.current < 350) return;
    open();
  };
  const orbRef = React.useRef<HTMLButtonElement>(null);
  const fanChatsRef = React.useRef<HTMLButtonElement>(null);
  const prefersReducedMotion = React.useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const openChatFan = React.useCallback(() => {
    fanOpenedAtRef.current = Date.now();
    setChatFanOpen(true);
  }, []);
  const closeChatFan = React.useCallback(() => {
    setChatFanOpen(false);
    orbRef.current?.focus();
  }, []);
  const openChatSection = React.useCallback((next: 'chats' | 'channels') => {
    setChatView(next);
    setChatFanOpen(false);
    setStatusScreenOpen(false);
    setTitoOpen(false);
    setActiveTab('chat');
  }, []);
  const openStatusScreen = React.useCallback(() => {
    setChatFanOpen(false);
    setTitoOpen(false);
    setStatusScreenOpen(true);
  }, []);
  // Tutor AI is a placeholder third sub-stack: the screen opens, the
  // conversation itself arrives later. Opening it closes the fan and every
  // other chat surface, exactly like Status and Chats do.
  const openTito = React.useCallback(() => {
    setChatFanOpen(false);
    setStatusScreenOpen(false);
    setTitoOpen(true);
  }, []);
  // The orb is the way back to the fan. Whatever page is on screen (the
  // Status screen included) stays visible under the fan; the fan opens over
  // it. fanOpenedAt guards against a stray second tap landing on a wing
  // button in the same breath the fan opens.
  const handleOrbClick = React.useCallback(() => {
    if (chatFanOpen) { closeChatFan(); return; }
    openChatFan();
  }, [chatFanOpen, closeChatFan]);

  useEffect(() => {
    if (!chatFanOpen) return;
    fanChatsRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeChatFan();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatFanOpen, closeChatFan]);

  // Bottom navigation handlers: Classes and CBT open bottom sheet
  const handleNavClassesClick = () => {
    if (hideBottomNav) return;
    // The fan never sticks: tapping any other bottom-nav item cancels it so
    // the tapped item shows clearly.
    setChatFanOpen(false);
    setStatusScreenOpen(false);
    setTitoOpen(false);
    setIsClassesSheetOpen(true);
  };

  const handleNavCbtClick = () => {
    if (hideBottomNav) return;
    setChatFanOpen(false);
    setStatusScreenOpen(false);
    setTitoOpen(false);
    setIsCbtSheetOpen(true);
  };

  // Classes Sheet Items (2 big rows)
  const classesSheetItems: ActionSheetItem[] = [
    {
      id: 'timetable',
      title: 'Timetable and resources',
      subtitle: 'Classes, videos and materials',
      icon: <Calendar className="w-5 h-5 text-orange-700" />,
      iconBg: 'bg-orange-50 border border-orange-100',
      onClick: () => {
        setClassesSubPage('timetable');
        try {
          sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'timetable');
        } catch {}
        setActiveTab('classes');
      },
    },
    {
      id: 'assessment',
      title: 'Assessment',
      subtitle: 'Test and performance',
      icon: <FileText className="w-5 h-5 text-orange-700" />,
      iconBg: 'bg-orange-50 border border-orange-100',
      onClick: () => {
        setClassesSubPage('assessment');
        setAssessmentView('assessments');
        try {
          sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
        } catch {}
        setActiveTab('classes');
      },
    },
  ];

  // CBT Sheet Items (2 big rows)
  const cbtSheetItems: ActionSheetItem[] = [
    {
      id: 'practice',
      title: 'CBT Practice',
      subtitle: 'Untimed practice, no pressure',
      icon: <Monitor className="w-5 h-5 text-orange-700" />,
      iconBg: 'bg-orange-50 border border-orange-100',
      onClick: () => {
        setCbtSubPage('practice');
        try {
          sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'practice');
        } catch {}
        setActiveTab('cbt');
      },
    },
    {
      id: 'mock',
      title: 'CBT Mock',
      subtitle: 'Timed mock exams',
      icon: <Laptop className="w-5 h-5 text-orange-700" />,
      iconBg: 'bg-orange-50 border border-orange-100',
      onClick: () => {
        setCbtSubPage('mock');
        try {
          sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'mock');
        } catch {}
        setActiveTab('cbt');
      },
    },
  ];

  // Only the signed-in student's own record; never another student's row, and
  // no sample record. Payment figures come from the server-written fields only.
  const rawStudent = user
    ? students.find((s) => s.uid === user.uid || s.email === user.email)
    : students[0];
  const activeStudent = rawStudent
    ? {
        ...rawStudent,
        avatar:
          rawStudent.avatar &&
          !rawStudent.avatar.includes('photo-1534528741775') &&
          !rawStudent.avatar.includes('photo-1517841905240')
            ? rawStudent.avatar
            : initialsAvatar(rawStudent.name),
      }
    : {
        id: 'self',
        regNumber: '',
        name: (user && (user.displayName || user.email?.split('@')[0])) || 'Student',
        avatar: initialsAvatar(user && (user.displayName || user.email?.split('@')[0]) || 'Student'),
        programmeName: '',
        attendancePercent: 0,
        totalFee: 0,
        paidAmount: 0,
        outstandingBalance: 0,
      };

  // Late detection logic for header animation
  const parseTime = (timeStr: string) => {
    if (!timeStr) return 0;
    const [time, modifier] = timeStr.split(' ');
    let [hours, minutes] = time.split(':').map(Number);
    if (modifier === 'PM' && hours < 12) hours += 12;
    if (modifier === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
  };

  const todayStr = new Date().toISOString().split('T')[0];
  const todayLog = attendanceLogs.find(
    (l) => l.studentId === activeStudent.id && l.date === todayStr
  );
  // Seed the orb badge from this student's last good chat overview.
  useEffect(() => {
    if (!activeStudent) return;
    const cached = loadLastGood<{ groups?: { unread?: number; kind?: string; locked?: boolean }[] }>(
      `chat:overview:${activeStudent.id}`,
    );
    if (cached?.groups) setOrbUnread(personalUnread(cached.groups));
  }, [activeStudent?.id]);

  // Batch 934: the orb badge lives on its own now. A light poll keeps the
  // personal-chat count current whether or not the chat screen is open:
  // every 12 seconds while the app is visible (the chat tab drives the badge
  // itself while it is open), and at once whenever the app comes back into
  // focus. Only the badge endpoint is polled, so this never doubles the
  // chat screen's own overview reads.
  const activeTabRef = React.useRef(activeTab);
  React.useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);
  useEffect(() => {
    if (!activeStudent) return;
    let alive = true;
    const pull = async () => {
      try {
        const d: any = await api('/api/student/chat/unread-badge');
        if (alive && typeof d?.unread === 'number') setOrbUnread(d.unread);
      } catch { /* the badge keeps its last good number */ }
    };
    pull();
    const tick = () => { if (document.visibilityState === 'visible' && activeTabRef.current !== 'chat') pull(); };
    const onVisible = () => { if (document.visibilityState === 'visible') pull(); };
    const t = setInterval(tick, 12000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [activeStudent?.id]);

  // The shell pins to the stable small viewport (100svh), so the bottom nav
  // keeps one fixed screen position even while the browser URL bar slides in
  // or out. The strip that can open up under the shell then shows the page
  // background, which is kept the nav's dark colour while this portal is up.
  React.useEffect(() => {
    const prev = document.body.style.backgroundColor;
    document.body.style.backgroundColor = '#020617';
    return () => {
      document.body.style.backgroundColor = prev;
    };
  }, []);

  // Appearance: the student's Light / Dark pick in More. The screens stay as
  // written; a scoped stylesheet flips their light surfaces while the body
  let splashShownThisLoad = false;

  // Dark mode (Nov 21) is canvas-only: the page background goes dark while
  // every card and component keeps its light-mode look, so nothing travels on
  // document.body any more.

  const [splashHold, setSplashHold] = useState(!splashShownThisLoad);
  useEffect(() => {
    if (!splashHold) return;
    splashShownThisLoad = true;
    const t = setTimeout(() => setSplashHold(false), 1500);
    return () => clearTimeout(t);
  }, []);

  if (!isAdmin && (authLoading || profileLoading || splashHold)) {
    return <LaunchSplash />;
  }

  if (!isAdmin && !user) {
    return <StudentLogin onSuccess={() => {}} />;
  }

  if (!isAdmin && profileGate === 'missing') {
    // Batch 906: the sign-out effect above clears the session; the splash
    // holds the screen while the facility's welcome page takes over.
    return <LaunchSplash />;
  }

  if (!isAdmin && profileGate === 'error') {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-3xl shadow-xl border border-slate-100 p-8 text-center">
          <h2 className="text-xl font-black text-slate-900">We could not load your profile</h2>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">
            Check your connection and try again. Your account is still signed in.
          </p>
          <div className="mt-5 flex flex-col items-center gap-2">
            <button
              onClick={() => { setProfileGate('loading'); setProfileLoading(true); setProfileRetry((n) => n + 1); }}
              disabled={profileLoading}
              className="px-4 py-2 text-xs font-bold text-white rounded-xl transition-all disabled:opacity-60"
              style={{ background: 'var(--brand,#0F172A)' }}
            >
              {profileLoading ? 'Checking...' : 'Try again'}
            </button>
            <button
              onClick={async () => { await signOut(auth).catch(() => undefined); }}
              className="px-4 py-2 text-xs font-bold text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin && profileGate === 'skeleton' && profileSeed) {
    // Batch 906: a half-registered student finishes inside the three-step
    // flow instead of the old one-page form. Back and sign-in both lead to
    // the welcome screen; nothing new is created, the record is completed.
    return (
      <div style={brandVars(brandAccent)}>
        <StudentSignupFlow
          completeMode
          seed={profileSeed}
          centreName={centreName || 'your facility'}
          centreId={String(profileSeed.centreId || '')}
          accent={brandAccent}
          logoUrl={String((activeCentre as any)?.logoUrl || '')}
          onGoToDashboard={() => setProfileGate('ok')}
          onBack={async () => { await signOut(auth).catch(() => undefined); }}
          onSwitchToLogin={async () => { await signOut(auth).catch(() => undefined); }}
        />
      </div>
    );
  }


  const orbBadgeText = orbBadgeLabel(orbUnread);

  return (
    <div className={`h-[100dvh] overflow-hidden ${bgTheme === 'dark' ? 'tos-canvas-dark bg-[#0B1220]' : 'bg-slate-50'} flex flex-col justify-between selection:bg-orange-500 selection:text-white sm:h-auto sm:min-h-screen sm:overflow-visible`}>
      {/* Batch 918: the once-a-day exam countdown splash. Students only: it
          never covers an assessment (hideBottomNav), the seat gate or a
          parent's view, and it shows itself once a day from 8:00 AM. */}
      {!isAdmin && profileGate === 'ok' && !needSeat && portalMode === 'student' && (
        <ExamCountdownSplash
          enabled={!hideBottomNav}
          programmes={(activeStudent as any)?.programmes}
        />
      )}
      {/* Access gate: server-stamped live banner replaces the app while the
          facility admin has this student switched off */}
      {/* Seat gate: sign-in works but no seat has been granted yet (batch 96) */}
      {!isAdmin && needSeat && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center mx-auto mb-4">
              <Armchair className="w-7 h-7 text-amber-400" />
            </div>
            <h2 className="text-xl font-black text-white">Account needs approval</h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              Your account needs approval. Please contact your facility admin to get back in.
            </p>
            <div className="mt-5 flex flex-col items-center gap-2">
              {adminWhatsApp && (
                <a
                  href={`https://wa.me/${adminWhatsApp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 text-xs font-bold text-white rounded-xl transition-all flex items-center gap-2"
                  style={{ background: 'var(--brand,#0F172A)' }}
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat the admin on WhatsApp
                </a>
              )}

              <button
                onClick={async () => { await signOut(auth).catch(() => undefined); }}
                className="px-4 py-2 text-xs font-bold text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all"
              >
                Back to login
              </button>
            </div>
          </div>
        </div>
      )}
      {!isAdmin && accessOff && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="w-7 h-7 text-rose-400" />
            </div>
            <h2 className="text-xl font-black text-white">Account needs approval</h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              Your account needs approval. Please contact your facility admin to get back in.
            </p>
            <div className="mt-5 flex flex-col items-center gap-2">
              {adminWhatsApp && (
                <a
                  href={`https://wa.me/${adminWhatsApp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 text-xs font-bold text-white rounded-xl transition-all flex items-center gap-2"
                  style={{ background: 'var(--brand,#0F172A)' }}
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat the admin on WhatsApp
                </a>
              )}
              <button
                onClick={async () => { await signOut(auth).catch(() => undefined); }}
                className="px-4 py-2 text-xs font-bold text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all"
              >
                Back to login
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 1. Top Desktop Control Bar */}
      {/* Batch 101: while the AI screen is open the header steps aside completely,
          so it can never cover the AI's own top bar (its name, the back button,
          the sidebar toggle or the remaining-credits readout).
          Batch 104: the header steps aside across the whole chat area — the
          chats/channels/status lists and every open conversation — so it can
          never block what the chat shows. It returns everywhere else, and the
          bottom nav (with the chat orb) stays.
          Batch 112: it also steps aside while the Status screen is open, so
          the status sender's name and profile picture are never covered. */}
      {(!titoOpen && !statusScreenOpen && activeTab !== 'chat' && !hideTopBar) && (
      <header className="bg-slate-950 text-white px-4 py-3 z-[55] sticky top-0 overflow-hidden shadow-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 relative">
          {/* Facility name, dead centre of the header menu, always shown in full.
              The 1fr side columns are equal, so the middle column — the name —
              sits on the true centre of the header whatever the buttons weigh.
              Batch 94: the retry/refresh button moved to the left column, and a
              very long name wraps into balanced centred lines (one part up, the
              rest down) instead of stretching toward the right-side buttons. */}
          <div className="flex items-center justify-start gap-2 min-w-0">
            <RetryButton dark />
          </div>
          {/* Batch 1055: on the mock result page the facility name steps
              aside, so the student reads their outcome on a clean rail; the
              retry button and the bell stay. */}
          {!mockReviewActive && (
          <span className="block text-center break-words text-balance leading-tight font-black text-sm uppercase tracking-[0.2em] pointer-events-none min-w-0 max-w-[24rem]">
            {centreName}
          </span>
          )}

          {/* Right side: notifications (work continues) + install */}
          <div className="flex items-center justify-end gap-2 min-w-0">
            <NotificationsBell onOpenChange={setBellOpen} />
            <PWAInstallButton
              variant="icon"
              className="!bg-white/10 !border-white/10 hover:!bg-white/20"
            />
          </div>
        </div>
      </header>
      )}

      <PushPrompt />

      {/* 2. Main Body: Phone Shell Container */}
      <main className="flex-1 min-h-0 flex items-center justify-center p-0 sm:py-6 sm:px-4">
        <div
          className={`w-full transition-all duration-300 ${
            desktopViewMode === 'mobile_frame'
              ? 'max-w-md mx-auto sm:rounded-[36px] sm:shadow-2xl sm:border-[6px] sm:border-slate-800'
              : 'max-w-4xl mx-auto sm:rounded-3xl sm:border sm:border-slate-800'
          } ${bgTheme === 'dark' ? 'bg-[#0B1220]' : 'bg-slate-50'} h-full sm:h-[100svh] flex flex-col relative overflow-hidden`}
        >
          {/* Parent Mode Indicator Notification if active */}
          {portalMode === 'parent' && (
            <div className="bg-blue-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-between shrink-0 shadow-xs">
              <div className="flex items-center space-x-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Parent Oversight Mode: Monitoring {activeStudent.name}</span>
              </div>
              <button
                onClick={() => setPortalMode('student')}
                className="underline text-[11px] opacity-90 hover:opacity-100 cursor-pointer"
              >
                Switch to Student
              </button>
            </div>
          )}

          {/* Scrollable Tab Content Container */}
          <div className="flex-1 overflow-y-auto min-h-0 relative pb-2">
            {activeTab === 'home' && (
              <HomeTab
                student={activeStudent}
                onNavigateTab={(tab) => {
                  if (tab === 'profile' || tab === 'more') {
                    setActiveTab('more');
                  } else if (tab === 'results' || tab === 'performance') {
                    setClassesSubPage('assessment');
                    setAssessmentView('performance');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
                    } catch {}
                    setActiveTab('classes');
                  } else if (tab === 'cbt') {
                    setCbtSubPage('mock');
                    setMockView('mock');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'mock');
                    } catch {}
                    setActiveTab('cbt');
                  } else if (tab === 'assessment') {
                    setClassesSubPage('assessment');
                    setAssessmentView('assessments');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'assessment');
                    } catch {}
                    setActiveTab('classes');
                  } else if (tab === 'classes') {
                    // Batch 323: the Today's Lectures card is a door to the
                    // timetable, so it never reopens whatever subpage the
                    // Classes tab last sat on (an assessment view included).
                    setClassesSubPage('timetable');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_classes_subpage', 'timetable');
                    } catch {}
                    setActiveTab('classes');
                  } else {
                    setActiveTab(tab as TabType);
                  }
                }}
              />
            )}

            {activeTab === 'classes' && (
              <ClassesTabWrapper
                student={activeStudent}
                subPage={classesSubPage}
                onSubPageChange={(sp) => {
                  setClassesSubPage(sp);
                  try {
                    sessionStorage.setItem('EXCELLENCE_student_classes_subpage', sp);
                  } catch {}
                }}
                assessmentView={assessmentView}
                onAssessmentViewChange={setAssessmentView}
                onHideTopBar={setHideTopBar}
                onHideBottomNav={setHideBottomNav}
                cbtSubjectFilter={cbtSubjectFilter}
                cbtReviewTarget={cbtReviewTarget}
                returnToAssessmentResult={returnToAssessmentResult}
                onReviewAnswers={(res) => {
                  setCbtReviewTarget({ result: res, source: 'performance_assessment' });
                  setReturnToAssessmentResult(res);
                  setAssessmentView('assessments');
                }}
                onExitReview={() => {
                  if (cbtReviewTarget?.source === 'performance_assessment') {
                    setCbtReviewTarget(null);
                    setAssessmentView('performance');
                  }
                }}
                onNavigateTab={(tab, filterSubject) => {
                  if (filterSubject) {
                    setCbtSubjectFilter(filterSubject);
                  }
                  if (tab === 'practice') {
                    // Batch 1014: the performance FocusCard's practice button
                    // lands on the CBT practice page with the subject already
                    // filtered, never a blank tab ('practice' is not a tab).
                    setCbtSubPage('practice');
                    setPracticeView('practice');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'practice');
                    } catch {}
                    setActiveTab('cbt');
                    return;
                  }
                  if (tab === 'cbt') {
                    setCbtSubPage('mock');
                    setActiveTab('cbt');
                  } else {
                    setActiveTab(tab as TabType);
                  }
                }}
              />
            )}

            {activeTab === 'chat' && (
              <ChatTab
                student={activeStudent}
                onGoToPractice={() => setActiveTab('cbt')}
                onHideBottomNav={setHideBottomNav}
                onUnreadTotal={setOrbUnread}
                view={chatView}
                onOpenStatusReply={(link) => { setStatusDeepLink({ ...link, nonce: Date.now() }); setStatusScreenOpen(true); setStatusOverChat(true); }}
                              />
            )}

            {activeTab === 'cbt' && (
              <CbtTabWrapper
                student={activeStudent}
                onGoToProfile={() => setActiveTab('more')}
                subPage={cbtSubPage}
                onSubPageChange={(sp) => {
                  setCbtSubPage(sp);
                  try {
                    sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', sp);
                  } catch {}
                }}
                mockView={mockView}
                onMockViewChange={setMockView}
                practiceView={practiceView}
                onPracticeViewChange={setPracticeView}
                onHideBottomNav={setHideBottomNav}
                onMockReviewActive={setMockReviewActive}
                cbtSubjectFilter={cbtSubjectFilter}
                cbtReviewTarget={cbtReviewTarget}
                onExitReview={() => {
                  setCbtReviewTarget(null);
                }}
              />
            )}

            {activeTab === 'results' && (
              /* Fallback redirect rendering in case activeTab ever equals 'results' */
              <ClassesTabWrapper
                student={activeStudent}
                subPage="assessment"
                onSubPageChange={(sp) => {
                  setClassesSubPage(sp);
                  try {
                    sessionStorage.setItem('EXCELLENCE_student_classes_subpage', sp);
                  } catch {}
                }}
                assessmentView="performance"
                onAssessmentViewChange={setAssessmentView}
                onHideTopBar={setHideTopBar}
                onHideBottomNav={setHideBottomNav}
                cbtSubjectFilter={cbtSubjectFilter}
                cbtReviewTarget={cbtReviewTarget}
                returnToAssessmentResult={returnToAssessmentResult}
                onReviewAnswers={(res) => {
                  setCbtReviewTarget({ result: res, source: 'performance_assessment' });
                  setReturnToAssessmentResult(res);
                  setAssessmentView('assessments');
                }}
                onExitReview={() => {
                  setCbtReviewTarget(null);
                  setAssessmentView('performance');
                }}
                onNavigateTab={(tab, filterSubject) => {
                  if (tab === 'practice') {
                    setCbtSubPage('practice');
                    setPracticeView('practice');
                    try {
                      sessionStorage.setItem('EXCELLENCE_student_cbt_subpage', 'practice');
                    } catch {}
                    setActiveTab('cbt');
                    return;
                  }
                  if (filterSubject) setCbtSubjectFilter(filterSubject);
                  setActiveTab(tab as TabType);
                }}
              />
            )}

            {activeTab === 'more' && <MoreTab student={activeStudent} />}
          </div>

          {/* Phase 2 S1: the read-only Status screen, wired to the stored
              allow-status flag and status limits. No back control: the chat
              orb is the way back to the fan. */}
          {statusScreenOpen && (!hideBottomNav || statusOverChat) && (
            <div className={`fixed inset-0 z-40 ${bgTheme === 'dark' ? 'bg-[#0B1220]' : 'bg-slate-50'} overflow-y-auto animate-in fade-in duration-200`}>
              <div className="p-4 sm:p-5 max-w-lg mx-auto pt-6 pb-24">
                <StatusScreen student={activeStudent} deepLink={statusDeepLink} onDeepLinkConsumed={() => setStatusDeepLink(null)} onDeepLinkExit={() => { setStatusScreenOpen(false); setStatusOverChat(false); }} />
              </div>
            </div>
          )}

          {/* Tutor AI: the third sub-stack, now the real study-assistant chat.
              Like a native chat thread, opening it hides the bottom nav. The
              header's back button opens the fan over the ongoing conversation
              and stays on the Tutor AI page; picking a wing switches away. It
              follows the visitor's Appearance theme (light by default). */}
          {titoOpen && (
            <div
              className={`fixed inset-0 z-40 overflow-hidden animate-in fade-in duration-200 ${
                bgTheme === 'dark' ? 'bg-slate-950' : 'bg-white'
              }`}
            >
              <TutorAiChat bottomInset={0} mode={bgTheme} portal="student" onBack={() => openChatFan()} />
            </div>
          )}

          {/* Phase 1 B: dims the page behind the fan (the bar stays bright).
              It sits after the Status and Tutor AI screens in the layer order
              so it covers whichever of them is open under the fan. */}
          {chatFanOpen && !hideBottomNav && (
            <div
              className="fixed inset-0 z-40 bg-slate-950/60"
              onClick={closeChatFan}
              aria-hidden="true"
            />
          )}

          {/* 3. Persistent Mobile Bottom Navigation Bar (5 Items: Home · Classes · Chat · CBT · More).
              Hidden while the Tutor AI thread is open, like a chat room. */}
          {!hideBottomNav && !bellOpen && (!titoOpen || chatFanOpen) && (
            <nav
              aria-label="Student Mobile Navigation"
              className="relative z-40 shrink-0 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 py-1.5 px-2 shadow-2xl"
            >
              <div className={`max-w-md mx-auto grid grid-cols-5 gap-1 items-center transition-all duration-200 ${chatFanOpen ? 'opacity-30 blur-[2px]' : ''}`}>
                {/* 1: Home */}
                <button
                  type="button"
                  onClick={() => { setChatFanOpen(false); setTitoOpen(false); setStatusScreenOpen(false); setActiveTab('home'); }}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl transition-all cursor-pointer ${
                    activeTab === 'home'
                      ? 'text-orange-400 font-black'
                      : 'text-slate-400 hover:text-slate-200 font-semibold'
                  }`}
                >
                  <div
                    className={`p-1 rounded-xl transition-all ${
                      activeTab === 'home' ? 'bg-orange-500/20 text-orange-400' : ''
                    }`}
                  >
                    <Home className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] mt-0.5 tracking-tight">Home</span>
                </button>

                {/* 2: Classes (opens bottom sheet) */}
                <button
                  type="button"
                  onClick={handleNavClassesClick}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl transition-all cursor-pointer ${
                    activeTab === 'classes'
                      ? 'text-orange-400 font-black'
                      : 'text-slate-400 hover:text-slate-200 font-semibold'
                  }`}
                >
                  <div
                    className={`p-1 rounded-xl transition-all ${
                      activeTab === 'classes' ? 'bg-orange-500/20 text-orange-400' : ''
                    }`}
                  >
                    <Calendar className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] mt-0.5 tracking-tight">Classes</span>
                </button>

                                {/* 3: Chat orb (rendered only if entitled, Phase 1 A). The orb
                    floats above this slot, centred on the bar's top edge;
                    the empty cell keeps the 5-column rhythm. */}
                {entitlements?.chat && <div aria-hidden="true" />}


                {/* 4: CBT (opens bottom sheet) */}
                <button
                  type="button"
                  onClick={handleNavCbtClick}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl transition-all cursor-pointer ${
                    activeTab === 'cbt'
                      ? 'text-orange-400 font-black'
                      : 'text-slate-400 hover:text-slate-200 font-semibold'
                  }`}
                >
                  <div
                    className={`p-1 rounded-xl transition-all ${
                      activeTab === 'cbt' ? 'bg-orange-500/20 text-orange-400' : ''
                    }`}
                  >
                    <Laptop className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] mt-0.5 tracking-tight">CBT</span>
                </button>

                {/* 5: More */}
                <button
                  type="button"
                  onClick={() => { setChatFanOpen(false); setTitoOpen(false); setStatusScreenOpen(false); setActiveTab('more'); }}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl transition-all cursor-pointer ${
                    activeTab === 'more'
                      ? 'text-orange-400 font-black'
                      : 'text-slate-400 hover:text-slate-200 font-semibold'
                  }`}
                >
                  <div
                    className={`p-1 rounded-xl transition-all ${
                      activeTab === 'more' ? 'bg-orange-500/20 text-orange-400' : ''
                    }`}
                  >
                    <Menu className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] mt-0.5 tracking-tight">More</span>
                </button>
              </div>
              {entitlements?.chat && (
                <button
                  type="button"
                  ref={orbRef}
                  onClick={handleOrbClick}
                  aria-label={chatFanOpen ? 'Close chat menu' : `Open chat menu, ${orbUnread} unread`}
                  aria-haspopup="menu"
                  aria-expanded={chatFanOpen}
                  className="absolute left-1/2 top-0 z-50 -translate-x-1/2 -translate-y-1/2 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400/70"
                  style={
                    chatFanOpen
                      ? {
                          width: 62,
                          height: 62,
                          background: '#FFFFFF',
                          border: '4px solid #020617',
                          boxShadow: `0 0 0 5px color-mix(in srgb, ${orbAccent} 18%, transparent), 0 10px 24px rgba(15,23,42,.35)`,
                        }
                      : {
                          width: 62,
                          height: 62,
                          background: orbGradient,
                          border: '4px solid #020617',
                          boxShadow: orbShadowClosed,
                        }
                  }
                >
                  {chatFanOpen ? (
                    <X className="w-7 h-7 text-slate-900" />
                  ) : (
                    <ChatOrbIcon className="w-8 h-8 text-white" />
                  )}
                  {orbBadgeText && !chatFanOpen && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[22px] h-[22px] px-1 rounded-full bg-white text-orange-600 text-[11px] font-black flex items-center justify-center border border-orange-200 shadow-sm">
                      {orbBadgeText}
                    </span>
                  )}
                </button>
              )}
              {chatFanOpen && entitlements?.chat && (
                <div
                  role="menu"
                  aria-label="Chat menu"
                  className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2"
                >
                  {/* Status (first on the arc, left wing) */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={fanWing(openStatusScreen)}
                    aria-label="Status"
                    className={`absolute w-12 h-12 rounded-full bg-white text-orange-600 flex items-center justify-center shadow-lg cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${prefersReducedMotion ? '' : 'animate-in fade-in zoom-in-95 duration-200'}`}
                    style={{ left: -72, top: -42, transform: 'translate(-50%, -50%)' }}
                  >
                    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" strokeDasharray="3.5 3.5" />
                      <path d="M12 8.5v7M8.5 12h7" />
                    </svg>
                    <span className="absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold text-white pointer-events-none">
                      Status
                    </span>
                  </button>
                  {/* Chats (centre of the arc, largest, filled orange) */}
                  <button
                    type="button"
                    ref={fanChatsRef}
                    role="menuitem"
                    onClick={fanWing(() => openChatSection('chats'))}
                    aria-label="Chats"
                    className={`absolute w-14 h-14 rounded-full text-white flex items-center justify-center shadow-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-200 ${prefersReducedMotion ? '' : 'animate-in fade-in zoom-in-95 duration-200'}`}
                    style={{ left: 0, top: -84, transform: 'translate(-50%, -50%)', background: orbGradient }}
                  >
                    <MessageCircle className="w-7 h-7" />
                    <span className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold text-white pointer-events-none">
                      Chats
                    </span>
                  </button>
                  {/* Tutor AI (right of the arc): placeholder sub-stack, no fan entry for Channels any more. */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={fanWing(openTito)}
                    aria-label="Tutor AI"
                    className={`absolute w-12 h-12 rounded-full bg-white text-orange-600 flex items-center justify-center shadow-lg cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${prefersReducedMotion ? '' : 'animate-in fade-in zoom-in-95 duration-200'}`}
                    style={{ left: 72, top: -42, transform: 'translate(-50%, -50%)' }}
                  >
                    <Sparkles className="w-6 h-6" />
                    <span className="absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold text-white pointer-events-none">
                      Tutor AI
                    </span>
                  </button>
                </div>
              )}
            </nav>
          )}

          {/* Classes Bottom Sheet */}
          <ActionSheetModal
            isOpen={isClassesSheetOpen && !hideBottomNav}
            onClose={() => setIsClassesSheetOpen(false)}
            title="Classes"
            description="Choose a classes section"
            items={classesSheetItems}
          />

          {/* CBT Bottom Sheet */}
          <ActionSheetModal
            isOpen={isCbtSheetOpen && !hideBottomNav}
            onClose={() => setIsCbtSheetOpen(false)}
            title="CBT"
            description="Choose a testing mode"
            items={cbtSheetItems}
          />
        </div>
      </main>
    </div>
  );
};
