import React, { useRef,  useState, useEffect, Component, ErrorInfo, ReactNode, lazy, Suspense } from 'react';
import { isSectionInList } from './lib/roleAccess';
import './lib/insertBeforeProbe';
import { AppProvider, useApp } from './context/AppContext';
// Batch 995: the countdown's facility scoping helper.
import { centreProgrammeList } from './components/student-portal/examCountdown';
import { Sidebar } from './components/layout/Sidebar';
import { AppOnlyGate } from './components/portal/AppOnlyGate';
import { LaunchSplash } from './components/student-portal/LaunchSplash';
import { TopNav } from './components/layout/TopNav';
import { ToastContainer } from './components/layout/ToastContainer';
import { PublicWebsite } from './components/public/PublicWebsite';
import { TutorialOsLanding } from './components/public/TutorialOsLanding';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { PushPrompt } from './components/student-portal/PushPrompt';
import { AuthPortal } from './components/auth/AuthPortal';
import { WelcomeScreen } from './components/auth/WelcomeScreen';
import { TosAdminLogin } from './components/auth/TosAdminLogin';
import { FirstLoginPasswordChange } from './components/auth/FirstLoginPasswordChange';
import { EnterAccessCodeScreen } from './components/auth/EnterAccessCodeScreen';
import { CentreCodeGate } from './components/auth/CentreCodeGate';
import { AppWelcomePage } from './components/auth/AppWelcomePage';
import { StudentSignupFlow } from './components/auth/StudentSignupFlow';
import { EmailVerificationGate } from './components/auth/EmailVerificationGate';
import { brandVars, setThemeColor } from './lib/brand';
import { applyAccentToRoot, cachedAccentFor, cachedDoorBrand, doorSlug, rememberAccent, rememberDoorBrand } from './lib/brandCache';
// Batch 293: the launch-brand memory follows the live accent (the splash the
// phone paints before the lookup answers reads it).
import { rememberLaunchBrand } from './lib/brandCache';
import { JoinCentreScreen } from './components/auth/JoinCentreScreen';

import { PasswordChangeOverlay } from './components/auth/PasswordChangeOverlay';
import { getAuth } from 'firebase/auth';
import { fireFirstLook } from './lib/welcome';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';
import { AlertCircle, Loader2, MessageCircle, ShieldAlert, ShieldCheck } from 'lucide-react';

// The #tos door shows nothing to anyone who is not platform staff.
const TosNotFound: React.FC = () => (
  <div className="min-h-screen w-full bg-slate-950 flex flex-col items-center justify-center text-center p-6">
    <p className="text-6xl font-black text-slate-800 mb-3">404</p>
    <p className="text-slate-400 text-sm">There is nothing here.</p>
  </div>
);

