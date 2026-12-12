import { brandVars } from '../../lib/brand';
import { scheduleAuthReset } from '../../lib/authReset';
import React, { useEffect, useState } from 'react';
import { useFirebase } from '../../context/FirebaseContext';
import { useApp } from '../../context/AppContext';
import { db } from '../../firebase';
import { doc, getDoc, updateDoc, query, collection, where, getDocs, setDoc, deleteDoc, limit } from 'firebase/firestore';
import { 
  GraduationCap, 
  Mail, 
  Lock, 
  ArrowRight, 
  Loader2, 
  AlertCircle,
  Eye,
  EyeOff,
  CheckCircle2,
  KeyRound,
  X
} from 'lucide-react';

// Google Icon Component
const GoogleIcon = () => (
  <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

interface AuthPortalProps {
  portalType: 'admin' | 'tutor' | 'student';
  title: string;
  subtitle: string;
  onSuccess: () => void;
  onBack?: () => void;
  notice?: string;
  onNoticeSignUp?: () => void;
  onNoticeCancel?: () => void;
  noticeModal?: boolean;
  onChangeAccessCode?: () => void;
  verifying?: boolean;
  forcePasswordChange?: boolean;
  logoUrl?: string;
  entryMode?: 'login' | 'signup';
  centreId?: string;
  previewOnly?: boolean;
  email: string;
  onEmailChange: (v: string) => void;
  password: string;
  onPasswordChange: (v: string) => void;
  accent?: string;
}

// Batch 76: password setup and reset errors speak the app's voice. Firebase's
// own wording (and its "Firebase:" prefix) never reaches the screen; each
// known code maps to a plain sentence, anything unknown falls back to the
// flow's own friendly line.
export const friendlyAuthError = (err: any, fallback: string): string => {
  const code = String(err?.code || '');
  if (code.includes('weak-password')) return 'The new password is too weak; use at least 6 characters.';
  if (code.includes('requires-recent-login')) return 'For security, sign in again and then set your new password.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Try again in a few minutes.';
  if (code.includes('invalid-email')) return 'That email address does not look right. Check it and try again.';
  if (code.includes('user-not-found')) return 'No account matches that email address.';
  if (code.includes('network')) return 'Network problem. Check your connection and try again.';
  return fallback;
};

export const AuthPortal: React.FC<AuthPortalProps> = ({ 
  portalType, 
  title, 
  subtitle,
  onSuccess,
  onBack,
  notice,
  onNoticeSignUp,
  onNoticeCancel,
  noticeModal,
  onChangeAccessCode,
  verifying,
  forcePasswordChange,
  logoUrl,
  entryMode,
  centreId,
  previewOnly,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  accent
}) => {
  const { loginWithEmail, loginWithGoogle, signUpWithEmail, logout } = useFirebase();
  const { addToast, activeCentreId, centreName, setLoginHandoffPending, setStaffFirstLoginPending } = useApp();
  
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Batch 311: the card's forgot-password flow runs the same OTP path the
  // platform-admin card has run since batch 302 and the student card since
  // batch 310: email -> 6-digit code -> new password -> done. The old
  // Firebase reset link is gone.
  const [resetStep, setResetStep] = useState<'email' | 'code' | 'newpass' | 'done' | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [canResendAt, setCanResendAt] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const resendWait = Math.max(0, Math.ceil((canResendAt - Date.now()) / 1000));
  const [authMode, setAuthMode] = useState<'login' | 'signup'>(entryMode === 'signup' ? 'signup' : 'login');


  const validatePassword = (pass: string) => {
    const hasUpper = /[A-Z]/.test(pass);
    const hasLower = /[a-z]/.test(pass);
    const hasDigit = /\d/.test(pass);
    const hasSymbol = /[!@#$%^&*(),.?":{}|<>]/.test(pass);
    const isLongEnough = pass.length >= 8;

    if (!isLongEnough) return 'Password must be at least 8 characters long.';
    if (!hasUpper) return 'Include at least one uppercase letter.';
    if (!hasLower) return 'Include at least one lowercase letter.';
    if (!hasDigit) return 'Include at least one digit.';
    if (!hasSymbol) return 'Include at least one special character (!@#$%^&* etc.).';
    return null;
  };

  const portalStyles = {
    admin: {
      accent: 'bg-slate-900 hover:brightness-110',
      text: 'text-slate-900',
      bg: 'bg-slate-50',
      border: 'border-slate-100',
      icon: <Lock className="w-6 h-6 text-current" />
    },
    tutor: {
      accent: 'bg-orange-500 hover:bg-orange-600',
      text: 'text-orange-500',
      bg: 'bg-orange-50',
      border: 'border-orange-100',
      icon: <Lock className="w-6 h-6 text-current" />
    },
    student: {
      accent: 'bg-orange-500 hover:bg-orange-600',
      text: 'text-orange-500',
      bg: 'bg-orange-50',
      border: 'border-orange-100',
      icon: <GraduationCap className="w-6 h-6 text-current" />,
      pageBg: 'bg-orange-500'
    }
  };

  const style = portalStyles[portalType];
  const isStudent = portalType === 'student';
  // Facility logins are dark with the facility colour kept for the buttons and
  // accents (Nov 20); the plain console login keeps its own dark slate.
  const pageBackground = isStudent || accent ? 'bg-slate-950' : 'bg-slate-900';
  // Batch 99: the facility dark skin remaps slate text classes to light
  // colours, so any banner that paints its own light background ends up
  // light-on-light (the wrong-credentials error was unreadable there).
  // darkSkin is exactly when tos-student-dark applies.
  const darkSkin = isStudent || accent;

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewOnly) { setError('Preview only. Nothing is signed in or created on this link.'); return; }
    setIsLoading(true);
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    // Pasted passwords often carry a trailing space or line break from the
    // email they were copied out of; Firebase then rejects them as wrong
    // credentials even though the owner copied the exact password. Trim
    // before sign-in and before the change-password verification.
    const cleanPassword = password.trim();
    // Batch 82: the whole app holds from the moment the credentials leave
    // this form; no portal paints until the first-login check below decides.
    setLoginHandoffPending(true);
    // Batch 114: the sign-in button may never spin forever. On some Android
    // devices Firebase Auth's persistence wedges once a session has lived on
    // the page (firebase-js-sdk#10339): this promise never settles even
    // though the server signed the account in. If the chain is still running
    // after 20 seconds, reload the page. The reload IS the recovery: a
    // wedged sign-in still reached the server, so the fresh boot resumes
    // straight into the portal, the same as closing and reopening the app.
    const cancelAuthReset = scheduleAuthReset(() => { try { window.location.reload(); } catch { /* ignore */ } });
    try {
      const userCredential = await loginWithEmail(cleanEmail, cleanPassword);
      const uid = (userCredential as any)?.user?.uid;
      const userEmail = (userCredential as any)?.user?.email;
      
      let passwordChangeNeeded = false;

      if (uid && userEmail) {
        // Helper to find and verify user doc with JIT migration
        const findUserDoc = async (collName: string) => {
          try {
            // 1. Try by UID first (Correct approach)
            let snap = await getDoc(doc(db, collName, uid));
            if (snap.exists()) return { id: uid, data: snap.data() };

            // 2. Try by Email if UID not found (Legacy ID migration)
            const q = query(collection(db, collName), where('email', '==', userEmail));
            const querySnap = await getDocs(q);
            
            if (!querySnap.empty) {
              const legacyDoc = querySnap.docs[0];
              const legacyData = legacyDoc.data();
              const legacyId = legacyDoc.id;

              // If the ID is not the UID, perform JIT migration
              if (legacyId !== uid) {
                console.log(`JIT Migration: Moving ${collName} doc ${legacyId} to new UID ${uid}`);
                
                // Copy to new document with UID as key
                await setDoc(doc(db, collName, uid), { 
                  ...legacyData, 
                  id: uid 
                });
                
                // Delete the old legacy document
                await deleteDoc(doc(db, collName, legacyId));

                // Robust Migration: Update references in other collections
                if (collName === 'tutors') {
                  try {
                    const qTT = query(collection(db, 'timetable'), where('tutorId', '==', legacyId));
                    const ttSnap = await getDocs(qTT);
                    const updates = ttSnap.docs.map(ttDoc => 
                      updateDoc(doc(db, 'timetable', ttDoc.id), { tutorId: uid })
                    );
                    await Promise.all(updates);
                    if (ttSnap.size > 0) {
                      console.log(`Successfully migrated ${ttSnap.size} timetable slots for tutor ${uid}`);
                    }
                  } catch (ttErr) {
                    console.error('Failed to migrate timetable references:', ttErr);
                  }
                }

                // For now, we return the new UID and data
                return { id: uid, data: legacyData };
              }
              
              return { id: legacyId, data: legacyData };
            }
          } catch (e) {
            console.error(`Error finding user in ${collName}:`, e);
          }
          return null;
        };

        // A provisioned owner's account carries a mustChangePassword claim.
        // The app-level first-login page enforces that claim, so the login
        // form stays out of the way and the permanent-password page is the
        // only password screen the user sees. Accounts without the claim fall
        // back to the document check below, and go straight to the
        // new-password fields: the temporary password was typed seconds ago,
        // so a re-enter step would only be a second page before the real one.
        let claimNeedsPassword = false;
        try {
          const tok = await userCredential?.user?.getIdTokenResult();
          claimNeedsPassword = (tok?.claims as any)?.mustChangePassword === true;
        } catch {
          /* claim unreadable: fall back to the document check below */
        }
        // Batch 81: one first-login path for everybody. The claim IS the
        // first-login state (owner accounts carry it; staff accounts get it
        // stamped the moment they sign in with their temporary password), so
        // the app-level permanent-password screen takes over here and the
        // document lookups below are skipped entirely. Nothing to look up on
        // a slow connection, so this screen never hangs waiting on Firestore.
        if (claimNeedsPassword) {
          setIsLoading(false);
          return;
        }

        // Check Tutors and centre admins. Without the claim, the staff
        // member just signed in with their temporary password: stamp their
        // own account with the first-login claim (the server only stamps
        // unchanged staff records), then let the app-level screen that the
        // owner sees take over. The inline step stays only as the fallback
        // for the rare case the stamp call cannot reach the server.
        const stampStaff = async () => {
          try {
            const token = await userCredential?.user?.getIdToken();
            const res = await fetch('/api/auth/begin-staff-first-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return false;
            const data = await res.json().catch(() => ({}));
            if (data?.stamped !== true) return false;
            // Fresh claims so the screen's own check sees the flag at once.
            await userCredential?.user?.getIdToken(true);
            setStaffFirstLoginPending(true);
            return true;
          } catch {
            return false;
          }
        };

        // Check Tutors
        const tutorInfo = await findUserDoc('tutors');
        if (tutorInfo) {
          if (!tutorInfo.data.hasChangedPassword) {
            if (await stampStaff()) {
              passwordChangeNeeded = true;
            } else {
              // Batch 82: the server could not stamp the claim (network down).
              // The app-level permanent-password screen still takes the page;
              // its own claim check bounces back to the dashboard if the claim
              // truly never arrived, and the next sign-in stamps again.
              setStaffFirstLoginPending(true);
              passwordChangeNeeded = true;
            }
          }
        } else {
          // Check Admins
          const adminInfo = await findUserDoc('admins');
          if (adminInfo) {
            if (!adminInfo.data.hasChangedPassword) {
              if (await stampStaff()) {
                passwordChangeNeeded = true;
              } else {
                // Batch 82: same fallback as the tutor branch above.
                setStaffFirstLoginPending(true);
                passwordChangeNeeded = true;
              }
            }
          }
        }
      }

      if (passwordChangeNeeded) {
        setIsLoading(false);
        return;
      }

      // Batch 206: the welcome toast greets the person by name, not their
      // role. The record read for the role carries the name field too, so
      // pull it in the same pass; the role label stays as the fallback when
      // the record has no name. centreName can still be empty at toast time,
      // so the description drops the "at" clause rather than printing "at .".
      let displayRole = portalType.charAt(0).toUpperCase() + portalType.slice(1);
      let displayName = '';
      try {
        if (uid) {
          const adminDoc = await getDoc(doc(db, 'admins', uid));
          if (adminDoc.exists()) {
            const adminRec = adminDoc.data() as Record<string, unknown>;
            displayRole = (adminRec.role as string) || 'Administrator';
            displayName = String(adminRec.name || adminRec.fullName || '');
          } else {
            const tutorDoc = await getDoc(doc(db, 'tutors', uid));
            if (tutorDoc.exists()) {
              displayRole = 'Tutor';
              displayName = String((tutorDoc.data() as Record<string, unknown>).name || '');
            } else {
              const studentDoc = await getDoc(doc(db, 'students', uid));
              if (studentDoc.exists()) {
                displayRole = 'Student';
                displayName = String((studentDoc.data() as Record<string, unknown>).name || '');
              }
            }
          }
        }
      } catch (e) {
        console.warn("Failed to fetch specific role for toast, using default portal type.");
      }

      const welcomeName = displayName.trim() || displayRole;
      addToast({
        type: 'success',
        title: `Welcome Back, ${welcomeName}!`,
        description: centreName ? `We're glad to have you back at ${centreName}.` : `We're glad to have you back.`
      });
      // Batch 82: the checks are done and no password screen is pending;
      // the portal may paint now.
      setLoginHandoffPending(false);
      onSuccess();
    } catch (err: any) {
      console.error("Login handle error:", err);
      // Refined error handling for login details
      const errorMessage = err.code === 'auth/invalid-credential' || err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password'
        ? 'The email or password you entered is incorrect. Please try again.'
        : err.code === 'auth/too-many-requests'
        ? 'Too many attempts. Please wait a minute and try again.'
        : err.code === 'auth/network-request-failed'
        ? 'You seem to be offline. Check your connection and try again.'
        : (err.message || 'Login failed. Please check your credentials.');
      
      setLoginHandoffPending(false);
      setError(errorMessage);
      setIsLoading(false);
    } finally {
      // Use a small delay to ensure React state updates have registered if we're not staying in loading mode
      setTimeout(() => setIsLoading(false), 100);
      cancelAuthReset();
    }
  };

  const handleStudentSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewOnly) { setError('Preview only. Nothing is signed in or created on this link.'); return; }
    setIsLoading(true);
    setError(null);

    const passError = validatePassword(password);
    if (passError) {
      setError(passError);
      setIsLoading(false);
      return;
    }

    try {
      const userCredential = await signUpWithEmail(email, password);
      const uid = (userCredential as any)?.user?.uid;
      
      // Create a skeleton student record in Firestore
      if (uid) {
        const newStudent: any = {
          id: uid,
          skeleton: true,
          name: email.split('@')[0],
          email: email,
          studentId: `STU-${Math.floor(1000 + Math.random() * 9000)}`,
          status: 'Active',
          paidAmount: 0,
          totalFee: 0,
          outstandingBalance: 0,
          attendance: 100,
          dateJoined: new Date().toISOString().split('T')[0],
          createdAt: new Date().toISOString(),
          programmeName: 'General Student',
          courses: []
        };
        await setDoc(doc(db, 'students', uid), { ...newStudent, ...((centreId || activeCentreId) ? { centreId: centreId || activeCentreId } : {}) });
      }

      addToast({
        type: 'success',
        title: 'Account Created',
        description: 'Your student portal account is ready. Please log in.'
      });
      setAuthMode('login');
    } catch (err: any) {
      setError(err.message || 'Failed to create account.');
    } finally {
      setIsLoading(false);
    }
  };


  const handleLogout = async () => {
    setIsLoading(true);
    try {
      await logout();
      // Batch 82: the old inline password-change flow is gone; a fresh
      // sign-in starts from a clean hold.
      setStaffFirstLoginPending(false);
      setLoginHandoffPending(false);
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to sign out.');
    } finally {
      setIsLoading(false);
    }
  };


  // Batch 311: the four OTP steps. The old Firebase reset link is gone.
  const openForgot = () => {
    setError(null);
    setResetEmail(email.trim());
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
    setResetStep('email');
  };

  const sendResetCode = async () => {
    const target = resetEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setError('Enter the email on your account.');
      return;
    }
    setResetBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/public/portal-forgot-password/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not send the code. Try again in a moment.');
      setCanResendAt(Date.now() + 45000);
      setResetStep('code');
    } catch (err: any) {
      setError(err?.message || 'Could not send the code. Try again in a moment.');
    } finally {
      setResetBusy(false);
    }
  };

  const resendResetCode = async () => {
    if (resending || Date.now() < canResendAt) return;
    setResending(true);
    setError(null);
    try {
      const res = await fetch('/api/public/portal-forgot-password/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not resend the code.');
      setCanResendAt(Date.now() + 45000);
    } catch (err: any) {
      setError(err?.message || 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  };

  const continueToNewPass = () => {
    if (resetCode.trim().length !== 6) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setError(null);
    setResetStep('newpass');
  };

  const submitNewPassword = async () => {
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      setError('That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The two passwords do not match.');
      return;
    }
    setResetBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/public/portal-forgot-password/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail.trim(), code: resetCode.trim(), newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reset the password. Try again in a moment.');
      setResetStep('done');
    } catch (err: any) {
      setError(err?.message || 'Could not reset the password. Try again in a moment.');
    } finally {
      setResetBusy(false);
    }
  };

  const backToLogin = () => {
    setResetStep(null);
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleGoogleLogin = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const userCredential = await loginWithGoogle();
      const user = (userCredential as any)?.user;
      const uid = user?.uid;
      const userEmail = user?.email;
      
      if (!uid) throw new Error("Authentication failed: No UID returned");

      // Check if user already exists in any collection
      const adminDoc = await getDoc(doc(db, 'admins', uid));
      const tutorDoc = await getDoc(doc(db, 'tutors', uid));
      const studentDoc = await getDoc(doc(db, 'students', uid));

      let displayRole = 'Student';

      if (adminDoc.exists()) {
        displayRole = adminDoc.data().role || 'Administrator';
      } else if (tutorDoc.exists()) {
        displayRole = 'Tutor';
      } else if (studentDoc.exists()) {
        displayRole = 'Student';
      } else if (portalType === 'student') {
        // BATCH 123: a Google sign-in carries a different auth id from the
        // account the admin minted for the same student, so the uid lookup
        // alone can come up empty. Before creating a blank duplicate record,
        // adopt the facility's existing record for the same email and point
        // its uid at this sign-in so the portal resolves the real student.
        let adopted = false;
        const emailTries = Array.from(new Set([String(userEmail || '').trim(), String(userEmail || '').trim().toLowerCase()].filter(Boolean)));
        for (const em of emailTries) {
          const found = await getDocs(query(collection(db, 'students'), where('email', '==', em), limit(10)));
          const hit = found.docs.find((d) => {
            const c = String(d.data().centreId || '');
            return !activeCentreId || !c || c === activeCentreId;
          });
          if (hit) {
            if (!String(hit.data().uid || '')) await updateDoc(hit.ref, { uid });
            adopted = true;
            break;
          }
        }
        if (!adopted) {
        // Create new student record if they don't exist and are in student portal
        const newStudent: any = {
          id: uid,
          uid,
          name: user.displayName || userEmail?.split('@')[0] || 'Student',
          email: userEmail,
          studentId: `STU-${Math.floor(1000 + Math.random() * 9000)}`,
          status: 'Active',
          paidAmount: 0,
          totalFee: 0,
          outstandingBalance: 0,
          attendance: 100,
          dateJoined: new Date().toISOString().split('T')[0],
          createdAt: new Date().toISOString(),
          programmeName: 'General Student',
          courses: []
        };
        await setDoc(doc(db, 'students', uid), { ...newStudent, ...(activeCentreId ? { centreId: activeCentreId } : {}) });
        }
        displayRole = 'Student';
      } else {
        // If in admin/tutor portal and user doesn't exist, this might be an error or they need to be invited
        // But for now, let's just allow them in if they are authenticated, or maybe block?
        // The prompt says "google auth should also be for signing up" specifically for students
        throw new Error("No account found for this user. Please contact an administrator.");
      }

      addToast({
        type: 'success',
        title: `Welcome, ${displayRole}!`,
        description: `You're now signed in to ${centreName}.`
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Google Sign-In failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={`min-h-screen ${pageBackground} overflow-y-auto overflow-x-hidden selection:bg-orange-500 selection:text-white ${(isStudent || accent) ? 'tos-student-dark' : ''}`} style={brandVars(accent)}>
      <div className="min-h-screen w-full flex flex-col items-center justify-center py-8 md:py-12 px-4">
        <div className="w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl shadow-black/50 border border-white/10 overflow-hidden animate-in fade-in zoom-in-95 duration-500 relative">
          <div className={`p-8 ${accent ? 'border-b border-slate-800' : `${style.bg} border-b ${style.border}`} text-center relative`}>
          {logoUrl ? (
            <img src={logoUrl} alt="Facility logo" className="w-24 h-24 rounded-2xl object-cover bg-white p-2 mx-auto mb-4 shadow-lg" />
          ) : (
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-black/5`} style={accent ? { background: 'var(--brand)', color: 'var(--on-brand)' } : undefined}>
              {style.icon}
            </div>
          )}
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="text-slate-500 text-sm mt-1">{subtitle}</p>
        </div>

        <div className="p-8">
          {error && (
              <div
                className="mb-6 p-4 rounded-xl flex items-start space-x-3 animate-in slide-in-from-top-2"
                style={{
                  background: darkSkin
                    ? 'color-mix(in srgb, var(--brand, #EA580C) 22%, #101a2c)'
                    : 'color-mix(in srgb, var(--brand, #EA580C) 10%, #ffffff)',
                  border: darkSkin
                    ? '1px solid color-mix(in srgb, var(--brand, #EA580C) 45%, #22304a)'
                    : '1px solid color-mix(in srgb, var(--brand, #EA580C) 45%, #ffffff)'
                }}
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--brand, #EA580C)' }} />
                <p className="text-sm font-bold" style={{ color: darkSkin ? '#f8fafc' : '#1e293b' }}>{error}</p>
              </div>
          )}

          {notice && !noticeModal && (
              <div
                className="mb-6 p-4 bg-orange-50 border border-orange-200 rounded-xl text-orange-700"
                style={darkSkin ? { background: 'color-mix(in srgb, var(--brand, #EA580C) 14%, #101a2c)', borderColor: 'color-mix(in srgb, var(--brand, #EA580C) 40%, #22304a)' } : undefined}
              >
                <p className="text-sm font-bold" style={darkSkin ? { color: '#fcd34d' } : undefined}>{notice}</p>
                {onNoticeSignUp && (
                  <button
                    onClick={onNoticeSignUp}
                    className="mt-3 w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-bold transition-colors"
                  >
                    Sign up as a student
                  </button>
                )}
              </div>
          )}

          {resetStep ? (
            <div className="space-y-4">
              {resetStep === 'email' && (
                <>
                  <div className="text-center mb-6">
                    <h3 className="text-lg font-bold text-slate-900">Reset your password</h3>
                    <p className="text-sm text-slate-500 mt-1">
                      Enter the email on your account and we will send you a 6-digit code.
                    </p>
                  </div>
                  <div className="relative group">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={(e) => { setResetEmail(e.target.value); setError(null); }}
                      autoComplete="email"
                      placeholder="e.g. name@yourfacility.com"
                      className="w-full pl-10 pr-4 py-3 bg-[#f8fafc] text-[#0f172a] placeholder:text-[#94a3b8] border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-4 focus:ring-slate-100 focus:border-slate-900 outline-none transition-all font-medium"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={sendResetCode}
                    disabled={resetBusy}
                    className={`w-full py-4 rounded-xl text-white font-black text-[10px] uppercase tracking-[0.2em] shadow-xl flex items-center justify-center space-x-2 transition-all ${style.accent} active:scale-[0.98] disabled:opacity-50 mt-2`}
                  >
                    {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send code</span>}
                  </button>
                  <button type="button" onClick={backToLogin} className="w-full text-[10px] font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest transition-colors py-2">
                    Back to sign in
                  </button>
                </>
              )}
              {resetStep === 'code' && (
                <>
                  <div className="text-center mb-6">
                    <h3 className="text-lg font-bold text-slate-900">Check your email</h3>
                    <p className="text-sm text-slate-500 mt-1">
                      Enter the 6-digit code we sent to <span className="font-bold">{resetEmail}</span>. Check your spam folder if you cannot find it.
                    </p>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={resetCode}
                    onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') continueToNewPass(); }}
                    placeholder="000000"
                    className="w-full text-center text-2xl font-black tracking-[0.4em] bg-[#f8fafc] border border-slate-200 focus:border-slate-900 rounded-xl px-4 py-3.5 text-[#0f172a] placeholder:text-slate-300 outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={continueToNewPass}
                    disabled={resetBusy}
                    className={`w-full py-4 rounded-xl text-white font-black text-[10px] uppercase tracking-[0.2em] shadow-xl flex items-center justify-center space-x-2 transition-all ${style.accent} active:scale-[0.98] disabled:opacity-50 mt-2`}
                  >
                    {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Continue</span>}
                  </button>
                  <div className="text-center">
                    {resendWait > 0 ? (
                      <p className="text-xs text-slate-500 font-medium">You can ask for a new code in {resendWait}s</p>
                    ) : (
                      <button type="button" onClick={resendResetCode} disabled={resending} className="text-xs font-bold text-orange-600 hover:underline disabled:opacity-60">
                        Resend the code
                      </button>
                    )}
                  </div>
                  <button type="button" onClick={() => { setResetStep('email'); setError(null); }} className="w-full text-[10px] font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest transition-colors py-2">
                    Use a different email
                  </button>
                </>
              )}
              {resetStep === 'newpass' && (
                <>
                  <div className="text-center mb-6">
                    <h3 className="text-lg font-bold text-slate-900">Set a new password</h3>
                    <p className="text-sm text-slate-500 mt-1">
                      Choose a new password for <span className="font-bold">{resetEmail}</span>. It needs 8+ characters with upper and lower case letters, a number and a symbol.
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="relative group">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type={showNew ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password"
                        autoComplete="new-password"
                        className="w-full pl-10 pr-12 py-3 bg-[#f8fafc] text-[#0f172a] placeholder:text-[#94a3b8] border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-4 focus:ring-slate-100 focus:border-slate-900 outline-none transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label={showNew ? 'Hide new password' : 'Show new password'}
                      >
                        {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="relative group">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm new password"
                        autoComplete="new-password"
                        onKeyDown={(e) => { if (e.key === 'Enter') submitNewPassword(); }}
                        className="w-full pl-10 pr-12 py-3 bg-[#f8fafc] text-[#0f172a] placeholder:text-[#94a3b8] border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-4 focus:ring-slate-100 focus:border-slate-900 outline-none transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
                      >
                        {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={submitNewPassword}
                    disabled={resetBusy}
                    className={`w-full py-4 rounded-xl text-white font-black text-[10px] uppercase tracking-[0.2em] shadow-xl flex items-center justify-center space-x-2 transition-all ${style.accent} active:scale-[0.98] disabled:opacity-50 mt-2`}
                  >
                    {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Update password</span>}
                  </button>
                  <button type="button" onClick={() => { setResetStep('code'); setError(null); }} className="w-full text-[10px] font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest transition-colors py-2">
                    Change the code
                  </button>
                </>
              )}
              {resetStep === 'done' && (
                <div className="text-center py-4 space-y-4">
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">Password updated</h3>
                  <p className="text-sm text-slate-500">Your password has been reset. Sign in with the new one.</p>
                  <button type="button" onClick={backToLogin} className={`w-full py-4 rounded-xl text-white font-black text-[10px] uppercase tracking-[0.2em] shadow-xl transition-all ${style.accent} active:scale-[0.98]`}>
                    Back to sign in
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              <form onSubmit={authMode === 'login' ? handleEmailLogin : handleStudentSignup} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-[0.2em] px-1">
                    Email Address
                  </label>
                  <div className="relative group">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-slate-600 transition-colors" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => onEmailChange(e.target.value)}
                      placeholder="e.g. name@yourfacility.com"
                      className="w-full pl-10 pr-4 py-3 bg-[#f8fafc] text-[#0f172a] placeholder:text-[#94a3b8] border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-4 focus:ring-slate-100 focus:border-slate-900 outline-none transition-all font-medium"
                    />
                  </div>
                </div>

                {(
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <label className="text-[10px] font-black text-slate-700 uppercase tracking-[0.2em]">
                        {authMode === 'login' ? 'Password' : 'Choose Password'}
                      </label>
                      {authMode === 'login' && (
                        <button
                          type="button"
                          onClick={openForgot}
                          className="text-[9px] font-black text-slate-400 hover:text-orange-600 uppercase tracking-widest transition-colors"
                        >
                          Forgot?
                        </button>
                      )}
                    </div>
                    <div className="relative group">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-slate-600 transition-colors" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => onPasswordChange(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-12 py-3 bg-[#f8fafc] text-[#0f172a] placeholder:text-[#94a3b8] border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-4 focus:ring-slate-100 focus:border-slate-900 outline-none transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoading || verifying}
                  className={`w-full py-4 rounded-xl text-white font-black text-[10px] uppercase tracking-[0.2em] shadow-xl flex items-center justify-center space-x-2 transition-all ${style.accent} hover:shadow-2xl active:scale-[0.98] disabled:opacity-50 disabled:translate-y-0 disabled:shadow-none mt-2`}
                >
                  {(isLoading || verifying) ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{verifying ? 'Verifying your facility...' : (authMode === 'signup' ? 'Create My Account' : 'Sign In')}</span>
                      {!verifying && <ArrowRight className="w-4 h-4 text-white/50" />}
                    </>
                  )}
                </button>

                {isStudent && (
                  <div className="relative my-8">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-100"></div>
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase font-black tracking-widest">
                      <span className="px-4 bg-white text-slate-700 or-divider">Or continue with</span>
                    </div>
                  </div>
                )}

                {isStudent && (
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={isLoading}
                    className="w-full py-4 border border-slate-200 rounded-xl text-slate-700 font-bold text-sm flex items-center justify-center hover:bg-slate-50 transition-all active:scale-[0.98] disabled:opacity-50"
                  >
                    <GoogleIcon />
                    {authMode === 'login' ? 'Sign in' : 'Sign up'} with Google
                  </button>
                )}

                {onChangeAccessCode && (
                  <button
                    type="button"
                    onClick={onChangeAccessCode}
                    disabled={verifying}
                    className="w-full mt-4 flex items-center justify-center space-x-2 py-3 border border-dashed border-slate-200 rounded-xl text-slate-400 hover:text-slate-600 hover:border-slate-300 transition-all text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4 opacity-50" />
                    <span>Enter another access code</span>
                  </button>
                )}

                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    disabled={verifying}
                    className="w-full mt-2 flex items-center justify-center space-x-2 py-3 border border-dashed border-slate-200 rounded-xl text-slate-400 hover:text-slate-600 hover:border-slate-300 transition-all text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
                  >
                    <ArrowRight className="w-4 h-4 rotate-180 opacity-50" />
                    <span>Back to home</span>
                  </button>
                )}

              </form>
            </div>
          )}
        </div>
      </div>

      {/* Wrong-centre notice popup: the message with a Cancel button and a
          route to the student login page. */}
      {notice && noticeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-100 p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-rose-500" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-black text-slate-900">No account found</h3>
                <p className="text-sm text-slate-500 font-medium leading-relaxed">{notice}</p>
              </div>
              <button
                type="button"
                onClick={onNoticeCancel}
                className="ml-auto p-1.5 text-slate-300 hover:text-slate-500 transition-colors rounded-lg hover:bg-slate-50"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center space-x-2 pt-1">
              <button
                type="button"
                onClick={onNoticeCancel}
                className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              {portalType !== 'student' && onNoticeSignUp && (
                <button
                  type="button"
                  onClick={onNoticeSignUp}
                  className="flex-1 py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-sm transition-colors"
                >
                  Student login
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
);
};
