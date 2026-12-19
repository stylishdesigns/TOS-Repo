// Batch 324: the Branches section, rebuilt to the owner's 14 Dec 2026 design
// (the approved mockup sheet). Every branch is its own independent centre:
// its own students, tutors, fees, chats, name, logo and colour. The section
// lives in the admin sidebar under SETTINGS, but only shows at all when the
// TOS admin has granted that facility branch creation (batch 325); inside,
// roleAccess still limits it to Super Admin and Facility Admin. The owner adds a branch with four fields:
// name, address, logo and accent colour; every new branch starts on the Free
// Facility plan on the facility's existing subdomain. Records that carry no
// branch tag belong to the oldest branch, so the first branch a facility adds
// becomes home for everyone the facility already has.
import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Branch } from '../../types';
import { shrinkImage } from '../../lib/shrinkImage';
import { ACCENTS } from '../../landing/landingContent';
import {
  Building2,
  Plus,
  Pencil,
  X,
  MapPin,
  ImagePlus,
  Trash2,
  Loader2,
} from 'lucide-react';

const planLabel = (plan?: string) =>
  !plan || plan === 'free' ? 'Free Facility' : plan === 'basic' ? 'Basic Facility' : 'Pro Facility';

const planTone = (plan?: string) =>
  !plan || plan === 'free' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700';

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'B';

