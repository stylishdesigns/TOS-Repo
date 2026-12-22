import React from 'react';
import { BookOpen } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Launch splash (Nov 19): every facility app opens on its own brand color with
// the facility logo and name together, loading dots under the name, then hands
// straight to the dashboard. The resolved branding is remembered on the device,
// so the first paint already shows logo + name together instead of a logo-only
// screen that later changes into a second one.

interface LaunchBranding { centreId?: string; logo: string; name: string; accent: string; }

let memBranding: LaunchBranding | null = null;

// The branding the device already remembers for this facility. Shared so the
// app-only gate's loading screen paints the same facility-branded splash the
// real launch splash shows (no gray spinner flash in between).
export function readLaunchBranding(): LaunchBranding | null {
  if (memBranding) return memBranding;
  try {
    const raw = localStorage.getItem('tos:launch-brand');
    if (!raw) return null;
    const r = JSON.parse(raw);
    if (r && r.accent && (r.name || r.logo) && !/^#ea580c$/i.test(String(r.accent))) return r as LaunchBranding;
  } catch { /* private mode */ }
  return null;
}

const readPersisted = readLaunchBranding;

export function persist(b: LaunchBranding) {
  memBranding = b;
  try { localStorage.setItem('tos:launch-brand', JSON.stringify(b)); } catch { /* private mode */ }
}

function readableOn(hex: string): boolean {
  // true when dark text reads better on this background (light accent).
  const m = /^#([0-9a-fA-F]{6})$/.exec(String(hex || ''));
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

export function LaunchSplash({ tos, plain, neutral, persistOff, facility }: { tos?: boolean; plain?: boolean; neutral?: boolean; persistOff?: boolean; facility?: { centreName?: string; accent?: string; logoUrl?: string } | null } = {}) {
  // Safe context read: the landing pages render this splash outside the
  // AppProvider, so a missing provider must degrade to prop-driven branding,
  // never crash the page.
  let appCtx: any = null;
  try { appCtx = useApp() as any; } catch { appCtx = null; }
  const centreName = appCtx?.centreName;
  const activeCentre = appCtx?.activeCentre;
  const brandAccent = appCtx?.brandAccent;

  const branding = React.useMemo<LaunchBranding>(() => {
    // Start from what the device already knows (survives app cold starts), so
    // the splash is one steady screen from the first paint. The facility prop
    // (batch 67) wins when the caller already knows the facility: the bound
    // app paints its own splash from the lookup, first launch included.
    const base: LaunchBranding = (facility && /^#[0-9a-fA-F]{6}$/.test(String(facility.accent || '')))
      ? { centreId: '', logo: String(facility.logoUrl || ''), name: String(facility.centreName || ''), accent: String(facility.accent) }
      : (() => {
          // Batch 1036: the remembered brand dresses the splash with its name
          // and logo only, never its colour. A facility that changed its
          // colour left this memory holding the old one, and the splash must
          // not flash it before the live accent lands.
          const r = readPersisted();
          return r ? { centreId: r.centreId, logo: r.logo, name: r.name, accent: '' } : { logo: '', name: '', accent: '' };
        })();
    const next: LaunchBranding = {
      centreId: String(activeCentre?.id || '') || base.centreId,
      logo: String(activeCentre?.logoUrl || activeCentre?.branding?.logo || activeCentre?.branding?.logoUrl || '') || base.logo,
      name: String(centreName || activeCentre?.name || '') || base.name,
      accent: /^#[0-9a-fA-F]{6}$/.test(String(brandAccent || '')) ? String(brandAccent) : base.accent,
    };
    // Device fallback from the install flow, for a facility seen for the first
    // time on this device.
    if (!next.name && !next.logo) {
      try {
        const raw = sessionStorage.getItem('tos:signup-result');
        if (raw) {
          const r = JSON.parse(raw);
          next.logo = next.logo || String(r.logoUrl || r.logo || '');
          next.name = next.name || String(r.name || r.centreName || '');
          // Batch 1036: the install flow's remembered colour is history too;
          // only the live accent may colour the splash.
        }
      } catch { /* private mode */ }
    }
    // TOS orange is the Tutorial OS brand, never a facility's splash colour:
    // a facility that has not saved its own colour loads on the white
    // Tutorial OS wordmark splash instead.
    if (/^#ea580c$/i.test(String(next.accent))) next.accent = '';
    return next;
  }, [centreName, activeCentre, brandAccent, facility]);

  React.useEffect(() => {
    if (tos || persistOff) return;
    // Persist only a real facility colour: the TOS orange must never be
    // remembered as a facility brand on this device.
    if ((branding.name || branding.logo) && /^#[0-9a-fA-F]{6}$/.test(branding.accent) && !/^#ea580c$/i.test(branding.accent)) persist(branding);
  }, [branding, tos]);

  // No live colour yet means the splash is white: dark text and dots stay
  // visible, and the facility's name and logo carry the wait.
  const dark = !branding.accent || readableOn(branding.accent);

  // The facility app's pre-resolution loader (batch 66): on a device that
  // has not met this facility yet nothing is remembered, and the loader
  // that shows while the lookup runs must carry no branding at all. A
  // facility app never loads on the Tutorial OS wordmark.
  if (neutral || (plain && !branding.accent)) {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white" role="status" aria-label="Loading">
        <div className="flex items-center gap-2">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="w-2.5 h-2.5 rounded-full bg-slate-300"
              style={{ animation: `tosLaunchDot 1.05s cubic-bezier(.45,0,.55,1) ${i * 0.16}s infinite` }}
            />
          ))}
        </div>
        <style>{`@keyframes tosLaunchDot{0%,100%{transform:translateY(0) scale(.85);opacity:.35}40%{transform:translateY(-7px) scale(1.15);opacity:1}}`}</style>
      </div>
    );
  }

  // TOS mode: Tutorial OS's own surfaces (the TOS console, the landing door)
  // load on TOS's own white style, never on whatever facility this device
  // last visited. A facility door is never TOS mode: while its live colour
  // is still on the way the splash holds the facility's own name and logo on
  // white (batch 1036 follow-up) - Tutorial OS's loading screen must never
  // appear between a facility's boot and its colour.
  if (tos) {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white" role="status" aria-label="Loading">
        <div className="flex items-center gap-2.5">
          <span className="text-3xl font-black tracking-tight text-slate-900" style={{ fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" }}>Tutorial</span>
          <img src="/tos-brand-icon.png" alt="Tutorial OS" className="w-9 h-9 rounded-xl" style={{ animation: 'boot-pop 1.6s ease-in-out infinite' }} />
          <span className="text-3xl font-black tracking-tight text-slate-900" style={{ fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" }}>OS</span>
        </div>
        <div className="mt-6 flex items-center gap-2">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="w-2.5 h-2.5 rounded-full bg-slate-400"
              style={{ animation: `tosLaunchDot 1.05s cubic-bezier(.45,0,.55,1) ${i * 0.16}s infinite` }}
            />
          ))}
        </div>
        <style>{`@keyframes tosLaunchDot{0%,100%{transform:translateY(0) scale(.85);opacity:.35}40%{transform:translateY(-7px) scale(1.15);opacity:1}}@keyframes boot-pop{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}`}</style>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
      style={{ backgroundColor: branding.accent || '#ffffff' }}
      role="status"
      aria-label="Loading"
    >
      <div className="w-28 h-28 rounded-3xl bg-white shadow-lg flex items-center justify-center overflow-hidden">
        {branding.logo ? (
          <img src={branding.logo} alt="" className="w-full h-full object-cover rounded-3xl" />
        ) : (
          <BookOpen className="w-12 h-12 text-slate-800" strokeWidth={1.75} />
        )}
      </div>
      {branding.name && (
        <p
          className={`mt-6 text-3xl font-black tracking-tight px-6 text-center leading-tight ${dark ? 'text-slate-900' : 'text-white'}`}
          style={dark ? undefined : { textShadow: '0 1px 12px rgba(0,0,0,0.18)' }}
        >
          {branding.name}
        </p>
      )}
      <div className="mt-6 flex items-center gap-2">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={`w-2.5 h-2.5 rounded-full ${dark ? 'bg-slate-900' : 'bg-white'}`}
            style={{ animation: `tosLaunchDot 1.05s cubic-bezier(.45,0,.55,1) ${i * 0.16}s infinite` }}
          />
        ))}
      </div>
      <style>{`@keyframes tosLaunchDot{0%,100%{transform:translateY(0) scale(.85);opacity:.35}40%{transform:translateY(-7px) scale(1.15);opacity:1}}`}</style>
    </div>
  );
}
