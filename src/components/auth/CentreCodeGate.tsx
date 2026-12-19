import { brandVars } from '../../lib/brand';
import React, { useState, useRef, useEffect } from 'react';
import { Building2, ArrowRight, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { isAppOnlyOn, isStandaloneDisplay, isDesktopBrowser } from '../portal/AppOnlyGate';

/**
 * Centre code gate: the FIRST screen before any sign-in. The access code is a
 * centre selector, not a secret: entering it looks the centre up and shows its
 * name so users know which centre they are entering, then the selected
 * centre's login page follows. The code never reveals any centre data.
 */
interface CentreCodeGateProps {
  onProceed: (code: string, centreName: string, centreId?: string, accent?: string, logoUrl?: string, welcomeImageUrl?: string) => void;
  onBack: () => void;
  // Bound mode: the installed facility app belongs to ONE facility, so its
  // gate is locked to that facility. The facility's name and logo show up
  // front (the centre is confirmed before the code is even asked for), and a
  // code that belongs to a different facility is refused.
  lockedCentre?: { centreId?: string; centreName: string; accent?: string; logoUrl?: string };
}

export const CentreCodeGate: React.FC<CentreCodeGateProps> = ({ onProceed, onBack, lockedCentre }) => {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [centre, setCentre] = useState<{ centreId?: string; centreName: string; suspended?: boolean; accentColor?: string; welcomeImageUrl?: string } | null>(null);
  const [pendingCode, setPendingCode] = useState('');
  // Batch 231: facilities that switched their access code off never gave out a
  // code, so the gate also opens by facility NAME; a facility that still
  // requires its code is sent back to the code box.
  const [nameMode, setNameMode] = useState(false);
  const [nameValue, setNameValue] = useState('');
  const [nameChecking, setNameChecking] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const codeRef = useRef<HTMLInputElement | null>(null);

  // The app-only check runs HERE, after the centre is confirmed and before the
  // login page: in a browser that cannot open the portals (phones, tablets and
  // every browser on the app-only rule) it sends the user straight to the app
  // install page instead. Desktop browsers are exempt: the admin portal opens
  // on the desktop web, so sign-in continues as usual there. Inside the
  // installed app the check passes and sign-in continues as usual.
  const handleContinue = async () => {
    if (!centre || centre.suspended || continuing) return;
    setContinuing(true);
    try {
      const appOnly = await isAppOnlyOn();
      if (appOnly && !isStandaloneDisplay() && !isDesktopBrowser()) {
        // The facility is already confirmed here: this code was just looked up
        // and matched. Hand it to the install page so the user never types the
        // access code twice; /app opens straight on the install step for this
        // facility, already branded.
        try {
          const slug = String(centre.centreName || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
          if (slug) {
            sessionStorage.setItem('tos:app-centre', JSON.stringify({
              slug,
              name: centre.centreName,
              logo: String(centre.logoUrl || ''),
              accent: String(centre.accentColor || ''),
            }));
            // This code is now the device's facility: drop any earlier signup's
            // branding so it can never win over the code just used.
            sessionStorage.removeItem('tos:signup-result');
          }
        } catch { /* storage unavailable: the install page asks for the code */ }
        window.location.href = '/app';
        return;
      }
    } catch { /* check unavailable: sign in as usual */ }
    setContinuing(false);
    onProceed(pendingCode, centre.centreName, centre.centreId, centre.accentColor, centre.logoUrl, centre.welcomeImageUrl);
  };

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  // Batch 80 follow-up: the field is UNCONTROLLED. A controlled value makes
  // the page re-render between keystrokes, and on a phone the keyboard's
  // in-flight input then lands wherever the re-render left the caret, so
  // digits arrived out of order. Reading the DOM value here, and rewriting it
  // only when a non-digit was stripped, keeps every keystroke exactly where
  // the typist put it.
  const handleCodeChange = () => {
    const raw = codeRef.current?.value ?? '';
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    if (clean !== raw && codeRef.current) codeRef.current.value = clean;
    setDigits(Array.from({ length: 6 }, (_, i) => clean[i] ?? ''));
    // Batch 80: typing always clears the error and never shakes the page.
    setError(null);
  };

  // Batch 80: with one input there is no per-digit focus dance, so paste,
  // backspace and fast typing all behave like an ordinary text box.
  const code = digits.join('');
  const isComplete = code.length === 6;
  // The next slot the typist is about to fill, highlighted so the field is
  // never a dark mystery on a phone.
  const activeIdx = centre ? -1 : digits.findIndex((d) => !d);

  const handleLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isComplete || checking) return;
    setChecking(true);
    setError(null);
    setCentre(null);
    try {
      const res = await fetch(`/api/public/centre-by-code?code=${encodeURIComponent(code)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'That code did not match any facility. Check it and try again.');
        return;
      }
      if (lockedCentre && data.centreId && lockedCentre.centreId && String(data.centreId) !== String(lockedCentre.centreId)) {
        setError('That access code is incorrect. Check it and try again, or reach out to your facility admin.');
        return;
      }
      setCentre(data);
      setPendingCode(code);
    } catch {
      setError('Could not look up that code. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  const handleNameLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (nameChecking) return;
    const name = nameValue.trim();
    if (name.length < 2) {
      setError("Enter your facility's name.");
      return;
    }
    setNameChecking(true);
    setError(null);
    setCentre(null);
    try {
      const res = await fetch(`/api/public/centre-by-name?name=${encodeURIComponent(name)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // A facility that still requires its access code answers requiresCode:
        // send the visitor back to the code box instead of pretending the
        // name was enough.
        if (data.requiresCode) {
          setNameMode(false);
        }
        setError(data.error || 'No facility found with that name. Check the spelling and try again.');
        return;
      }
      // The name path carries no code: the entry call goes out centre-only,
      // exactly like a door that skipped the gate.
      setPendingCode('');
      setCentre(data);
    } catch {
      setError('Could not look up that facility. Please try again.');
    } finally {
      setNameChecking(false);
    }
  };

  const reset = () => {
    setCentre(null);
    setPendingCode('');
    setDigits(['', '', '', '', '', '']);
    if (codeRef.current) codeRef.current.value = '';
    setError(null);
    setTimeout(() => codeRef.current?.focus(), 0);
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-950 p-4 relative overflow-hidden select-none" style={brandVars(centre?.accentColor || lockedCentre?.accent)}>
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[550px] h-[550px] bg-orange-600/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-80 h-80 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md bg-slate-900/90 border border-slate-800/80 rounded-3xl p-8 backdrop-blur-xl shadow-2xl relative z-10">
        <div className="flex flex-col items-center text-center mb-8">
          {/* Batch 67: the Tutorial OS mark belongs to the TOS-landing gate
              only. The facility app's own gate (lockedCentre) carries the
              facility's logo instead, or nothing. */}
          {!lockedCentre && (
            <img src="/tos-brand-icon.png" alt="Tutorial OS" className="w-16 h-16 rounded-2xl mb-4 shadow-lg" />
          )}
          {lockedCentre && lockedCentre.logoUrl ? (
            <img src={lockedCentre.logoUrl} alt="Facility logo" className="w-16 h-16 rounded-2xl mb-4 shadow-lg object-contain bg-white p-1.5" />
          ) : null}
          {lockedCentre ? (
            <>
              <h1 className="text-2xl font-black tracking-tight text-white mb-2">Facility access code</h1>
              {!centre && (
                <p className="text-sm text-slate-400 font-medium max-w-xs">
                  {nameMode
                    ? "Type your facility's name and we will take you straight to its sign-in page."
                    : 'Enter the 6-digit access code provided by your education facility.'}
                </p>
              )}
            </>
          ) : (
            <>
              <h1 className="text-2xl font-black tracking-tight text-white mb-2">Which facility?</h1>
              {!centre && (
                <p className="text-sm text-slate-400 font-medium max-w-xs">
                  {nameMode
                    ? "Type your facility's name and we will take you straight to its sign-in page."
                    : 'Enter the 6-digit access code provided by your education facility.'}
                </p>
              )}
            </>
          )}
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-3 text-rose-400 text-xs animate-shake">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <div className="leading-relaxed font-medium">{error}</div>
          </div>
        )}

        {!centre ? (
          nameMode && !lockedCentre ? (
            <form onSubmit={handleNameLookup} className="space-y-6">
              <input
                type="text"
                value={nameValue}
                onChange={(e) => { setNameValue(e.target.value); setError(null); }}
                placeholder="Your facility's name"
                aria-label="Facility name"
                autoFocus
                autoComplete="organization"
                autoCorrect="off"
                autoCapitalize="words"
                spellCheck={false}
                className="w-full py-4 px-4 rounded-2xl bg-slate-800 border border-slate-600 focus:border-orange-400 text-white text-base font-semibold outline-none"
              />
              <button
                type="submit"
                disabled={nameChecking || nameValue.trim().length < 2}
                className={`w-full py-4 rounded-2xl font-bold text-sm tracking-wide transition-all duration-200 flex items-center justify-center gap-2 shadow-lg
                  ${
                    nameValue.trim().length >= 2 && !nameChecking
                      ? 'bg-orange-600 hover:bg-orange-500 text-white shadow-orange-600/30 cursor-pointer active:scale-[0.98]'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
                  }`}
              >
                {nameChecking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>Looking up facility...</span>
                  </>
                ) : (
                  <>
                    <span>Find my facility</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => { setNameMode(false); setError(null); }}
                className="w-full text-xs text-slate-400 hover:text-slate-300 font-semibold transition-colors cursor-pointer"
              >
                I have an access code instead
              </button>
            </form>
          ) : (
          <form onSubmit={handleLookup} className="space-y-6">
            <div className="relative">
              {/* Batch 80: the boxes are display only; one invisible input
                  sits over them and takes every keystroke in order, so fast
                  typing, backspace and paste all land and the page never
                  jumps or shakes. */}
              <div className="flex justify-between items-center gap-2 sm:gap-3 py-2 pointer-events-none" aria-hidden="true">
                {digits.map((digit, idx) => (
                  <div
                    key={idx}
                    className={`w-12 h-14 sm:w-13 sm:h-16 text-center text-2xl font-black rounded-2xl border grid place-items-center transition-colors
                      ${
                        digit
                          ? 'border-orange-500 bg-orange-500/10 text-white shadow-lg shadow-orange-500/10'
                          : idx === activeIdx
                            ? 'border-orange-400 bg-orange-500/5 text-slate-300'
                            : 'border-slate-600 bg-slate-800 text-slate-500'
                      }`}
                  >
                    {digit}
                  </div>
                ))}
              </div>
              <input
                ref={codeRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                onChange={handleCodeChange}
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="Facility access code"
                className="absolute inset-0 w-full h-full opacity-0 cursor-text outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={!isComplete || checking}
              className={`w-full py-4 rounded-2xl font-bold text-sm tracking-wide transition-all duration-200 flex items-center justify-center gap-2 shadow-lg
                ${
                  isComplete && !checking
                    ? 'bg-orange-600 hover:bg-orange-500 text-white shadow-orange-600/30 cursor-pointer active:scale-[0.98]'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
                }`}
            >
              {checking ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Looking up facility...</span>
                </>
              ) : (
                <>
                  <span>Find my facility</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {!lockedCentre && (
              <button
                type="button"
                onClick={() => { setNameMode(true); setError(null); }}
                className="w-full text-xs text-slate-400 hover:text-slate-300 font-semibold transition-colors cursor-pointer"
              >
                My facility doesn't use a code
              </button>
            )}
          </form>
          )
        ) : (
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-slate-800/60 border border-slate-700/60 text-center">
              {centre.logoUrl ? (
                <img src={centre.logoUrl} alt="Facility logo" className="w-20 h-20 mx-auto rounded-2xl object-contain bg-white p-2 mb-3 shadow-lg" />
              ) : (
                <div className="w-20 h-20 mx-auto rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-400 mb-3">
                  <Building2 className="w-10 h-10" />
                </div>
              )}
              <p className="text-xs uppercase tracking-widest text-white font-bold mb-1">You are entering</p>
              <p className="text-3xl font-black text-white tracking-tight">{centre.centreName}</p>
              {centre.suspended && (
                <p className="text-xs text-amber-400 font-medium mt-2">
                  This facility is currently inactive. Contact the facility administration.
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={!!centre.suspended || continuing}
              onClick={handleContinue}
              className={`w-full py-4 rounded-2xl font-bold text-sm tracking-wide transition-all duration-200 flex items-center justify-center gap-2 shadow-lg
                ${
                  centre.suspended
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
                    : 'bg-orange-600 hover:bg-orange-500 text-white shadow-orange-600/30 cursor-pointer active:scale-[0.98]'
                }`}
            >
              {continuing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Checking...</span>
                </>
              ) : (
                <>
                  <span>Continue</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={reset}
              className="w-full text-xs text-slate-400 hover:text-slate-300 font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{nameMode ? 'Wrong facility? Change the name' : 'Wrong facility? Change the code'}</span>
            </button>
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-slate-800/80 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onBack} data-gate-back
            className="px-4 py-2 rounded-full border border-slate-600 text-slate-200 hover:text-white hover:border-slate-400 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5 rotate-180" />
            <span>Back to landing page</span>
          </button>
        </div>
      </div>
    </div>
  );
};
