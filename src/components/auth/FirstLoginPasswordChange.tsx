import React, { useEffect, useState } from 'react';
import { updatePassword } from 'firebase/auth';
import { auth } from '../../firebase';
import { KeyRound, Loader2, AlertCircle, CheckCircle2, Lock, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import { brandVars } from '../../lib/brand';
import { signOutAndReset } from '../../lib/authReset';
import { friendlyAuthError } from './AuthPortal';

/**
 * Forced first-password change for provisioned centre owners (Prompt C Part C).
 * Their temporary password was created server-side and is never stored; the
 * account carries a mustChangePassword claim that blocks the app until a real
 * password is set. After the change the claim is cleared through the server
 * and the page reloads so the fresh claims and session sync apply.
 */

export interface FirstLoginCentreBranding { name?: string; accent?: string; logo?: string }

export const FirstLoginPasswordChange: React.FC<{ onDone: () => void; centre?: FirstLoginCentreBranding | null }> = ({ onDone, centre }) => {
  // Batch 69: the owner's first-password screen is the facility's own. The
  // facility's logo, name and picked colour lead; the TOS style stays only
  // as the fallback when no facility context or colour is known.
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(centre?.accent || '')) ? String(centre?.accent) : '#EA580C';
  const [expired, setExpired] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const user = auth.currentUser;
        if (!user) { onDone(); return; }
        const result = await user.getIdTokenResult();
        const claims = (result.claims || {}) as any;
        if (!claims.mustChangePassword) { onDone(); return; }
        const expiresAt = claims.tempPasswordExpiresAt ? new Date(claims.tempPasswordExpiresAt).getTime() : 0;
        if (expiresAt && Date.now() > expiresAt) {
          if (live) setExpired(true);
        }
      } catch {
        if (live) onDone();
      } finally {
        if (live) setChecking(false);
      }
    };
    check();
    return () => { live = false; };
  }, [onDone]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    // Batch 82: the full password policy is enforced here, not just length:
    // 8+ characters with an uppercase letter, a lowercase letter, a number
    // and a symbol, the same rules the signup forms use.
    const rulesOk = password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
    if (!rulesOk) {
      setError('Use 8+ characters with at least one uppercase letter, one lowercase letter, one number and one symbol.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const user = auth.currentUser!;
      await updatePassword(user, password);
      // Server-side enforcement: the call carries the caller's verified ID token.
      const token = await user.getIdToken();
      const res = await fetch('/api/auth/complete-first-login', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not finish setting up your account.');
      }
      await user.getIdToken(true);
      setDone(true);
      setTimeout(() => { window.location.reload(); }, 900);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/requires-recent-login') {
        setError('For security, sign in again and set your password right away.');
      } else if (code === 'auth/weak-password') {
        setError('That password is too weak. Use 8+ characters with upper and lower case letters, a number and a symbol.');
      } else {
        setError(friendlyAuthError(err, 'Could not set your password. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  // Batch 114: sign-out ends with a page reload, so the next sign-in starts
  // on a fresh auth initialisation (firebase-js-sdk#10339). The reload lands
  // on the login screen the same way onDone() did.
  const signOut = async () => {
    await signOutAndReset(() => auth.signOut().catch(() => {}), () => { try { window.location.reload(); } catch { /* ignore */ } });
  };

  if (checking) {
    return (
      <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center" style={brandVars(accent)}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: accent }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center p-4 relative overflow-hidden" style={brandVars(accent)}>
      <div className="absolute top-[-20%] left-[-10%] w-[55%] h-[55%] rounded-full blur-[150px]" style={{ backgroundColor: accent, opacity: 0.1 }} />
      <div className="absolute bottom-[-20%] right-[-10%] w-[55%] h-[55%] rounded-full blur-[150px]" style={{ backgroundColor: accent, opacity: 0.1 }} />

      <div className="w-full max-w-md relative z-10">
        <div className="text-center mb-8">
          <div className="w-16 h-16 mx-auto mb-6 relative">
            {centre?.logo ? (
              <img src={centre.logo} alt="Facility logo" className="w-16 h-16 rounded-2xl object-contain bg-white p-1.5 mx-auto shadow-lg border border-black/5" />
            ) : (
              <>
                <div className="absolute inset-0 rounded-2xl rotate-6" style={{ backgroundColor: accent, opacity: 0.2 }} />
                <div className="absolute inset-0 bg-slate-900 rounded-2xl flex items-center justify-center border" style={{ borderColor: `${accent}4D` }}>
                  <ShieldCheck className="w-8 h-8" style={{ color: accent }} />
                </div>
              </>
            )}
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.5em] mb-2" style={{ color: centre?.name ? 'rgba(255,255,255,0.85)' : accent }}>{centre?.name || 'Tutorial OS'}</p>
          {expired ? (
            <>
              <h1 className="text-2xl font-black text-white tracking-tight">Temporary password expired</h1>
              <p className="text-slate-400 text-sm mt-3 leading-relaxed">
                The temporary password only works for 7 days. Contact the Tutorial OS team and we will send you fresh login details.
              </p>
              <button onClick={signOut} className="mt-6 text-sm font-bold hover:opacity-80"
              style={{ color: accent }}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-black text-white tracking-tight">Set your password</h1>
              <p className="text-slate-400 text-sm mt-3 leading-relaxed">
                Choose your own password to finish setting up your facility. The temporary one stops working once you do.
              </p>
            </>
          )}
        </div>

        {!expired && !done && (
          <div className="bg-slate-900/80 backdrop-blur border border-white/10 rounded-3xl p-8 shadow-2xl">
            <form onSubmit={submit} className="space-y-4">
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="New password"
                  autoComplete="new-password"
                  className="w-full bg-slate-950/60 border border-white/10 focus:border-[var(--brand,#EA580C)] rounded-xl pl-11 pr-11 py-3.5 text-sm text-white placeholder:text-slate-600 outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  className="w-full bg-slate-950/60 border border-white/10 focus:border-[var(--brand,#EA580C)] rounded-xl pl-11 pr-11 py-3.5 text-sm text-white placeholder:text-slate-600 outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300 transition-colors"
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Batch 82: live requirement checklist; every rule must pass. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-1">
                {[
                  { label: '8+ characters', ok: password.length >= 8 },
                  { label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(password) },
                  { label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(password) },
                  { label: 'Number (0-9)', ok: /\d/.test(password) },
                  { label: 'Symbol (!@#$%)', ok: /[^A-Za-z0-9]/.test(password) },
                ].map((r) => (
                  <div key={r.label} className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 transition-colors" style={{ color: r.ok ? accent : '#475569' }} />
                    <span className={`text-[11px] font-medium transition-colors ${r.ok ? 'text-slate-200' : 'text-slate-500'}`}>{r.label}</span>
                  </div>
                ))}
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                  <AlertCircle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
                  <p className="text-rose-300 text-xs font-medium leading-relaxed">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center px-4 py-3.5 rounded-xl hover:brightness-110 disabled:opacity-50 text-white font-bold text-sm transition-all"
                style={{ backgroundColor: accent }}
              >
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <><KeyRound className="w-4 h-4 mr-2" /> Set my password</>}
              </button>
            </form>
          </div>
        )}

        {done && (
          <div className="bg-slate-900/80 border border-emerald-500/30 rounded-3xl p-8 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
            <p className="text-white font-bold">Password set. Taking you into your facility…</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default FirstLoginPasswordChange;