const MainLayout: React.FC = () => {
  const { 
    viewMode, 
    setViewMode, 
    adminSection, 
  adminAllowedSections,
    selectedStudent, 
    bgTheme, 
    setBgTheme, 
    isAdmin, 
    currentUser, 
    isAuthLoading, 
    activeUser,
    activeCentreId,
    centreName,
    activeCentre,
    hasCheckedActiveCentre,
    enterCentreByCode,
    enterSoleCentre,
    resumeCentreSession,
    fetchMyCentreIds,
    addToast,
    updateAdmin,
    logout,
    brandAccent,
    passwordChangePending,
    staffFirstLoginPending,
    setStaffFirstLoginPending,
    loginHandoffPending,
    setLoginHandoffPending,
    programmes
  } = useApp();
  // Batch 83: the sections this role may open come from the server; anything
  // else renders the overview instead.
  const sectionAllowed = isSectionInList(adminAllowedSections, adminSection);

  // Batch 58: the welcome trio fires once, on the admin's first look.
  useEffect(() => {
    if (isAdmin && !isAuthLoading) fireFirstLook(currentUser?.uid);
  }, [isAdmin, isAuthLoading, currentUser?.uid]);
  // Batch 58 seeded the admin's dark default here; batch 76 moved theme
  // seeding into AppContext per account (admins open dark, students and
  // tutors light), so App.tsx no longer touches it.
  const [mobileOpen, setMobileOpen] = useState(false);
  // Batch 182: the admin's full notifications page, opened from the bell.
  const [notificationsCenterOpen, setNotificationsCenterOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(true);
  // '#landing' forces the public Tutorial OS landing page for this visit,
  // signed in or not: the app install page's "Back to landing page" uses it,
  // so the button always reaches the landing instead of an open session
  // pulling the visitor into the portals. It clears when the hash moves on.
  const readLandingRequested = () => window.location.hash.toLowerCase() === '#landing';
  const [forceLanding, setForceLanding] = useState(readLandingRequested);
  // Platform (TOS) staff sign-in lives on its own door: #tos-admin in the URL.
  // #centre is the matching door back into the tenant (centre) app.
  const [tosLoginRequested, setTosLoginRequested] = useState(() => /^#tos(-admin)?$/.test(window.location.hash.toLowerCase()));
  const [centreAppRequested, setCentreAppRequested] = useState(() => /^#centre(-admin)?$/.test(window.location.hash.toLowerCase()));
  useEffect(() => {
    const onHashChange = () => {
      setTosLoginRequested(/^#tos(-admin)?$/.test(window.location.hash.toLowerCase()));
      setCentreAppRequested(/^#centre(-admin)?$/.test(window.location.hash.toLowerCase()));
      if (window.location.hash.toLowerCase() === '#access') setCentreGateRequested(true);
      setForceLanding(readLandingRequested());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [showPortals, setShowPortals] = useState(false);
  const [accessCodeFlow, setAccessCodeFlow] = useState<'enter' | 'join'>('join');
  // Centre code gate (pre-login): the access code is a centre selector, not a
  // secret. The first screen asks for the code, shows the centre's name, and
  // the selected centre's login page follows; after sign-in the app enters
  // that centre automatically.
  const [pendingCentre, setPendingCentre] = useState<{ code: string; centreName: string; centreId?: string; accent?: string; logoUrl?: string } | null>(null);
  const [loginCentreError, setLoginCentreError] = useState<string | null>(null);
  // Post-login centre resolution is silent: no code screen sits between the
  // login page and the dashboard. The centre chosen before login is entered
  // automatically; a user with no chosen centre who belongs to exactly one
  // centre enters it the same way. Only a user with no centre sees the join
  // screen, and only while nothing can be resolved.
  const [centreEntryBusy, setCentreEntryBusy] = useState(false);
  // The join/enter screens render only after a resolution attempt has
  // demonstrably failed. Until then the resolving screen holds, so no code
  // prompt can flash or stand between the login page and the dashboard.
  const [centreEntryFailed, setCentreEntryFailed] = useState(false);
  // Whitelabel splash: after the account is confirmed to belong to the chosen
  // centre, the centre's own loading screen plays briefly before the
  // dashboard opens.
  // The login page's email/password live here so they survive every screen
  // swap on the way to a verdict (verification, the no-account popup, the
  // centre loading screen). They clear once the account is inside a centre.
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [appWelcomeCentre, setAppWelcomeCentre] = useState<{ centreId: string; centreName: string; accent: string; logoUrl: string; welcomeImageUrl: string } | null>(null);
  const [appWelcomeMode, setAppWelcomeMode] = useState<'welcome' | 'login' | 'signup' | null>(null);

  // The facility app's own home screen. In the installed app (its own address
  // carries ?centre=), a signed-out user goes through the access-code gate
  // first; Continue then shows the welcome screen. A signed-in user skips the
  // gate and lands straight in their portal.
  const [isAppContext] = useState(() => {
    try { return !!new URLSearchParams(window.location.search).get('centre'); } catch { return false; }
  });

  // The installed app is bound to ONE facility. Its manifest start_url opens
  // with ?centre=<facility>, and on a phone every facility app shares the
  // same address, so the browser keeps ONE login session for all of them.
  // Without this binding, a student logged in through one facility's app was
  // signed in inside every other facility's app too. The binding resolves
  // the facility from that address and: opens the app straight on its own
  // welcome screen (no access-code gate), makes automatic centre entry
  // always enter THIS facility, and signs out an account that does not
  // belong to it. undefined while the lookup runs, null when the visit
  // carries no ?centre= (a plain browser visit keeps today's behaviour).
  const [appFacility, setAppFacility] = useState<{ centreId: string; centreName: string; accent: string; logoUrl: string; welcomeImageUrl?: string; accessCodeRequired?: boolean } | null | undefined>(undefined);
  // Batch 67: the facility's own splash holds briefly after the lookup lands,
  // before the gate or dashboard takes over.
  const [appSplashHold, setAppSplashHold] = useState(false);
  // Batch 22: a facility under the paid-seat minimum has no public landing
  // page; the lookup returns locked and the visitor sees this screen only.
  const [landingLocked, setLandingLocked] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!isAppContext) { setAppFacility(null); return; }
    let alive = true;
    let slug = '';
    try { slug = new URLSearchParams(window.location.search).get('centre') || ''; } catch { slug = ''; }
    fetch(`/api/public/centre-by-slug?centre=${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((d: any) => {
        if (!alive) return;
        if (d && d.locked) {
          setAppFacility(null);
          setLandingLocked({ message: String(d.message || 'This facility page is not available.') });
          return;
        }
        setLandingLocked(null);
        if (d && d.centreId) {
          const facility = { centreId: String(d.centreId), centreName: String(d.centreName || ''), accent: String(d.accent || ''), logoUrl: String(d.logoUrl || ''), welcomeImageUrl: String(d.welcomeImageUrl || ''), accessCodeRequired: d.accessCodeRequired !== false };
          // The facility app must never carry a TOS door in its address: if a
          // stale hash (#tos-admin or #landing) survived on the device, put the
          // app's own door (#access) back before anything renders.
          try {
            const h = (window.location.hash || '').toLowerCase();
            if (h === '#tos-admin' || h === '#landing') window.location.hash = '#access';
          } catch { /* hash unavailable */ }
          // Batch 1052: the address follows the facility's current name. Old
          // addresses still resolve (batch 1050), and this rewrite puts the
          // facility's current slug in the address on every launch, so shares
          // and new installs carry the new name. Only the centre parameter
          // changes; the hash and every other parameter stay.
          try {
            const wantedSlug = String((d as any).slug || '');
            const urlSlug = new URLSearchParams(window.location.search).get('centre') || '';
            if (wantedSlug && urlSlug && urlSlug !== wantedSlug) {
              const nextUrl = new URL(window.location.href);
              nextUrl.searchParams.set('centre', wantedSlug);
              window.history.replaceState(null, '', nextUrl.toString());
            }
          } catch { /* the address stays as it is */ }
          // The gate state is prepared in the same update as the facility
          // itself, so the access-code gate is the very first screen that
          // paints: the TOS landing never flashes through the gap in between.
          setShowWelcome(false);
          setCentreGateRequested(true);
          setAppWelcomeCentre({ centreId: facility.centreId, centreName: facility.centreName, accent: facility.accent, logoUrl: facility.logoUrl, welcomeImageUrl: facility.welcomeImageUrl });
          // Batch 44: a facility that switched its access code off skips the
          // code gate and the welcome screen entirely: splash, then straight
          // to signing in. The centre is already known, so no code is needed.
          if (facility.accessCodeRequired === false) {
            setPendingCentre({ code: '', centreName: facility.centreName, centreId: facility.centreId, accent: facility.accent, logoUrl: facility.logoUrl });
            setAppWelcomeMode('login');
          }
          setAppFacility(facility);
        } else {
          setAppFacility(null);
        }
      })
      .catch(() => { if (alive) setAppFacility(null); });
    return () => { alive = false; };
  }, [isAppContext]);
  // A bound app keeps the access-code gate as the first screen for a
  // signed-out visitor: the gate is locked to the app's own facility, the
  // code confirms the centre, and the welcome screen follows. A signed-in
  // account never sees the gate: automatic entry opens the dashboard.
  useEffect(() => {
    if (!appFacility) return;
    setShowWelcome(false);
    setCentreGateRequested(true);
    setAppWelcomeCentre({ centreId: appFacility.centreId, centreName: appFacility.centreName, accent: appFacility.accent, logoUrl: appFacility.logoUrl, welcomeImageUrl: appFacility.welcomeImageUrl || '' });
    // The phone's top strip (browser chrome and the installed app's bar)
    // follows the facility's colour, never platform orange.
    setThemeColor(appFacility.accent);
    // Batch 67: the facility's own splash (logo, name, dots on its colour)
    // holds briefly before the gate or dashboard, and the device remembers
    // the facility's branding so the next cold start boots on it too.
    setAppSplashHold(true);
    const holdTimer = setTimeout(() => setAppSplashHold(false), 1100);
    if (/^#[0-9a-fA-F]{6}$/.test(appFacility.accent) && !/^#ea580c$/i.test(appFacility.accent)) {
      try {
        localStorage.setItem('tos:launch-brand', JSON.stringify({ centreId: appFacility.centreId, logo: appFacility.logoUrl || '', name: appFacility.centreName || '', accent: appFacility.accent }));
      } catch { /* private mode */ }
    }
    return () => clearTimeout(holdTimer);
  }, [appFacility]);

  // Batch 78: the browser tab carries the facility's name in facility
  // context, never the Tutorial OS wordmark.
  useEffect(() => {
    if (appFacility) document.title = appFacility.centreName || 'Tutorial OS';
  }, [appFacility]);

  // Email verification gate: a student account created with email + password
  // holds emailVerified=false until the emailed code is confirmed. The
  // account is signed back out at creation, and even when a session exists
  // (an old device, a login on another one before confirming), this gate
  // blocks every portal until the code verifies. Tutors, admins and owners
  // have no student record, so the gate never applies to them.
  const [verifyPending, setVerifyPending] = useState<{ uid: string; email: string } | null>(null);
  const verifyCheckedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser) { verifyCheckedRef.current = null; return; }
    if (verifyCheckedRef.current === currentUser.uid) return;
    verifyCheckedRef.current = currentUser.uid;
    let alive = true;
    getDoc(doc(db, 'students', currentUser.uid))
      .then((snap) => {
        if (alive && snap.exists() && (snap.data() as any)?.emailVerified === false) {
          setVerifyPending({ uid: currentUser.uid, email: currentUser.email || '' });
        }
      })
      .catch(() => { /* The check could not run: never lock a portal on a failed read. */ });
    return () => { alive = false; };
  }, [currentUser]);
  useEffect(() => {
    if (activeCentreId) {
      setLoginEmail('');
      setLoginPassword('');
    }
  }, [activeCentreId]);

  // Read before the centre-entry effect below: in the facility app the entry
  // effect itself checks the platform-staff claim.
  const [hasTosClaim, setHasTosClaim] = useState(false);
  const centreEntryKeyRef = useRef<string | null>(null);
  // The facility whose saved tenant this load already tried to restore, so a
  // failed restore falls through to normal entry instead of looping.
  const centreResumeTriedRef = useRef<string | null>(null);
  // What the last failed centre entry said, so the user sees the real reason
  // (a lockout, an inactive membership, a server hiccup) instead of being
  // dropped on an access-code screen that asks for the centre all over again.
  const [centreEntryError, setCentreEntryError] = useState<string | null>(null);
  const [centreEntryCount, setCentreEntryCount] = useState<number | null>(null);
  const [centreEntryRetry, setCentreEntryRetry] = useState(0);
  const [centreEntryWhatsapp, setCentreEntryWhatsapp] = useState<string | null>(null);
  useEffect(() => {
    if (!currentUser || !hasCheckedActiveCentre) return;
    // During the student sign-up flow the account is signed in mid-flow while
    // the flow still owns the screen: automatic centre entry must wait, or it
    // would confirm belonging and play the loading splash, which unmounts the
    // flow and wipes everything the student typed. Entry runs the moment the
    // flow hands the screen back.
    if (appWelcomeCentre && appWelcomeMode === 'signup') return;
    // In the installed facility app, entry waits until the app's own facility
    // is resolved from its start address (?centre=): the binding decides
    // which centre this app belongs to, so nothing may enter before it lands.
    if (isAppContext && appFacility === undefined) return;
    // In the installed facility app a platform-staff session stays invisible:
    // the app belongs to its facility, so a staff account sees the access-code
    // gate like a signed-out visit. Automatic entry never runs for it and the
    // staff session itself is left alone (the console keeps it in the browser).
    if (isAppContext && appFacility && hasTosClaim) {
      centreEntryKeyRef.current = null;
      setCentreEntryBusy(false);
      setCentreEntryFailed(false);
      return;
    }
    // While the email-verification gate is up it owns the screen.
    if (verifyPending) return;
    if (activeCentreId) {
      if (appFacility && activeCentreId !== appFacility.centreId) {
        // A restored session points at a DIFFERENT facility than the one this
        // installed app belongs to: fall through and re-enter the app's own
        // facility below, so two facility apps on one phone can never show
        // each other's data.
      } else {
        setCentreEntryBusy(false);
        setCentreEntryFailed(false);
        return;
      }
    }
    // A permanent session: the facility app keeps the tenant it last entered
    // on this device (per facility), so reopening or refreshing the app
    // restores the dashboard without asking for anything again. The restored
    // tenant is always re-validated with the server before it is trusted; a
    // A first-login password change holds the app: facility entry waits
    // until the permanent password is set, then runs from the same state.
    if (passwordChangePending || staffFirstLoginPending) {
      centreEntryKeyRef.current = null;
      return;
    }

    // failed restore falls through to normal automatic entry.
    if (appFacility && !activeCentreId && centreResumeTriedRef.current !== appFacility.centreId) {
      centreResumeTriedRef.current = appFacility.centreId;
      let savedTenant = '';
      try { savedTenant = localStorage.getItem(`tos_tenant:${appFacility.centreId}`) || ''; } catch { savedTenant = ''; }
      if (savedTenant === appFacility.centreId) {
        // Batch 90: a stalled resume cannot hold the app forever either; the
        // retry bump hands over to normal entry, which has its own timeout.
        const resumeTimer = setTimeout(() => setCentreEntryRetry((n) => n + 1), 20000);
        resumeCentreSession(appFacility.centreId)
          .catch(() => { /* the saved tenant is stale: normal entry takes over below */ })
          .finally(() => { clearTimeout(resumeTimer); setCentreEntryRetry((n) => n + 1); });
        return;
      }
    }
    const key = `${appFacility ? `app:${appFacility.centreId}` : pendingCentre ? `code:${pendingCentre.code}|${pendingCentre.centreId || ''}` : 'auto'}#${centreEntryRetry}`;
    if (centreEntryKeyRef.current === key) return;
    centreEntryKeyRef.current = key;
    setCentreEntryFailed(false);
    setCentreEntryError(null);
    setCentreEntryWhatsapp(null);
    setCentreEntryBusy(true);
    const work = appFacility
      ? enterCentreByCode('', appFacility.centreId)
      : pendingCentre
        ? enterCentreByCode(pendingCentre.code, pendingCentre.centreId)
        : enterSoleCentre();
    // Batch 90: the entry call is bounded. A stalled network used to hold the
    // login spinner forever with no way out; now after 30 seconds the screen
    // says what happened and offers Try again instead of spinning on.
    const entryTimer = setTimeout(() => {
      setCentreEntryBusy(false);
      setCentreEntryError('This is taking longer than usual. Check your connection, then try again.');
      setCentreEntryFailed(true);
      addToast({
        type: 'error',
        title: 'Facility entry failed',
        description: 'This is taking longer than usual. Check your connection, then try again.',
      });
    }, 30000);
    work
      .then((r: any) => {
        const ok = !!(r && (r.success || r.entered));
        if (!ok) {
          setCentreEntryCount(pendingCentre || appFacility ? null : (r && typeof r.count === 'number' ? r.count : null));
          setCentreEntryWhatsapp(r?.whatsapp || null);
          setCentreEntryFailed(true);
          return;
        }
        // Belonging is confirmed: the dashboard opens straight away. No
        // decorative loading screen after entry; spinners belong only to the
        // login itself and to real background work.
      })
      .catch(async (err: any) => {
        // A failed automatic entry is never silent: the server's reason (a
        // temporary lockout, a membership mismatch) shows as a message, so the
        // join screen never appears without an explanation.
        //
        // Strict facility login: when the signed-in account does not belong
        // to the centre chosen before login, or to the facility this
        // installed app is bound to, sign the user back out and say so on the
        // login page, with the student sign-up route. Only students
        // self-register; centre staff are provisioned by each centre's super
        // admin, so there is no staff sign-up.
        // The "no account" message shows only when the server itself confirms
        // the signed-in account holds no active membership in that facility.
        // Other failures (too many attempts, centre suspended or the
        // membership not active yet, a server error) keep the session and show
        // the server's own reason in the toast below, never "no account".
        const boundId = pendingCentre?.centreId || appFacility?.centreId || null;
        if (boundId && err?.status === 400) {
          try {
            const myIds = await fetchMyCentreIds();
            if (!myIds.includes(boundId)) {
              centreEntryKeyRef.current = null;
              await logout();
              setShowWelcome(false);
              setLoginCentreError(
                `No account can be found with these login details for ${pendingCentre?.centreName || appFacility?.centreName}. If you are a student, sign up below.`
              );
              return;
            }
          } catch {
            /* The membership check could not run: keep the generic path. */
          }
        }
        setCentreEntryError(err?.message || 'Your facility could not be opened automatically.');
        setCentreEntryWhatsapp(err?.whatsapp || null);
        setCentreEntryFailed(true);
        addToast({
          type: 'error',
          title: 'Facility entry failed',
          description: err?.message || 'Your facility could not be opened automatically.',
        });
      })
      .finally(() => { clearTimeout(entryTimer); setCentreEntryBusy(false); });
  }, [currentUser, hasCheckedActiveCentre, activeCentreId, pendingCentre, centreEntryRetry, appWelcomeCentre, appWelcomeMode, appFacility, verifyPending, passwordChangePending, staffFirstLoginPending, enterCentreByCode, enterSoleCentre, resumeCentreSession, hasTosClaim]);

  // The centre code gate appears only after a login button on the landing
  // page is clicked; the platform-staff door (#tos-admin) never shows it.
  const [centreGateRequested, setCentreGateRequested] = useState(() => window.location.hash.toLowerCase() === '#access');



  // Platform (TOS) admins are exempt from the centre access-code gate below.
  // TOS access is the server-stamped `tos` custom claim, verified in a fresh
  // token. There is no client-side email shortcut (Prompt D): /api/session/sync
  // is the only thing that can mint the claim, and the server enforces it on
  // every route.
  // Resolves after the token's claims are read (and, when the `tos` claim is
  // not in the token yet, after one server round-trip that may mint it), so a
  // claim-only staff account never flashes the tenant dashboard first.
  const [tosClaimsSettled, setTosClaimsSettled] = useState(false);
  // TOS door state: set when /api/session/sync could not verify platform
  // access; the door then shows a clear retry error instead of a bare
  // not-found.
  const [tosDoorError, setTosDoorError] = useState(false);
  const [tosDoorAttempt, setTosDoorAttempt] = useState(0);
  // First-login guard (Prompt C Part C): a provisioned owner must set their
  // own password before the app opens. Read from the token claims, enforced
  // again on the server when the flag is cleared.
  const [mustChangePassword, setMustChangePassword] = useState<boolean | null>(null);
  useEffect(() => {
    const u = getAuth().currentUser;
    if (!u) {
      setHasTosClaim(false);
      setMustChangePassword(null);
      setTosClaimsSettled(true);
      return;
    }
    let cancelled = false;
    const settle = (claims: any) => {
      if (cancelled) return;
      setHasTosClaim(claims?.tos === true);
      setMustChangePassword(claims?.mustChangePassword === true);
      setTosClaimsSettled(true);
      // Batch 101: a settled account with no special claims is remembered for
      // this browser session (12 hours), so switching portals settles the next
      // sign-in instantly instead of re-running the whole sync. Anything with
      // a claim, and a failed check, is never cached.
      try {
        if (claims && claims.tos !== true && claims.mustChangePassword !== true) {
          sessionStorage.setItem(`tos:claims:${u.uid}`, JSON.stringify({ tos: false, mustChangePassword: false, t: Date.now() }));
        }
      } catch { /* storage unavailable */ }
    };
    (async () => {
      // Batch 101: a repeat sign-in in this browser session (portal switching)
      // reuses the settled answer instead of repeating the forced token
      // refreshes and the server round trip, which is what made the next
      // portal load slowly. The first sign-in of a session always runs the
      // full sync below, and the answer expires after 12 hours.
      try {
        const cached = JSON.parse(sessionStorage.getItem(`tos:claims:${u.uid}`) || 'null');
        if (cached && cached.tos === false && cached.mustChangePassword === false && Date.now() - Number(cached.t || 0) < 12 * 60 * 60 * 1000) {
          settle(cached);
          return;
        }
      } catch { /* cache unreadable: run the full sync */ }
      // On a weak connection this check can fail on its first tries (the
      // token refresh and the server round trip both need the network), which
      // used to drop a still-signed-in platform admin onto the public pages
      // and look exactly like being logged out. Try a few times before
      // giving up, and when it still fails, say so honestly (the screen
      // below) instead of pretending the session is gone.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const r = await u.getIdTokenResult();
          if (r.claims?.tos === true) { settle(r.claims); return; }
          // No `tos` claim in the current token. The server is the only thing
          // that can mint it (first verified sign-in from TOS_BOOTSTRAP_EMAILS,
          // or a grant written by scripts/grant-tos.ts), so ask it and read
          // the answer back from a freshly forced token; the claim is never
          // decoded or inferred client-side. Every sign-in runs this sync, so a
          // platform staff member can never end up on the centre access-code
          // screen (Prompt E) no matter which door they arrive through.
          const token = await u.getIdToken(true);
          const res = await fetch('/api/session/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          if (!res.ok) throw new Error('sync failed');
          const fresh = await u.getIdTokenResult(true);
          settle(fresh.claims);
          return;
        } catch (e) {
          if (attempt < 2) {
            await new Promise((r2) => setTimeout(r2, 1200));
            if (cancelled) return;
            continue;
          }
          if (!cancelled) { setTosDoorError(true); settle(null); }
        }
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser?.uid, centreAppRequested, tosDoorAttempt]);
  // Batch 82: release the login hand-off once the first-login decision is
  // known and no password screen is pending. The login form raises the hold
  // at the click; the claim sync, the staff stamp and the document lookups
  // all finish under it, so a portal never paints only to flip back.
  useEffect(() => {
    if (!loginHandoffPending || !currentUser) return;
    if (passwordChangePending || staffFirstLoginPending || mustChangePassword === true) return;
    if (tosClaimsSettled) setLoginHandoffPending(false);
  }, [loginHandoffPending, currentUser, passwordChangePending, staffFirstLoginPending, mustChangePassword, tosClaimsSettled, setLoginHandoffPending]);
  // The verified `tos` claim is the whole client-side test (Prompt D).
  const isTosAdmin = hasTosClaim;
  // The TOS staff door (#tos) and the console itself are web surfaces. The
  // installed facility app never paints anything TOS: inside it the door is
  // ignored, and a signed-in platform-staff session stays invisible, so the
  // app shows its own access-code gate exactly like a signed-out visit.
  const tosDoorActive = tosLoginRequested && !isAppContext;
  const facilityAppStaffSession = isAppContext && isTosAdmin;

  // The device remembers which surface it was last on ('tos:last-surface'),
  // so the pre-app boot splash and the auth splash paint the right world:
  // facility portals open on the facility's brand, TOS surfaces on TOS's own
  // white style, never each other's. The TOS console also owns its own door
  // in the URL (#tos-admin), so a refresh or a sign-out inside it never falls
  // back into the landing page or a facility's access-code gate.
  useEffect(() => {
    try {
      const onTos = !isAppContext && (tosLoginRequested || (!!currentUser && isTosAdmin && !centreAppRequested));
      if (onTos) {
        localStorage.setItem('tos:last-surface', 'tos');
        const h = (window.location.hash || '').toLowerCase();
        if (h !== '#tos-admin' && h !== '#landing') window.location.hash = '#tos-admin';
      } else if (activeCentreId || viewMode === 'student' || viewMode === 'tutor' || (window.location.hash || '').toLowerCase().indexOf('#admin') === 0) {
        localStorage.setItem('tos:last-surface', 'facility');
      } else if (!isAuthLoading && !currentUser && !tosLoginRequested && !centreGateRequested && !pendingCentre && !isAppContext) {
        localStorage.setItem('tos:last-surface', 'tos');
      }
    } catch { /* storage unavailable */ }
  }, [tosLoginRequested, currentUser, isTosAdmin, centreAppRequested, activeCentreId, viewMode, centreGateRequested, pendingCentre, isAppContext]);


  // If user is already logged in, don't show welcome screen
  useEffect(() => {
    if (currentUser) {
      setShowWelcome(false);
    }
  }, [currentUser]);

  const handleAdminPasswordSuccess = async () => {
    if (activeUser) {
      await updateAdmin(activeUser.id, {
        status: 'Active',
        hasChangedPassword: true,
        temporaryPassword: null as any
      });
    }
  };

  const handleLogout = async () => {
    setPendingCentre(null);
    centreEntryKeyRef.current = null;
    setCentreEntryBusy(false);
    setCentreEntryFailed(false);
    setCentreGateRequested(false);
    setLoginCentreError(null);
    setShowWelcome(true);
    setShowPortals(false);
    // Inside the installed app a signed-out account meets the facility's
    // access-code gate again, never the login page or the landing.
    if (isAppContext) setAppWelcomeMode(null);
    try {
      await logout();
    } catch (e) {
      console.error(e);
    }
  };

  // The facility the auth surface belongs to, resolved from the access code,
  // the facility app's own binding, or its welcome screen. The sign-in and
  // password screens render ONLY this facility: a stale device-level centre
  // (the last one used on this device) can never repaint them as another
  // facility's page.
  const authCentre: { centreName: string; accent?: string; logoUrl?: string } | null = pendingCentre
    ? { centreName: pendingCentre.centreName, accent: pendingCentre.accent, logoUrl: pendingCentre.logoUrl }
    : appFacility
      ? { centreName: appFacility.centreName, accent: appFacility.accent, logoUrl: appFacility.logoUrl }
      : appWelcomeCentre
        ? { centreName: appWelcomeCentre.centreName, accent: appWelcomeCentre.accent, logoUrl: appWelcomeCentre.logoUrl }
        : null;

  // Batch 88: the facility's own colour is remembered on the device, keyed to
  // the facility door, and painted on the document root as soon as it is
  // known. The next visit to this door paints the facility colour instantly
  // instead of Tutorial OS orange first.
  // Batch 227: the live brandAccent always outranks the boot-time snapshots
        // (appFacility/authCentre carry the accent the door fetched when the app
        // first opened), so a later change paints immediately instead of waiting
        // for a logout.
        const rememberedAccent = String(brandAccent || appFacility?.accent || authCentre?.accent || (activeCentre as any)?.accentColor || '');
  useEffect(() => {
    const slug = doorSlug();
    if (!slug) return;
    applyAccentToRoot(rememberedAccent);
    rememberAccent(slug, rememberedAccent);
    // Batch 293: the launch-brand memory follows the live accent too, so the
    // next cold start paints the current colour from the first frame, never
    // the previous one first.
    rememberLaunchBrand({
      logo: String(appFacility?.logoUrl || appWelcomeCentre?.logoUrl || (activeCentre as any)?.logoUrl || ''),
      name: String(appFacility?.centreName || appWelcomeCentre?.centreName || (activeCentre as any)?.name || ''),
      accent: rememberedAccent,
    });
    // Batch 998: the door's own brand memory is written here too, so the next
    // refresh on this door paints the facility's name and colour on the very
    // first frame instead of a neutral white spinner.
    rememberDoorBrand(slug, {
      logo: String(appFacility?.logoUrl || appWelcomeCentre?.logoUrl || (activeCentre as any)?.logoUrl || ''),
      name: String(appFacility?.centreName || appWelcomeCentre?.centreName || (activeCentre as any)?.name || ''),
      accent: rememberedAccent,
    });
  }, [rememberedAccent]);

  // FIRST-LOGIN PASSWORD HOLD: while a staff or tutor account is setting its
  // permanent password, the whole app stays on that one screen. No splash,
  // no automatic facility entry and no other screen can take the page over,
  // and the screen keeps the facility's own branding. A remount re-detects
  // the account's record, so even a reload mid-flow lands back here.
  if (passwordChangePending) {
    return (
      <AuthPortal
        portalType="student"
        forcePasswordChange
        title={authCentre?.centreName || ''}
        accent={authCentre?.accent}
        logoUrl={authCentre?.logoUrl}
        subtitle=""
        onSuccess={() => {}}
        onBack={handleLogout}
        email={loginEmail}
        onEmailChange={setLoginEmail}
        password={loginPassword}
        onPasswordChange={setLoginPassword}
      />
    );
  }

  // Global loading state to prevent auth "flashes". Signed-in users also hold
  // one beat while token claims are read, so a `tos`-claim staff account never
  // flashes the tenant dashboard before the console opens.
  const claimsPending = !!currentUser && !tosClaimsSettled;
  if (isAuthLoading || claimsPending) {
    // The splash before any surface is known follows the door in the URL,
    // then the device's last surface, so TOS surfaces never flash a
    // facility's colours and facility portals never flash TOS's white splash.
    const splashTos = (() => {
      try {
        const h = (window.location.hash || '').toLowerCase();
        if (/^#tos(-admin)?$/.test(h) || h === '#landing') return true;
        if (/^#(student|tutor|install|access|centre|admin)/.test(h)) return false;
        if (isAppContext) return false;
        // Batch 94: a browser tab on a facility door (?centre= or the facility
        // path) loads on that door's own colour, never the Tutorial OS
        // wordmark. The door in the URL decides this, never another facility
        // this device visited on a different door.
        if (doorSlug()) return false;
        // Batch 70: a browser tab never boots from what the installed app
        // remembered on this device; only the app's own standalone window
        // resumes its last surface. The landing always loads as Tutorial OS.
        const appLike = (!!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || (window.navigator as any)?.standalone === true;
        if (!appLike) return true;
        if (!currentUser) return true;
        try { return localStorage.getItem('tos:last-surface') === 'tos'; } catch { return false; }
      } catch { return false; }
    })();
    // Batch 90: inside a bound facility app this splash is the FACILITY's own
    // brand, never the Tutorial OS wordmark or its graduation-cap icon, even
    // when the device has not stored the brand yet (fresh install, or the
    // facility still on the default colour). The app already knows the
    // facility it belongs to, so the splash takes it directly.
    const splashFacility = isAppContext
      ? (appFacility
        ? { centreName: appFacility.centreName, accent: appFacility.accent, logoUrl: appFacility.logoUrl }
        : (appWelcomeCentre
          ? { centreName: appWelcomeCentre.centreName, accent: appWelcomeCentre.accent, logoUrl: appWelcomeCentre.logoUrl }
          : undefined))
      : (() => {
          // Batch 94: in a browser tab the door is in the URL, so the splash
          // carries that door's remembered colour; with none remembered yet
          // the splash stays on the Tutorial OS wordmark until the lookup lands.
          const slug = doorSlug();
          if (!slug) return undefined;
          // Batch 998: the door's remembered brand carries the name and logo
          // too, so the splash between the boot screen and the resolved
          // facility already reads like the facility.
          const doorBrand = cachedDoorBrand(slug);
          const accent = (doorBrand && /^#[0-9a-fA-F]{6}$/.test(doorBrand.accent) && !/^#ea580c$/i.test(doorBrand.accent) ? doorBrand.accent : '') || cachedAccentFor(slug) || '';
          return accent && /^#[0-9a-fA-F]{6}$/.test(accent) && !/^#ea580c$/i.test(accent)
            ? { centreName: String(doorBrand?.name || ''), accent, logoUrl: String(doorBrand?.logo || '') }
            : undefined;
        })();
    return (
      <LaunchSplash tos={splashTos} facility={splashFacility} />
    );
  }

  // Forced first-password change (Prompt C Part C + batch 81): the owner's
  // permanent-password screen is the ONE first-login screen for everybody.
  // Owners arrive through their mustChangePassword claim; tutors and centre
  // admins arrive through the same claim, stamped at their first sign-in with
  // the temporary password (staffFirstLoginPending holds the page until the
  // fresh claims are on the screen).
  if (staffFirstLoginPending || (currentUser && mustChangePassword === true)) {
    return (
      <FirstLoginPasswordChange
        onDone={() => { setMustChangePassword(false); setStaffFirstLoginPending(false); }}
        centre={authCentre ? { name: authCentre.centreName, accent: authCentre.accent || '', logo: authCentre.logoUrl || '' } : null}
      />
    );
  }

  // Batch 82: between a successful sign-in and the first-login decision the
  // app holds here. The permanent-password screen above outranks this hold;
  // once the checks settle with nothing pending, the hold releases and the
  // portal paints. The dashboard never shows for a moment and flips back.
  if (loginHandoffPending && currentUser) {
    return (
      <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center" style={brandVars(authCentre?.accent)}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: authCentre?.accent || '#EA580C' }} />
      </div>
    );
  }

  // Signed-in platform staff open the TOS console by default, TOS door or
  // not; #centre in the URL is the way back into the tenant (centre) app.
  // The #tos door still signs visitors in and shows non-staff a not-found.
  // #landing is honoured even for signed-in platform staff: the console
  // sidebar's Landing page button uses it, and the logo's three quick taps
  // on the landing bring them straight back into the console while the
  // session lives (a signed-out visitor still gets the staff sign-in).
  if (currentUser && isTosAdmin && !centreAppRequested && !forceLanding && !isAppContext) return <Suspense fallback={<ScreenFallback />}><TosPortal /></Suspense>;

  // A signed-in account whose platform check could not finish (a weak
  // connection) is still signed in: say that plainly here instead of showing
  // the public pages, which read as having been logged out.
  if (currentUser && !isTosAdmin && tosDoorError && !centreAppRequested && !activeCentreId && !pendingCentre && !centreEntryBusy) {
    return (
      <div className="min-h-screen w-full bg-slate-950 flex flex-col items-center justify-center text-center p-6">
        <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mb-5">
          <AlertCircle className="w-7 h-7 text-amber-400" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">You are still signed in</h1>
        <p className="text-slate-400 text-sm mb-6 max-w-sm">
          The connection is too weak to verify your account right now, so your page cannot open yet. Your sign-in was not lost. Tap retry, or try again in a moment.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => { setTosDoorError(false); setTosClaimsSettled(false); setTosDoorAttempt((a) => a + 1); }}
            className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-bold transition-colors"
          >
            Try again
          </button>
          <button
            onClick={handleLogout}
            className="px-4 py-2.5 rounded-xl border border-white/10 hover:border-white/20 text-slate-300 text-sm font-semibold transition-colors"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Platform staff never see the centre access-code screen (Prompt E). When a
  // staff member opens a centre door without an active centre membership,
  // explain the way to test a centre instead of showing code entry.
  if (currentUser && isTosAdmin && !activeCentreId && !forceLanding && !isAppContext) {
    return (
      <div className="min-h-screen w-full bg-slate-950 flex flex-col items-center justify-center text-center p-6">
        <div className="w-14 h-14 rounded-2xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-center mb-5">
          <ShieldCheck className="w-7 h-7 text-orange-400" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">You are signed in as platform staff</h1>
        <p className="text-slate-400 text-sm mb-6 max-w-sm">
          Facility access codes are for facility accounts, not platform staff. To look around a facility,
          sign out and sign in with that facility&apos;s own admin, tutor or student account.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => { window.location.hash = ''; }}
            className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-bold transition-colors"
          >
            Open the platform console
          </button>
          <button
            onClick={handleLogout}
            className="px-4 py-2.5 rounded-xl border border-white/10 hover:border-white/20 text-slate-300 text-sm font-semibold transition-colors"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Landing page flow: the Tutorial OS product landing is the first screen,
  // and the existing role picker stays one click away from it.
  if (tosDoorActive) {
    // Signed-out visitors get the staff sign-in; a signed-in non-staff sees a
    // plain not-found, and one whose platform verification failed sees why.
    if (currentUser && !isTosAdmin) {
      if (tosDoorError) {
        return (
          <div className="min-h-screen w-full bg-slate-950 flex flex-col items-center justify-center text-center p-6">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mb-5">
              <AlertCircle className="w-7 h-7 text-rose-400" />
            </div>
            <h1 className="text-xl font-bold text-white mb-2">Could not verify your platform access</h1>
            <p className="text-slate-400 text-sm mb-6 max-w-sm">Try again. If it keeps failing, the platform backend may be starting or misconfigured.</p>
            <div className="flex items-center gap-3">
              <button
                onClick={() => { setTosDoorError(false); setTosClaimsSettled(false); setTosDoorAttempt((a) => a + 1); }}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition-colors"
              >
                Try again
              </button>
              <button
                onClick={handleLogout}
                className="px-4 py-2.5 rounded-xl border border-white/10 hover:border-white/20 text-slate-300 text-sm font-semibold transition-colors"
              >
                Sign out
              </button>
            </div>
          </div>
        );
      }
      return <TosNotFound />;
    }
    return <TosAdminLogin onBack={() => {
      // Back from the staff door returns to the Tutorial OS landing page
      // itself, never into the facility flow: a hard navigation with #landing
      // forces the landing regardless of what this device last had open.
      window.location.href = '/#landing';
    }} />;
  }

  // Retry the automatic centre entry without asking for the access code
  // again: the centre was already chosen before login (or belongs to the
  // account), so a retry never means re-entering the code.
  const retryCentreEntry = () => {
    centreEntryKeyRef.current = null;
    setCentreEntryFailed(false);
    setCentreEntryError(null);
    setCentreEntryWhatsapp(null);
    setCentreEntryBusy(false);
    setCentreEntryRetry((n) => n + 1);
  };

  // "Enter another access code": leave the current centre selection and show
  // the access-code gate again, without going back to the landing page.
  const handleEnterAnotherCode = () => {
    setLoginCentreError(null);
    setPendingCentre(null);
    setShowPortals(false);
    setShowWelcome(false);
    setCentreGateRequested(true);
  };

  // The installed app's access-code gate, bound to the app's own facility.
  // A signed-out visitor enters this facility's access code first; the code
  // confirms the centre, then the facility's welcome screen opens, and
  // sign-in follows from there. A signed-in account skips the gate entirely.
  if ((!currentUser || facilityAppStaffSession) && !tosDoorActive && !pendingCentre && isAppContext && appFacility && appWelcomeCentre && appWelcomeMode === null && !appSplashHold) {
    return (
      <CentreCodeGate
        lockedCentre={{ centreId: appFacility.centreId, centreName: appFacility.centreName, accent: appFacility.accent, logoUrl: appFacility.logoUrl }}
        onProceed={(code, centreName, centreId, accent, logoUrl, welcomeUrl) => {
          setShowWelcome(false);
          setPendingCentre({ code, centreName, centreId, accent, logoUrl: logoUrl || '' });
          setAppWelcomeCentre({ centreId: centreId || appFacility.centreId, centreName, accent: accent || '', logoUrl: logoUrl || appFacility.logoUrl, welcomeImageUrl: welcomeUrl || appFacility.welcomeImageUrl || '' });
          setAppWelcomeMode('welcome');
        }}
        onBack={() => {
          // This gate sits inside the facility-app context (?centre= in the
          // address), and no state change can leave that context: clearing
          // the gate flags only makes the same branch render the gate again,
          // and the bound-facility belt below holds the loading screen. The
          // back button therefore navigates for real. Batch 75: facility
          // staff sign in from their own facility's landing page now, so the
          // back returns there, never the Tutorial OS landing. The plain
          // address is the facility name with every space and symbol removed
          // (the same slug the landing lookup resolves); a name too short
          // for the plain-address rule falls back to the /c/<centreId> form.
          // Inside the installed app the control is hidden (data-gate-back +
          // the standalone CSS rule), so this navigation never fires there.
          const fac = appFacility;
          if (fac && fac.centreName) {
            const slug = fac.centreName.toLowerCase().replace(/[^a-z0-9]+/g, '');
            window.location.href = slug.length >= 3
              ? `${window.location.origin}/${slug}`
              : `${window.location.origin}/c/${fac.centreId}`;
          } else {
            window.location.href = '/';
          }
        }}
      />
    );
  }

  // The facility app's home screen: welcome first, then login or sign-up.
  if ((!currentUser || facilityAppStaffSession) && !tosDoorActive && centreGateRequested && appWelcomeCentre && appWelcomeMode === 'welcome') {
    const enterFromWelcome = (mode: 'login' | 'signup') => {
      setPendingCentre({ code: '', centreName: appWelcomeCentre.centreName, centreId: appWelcomeCentre.centreId, accent: appWelcomeCentre.accent, logoUrl: appWelcomeCentre.logoUrl });
      setAppWelcomeMode(mode);
    };
    return (
      <AppWelcomePage
        centreName={appWelcomeCentre.centreName}
        accent={appWelcomeCentre.accent}
        welcomeImageUrl={appWelcomeCentre.welcomeImageUrl}
        onGetStarted={() => enterFromWelcome('signup')}
        onLogin={() => enterFromWelcome('login')}
      />
    );
  }

  // While the installed app resolves its own facility from its start
  // address, show a plain loading screen: never the landing page or an
  // access-code prompt for the wrong facility.
  if (landingLocked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <div className="w-12 h-12 rounded-2xl bg-orange-500/10 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-6 h-6 text-orange-500" />
          </div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white mb-2">This facility page is not available</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{landingLocked.message}</p>
        </div>
      </div>
    );
  }
  if (isAppContext && appFacility === undefined) {
    return (
      <LaunchSplash plain />
    );
  }
  // Batch 1050: a facility app whose own facility lookup failed never falls
  // through to the public Tutorial OS landing. The lookup fails when the
  // app's address no longer matches the facility (a renamed facility, or an
  // address carrying the facility's id form) or the lookup could not be
  // reached, and the old fall-through painted the whole Tutorial OS landing
  // inside a facility app. The app now holds a plain neutral screen with a
  // Retry that reloads and re-runs the lookup, still carrying no Tutorial OS
  // branding of any kind.
  if (isAppContext && appFacility === null && !centreGateRequested && !pendingCentre && !tosDoorActive && (!currentUser || facilityAppStaffSession)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-6 h-6 text-slate-500 dark:text-slate-400" />
          </div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white mb-2">This facility&apos;s app can&apos;t be opened right now</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">Check your connection and try again. If it keeps happening, open your facility&apos;s app link again.</p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  // The centre code gate shows after a login button on the landing page is
  // clicked (the platform-staff door above is exempt). It only selects and
  // names the centre; the centre's login page follows it.
  if ((!currentUser || facilityAppStaffSession) && !tosDoorActive && !pendingCentre && centreGateRequested && appFacility === null) {
    return (
      <CentreCodeGate
        onProceed={(code, centreName, centreId, accent, logoUrl, welcomeUrl) => {
          // A code picked from a door that skipped the landing (the installed
          // app boots on #access) must still land on the login page, not the
          // landing: clear the welcome flag the gate ran past.
          setShowWelcome(false);
          setPendingCentre({ code, centreName, centreId, accent, logoUrl: logoUrl || '' });
          // In the facility app the gate's Continue opens the app's own
          // welcome screen; login happens from there, never straight away.
          if (isAppContext) {
            setAppWelcomeCentre({ centreId: centreId || '', centreName, accent: accent || '', logoUrl: logoUrl || '', welcomeImageUrl: welcomeUrl || '' });
            setAppWelcomeMode('welcome');
          }
        }}
        onBack={() => { setShowPortals(false); setShowWelcome(true); setCentreGateRequested(false); }}
      />
    );
  }

  // Belt over braces: a bound facility app never paints the public TOS
  // landing, not for a single frame. While the gate state is not ready yet,
  // or during the splash hold, hold on the facility's own branded splash.
  if (isAppContext && appFacility && (!currentUser || facilityAppStaffSession) && (!appWelcomeCentre || appSplashHold)) {
    return (
      <LaunchSplash facility={appFacility} />
    );
  }

  if ((!isAppContext && forceLanding) || (showWelcome && !currentUser)) {
    if (!showPortals) {
      return (
        <TutorialOsLanding
          onAdminSignIn={() => {
            setForceLanding(false);
            setShowWelcome(false);
            setViewMode('portal');
            if (currentUser && isTosAdmin) {
              // A signed-in platform admin tapping Login returns to their
              // console; no sign-out, no facility access-code gate.
              window.location.hash = '#tos-admin';
              return;
            }
            setCentreGateRequested(true);
          }}
          onStudentAccess={() => {
            setForceLanding(false);
            setViewMode('student');
            setShowWelcome(false);
            setCentreGateRequested(true);
          }}
          onExplorePortals={() => setShowPortals(true)}
        />
      );
    }
    return <WelcomeScreen onSelectRole={(role) => {
      setForceLanding(false);
      setViewMode(role === 'admin' ? 'portal' : role);
      setShowWelcome(false);
      setCentreGateRequested(true);
    }} />;
  }

  // The whitelabel loading screen: the centre's own name on the orange spin.
  // Shown after belonging is confirmed (centreSplash) and while an automatic
  // centre entry runs for a restored session.
  // Batch 90: even the fallback spinner carries the facility's brand when one
  // is known, so a facility user never meets the Tutorial OS graduation cap.
  const centreSpinnerScreen = (
    <LaunchSplash facility={authCentre || undefined} />
  );

  // Admin Password Change Guard
  if (isAdmin && activeUser && activeUser.status === 'Invited' && !activeUser.hasChangedPassword) {
    return (
      <PasswordChangeOverlay
        userName={activeUser.name}
        userType="Admin"
        userId={activeUser.id}
        onSuccess={handleAdminPasswordSuccess}
        onLogout={handleLogout}
        centre={activeCentre
          ? { name: String(activeCentre.name || ''), accent: String(brandAccent || (activeCentre as any).accentColor || ''), logo: String((activeCentre as any).logoUrl || (activeCentre as any)?.branding?.logo || '') }
          : pendingCentre
            ? { name: pendingCentre.centreName, accent: pendingCentre.accent || '', logo: pendingCentre.logoUrl || '' }
            : appFacility
              ? { name: appFacility.centreName, accent: appFacility.accent || '', logo: appFacility.logoUrl || '' }
              : null}
      />
    );
  }

  // Email verification gate: no portal screen for an unconfirmed student
  // account, on a fresh login or a restored session alike.
  if (currentUser && verifyPending) {
    return (
      <EmailVerificationGate
        uid={verifyPending.uid}
        email={verifyPending.email}
        centreName={authCentre?.centreName || undefined}
        accent={authCentre?.accent || ''}
        onVerified={() => { setVerifyPending(null); setCentreEntryRetry((n) => n + 1); }}
        onSignOut={handleLogout}
      />
    );
  }

  // Multi-Tenant Access Code Screen Guard (Part A, point 2 & Part B). With
  // centre resolution in flight this is a branded loading screen, never a
  // code prompt: the dashboard must be reachable without re-entering a code.
  // When a centre was chosen before login, the confirmation itself happens ON
  // the login page: the login page stays up (inputs kept, the button shows a
  // verifying state) until the account is confirmed to belong; only then does
  // the centre's own loading screen play.
  // The student registration flow owns the whole app screen once Get Started
  // is picked: it continues through the email-code and congratulations steps
  // even after the account exists (the student is signed in from then on), so
  // it sits above every signed-in screen.
  if (appWelcomeCentre && appWelcomeMode === 'signup') {
    return (
      // The signup flow is a facility-owned surface: wrap it in the facility's
      // brand so its orange utilities follow the accent (inline styles already do).
      <div style={brandVars(appWelcomeCentre.accent)}>
        <StudentSignupFlow
          centreName={appWelcomeCentre.centreName}
          centreId={appWelcomeCentre.centreId}
          accent={appWelcomeCentre.accent}
          logoUrl={appWelcomeCentre.logoUrl}
          onGoToDashboard={() => setAppWelcomeMode(null)}
          onBack={() => setAppWelcomeMode('welcome')}
          onSwitchToLogin={() => setAppWelcomeMode('login')}
        />
      </div>
    );
  }

  if (currentUser && !activeCentreId && !isTosAdmin) {
    if (centreEntryBusy || !centreEntryFailed) {
      if (authCentre) {
        return (
          <AuthPortal
            portalType="student"
            title={authCentre.centreName}
            accent={authCentre.accent}
            subtitle=""
            onSuccess={() => {}}
            verifying
            email={loginEmail}
            onEmailChange={setLoginEmail}
            password={loginPassword}
            onPasswordChange={setLoginPassword}
          />
        );
      }
      return centreSpinnerScreen;
    }
    // A signed-in user whose centre entry failed sees the real reason with a
    // retry, never the access-code screen: the centre was chosen before login
    // (or belongs to this account), so the code is not asked again. When the
    // account's access was switched off, the screen says who can switch it
    // back on and offers the centre's WhatsApp line with a pre-filled message.
    // Batch 966: the screen never tells the student they were switched off, it
    // speaks in the approval words the portal gate already uses, and Back to
    // login signs out on the blocked path too.
    if (pendingCentre || (centreEntryCount !== null && centreEntryCount > 0)) {
      const accessBlocked = !!centreEntryError && /cannot access/i.test(centreEntryError);
      const waDigits = accessBlocked && centreEntryWhatsapp ? centreEntryWhatsapp.replace(/\D/g, '') : '';
      const waHref = waDigits
        ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello, I am a student of ${authCentre?.centreName || 'your facility'}. I cannot access the portal at the moment. Please help me regain access. Thank you.`)}`
        : '';
      return (
        // Batch 968 (user's words Sat 19 Dec 2026): the load-time blocked screen
        // is THE SAME card the portal gate shows. No old-style page anywhere:
        // same dark backdrop, same card, same icon, same heading, same body,
        // WhatsApp line and Back to login, exactly like StudentPortal's gate.
        <div className="fixed inset-0 z-[100] bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl">
            <div className={accessBlocked
              ? "w-14 h-14 rounded-2xl bg-rose-500/10 flex items-center justify-center mx-auto mb-4"
              : "w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center mx-auto mb-4"}>
              {accessBlocked
                ? <ShieldAlert className="w-7 h-7 text-rose-400" />
                : <AlertCircle className="w-7 h-7 text-amber-400" />}
            </div>
            <h2 className="text-xl font-black text-white">{accessBlocked ? 'Account needs approval' : 'Could not open your facility'}</h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              {accessBlocked
                ? 'Your account needs approval. Please contact your facility admin to get back in.'
                : centreEntryError || 'Your facility could not be opened automatically.'}
            </p>
            <div className="mt-5 flex flex-col items-center gap-2">
              {accessBlocked && waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 text-xs font-bold text-white rounded-xl transition-all flex items-center gap-2"
                  style={{ background: 'var(--brand,#0F172A)' }}
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat the admin on WhatsApp
                </a>
              ) : null}
              {!accessBlocked && (
                <button onClick={retryCentreEntry} className="px-4 py-2 text-xs font-bold text-white rounded-xl transition-all" style={{ background: 'var(--brand,#0F172A)' }}>
                  Try again
                </button>
              )}
              <button
                onClick={handleLogout}
                className="px-4 py-2 text-xs font-bold text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all"
              >
                {accessBlocked ? 'Back to login' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (accessCodeFlow === 'join') {
      return (
        <JoinCentreScreen
          userName={currentUser.displayName || currentUser.email}
          onSuccess={() => {}}
          onSignOut={handleLogout}
          onSwitchToEnterCode={() => setAccessCodeFlow('enter')}
        />
      );
    }

    return (
      <EnterAccessCodeScreen
        userEmail={currentUser.email}
        userName={currentUser.displayName || currentUser.email}
        onSuccess={() => {}}
        onSignOut={handleLogout}
        onSwitchToJoin={() => setAccessCodeFlow('join')}
      />
    );
  }


  // The facility app's login and student sign-up, reached from the app's own
  // welcome screen. Back returns to the welcome screen, never the TOS landing.
  if ((!currentUser || facilityAppStaffSession) && appWelcomeCentre && appWelcomeMode === 'login') {
    return (
      <AuthPortal
        portalType="student"
        title={appWelcomeCentre.centreName}
        accent={appWelcomeCentre.accent}
        logoUrl={appWelcomeCentre.logoUrl}
        entryMode={appWelcomeMode}
        subtitle=""
        onSuccess={() => {}}
        onBack={() => setAppWelcomeMode('welcome')}
        centreId={appWelcomeCentre.centreId}
        email={loginEmail}
        onEmailChange={setLoginEmail}
        password={loginPassword}
        onPasswordChange={setLoginPassword}
      />
    );
  }

  // Auth Guards for different portals
  if (viewMode === 'student' && !currentUser && !isAdmin) {
    return (
      <AuthPortal 
        portalType="student"
        title={authCentre?.centreName || ''}
        accent={authCentre?.accent}
        logoUrl={authCentre?.logoUrl}
        subtitle=""
        onSuccess={() => {}}
        onBack={() => { if (appWelcomeCentre) { setAppWelcomeMode('welcome'); } else { setShowPortals(false); setShowWelcome(true); setCentreGateRequested(false); } }}
        notice={loginCentreError || undefined}
        onNoticeSignUp={() => { setLoginCentreError(null); setViewMode('student'); }}
        onNoticeCancel={() => setLoginCentreError(null)}
        noticeModal
        onChangeAccessCode={handleEnterAnotherCode}
        email={loginEmail}
        onEmailChange={setLoginEmail}
        password={loginPassword}
        onPasswordChange={setLoginPassword}
      />
    );
  }

  if ((viewMode === 'portal' || viewMode === 'tutor') && !currentUser && !isAdmin) {
    return (
      <AuthPortal 
        portalType="student"
        title={authCentre?.centreName || ''}
        accent={authCentre?.accent}
        logoUrl={authCentre?.logoUrl}
        subtitle=""
        onSuccess={() => {}}
        onBack={() => { if (appWelcomeCentre) { setAppWelcomeMode('welcome'); } else { setShowPortals(false); setShowWelcome(true); setCentreGateRequested(false); } }}
        notice={loginCentreError || undefined}
        onNoticeSignUp={() => { setLoginCentreError(null); setViewMode('student'); }}
        onNoticeCancel={() => setLoginCentreError(null)}
        noticeModal
        onChangeAccessCode={handleEnterAnotherCode}
        email={loginEmail}
        onEmailChange={setLoginEmail}
        password={loginPassword}
        onPasswordChange={setLoginPassword}
      />
    );
  }

  // If user toggles to the Student Portal view
  if (viewMode === 'student') {
    return (
      <AppOnlyGate>
        <div style={brandVars(brandAccent)}><Suspense fallback={<LaunchSplash />}><StudentPortal /></Suspense></div>
        <OfflineIndicator />
        <ToastContainer />
      </AppOnlyGate>
    );
  }

  // If user toggles to the Tutor Portal view
  if (viewMode === 'tutor') {
    return (
      <AppOnlyGate>
        <div style={brandVars(brandAccent)}><Suspense fallback={<PortalFallback />}><TutorPortal /></Suspense></div>
        <OfflineIndicator />
        <ToastContainer />
      </AppOnlyGate>
    );
  }

  // If user toggles to the Public-facing Website view. A facility admin sees
  // their OWN landing page, always live from the server, so every template
  // change is visible the moment it is saved. Platform (TOS) staff without a
  // facility selected keep the generic Tutorial OS site.
  if (viewMode === 'website') {
    if (activeCentreId) {
      return (
        <>
          <Suspense fallback={null}><PublicLandingPageLazy centreId={activeCentreId} /></Suspense>
          <button
            onClick={() => setViewMode('portal')}
            style={{ position: 'fixed', top: 14, left: 14, zIndex: 60, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 999, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', font: '700 13px Inter, sans-serif', cursor: 'pointer', boxShadow: '0 4px 14px rgba(15,23,42,.14)' }}
          >
            &larr; Back to admin
          </button>
          <OfflineIndicator />
          <ToastContainer />
        </>
      );
    }
    return (
      <>
        <PublicWebsite />
        <OfflineIndicator />
        <ToastContainer />
      </>
    );
  }

  // Admin Portal Dashboard matching video layout and Geometric Balance theme
  return (
    <AppOnlyGate desktopOk>
    <div style={brandVars(brandAccent)}>
    <div
      id="app-root-layout"
      className={`flex h-screen w-full ${
        bgTheme === 'dark' ? 'tos-canvas-dark bg-[#0B1220]' : 'bg-[#F8FAFC]'
      } text-slate-900 font-sans overflow-hidden transition-colors duration-300`}
    >
      {/* Left Navigation Sidebar (#070F1E) */}
      <Sidebar mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Header Bar */}
        <TopNav onToggleMobileMenu={() => setMobileOpen(true)} onOpenNotifications={() => setNotificationsCenterOpen(true)} />

        {/* Batch 182: this device can join push delivery for schedule alerts. */}
        <PushPrompt variant="staff" />

        {/* Batch 995: the centre admin's once-a-day exam countdown. Same
            animated splash the students and tutors get, but its rows are the
            exam programmes this facility registered for. It never covers a
            preview of the student or tutor portal, the notifications panel or
            an open student record. */}
        {sectionAllowed && adminSection !== 'student-portal' && adminSection !== 'tutor-portal' && !notificationsCenterOpen && !selectedStudent && (
          <Suspense fallback={null}>
            <ExamCountdownSplash
              audience="staff"
              enabled={!passwordChangePending}
              programmes={centreProgrammeList(programmes)}
            />
          </Suspense>
        )}

        {/* Dynamic Admin Section View */}
        <main
          id="app-main-content"
          className={`flex-1 overflow-y-auto ${
            bgTheme === 'dark' ? 'bg-[#0B1220]' : 'bg-[#F8FAFC]'
          } transition-colors duration-300`}
        >
          <div className="pb-12">
            <Suspense fallback={<PageFallback />}>
            {!sectionAllowed && <DashboardOverview />}{sectionAllowed && (adminSection === 'dashboard' || adminSection === 'overview') && <DashboardOverview />}
            {sectionAllowed && adminSection === 'students' && <StudentsList />}
            {sectionAllowed && adminSection === 'subjects' && <SubjectsManager />}
            {sectionAllowed && adminSection === 'admissions' && <AdmissionsManager />}
            {sectionAllowed && adminSection === 'tutors' && <TutorsManager />}
            {sectionAllowed && adminSection === 'programmes' && <ProgrammesManager />}
            {sectionAllowed && adminSection === 'cbt' && <CBTManager />}
            {sectionAllowed && adminSection === 'cbt-mock' && <AdminCbtMockTab />}
            {sectionAllowed && adminSection === 'resources' && <ResourcesManager />}
            {sectionAllowed && adminSection === 'timetable' && <TimetableManager />}
            {sectionAllowed && adminSection === 'attendance' && <AttendanceTracker />}
            {sectionAllowed && adminSection === 'results' && <PerformanceManager />}
            {sectionAllowed && adminSection === 'announcements' && <AnnouncementsManager />}
            {sectionAllowed && adminSection === 'chat' && <AdminChatEntry />}
            {sectionAllowed && adminSection === 'website' && <WebsiteLanding />}
            {sectionAllowed && adminSection === 'student-portal' && <StudentPortal />}
            {sectionAllowed && adminSection === 'tutor-portal' && <TutorPortal />}
            {sectionAllowed && (adminSection === 'finance' || adminSection === 'payments') && <FinanceManager />}
            {sectionAllowed && adminSection === 'staff-pay' && <StaffPayManager />}
            {(adminSection === 'account' || adminSection === 'staff-roles') && <StaffRolesManager />}
            {sectionAllowed && adminSection === 'settings' && <SettingsView mode="facility" />}
            {sectionAllowed && adminSection === 'branches' && <BranchesManager />}
            {sectionAllowed && adminSection === 'profile' && <SettingsView mode="profile" />}
            {(adminSection === 'cms' || adminSection === 'cms-editor') && <CmsManager />}
            </Suspense>
          </div>
        </main>
      </div>

      {/* Batch 182: the admin's full notifications page, opened from the bell. */}
      {notificationsCenterOpen && (
        <Suspense fallback={null}>
          <NotificationsCenter onClose={() => setNotificationsCenterOpen(false)} />
        </Suspense>
      )}

      {/* Global Modals & Notifications */}
      {selectedStudent && <Suspense fallback={null}><StudentDetailModal /></Suspense>}
      <OfflineIndicator />
      <ToastContainer />
    </div>
    </div>
    </AppOnlyGate>
  );
};

import { FirebaseProvider } from './context/FirebaseContext';

// Code splitting: each page and portal downloads only when it is first
// opened, so the first screen no longer waits for the whole app. The
// sign-in, access-code, password and landing screens stay bundled (eager)
// so the first door a visitor knocks on always opens instantly.
// Batch 128: a stale open tab can no longer fetch a section file after a new
// deploy renames the hashed assets, and reading the component off the failed
// import crashed the whole app ("Cannot read properties of undefined
// (reading 'SubjectsManager')"). The loader retries the import once, then
// shows a branded reload screen for that one section instead of killing the
// whole app.
const SectionLoadError = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 p-8 text-center">
    <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center">
      <AlertCircle className="w-6 h-6 text-orange-600" />
    </div>
    <p className="font-black text-slate-900 text-lg">This section could not load</p>
    <p className="text-xs text-slate-500 max-w-xs">The app may be running an older copy. Reload to pick up the latest version.</p>
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
    >
      Reload Application
    </button>
  </div>
);

const lazySection = (load: () => Promise<{ default: any }>) =>
  lazy(() =>
    load()
      .then((m) => {
        if (!m || !m.default) throw new Error('section module was empty');
        return m;
      })
      .catch(() => new Promise<{ default: any }>((resolve) => {
        setTimeout(() => {
          load()
            .then((m2) => resolve(m2 && m2.default ? m2 : { default: SectionLoadError }))
            .catch(() => resolve({ default: SectionLoadError }));
        }, 350);
      }))
  );

const DashboardOverview = lazySection(() => import('./components/dashboard/DashboardOverview').then((m) => ({ default: m.DashboardOverview })));
const NotificationsCenter = lazySection(() => import('./components/layout/NotificationsCenter').then((m) => ({ default: m.NotificationsCenter })));
const StudentsList = lazySection(() => import('./components/students/StudentsList').then((m) => ({ default: m.StudentsList })));
const AdmissionsManager = lazySection(() => import('./components/admissions/AdmissionsManager').then((m) => ({ default: m.AdmissionsManager })));
const SubjectsManager = lazySection(() => import('./components/academics/SubjectsManager').then((m) => ({ default: m.SubjectsManager })));
const ProgrammesManager = lazySection(() => import('./components/programmes/ProgrammesManager').then((m) => ({ default: m.ProgrammesManager })));
const FinanceManager = lazySection(() => import('./components/finance/FinanceManager').then((m) => ({ default: m.FinanceManager })));
const StaffPayManager = lazySection(() => import('./components/staff/StaffPayManager').then((m) => ({ default: m.StaffPayManager })));
const TutorsManager = lazySection(() => import('./components/tutors/TutorsManager').then((m) => ({ default: m.TutorsManager })));
const PerformanceManager = lazySection(() => import('./components/academics/PerformanceManager').then((m) => ({ default: m.PerformanceManager })));
const CBTManager = lazySection(() => import('./components/academics/CBTManager').then((m) => ({ default: m.CBTManager })));
const AdminCbtMockTab = lazySection(() => import('./components/academics/AdminCbtMockTab').then((m) => ({ default: m.AdminCbtMockTab })));
const TimetableManager = lazySection(() => import('./components/academics/TimetableManager').then((m) => ({ default: m.TimetableManager })));
const AttendanceTracker = lazySection(() => import('./components/academics/AttendanceTracker').then((m) => ({ default: m.AttendanceTracker })));
const ResourcesManager = lazySection(() => import('./components/academics/ResourcesManager').then((m) => ({ default: m.ResourcesManager })));
const AnnouncementsManager = lazySection(() => import('./components/communications/AnnouncementsManager').then((m) => ({ default: m.AnnouncementsManager })));
const ChatManager = lazySection(() => import('./components/communications/ChatManager').then((m) => ({ default: m.ChatManager })));
const AdminChatEntry = lazySection(() => import('./components/communications/AdminChatEntry').then((m) => ({ default: m.AdminChatEntry })));
const WebsiteLanding = lazySection(() => import('./components/dashboard/WebsiteLanding').then((m) => ({ default: m.WebsiteLanding })));
const StudentPortal = lazySection(() => import('./components/student-portal/StudentPortal').then((m) => ({ default: m.StudentPortal })));
// Batch 995: the once-a-day exam countdown, shared with the centre admin.
const ExamCountdownSplash = lazySection(() => import('./components/student-portal/ExamCountdownSplash').then((m) => ({ default: m.ExamCountdownSplash })));
const TutorPortal = lazySection(() => import('./components/tutor-portal/TutorPortal').then((m) => ({ default: m.TutorPortal })));
const CmsManager = lazySection(() => import('./components/cms/CmsManager').then((m) => ({ default: m.CmsManager })));
const StaffRolesManager = lazySection(() => import('./components/staff/StaffRolesManager').then((m) => ({ default: m.StaffRolesManager })));
const SettingsView = lazySection(() => import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView })));
const BranchesManager = lazySection(() => import('./components/branches/BranchesManager').then((m) => ({ default: m.BranchesManager })));
const StudentDetailModal = lazySection(() => import('./components/modals/StudentDetailModal').then((m) => ({ default: m.StudentDetailModal })));
const TosPortal = lazySection(() => import('./components/tos/TosPortal').then((m) => ({ default: m.TosPortal })));
const PublicLandingPageLazy = lazySection(() => import('./components/landing/PublicLandingPage').then((m) => ({ default: m.PublicLandingPage })));

const PageFallback = () => (
  <div className="p-6 space-y-4 animate-pulse" aria-busy="true" aria-label="Loading page">
    <div className="h-8 w-48 rounded-xl bg-slate-200/70" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="h-24 rounded-2xl bg-slate-200/70" /><div className="h-24 rounded-2xl bg-slate-200/70" />
      <div className="h-24 rounded-2xl bg-slate-200/70" /><div className="h-24 rounded-2xl bg-slate-200/70" />
    </div>
    <div className="h-64 rounded-2xl bg-slate-200/70" />
  </div>
);
const ScreenFallback = () => (
  <div className="h-screen w-full bg-white" aria-busy="true" />
);
const PortalFallback = () => (
  <div className="h-screen w-full" style={{ backgroundColor: 'var(--brand, #FFF3E7)' }} aria-busy="true" />
);

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<any, any> {
  public state: any = { hasError: false, error: null };
  // The component stack from the last crash, read on the error screen.
  crashInfo: any = null;

  static getDerivedStateFromError(error: any): any {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("Uncaught error:", error, errorInfo);
    this.crashInfo = errorInfo;
  }

  // A crash page that hides the real error helped nobody: this shows the
  // message on screen and copies the full details (time, page, stack) so a
  // crash on a phone can be pasted into the chat and diagnosed.
  render() {
    if (this.state.hasError) {
      const err: any = this.state.error;
      const message = err?.message || String(err || 'Unknown error');
      const parts = [
        `Time: ${new Date().toLocaleString()}`,
        `Page: ${typeof window !== 'undefined' ? window.location.href : ''}`,
        `Error: ${err?.toString() || 'Unknown error'}`,
        err?.stack ? `Stack:\n${err.stack}` : '',
        this.crashInfo?.componentStack ? `Component stack:\n${this.crashInfo.componentStack}` : '',
        // Batch 941: the insertBefore probe's report when it fired.
        (typeof window !== 'undefined' && (window as any).__insertBeforeProbe) ? `insertBefore probe:\n${JSON.stringify((window as any).__insertBeforeProbe, null, 1)}` : ''
      ].filter(Boolean);
      const details = parts.join('\n\n');
      const copyDetails = () => {
        const btn = document.getElementById('crashCopyBtn') as HTMLButtonElement | null;
        const done = () => { if (btn) btn.textContent = 'Copied'; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(details).then(done).catch(() => copyFallback(details, done));
        } else {
          copyFallback(details, done);
        }
      };
      return (
        <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
          <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center mb-4">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">Something went wrong</h2>
          <p className="text-slate-500 text-sm max-w-md mb-3">
            The application hit an unexpected error and stopped. The details below say exactly what broke. Copy them and send them over.
          </p>
          <pre className="mb-5 w-full max-w-md max-h-40 overflow-auto rounded-xl bg-slate-100 p-3 text-left text-[11px] text-rose-700 whitespace-pre-wrap break-words">
            {details}
          </pre>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] rounded-xl font-bold text-sm hover:brightness-110 transition-all"
            >
              Reload Application
            </button>
            <button
              id="crashCopyBtn"
              onClick={copyDetails}
              className="px-6 py-2 bg-white text-slate-800 border border-slate-300 rounded-xl font-bold text-sm hover:bg-slate-100 transition-all"
            >
              Copy details
            </button>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}


function copyFallback(text: string, done: () => void) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch {
    // best effort: the message itself is still on screen
  }
  done();
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AppProvider>
          <MainLayout />
        </AppProvider>
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