export const BranchesManager: React.FC = () => {
  const { branches, addBranch, updateBranch, students, tutors, addToast, brandAccent, centreBranchCreation, activateBranches } = useApp();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [form, setForm] = useState({ name: '', address: '' });
  const [accent, setAccent] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const [activating, setActivating] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // Batch 325: activation turns the facility's current setup into branch one.
  const activateNow = async () => {
    if (activating) return;
    setActivating(true);
    try { await activateBranches(); } finally { setActivating(false); }
  };

  // The oldest branch (earliest createdAt) is the default home of every
  // record that carries no branch tag.
  const defaultBranchId = useMemo(() => {
    if (branches.length === 0) return '';
    let best = branches[0];
    for (const b of branches) {
      const t = b.createdAt || 0;
      const bt = best.createdAt || 0;
      if (t && (!bt || t < bt)) best = b;
    }
    return best.id;
  }, [branches]);

  const counts = useMemo(() => {
    const studentCounts: Record<string, number> = {};
    const tutorCounts: Record<string, number> = {};
    const bump = (map: Record<string, number>, id?: string | null) => {
      const key = id || defaultBranchId;
      if (!key) return;
      map[key] = (map[key] || 0) + 1;
    };
    students.forEach((s) => bump(studentCounts, s.branchId));
    tutors.forEach((t) => bump(tutorCounts, (t as unknown as { branchId?: string }).branchId));
    return { studentCounts, tutorCounts };
  }, [students, tutors, defaultBranchId]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', address: '' });
    setAccent(brandAccent || ACCENTS[2]);
    setLogoUrl('');
    setModalOpen(true);
  };

  const openEdit = (b: Branch) => {
    setEditing(b);
    setForm({ name: b.name, address: b.address || '' });
    setAccent(b.accent || brandAccent || ACCENTS[2]);
    setLogoUrl(b.logoUrl || '');
    setModalOpen(true);
  };

  const pickLogo = async (file?: File | null) => {
    if (!file) return;
    setLogoBusy(true);
    try {
      setLogoUrl(await shrinkImage(file, 320));
    } catch {
      addToast({ type: 'error', title: 'Logo', description: 'The picture could not be read.' });
    }
    setLogoBusy(false);
  };

  const submit = async () => {
    const name = form.name.trim();
    if (!name) {
      addToast({ type: 'error', title: 'Branch name', description: 'Give the branch a name first.' });
      return;
    }
    if (accent && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accent.trim())) {
      addToast({ type: 'error', title: 'Accent colour', description: 'Use a colour like #0284C7.' });
      return;
    }
    const payload = { name, address: form.address.trim(), accent: accent.trim(), logoUrl };
    if (editing) await updateBranch(editing.id, payload);
    else await addBranch(payload);
    setModalOpen(false);
  };

  const isAdd = !editing;
  const empty = branches.length === 0;
  const primary = brandAccent || '#EA580C';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Branches</h1>
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-1">
            Each branch runs independently, with its own plan
          </p>
        </div>
        {!empty && (
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-md transition-all hover:opacity-90"
            style={{ background: primary }}
          >
            <Plus className="w-4 h-4" /> Add branch
          </button>
        )}
      </div>

      {!centreBranchCreation ? (
        <div className="bg-white p-8 rounded-xl border border-slate-200/90 shadow-xs text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center bg-slate-100">
            <Building2 className="w-6 h-6 text-slate-400" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 mt-4">Branch creation is not enabled</h2>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">
            Branch creation is granted per facility by TOS, on the facility's request. Ask TOS to enable it for
            your facility; this section appears the moment it is granted and closes the moment it is removed.
          </p>
        </div>
      ) : empty ? (
        <div className="bg-white p-8 rounded-xl border border-slate-200/90 shadow-xs text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center" style={{ background: `${primary}1a` }}>
            <Building2 className="w-6 h-6" style={{ color: primary }} />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 mt-4">Activate branch creation</h2>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">
            Activating turns your facility's current setup into branch one. Your students, tutors and settings
            stay exactly where they are. Once it is active you can add more branches, and each branch keeps its
            own students, tutors, fees, chats, name, logo and plan.
          </p>
          <button
            onClick={activateNow}
            disabled={activating}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-md transition-all hover:opacity-90 disabled:opacity-60"
            style={{ background: primary }}
          >
            {activating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Activate branch creation
          </button>
        </div>
) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {branches.map((b) => (
            <div key={b.id} className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-xs">
              <div className="flex items-center gap-3">
                {b.logoUrl ? (
                  <img src={b.logoUrl} alt={b.name} className="w-11 h-11 rounded-lg object-cover" />
                ) : (
                  <div
                    className="w-11 h-11 rounded-lg flex items-center justify-center text-white font-black text-sm shrink-0"
                    style={{ background: b.accent || primary }}
                  >
                    {initialsOf(b.name)}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm truncate">{b.name}</h3>
                  {b.id === defaultBranchId && (
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Home branch</span>
                  )}
                </div>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-slate-500 mt-3">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{b.address || 'No address yet'}</span>
              </p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${planTone(b.plan)}`}>{planLabel(b.plan)}</span>
                <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                  {counts.studentCounts[b.id] || 0} students
                </span>
                <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                  {counts.tutorCounts[b.id] || 0} staff
                </span>
              </div>
              <div className="flex gap-2 mt-4">
                <button
                  onClick={() => openEdit(b)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white transition-all hover:opacity-90"
                  style={{ background: primary }}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </button>
              </div>
            </div>
          ))}
          <button
            onClick={openAdd}
            className="p-5 rounded-xl border border-dashed border-slate-300 text-slate-400 hover:text-slate-600 hover:border-slate-400 transition-all flex flex-col items-center justify-center min-h-[190px]"
          >
            <Plus className="w-6 h-6" />
            <span className="text-sm font-bold text-slate-600 mt-2">Add a branch</span>
            <span className="text-[11px] text-slate-400 mt-1">Starts on the Free plan</span>
          </button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-base">{isAdd ? 'Add a branch' : 'Edit branch'}</h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <label className="block text-xs font-bold text-slate-500 mt-5 mb-1.5">Branch name</label>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Branch 1 · Ikorodu"
              className="w-full border border-slate-200 rounded-lg px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400"
            />

            <label className="block text-xs font-bold text-slate-500 mt-4 mb-1.5">Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street address of this branch"
              className="w-full border border-slate-200 rounded-lg px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-400"
            />

            <label className="block text-xs font-bold text-slate-500 mt-4 mb-1.5">Logo</label>
            {logoUrl ? (
              <div className="flex items-center gap-3">
                <img src={logoUrl} alt="Branch logo" className="w-14 h-14 rounded-lg object-cover border border-slate-200" />
                <button
                  onClick={() => { setLogoUrl(''); if (logoInputRef.current) logoInputRef.current.value = ''; }}
                  className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </div>
            ) : (
              <button
                onClick={() => logoInputRef.current?.click()}
                disabled={logoBusy}
                className="w-full border-[1.5px] border-dashed border-slate-300 rounded-lg h-16 flex flex-col items-center justify-center text-slate-400 hover:border-slate-400 transition-all"
              >
                <ImagePlus className="w-5 h-5" />
                <span className="text-[11px] mt-1">{logoBusy ? 'Reading picture…' : 'Tap to upload the branch logo'}</span>
              </button>
            )}
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => pickLogo(e.target.files?.[0])}
            />

            <label className="block text-xs font-bold text-slate-500 mt-4 mb-2">Accent colour</label>
            <div className="flex flex-wrap gap-2 items-center">
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  onClick={() => setAccent(c)}
                  className="w-8 h-8 rounded-lg transition-all shrink-0"
                  style={{ background: c, boxShadow: accent === c ? `0 0 0 2px #fff, 0 0 0 4px ${c}` : 'none' }}
                  aria-label={`Accent ${c}`}
                />
              ))}
              <input
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                placeholder="#0284C7"
                className="w-24 border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-800 outline-none focus:border-slate-400"
              />
            </div>

            {isAdd && (
              <div className="bg-sky-50 border border-sky-200 rounded-lg px-3 py-2.5 mt-5 text-[11px] text-sky-800 leading-relaxed">
                New branches start on the <span className="font-bold">Free Facility</span> plan, on this facility's existing subdomain.
              </div>
            )}

            <button
              onClick={submit}
              className="w-full mt-5 py-3 rounded-xl text-sm font-bold text-white transition-all hover:opacity-90"
              style={{ background: primary }}
            >
              {isAdd ? 'Create branch' : 'Save changes'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
