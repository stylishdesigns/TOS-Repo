import React, { useEffect, useState } from 'react';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signInWithPopup, 
  signOut,
  GoogleAuthProvider 
} from 'firebase/auth';
import { auth } from '../../firebase';
import { Mail, Lock, LogIn, UserPlus, Globe, Eye, EyeOff, ShieldAlert, Armchair, ArrowRight, Loader2, CheckCircle2, MessageCircle } from 'lucide-react';
import { evaluateAccessGate, firstLoginClaimsHold } from '../../lib/access';

interface StudentLoginProps {
  onSuccess: () => void;
}

export const StudentLogin: React.FC<StudentLoginProps> = ({ onSuccess }) => {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [accessNotice, setAccessNotice] = useState('');
  // Batch 96: a student whose sign-in is correct but who holds no seat yet
  // sees this instead of the dashboard.
  const [seatNotice, setSeatNotice] = useState('');
  // BATCH 956: the facility's WhatsApp line, captured from the access gate's
  // blocked list so the login bounce can offer it.
  const [gateWhatsapp, setGateWhatsapp] = useState('');

  // Batch 310: the forgot-password OTP flow, the same path the platform
  // admin card has run since batch 302. Steps: email -> code -> new
  // password -> done, then back to sign in.
  const [resetStep, setResetStep] = useState<'email' | 'code' | 'newpass' | 'done' | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [canResendAt, setCanResendAt] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const resendWait = Math.max(0, Math.ceil((canResendAt - Date.now()) / 1000));

  // Server-side gate: every student endpoint already refuses a switched-off
  // membership; this check turns that state into a clear banner at the door.
  // Batch 96: the same read now also holds a student without a seat on the
  // ask-your-facility screen, new or existing, instead of the dashboard.
  const checkAccessGate = async () => {
    try {
      // Batch 97: a student signing in for the first time with a minted
      // temporary password carries the first-login claim. The permanent-
      // password screen owns the flow then, so the seat/access gates below
      // must not sign the account back out before the password is set.
      try {
        const tok = await auth.currentUser?.getIdTokenResult();
        if (firstLoginClaimsHold(tok?.claims as any)) return true;
      } catch { /* claims unreadable: fall through to the gate */ }
      const token = await auth.currentUser?.getIdToken();
      if (!token) return true;
      const res = await fetch('/api/centre/my-access', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return true;
      const data = await res.json();
      const gateWa = (Array.isArray((data as any).blocked) ? (data as any).blocked : [])
        .map((b: any) => String(b?.whatsapp || ''))
        .find(Boolean) || '';
      setGateWhatsapp(String(gateWa).replace(/\D/g, ''));
      const verdict = evaluateAccessGate(data.memberships || []);
      if (verdict.blocked === 'off') {
        await signOut(auth);
        setAccessNotice(verdict.centreName || 'your facility');
        return false;
      }
      if (verdict.blocked === 'no-seat') {
        await signOut(auth);
        setSeatNotice(verdict.centreName || 'your facility');
        return false;
      }
      return true;
    } catch {
      return true;
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isSignUp) {
        await createUserWithEmailAndPassword(auth, email, password);
        onSuccess();
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        const allowed = await checkAccessGate();
        if (!allowed) return;
        onSuccess();
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
      const allowed = await checkAccessGate();
      if (!allowed) return;
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Google login failed');
    }
  };

  // --- Batch 310: the forgot-password flow, mirroring the platform-admin
  // card's four steps ---
  const openForgot = () => {
    setError('');
    setResetEmail(email.trim());
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
    setResetError('');
    setResetStep('email');
  };

  const sendResetCode = async () => {
    const target = resetEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setResetError('Enter the email on your student account.');
      return;
    }
    setResetBusy(true);
    setResetError('');
    try {
      const res = await fetch('/api/public/student-forgot-password/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not send the code. Try again in a moment.');
      setCanResendAt(Date.now() + 45000);
      setResetStep('code');
    } catch (err: any) {
      setResetError(err?.message || 'Could not send the code. Try again in a moment.');
    } finally {
      setResetBusy(false);
    }
  };

  const resendResetCode = async () => {
    if (resending || Date.now() < canResendAt) return;
    setResending(true);
    setResetError('');
    try {
      const res = await fetch('/api/public/student-forgot-password/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not resend the code.');
      setCanResendAt(Date.now() + 45000);
    } catch (err: any) {
      setResetError(err?.message || 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  };

  const continueToNewPass = () => {
    if (resetCode.trim().length !== 6) {
      setResetError('Enter the 6-digit code from your email.');
      return;
    }
    setResetError('');
    setResetStep('newpass');
  };

  const submitNewPassword = async () => {
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      setResetError('That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('The two passwords do not match.');
      return;
    }
    setResetBusy(true);
    setResetError('');
    try {
      const res = await fetch('/api/public/student-forgot-password/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail.trim(), code: resetCode.trim(), newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reset the password. Try again in a moment.');
      setResetStep('done');
    } catch (err: any) {
      setResetError(err?.message || 'Could not reset the password. Try again in a moment.');
    } finally {
      setResetBusy(false);
    }
  };

  const backToLogin = () => {
    setResetStep(null);
    setResetError('');
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[600px] p-6 bg-slate-50">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl border border-slate-100 p-8">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-orange-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <LogIn className="w-8 h-8 text-orange-600" />
          </div>
          <h2 className="text-2xl font-black text-slate-900">
            {isSignUp ? 'Create Student Account' : 'Student Portal Login'}
          </h2>
          <p className="text-slate-500 text-sm mt-1">
            {isSignUp ? 'Start your academic journey today' : 'Welcome back, please sign in'}
          </p>
        </div>

        {resetStep === null ? (
          <>
        <form onSubmit={handleAuth} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 ml-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-10 pr-4 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                placeholder="student@example.com"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 ml-1">
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-10 pr-12 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-orange-600 transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-100 text-red-600 text-[11px] font-bold p-3 rounded-xl">
              {error}
            </div>
          )}

          {seatNotice && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl">
              <p className="text-xs font-black flex items-center gap-1.5">
                <Armchair className="w-4 h-4 shrink-0" />
                Account needs approval
              </p>
              <p className="text-[11px] font-medium mt-1 leading-relaxed">
                Your account needs approval. Please contact your facility admin to get back in.
              </p>
              {gateWhatsapp && (
                <a href={`https://wa.me/${gateWhatsapp}`} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all">
                  <MessageCircle className="w-4 h-4" />
                  Chat the admin on WhatsApp
                </a>
              )}
              <button type="button" onClick={() => { setSeatNotice(''); setGateWhatsapp(''); }} className="mt-2 w-full py-2.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-bold transition-all">
                Back to login
              </button>
            </div>
          )}
          {accessNotice && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl">
              <p className="text-xs font-black flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Account needs approval
              </p>
              <p className="text-[11px] font-medium mt-1 leading-relaxed">
                Your account needs approval. Please contact your facility admin to get back in.
              </p>
              {gateWhatsapp && (
                <a href={`https://wa.me/${gateWhatsapp}`} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all">
                  <MessageCircle className="w-4 h-4" />
                  Chat the admin on WhatsApp
                </a>
              )}
              <button type="button" onClick={() => { setAccessNotice(''); setGateWhatsapp(''); }} className="mt-2 w-full py-2.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-bold transition-all">
                Back to login
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-orange-500/30 transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {loading ? (
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                {isSignUp ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                <span>{isSignUp ? 'Sign Up' : 'Sign In'}</span>
              </>
            )}
          </button>

          {!isSignUp && (
            <div className="text-center">
              <button
                type="button"
                onClick={openForgot}
                className="text-orange-600 text-xs font-bold hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
        </form>

        <div className="relative my-8 text-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-100"></div>
          </div>
          <span className="relative bg-white px-4 text-slate-400 text-[10px] font-bold uppercase tracking-widest">
            OR CONTINUE WITH
          </span>
        </div>

        <button
          onClick={handleGoogleLogin}
          className="w-full bg-white hover:bg-slate-50 text-slate-700 font-bold py-3 rounded-xl border border-slate-200 shadow-sm transition-all flex items-center justify-center space-x-2"
        >
          <Globe className="w-4 h-4 text-orange-600" />
          <span>Google Account</span>
        </button>

        <p className="text-center mt-8 text-sm text-slate-500">
          {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button
            onClick={() => setIsSignUp(!isSignUp)}
            className="text-orange-600 font-bold hover:underline"
          >
            {isSignUp ? 'Sign In' : 'Register Now'}
          </button>
        </p>
          </>
        ) : (
          <div className="space-y-4">
            {resetError && (
              <div className="bg-red-50 border border-red-100 text-red-600 text-[11px] font-bold p-3 rounded-xl">
                {resetError}
              </div>
            )}

            {resetStep === 'email' && (
              <>
                <div className="text-center mb-6">
                  <h2 className="text-lg font-black text-slate-900 mb-2">Reset your password</h2>
                  <p className="text-slate-500 text-xs leading-relaxed">
                    Enter the email on your student account and we will send you a 6-digit code.
                  </p>
                </div>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => { setResetEmail(e.target.value); setResetError(''); }}
                    autoComplete="email"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-10 pr-4 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                    placeholder="student@example.com"
                  />
                </div>
                <button
                  onClick={sendResetCode}
                  disabled={resetBusy}
                  className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-orange-500/30 transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {resetBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Send code <ArrowRight className="w-4 h-4" /></>}
                </button>
                <button onClick={backToLogin} className="w-full text-slate-500 hover:text-slate-700 text-xs font-bold uppercase tracking-widest">
                  Back to sign in
                </button>
              </>
            )}

            {resetStep === 'code' && (
              <>
                <div className="text-center mb-6">
                  <h2 className="text-lg font-black text-slate-900 mb-2">Check your email</h2>
                  <p className="text-slate-500 text-xs leading-relaxed">
                    Enter the 6-digit code we sent to <span className="text-orange-600 font-semibold">{resetEmail}</span>.
                    Check your spam folder if you cannot find it.
                  </p>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setResetError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') continueToNewPass(); }}
                  className="w-full text-center text-2xl font-black tracking-[0.4em] bg-slate-50 border border-slate-200 focus:border-orange-500 rounded-xl px-4 py-3.5 text-slate-900 placeholder:text-slate-300 outline-none transition-colors"
                />
                <button
                  onClick={continueToNewPass}
                  disabled={resetBusy}
                  className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-orange-500/30 transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {resetBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Continue <ArrowRight className="w-4 h-4" /></>}
                </button>
                <div className="text-center">
                  {resendWait > 0 ? (
                    <p className="text-xs text-slate-500 font-medium">You can ask for a new code in {resendWait}s</p>
                  ) : (
                    <button onClick={resendResetCode} disabled={resending} className="text-orange-600 hover:text-orange-700 text-xs font-bold disabled:opacity-60">
                      Resend the code
                    </button>
                  )}
                </div>
                <button onClick={() => { setResetStep('email'); setResetError(''); }} className="w-full text-slate-500 hover:text-slate-700 text-xs font-bold uppercase tracking-widest">
                  Use a different email
                </button>
              </>
            )}

            {resetStep === 'newpass' && (
              <>
                <div className="text-center mb-6">
                  <h2 className="text-lg font-black text-slate-900 mb-2">Set a new password</h2>
                  <p className="text-slate-500 text-xs leading-relaxed">
                    Choose a new password for <span className="text-orange-600 font-semibold">{resetEmail}</span>.
                    It needs 8+ characters with upper and lower case letters, a number and a symbol.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type={showNew ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password"
                      autoComplete="new-password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-10 pr-12 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((s) => !s)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-orange-600 transition-colors"
                      aria-label={showNew ? 'Hide new password' : 'Show new password'}
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      autoComplete="new-password"
                      onKeyDown={(e) => { if (e.key === 'Enter') submitNewPassword(); }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-10 pr-12 text-sm focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((s) => !s)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-orange-600 transition-colors"
                      aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  onClick={submitNewPassword}
                  disabled={resetBusy}
                  className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-orange-500/30 transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {resetBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Update password <ArrowRight className="w-4 h-4" /></>}
                </button>
                <button onClick={() => { setResetStep('code'); setResetError(''); }} className="w-full text-slate-500 hover:text-slate-700 text-xs font-bold uppercase tracking-widest">
                  Change the code
                </button>
              </>
            )}

            {resetStep === 'done' && (
              <div className="text-center py-4">
                <div className="w-12 h-12 mx-auto mb-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                </div>
                <h2 className="text-lg font-black text-slate-900 mb-2">Password updated</h2>
                <p className="text-slate-500 text-xs leading-relaxed mb-6">
                  Your password has been reset. Sign in with the new one.
                </p>
                <button onClick={backToLogin} className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-orange-500/30 transition-all">
                  Back to sign in
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
