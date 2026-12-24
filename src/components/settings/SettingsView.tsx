import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { AccessCodeSettings } from './AccessCodeSettings';
import { DEFAULT_FACILITY_POLICY } from '../../lib/facilityPolicy';
import { WebsiteLanding } from '../dashboard/WebsiteLanding';
import { ACCENTS } from '../../landing/landingContent';
import { ModernSelect } from '../ui/ModernSelect';
import { shrinkImage } from '../../lib/shrinkImage';
// Batch 249: the shared map between facility exam programmes and the bank's examType values.
import { loadExamRegistry, registrySubjectsForExam } from '../../lib/examRegistryClient';
import {
  User,
  Shield,
  KeyRound,
  Laptop,
  CheckCircle2,
  Building,
  Save,
  Phone,
  Mail,
  Lock,
  Globe,
  Bell,
  Eye,
  EyeOff,
  LogOut,
  Sparkles,
  Plus,
  Calendar,
  X,
  ImagePlus,
  RefreshCw,
  ChevronDown,
  Check,
} from 'lucide-react';

export const SettingsView: React.FC<{ mode?: 'profile' | 'facility' }> = ({ mode = 'profile' }) => {
  const { settings, updateSettings, addToast, authMethod, activeUser, activeCentre, renameActiveCentre, updateAdmin, uploadCentreImage, getCentreSessions, revokeCentreSession, getCentreLogo, saveCentreLogo, getCentreWelcomeImage, saveCentreWelcomeImage, activeCentreId, applyBrandAccent, programmes, addProgramme, updateProgramme, subjects, addSubject } = useApp();

  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'sessions'>('profile');
  // Facility mode shows two panels: the facility's identity settings and
  // the website landing page editor, picked with a toggle up top.
  const [facilityView, setFacilityView] = useState<'facility' | 'landing'>('facility');

  // Sync active tab if security is forbidden
  React.useEffect(() => {
    if (activeTab === 'security' && authMethod === 'google') {
      setActiveTab('profile');
    }
  }, [activeTab, authMethod]);

  // ---- Facility logo: one image feeding the facility landing page and the
  // app icon families see when they install. Upload, replace and remove live
  // here.
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [centreLogo, setCentreLogo] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  React.useEffect(() => {
    if (mode !== 'facility' || !activeCentreId) return;
    getCentreLogo().then(setCentreLogo).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeCentreId]);
  const handleLogoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file: File | undefined = (e.target.files || [])[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      addToast({ type: 'error', title: 'Unsupported Image', description: `${file.name} is not a PNG, JPG or WebP picture.` });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      addToast({ type: 'error', title: 'Logo Too Large', description: 'The logo can be up to 2 MB. Choose a smaller picture.' });
      return;
    }
    try {
      setLogoBusy(true);
      const dataUrl = await readFileAsDataUrl(file);
      const url = await saveCentreLogo(dataUrl);
      setCentreLogo(url);
      addToast({ type: 'success', title: 'Logo Updated', description: 'Your facility logo is live on the landing page and the app install page.' });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Upload Failed', description: err?.message || 'The logo could not be uploaded. Please try again.' });
    } finally {
      setLogoBusy(false);
    }
  };
  const handleLogoRemove = async () => {
    try {
      setLogoBusy(true);
      await saveCentreLogo('');
      setCentreLogo('');
      addToast({ type: 'success', title: 'Logo Removed', description: 'Your facility name will show in place of a logo.' });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Remove Failed', description: err?.message || 'The logo could not be removed. Please try again.' });
    } finally {
      setLogoBusy(false);
    }
  };

  // ---- Accent colour: one colour for the whole facility. Saving here moves
  // the account accent AND the website landing page accent together, so the
  // landing page, portals, login page, install page and app theme all agree.
  const [accent, setAccent] = useState('');
  const [accentDraft, setAccentDraft] = useState('');
  const [accentBusy, setAccentBusy] = useState(false);
  // Facility policy (batch 143): the editor seeds with the saved text, else
  // the shared default, once the centre record is in.
  const [policyDraft, setPolicyDraft] = useState<string | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [savingAll, setSavingAll] = useState(false); // batch 217: the one Save button in the Facility Identity card
  useEffect(() => {
    if (policyDraft === null && activeCentre) {
      setPolicyDraft(String(activeCentre.facilityPolicy || DEFAULT_FACILITY_POLICY));
    }
  }, [activeCentre, policyDraft]);
  React.useEffect(() => {
    if (mode !== 'facility' || !activeCentreId) return;
    fetch('/api/centre/landing').then((r) => (r.ok ? r.json() : null)).then((d) => {
      const a = String(d?.content?.accent || '');
      if (/^#[0-9a-fA-F]{6}$/i.test(a)) {
        setAccent(a.toUpperCase());
        setAccentDraft(a.toUpperCase());
      }
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeCentreId]);
  // Batch 217: the per-card Save colour button is gone; the accent colour now
  // saves through the one Save button in the Facility Identity card. Runs
  // silently and returns an error message, or null when the part saved fine.
  const saveAccentSilent = async (): Promise<string | null> => {
    // Untouched picker (or the colour already live): nothing to save.
    if (!accentDraft || accentDraft.toUpperCase() === String(accent).toUpperCase()) return null;
    if (!/^#[0-9a-fA-F]{6}$/i.test(accentDraft)) return 'Choose a preset or a custom colour before saving.';
    try {
      setAccentBusy(true);
      const r = await fetch('/api/centre/branding-accent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accent: accentDraft }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || d?.error) throw new Error(d?.error || 'The colour could not be saved. Please try again.');
      const saved = String(d.accent || accentDraft).toUpperCase();
      setAccent(saved);
      setAccentDraft(saved);
      // Batch 222: the new colour paints immediately, no page refresh needed.
      applyBrandAccent(saved);
      return null;
    } catch (err: any) {
      return err?.message || 'The colour could not be saved. Please try again.';
    } finally {
      setAccentBusy(false);
    }
  };

  // Batch 217: the per-card Save policy button is gone; the policy now saves
  // through the one Save button in the Facility Identity card. Runs silently
  // and returns an error message, or null when the part saved fine.
  const savePolicySilent = async (): Promise<string | null> => {
    try {
      setPolicyBusy(true);
      const r = await fetch('/api/centre/facility-policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ policy: policyDraft ?? '' }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || d?.error) throw new Error(d?.error || 'The policy could not be saved. Please try again.');
      const saved = String(d.facilityPolicy ?? '');
      setPolicyDraft(saved || DEFAULT_FACILITY_POLICY);
      return null;
    } catch (err: any) {
      return err?.message || 'The policy could not be saved. Please try again.';
    } finally {
      setPolicyBusy(false);
    }
  };

  // Batch 1046: the facility name the portals show lives on the centre
  // document, not in settings. The one Save button sends a changed name to
  // the server the same way the accent colour goes, paints it locally at
  // once, and the live centre listener carries it to every surface.
  const saveCentreNameSilent = async (): Promise<string | null> => {
    const wanted = (centreForm.centreName || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const current = String(activeCentre?.name || '').replace(/\s+/g, ' ').trim();
    if (!wanted || wanted === current) return null;
    try {
      const r = await fetch('/api/centre/name', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: wanted }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || d?.error) throw new Error(d?.error || 'The facility name could not be saved. Please try again.');
      renameActiveCentre(String(d?.name || wanted));
      return null;
    } catch (err: any) {
      return err?.message || 'The facility name could not be saved. Please try again.';
    }
  };

  // ---- Welcome image: the picture families see when the installed app opens
  // before they sign in. Upload, replace and remove, like the logo above; up
  // to 4 MB so phone photos work.
  const welcomeInputRef = useRef<HTMLInputElement>(null);
  const [centreWelcome, setCentreWelcome] = useState('');
  const [welcomeBusy, setWelcomeBusy] = useState(false);
  React.useEffect(() => {
    if (mode !== 'facility' || !activeCentreId) return;
    getCentreWelcomeImage().then(setCentreWelcome).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeCentreId]);
  const handleWelcomePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file: File | undefined = (e.target.files || [])[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      addToast({ type: 'error', title: 'Unsupported Image', description: `${file.name} is not a PNG, JPG or WebP picture.` });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      addToast({ type: 'error', title: 'Image Too Large', description: 'The welcome image can be up to 4 MB. Choose a smaller picture.' });
      return;
    }
    try {
      setWelcomeBusy(true);
      const dataUrl = await readFileAsDataUrl(file);
      const url = await saveCentreWelcomeImage(dataUrl);
      setCentreWelcome(url);
      addToast({ type: 'success', title: 'Welcome Image Updated', description: 'The new image shows when the app opens before sign-in.' });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Upload Failed', description: err?.message || 'The welcome image could not be uploaded. Please try again.' });
    } finally {
      setWelcomeBusy(false);
    }
  };
  const handleWelcomeRemove = async () => {
    try {
      setWelcomeBusy(true);
      await saveCentreWelcomeImage('');
      setCentreWelcome('');
      addToast({ type: 'success', title: 'Welcome Image Removed', description: 'The default students image shows again.' });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Remove Failed', description: err?.message || 'The welcome image could not be removed. Please try again.' });
    } finally {
      setWelcomeBusy(false);
    }
  };

  // Profile Form state
  const [firstName, setFirstName] = useState(activeUser?.name?.split(' ')[0] || '');
  const [lastName, setLastName] = useState(activeUser?.name?.split(' ').slice(1).join(' ') || '');
  const [email, setEmail] = useState(activeUser?.email || '');
  const [phone, setPhone] = useState(activeUser?.phone || '');
  const [jobTitle, setJobTitle] = useState(activeUser?.jobTitle || '');
  const [department, setDepartment] = useState(activeUser?.department || '');

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Centre Configuration state
  const [centreForm, setCentreForm] = useState({
    centreName: settings.centreName || activeCentre?.name || '',
    tagline: settings.tagline,
    academicSession: settings.academicSession,
    currencySymbol: settings.currencySymbol,
    address: settings.address || activeCentre?.address || '',
    state: settings.state,
    phone: settings.phone,
    email: settings.email,
    whatsapp: settings.whatsappNumber || settings.whatsapp || '',
    smsNotifications: settings.smsNotifications,
    emailNotifications: settings.emailNotifications,
  });

  // The centre official name submitted at creation prefills the field.
  React.useEffect(() => {
    if (activeCentre?.name && !centreForm.centreName) {
      const official = activeCentre.name;
      setCentreForm((f) => ({ ...f, centreName: official }));
    }
    // The main campus address entered at onboarding prefills the settings
    // field, so the owner never types it a second time (batch 74).
    if (activeCentre?.address && !centreForm.address) {
      const onboardAddress = activeCentre.address;
      setCentreForm((f) => ({ ...f, address: onboardAddress }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCentre]);

  const [showAddSessionModal, setShowAddSessionModal] = useState(false);
  const [newSessionName, setNewSessionName] = useState('');

  // ---- Profile photo: uploaded to Cloudinary through the server, saved on the admin record.
  const [photoUrl, setPhotoUrl] = useState(activeUser?.photoUrl || '');
  // Batch 283: the upload control's busy flag and hidden file input, and the
  // picture staying in step with the admin record.
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    setPhotoUrl(activeUser?.photoUrl || activeUser?.avatar || '');
  }, [activeUser?.id, activeUser?.photoUrl, activeUser?.avatar]);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  // ---- Session expiry: this account decides how long a login lasts.
  const [expiryDays, setExpiryDays] = useState<number>(activeUser?.sessionExpiryDays ?? 0);
  React.useEffect(() => {
    setExpiryDays(activeUser?.sessionExpiryDays ?? 0);
  }, [activeUser?.id, activeUser?.sessionExpiryDays]);
  const handleExpiryChange = (days: number) => {
    setExpiryDays(days);
    if (activeUser) updateAdmin(activeUser.id, { sessionExpiryDays: days });
  };

  // ---- Real active sessions: every device signed into this account.
  type SessionRow = { id: string; device: string; ip: string; loginAt: number; lastActiveAt: number; current: boolean; revoked: boolean };
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const timeAgo = (ts: number) => {
    if (!ts) return 'unknown';
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return `${days}d ago`;
  };
  const loadSessions = async () => {
    setSessionsLoading(true);
    try {
      const rows = await getCentreSessions();
      setSessions(rows);
    } catch (err: any) {
      addToast({ type: 'error', title: 'Could Not Load Sessions', description: err?.message || 'Please try again.' });
      setSessions([]);
    } finally {
      setSessionsLoading(false);
    }
  };
  React.useEffect(() => {
    if (activeTab === 'sessions') loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);
  const handleRevokeSession = async (id: string) => {
    try {
      await revokeCentreSession(id);
      addToast({ type: 'info', title: 'Session Revoked', description: 'That device signs out the next time it checks in.' });
      loadSessions();
    } catch (err: any) {
      addToast({ type: 'error', title: 'Revoke Failed', description: err?.message || 'Please try again.' });
    }
  };


  // Batch 283: upload a new profile picture. The server hands over the media
  // host details; the picture is shrunk on the device first, and the saved URL
  // lands on the admin record as avatar and photoUrl, the two fields the chat
  // and status routes read for staff.
  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || !activeUser) return;
    if (!file.type.startsWith('image/')) {
      addToast({ type: 'error', title: 'Unsupported Image', description: 'Choose a PNG, JPG or WebP picture.' });
      return;
    }
    setAvatarBusy(true);
    try {
      const res = await fetch('/api/admin/profile/upload-config', { method: 'POST' });
      const cfg = await res.json().catch(() => null);
      if (!res.ok || !cfg?.ok || !cfg?.cloud || !cfg?.preset) throw new Error(String(cfg?.error || 'Picture hosting is not set up on this deployment yet.'));
      const dataUrl = await shrinkImage(file, 640);
      const form = new FormData();
      form.append('file', dataUrl);
      form.append('upload_preset', String(cfg.preset));
      form.append('folder', String(cfg.folder || 'tos/avatar'));
      const up = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(String(cfg.cloud))}/image/upload`, { method: 'POST', body: form });
      const j: any = await up.json().catch(() => null);
      if (!j?.secure_url) throw new Error(String(j?.error?.message || 'The picture could not be uploaded. Try again.'));
      const url = String(j.secure_url);
      setPhotoUrl(url);
      updateAdmin(activeUser.id, { avatar: url, photoUrl: url });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Upload Failed', description: err?.message || 'The picture could not be uploaded. Please try again.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleUpdateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUser) return;
    const fullName = `${firstName} ${lastName}`.trim();
    if (!fullName) {
      addToast({ type: 'error', title: 'Name Required', description: 'Enter your first and last name.' });
      return;
    }
    updateAdmin(activeUser.id, { name: fullName, phone, jobTitle, department });
  };

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      addToast({
        type: 'error',
        title: 'Password Too Short',
        description: 'New password must be at least 8 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      addToast({
        type: 'error',
        title: 'Mismatch',
        description: 'New password and confirmation do not match.',
      });
      return;
    }

    addToast({
      type: 'success',
      title: 'Password Updated',
      description: 'Your system administrator password has been updated.',
    });
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  // Batch 249: Exam Programmes live under Facility Identity. Batch 1044 user
  // ruling: WAEC and NECO are separate examinations for facilities, so the
  // settings picker lists every registry exam on its own row (the one merged
  // unit stays TOS-bank-only). regPicks are the ticked rows, seeded once from
  // the facility's own programmes so existing picks show as ticked.
  const [regDocs, setRegDocs] = useState<any[]>([]);
  const [regPicks, setRegPicks] = useState<string[]>([]);
  // Batch 936 user ruling: the exam programme pick is a dropdown, closed by
  // default; the admin opens it and ticks what the facility runs.
  const [examPickerOpen, setExamPickerOpen] = useState(false);
  const regSeededRef = useRef(false);
  const regRows = useMemo(
    () =>
      (regDocs || [])
        .map((e: any) => ({
          name: String(e?.name || '').trim(),
          subjects: Array.isArray(e?.subjects) ? e.subjects : [],
        }))
        .filter((r: { name: string }) => r.name),
    [regDocs]
  );
  useEffect(() => {
    loadExamRegistry()
      .then((list: any[]) => setRegDocs(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (regSeededRef.current || regRows.length === 0 || programmes.length === 0) return;
    regSeededRef.current = true;
    const names = regRows.map((r: any) => r.name);
    const picks: string[] = [];
    programmes.forEach((p: any) => {
      if (p.status === 'Archived') return;
      const n = String(p.name || '');
      // A legacy merged programme (created before batch 1044) ticks both rows.
      if (n === 'WAEC & NECO') {
        if (names.includes('WAEC') && !picks.includes('WAEC')) picks.push('WAEC');
        if (names.includes('NECO') && !picks.includes('NECO')) picks.push('NECO');
        return;
      }
      if (names.includes(n) && !picks.includes(n)) picks.push(n);
    });
    setRegPicks(picks);
  }, [regRows, programmes]);

  // Batch 249: the Exam Programmes block saves with the one Facility Identity
  // Save button (no separate toast). A ticked registry programme is created
  // when the facility has none under that name, its registry subjects are
  // added to the facility subjects, and an unticked one archives. Batch 1044:
  // WAEC and NECO save as separate programmes; a legacy merged programme
  // counts as existing for both rows and archives only when both are dropped.
  const saveExamProgrammes = async (): Promise<string | null> => {
    try {
      const jobs: Promise<unknown>[] = [];
      const archiveIds = new Set<string>();
      for (const r of regRows) {
        const wanted = regPicks.includes(r.name);
        const isExamPair = r.name === 'WAEC' || r.name === 'NECO';
        const other = r.name === 'WAEC' ? 'NECO' : 'WAEC';
        const existing = programmes.filter((p: any) => {
          const n = String(p.name || '');
          return p.status !== 'Archived' && (n === r.name || (isExamPair && n === 'WAEC & NECO'));
        });
        if (wanted) {
          if (existing.length === 0) {
            jobs.push(
              Promise.resolve(
                addProgramme({
                  name: r.name,
                  code: r.name,
                  description: '',
                  subjects: [],
                  fee: 0,
                  duration: '',
                  startDate: '',
                  endDate: '',
                  status: 'Active',
                  category: r.name as any,
                })
              )
            );
          }
          for (const sub of registrySubjectsForExam(regDocs, r.name)) {
            if (!subjects.some((s: any) => String(s.name || '').trim().toUpperCase() === sub)) {
              // Batch 282: silent - the one Facility Settings Saved toast
              // below confirms the save; per-subject pop-ups never stack here.
              jobs.push(Promise.resolve(addSubject({ name: sub, department: 'General', description: '' }, { silent: true })));
            }
          }
        } else if (existing.length > 0) {
          existing.forEach((p: any) => {
            // A legacy merged programme keeps riding whichever row is still
            // ticked; it archives only when both WAEC and NECO are dropped.
            if (String(p.name || '') === 'WAEC & NECO' && regPicks.includes(other)) return;
            archiveIds.add(p.id);
          });
        }
      }
      archiveIds.forEach((id: string) => jobs.push(Promise.resolve(updateProgramme(id, { status: 'Archived' }))));
      await Promise.allSettled(jobs);
      return null;
    } catch (e) {
      return 'exam programmes';
    }
  };

  // Batch 217: ONE Save button for the whole facility settings section. It
  // saves the identity fields, the accent colour and the facility policy
  // together; the per-card Save buttons were removed.
  const handleSaveCentreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    // The WhatsApp number is compulsory and must be exactly 11 digits
    // (batch 74): the save is refused until it is.
    if ((centreForm.whatsapp || '').replace(/\D/g, '').length !== 11) {
      addToast({
        type: 'error',
        title: 'WhatsApp number required',
        description: 'The WhatsApp number must be exactly 11 digits.',
      });
      return;
    }
    setSavingAll(true);
    try {
      updateSettings({
        centreName: centreForm.centreName,
        tagline: centreForm.tagline,
        academicSession: centreForm.academicSession,
        currencySymbol: centreForm.currencySymbol,
        address: centreForm.address,
        state: centreForm.state,
        phone: centreForm.phone,
        email: centreForm.email,
        whatsapp: centreForm.whatsapp,
        whatsappNumber: centreForm.whatsapp,
        smsNotifications: centreForm.smsNotifications,
        emailNotifications: centreForm.emailNotifications,
      }, { silent: true });

      const nameError = await saveCentreNameSilent();
      const accentError = await saveAccentSilent();
      const policyError = await savePolicySilent();
      const progError = await saveExamProgrammes();
      const firstError = nameError || accentError || policyError || progError;
      if (firstError) {
        addToast({ type: 'error', title: 'Partly Saved', description: `The facility details saved, but the rest did not: ${firstError}` });
        return;
      }
      addToast({
        type: 'success',
        title: 'Facility Settings Saved',
        description: 'Identity details, accent colour and facility policy updated.',
      });
    } finally {
      setSavingAll(false);
    }
  };

  const handleAddNewSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionName.trim()) return;
    const currentSessions = settings.academicSessions || [];
    if (!currentSessions.includes(newSessionName.trim())) {
      const updated = [newSessionName.trim(), ...currentSessions];
      updateSettings({ academicSessions: updated, academicSession: newSessionName.trim() }, { silent: true });
      setCentreForm(prev => ({ ...prev, academicSession: newSessionName.trim() }));
      addToast({
        type: 'success',
        title: 'Session Created',
        description: `${newSessionName} is now the active academic session.`,
      });
    }
    setNewSessionName('');
    setShowAddSessionModal(false);
  };

  return (
    <div id="system-settings-page" className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto animate-in fade-in duration-200">
      {/* Top Banner Card: only on the Profile page; the facility page shows facility things */}
      {mode === 'profile' && (
      <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          {photoUrl ? (
            <img src={photoUrl} alt={activeUser?.name || 'Administrator'} className="w-13 h-13 rounded-xl object-cover shrink-0 border border-orange-200" />
          ) : (
            <div className="w-13 h-13 rounded-xl bg-orange-100 text-orange-600 font-black text-xl flex items-center justify-center shrink-0 border border-orange-200">
              {firstName[0]}
              {lastName[0]}
            </div>
          )}
          <div>
            <div className="flex items-center space-x-2.5">
              <h2 className="text-xl font-bold text-slate-900">
                {activeUser?.name || 'Admin'}
              </h2>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                {activeUser?.role || 'Administrator'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold text-slate-900 mt-1">
              <span className="flex items-center space-x-1">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                <span>{activeUser?.email || ''}</span>
              </span>
              <span>•</span>
              <span className="flex items-center space-x-1">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>{activeUser?.phone || 'No phone set'}</span>
              </span>
              <span>•</span>
              <span className="text-slate-600 font-medium">{activeUser?.department || 'General'}</span>
            </div>
          </div>
        </div>

        <div className="text-right self-start md:self-auto">
          <span className="text-xs text-slate-400 block">Current Academic Session</span>
          <span className="text-sm font-bold text-slate-800">{settings.academicSession}</span>
        </div>
      </div>
      )}

      {/* Tabs: only on the Profile page */}
      {mode === 'profile' && (
      <div className="flex items-center space-x-1.5 bg-slate-100/80 p-1.5 rounded-xl border border-slate-200/80 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('profile')}
          className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap flex items-center space-x-2 ${
            activeTab === 'profile'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Profile Details</span>
        </button>

        {authMethod !== 'google' && (
          <button
            onClick={() => setActiveTab('security')}
            className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap flex items-center space-x-2 ${
              activeTab === 'security'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Security & Password</span>
          </button>
        )}

        <button
          onClick={() => setActiveTab('sessions')}
          className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap flex items-center space-x-2 ${
            activeTab === 'sessions'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Laptop className="w-3.5 h-3.5" />
          <span>Active Sessions</span>
        </button>
      </div>
      )}

      {/* Tab: Profile Details */}
      {mode === 'profile' && activeTab === 'profile' && (
        <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">Administrator Profile Details</h3>
            <p className="text-[13px] text-slate-700">
              Personal contact information and designation displayed across administrative records.
            </p>
          </div>

          <div className="flex items-center space-x-4">
            <div className="relative">
              {photoUrl ? (
                <img src={photoUrl} alt="Profile" className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-orange-100 text-orange-600 font-black text-lg grid place-items-center border border-orange-200">
                  {firstName[0]}{lastName[0]}
                </div>
              )}
              {/* Batch 283: the camera chip uploads a new profile picture. */}
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarBusy}
                title="Change profile picture"
                aria-label="Change profile picture"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-orange-600 text-white grid place-items-center border-2 border-white shadow-sm hover:bg-orange-700 active:scale-95 transition disabled:opacity-60"
              >
                {avatarBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarPick}
              />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-700">Profile picture</p>
              <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">Tap the camera chip to add or change your photo. It shows in chat, on statuses and across the portals.</p>
            </div>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">First Name *</label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Last Name *</label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  disabled
                  value={email}
                  className="w-full bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 text-slate-500 cursor-not-allowed"
                />
                <p className="text-[10px] text-slate-400 mt-1">Your email is your sign-in address, so it cannot be changed here.</p>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Direct Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Official Job Title</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Department</label>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm flex items-center space-x-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Profile Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tab: Security & Password */}
      {mode === 'profile' && activeTab === 'security' && (
        <div className="space-y-6">
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Change Administrative Password</h3>
              <p className="text-[13px] text-slate-700">
                Choose a strong passphrase with numbers, uppercase letters, and symbols.
              </p>
            </div>

            <form onSubmit={handleUpdatePassword} className="space-y-3.5 text-xs max-w-lg">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Current Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">New Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Confirm New Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="show-pass-cb"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="rounded text-orange-600 focus:ring-orange-500"
                />
                <label htmlFor="show-pass-cb" className="text-xs text-slate-600 cursor-pointer">
                  Show password characters
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>

        </div>
      )}

      {/* Tab: Active Sessions */}
      {mode === 'profile' && activeTab === 'sessions' && (
        <div className="space-y-6">
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-3">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Session Expiry</h3>
              <p className="text-[13px] text-slate-700">
                How long a login on any of your devices stays signed in. "None" keeps every device signed in until you sign out or revoke it.
              </p>
            </div>
            <div className="max-w-xs">
              <ModernSelect
                value={String(expiryDays)}
                onChange={(v: string) => handleExpiryChange(Number(v))}
                options={[
                  { value: '0', label: 'None (never expires)' },
                  { value: '30', label: '1 month' },
                  { value: '90', label: '3 months' },
                  { value: '180', label: '6 months' },
                ]}
              />
            </div>
          </div>

          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-3">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Active Login Sessions</h3>
                <p className="text-[13px] text-slate-700">
                  Every device signed into this account, tracked live. Revoke one to sign it out.
                </p>
              </div>
              <button
                type="button"
                onClick={loadSessions}
                className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 flex items-center space-x-1.5 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sessionsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {sessionsLoading && !sessions && (
              <div className="py-8 grid place-items-center">
                <div className="w-7 h-7 rounded-full border-2 border-orange-300 border-t-transparent animate-spin" />
              </div>
            )}
            {sessions && sessions.length === 0 && (
              <p className="text-xs text-slate-400 py-3">No devices yet. A device appears here the first time it signs in.</p>
            )}
            <div className="divide-y divide-slate-100">
              {(sessions || []).map((s) => (
                <div key={s.id} className={`py-3 flex items-center justify-between gap-3 ${s.revoked ? 'opacity-50' : ''}`}>
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                      <Laptop className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{s.device}{s.current ? ' (This device)' : ''}</p>
                      <p className="text-[11px] text-slate-400 font-mono truncate">
                        IP: {s.ip || 'unknown'} • Signed in {timeAgo(s.loginAt)} • {s.revoked ? 'Revoked' : `Active ${timeAgo(s.lastActiveAt)}`}
                      </p>
                    </div>
                  </div>
                  {s.current ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 shrink-0">This Device</span>
                  ) : s.revoked ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 shrink-0">Revoked</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded border border-rose-200 transition-colors shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

            {/* Tab: Centre & System Parameters */}
      {mode === 'facility' && (
        <div>
          <h2 className="text-xl font-bold text-slate-900">Facility Settings</h2>
          {/* Two-way toggle: the facility's own settings or the landing page
              editor, both reachable from the top. */}
          <div className="mt-4 flex justify-center">
          <div className="inline-flex p-1.5 rounded-xl bg-slate-100 border border-slate-200 gap-1">
            <button
              onClick={() => setFacilityView('facility')}
              className={`px-5 py-2.5 rounded-lg text-sm font-bold transition-colors ${facilityView === 'facility' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Facility settings
            </button>
            <button
              onClick={() => setFacilityView('landing')}
              className={`px-5 py-2.5 rounded-lg text-sm font-bold transition-colors ${facilityView === 'landing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Website landing page
            </button>
          </div>
          </div>
        </div>
      )}

      {mode === 'facility' && facilityView === 'facility' && (
        <div className="space-y-6">
          {/* Access code (Prompt C Part C): owner-managed, server-verified. */}
          <AccessCodeSettings />

          {/* Facility policy (batch 143): the facility writes its own rules;
              the student More tab shows this text, falling back to the default. */}
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Facility policy</h3>
              <p className="text-[13px] text-slate-700">
                The rules students see under More in their portal. It starts with a standard set; edit it to say things your way, or save it blank to keep the standard set.
              </p>
            </div>
            <textarea
              value={policyDraft ?? ''}
              onChange={(e) => setPolicyDraft(e.target.value)}
              rows={10}
              maxLength={5000}
              aria-label="Facility policy"
              className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm text-slate-800 leading-relaxed focus:border-[var(--brand,#0f172a)] outline-none resize-y"
            />
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] text-slate-400">{(policyDraft ?? '').length}/5000 characters</p>
            </div>
          </div>

          {/* Facility Logo & Welcome Image: one card (batch 217). The logo
              feeds the landing page and the app icon; the welcome image is the
              picture on the app's welcome screen. */}
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Facility Logo &amp; Welcome Image</h3>
              <p className="text-[13px] text-slate-700">
                Your logo appears on your facility's landing page and becomes the app icon when families install your app. The welcome image is the picture families see when your app opens, above Get Started and Log In. A square image works best for the logo; a tall portrait image (three by four) fills the welcome card best, and every facility starts with a default students image until you change it.
              </p>
            </div>
            <div>
              <h4 className="text-[11px] font-black uppercase tracking-widest text-slate-500 mb-2">Facility Logo</h4>
            <div className="flex items-center gap-4">
              {centreLogo ? (
                <img src={centreLogo} alt="Facility logo" className="w-20 h-20 rounded-xl object-contain border border-slate-200 bg-white p-1.5 shrink-0" />
              ) : (
                <div className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 grid place-items-center text-slate-300 shrink-0">
                  <ImagePlus className="w-6 h-6" />
                </div>
              )}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={logoBusy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm disabled:opacity-60 w-fit"
                >
                  {logoBusy ? 'Uploading…' : centreLogo ? 'Replace logo' : 'Upload logo'}
                </button>
                {centreLogo && !logoBusy && (
                  <button
                    type="button"
                    onClick={handleLogoRemove}
                    className="px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 w-fit"
                  >
                    Remove logo
                  </button>
                )}
                <p className="text-[11px] text-slate-400">PNG, JPG or WebP, up to 2 MB.</p>
              </div>
            </div>
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoPick} />
            </div>
            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-[11px] font-black uppercase tracking-widest text-slate-500 mb-2">Welcome Image</h4>
            <div className="flex items-center gap-4">
              {centreWelcome ? (
                <img src={centreWelcome} alt="Welcome image" className="w-20 h-28 rounded-xl object-cover border border-slate-200 shrink-0" />
              ) : (
                <img src="/welcome-default.jpg" alt="Default welcome image" className="w-20 h-28 rounded-xl object-cover border border-slate-200 shrink-0" />
              )}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => welcomeInputRef.current?.click()}
                  disabled={welcomeBusy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm disabled:opacity-60 w-fit"
                >
                  {welcomeBusy ? 'Uploading…' : centreWelcome ? 'Replace image' : 'Upload your own image'}
                </button>
                {centreWelcome && !welcomeBusy && (
                  <button
                    type="button"
                    onClick={handleWelcomeRemove}
                    className="px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 w-fit"
                  >
                    Remove image
                  </button>
                )}
                <p className="text-[11px] text-slate-400">PNG, JPG or WebP, up to 4 MB.</p>
              </div>
            </div>
            <input ref={welcomeInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleWelcomePick} />
            </div>
          </div>
          {/* Accent colour: one colour for the whole facility, saved to the
              account and the website landing page together. Batch 1055: the
              colour card sits below the facility logo and welcome image. */}
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Accent colour</h3>
              <p className="text-[13px] text-slate-700">
                One colour for your facility: the website landing page, portals, login page and the app families install. Saving here updates them all together, no deploy needed.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENTS.map((a) => (
                <button key={a} type="button" onClick={() => setAccentDraft(a)} aria-label={`Accent ${a}`} className={`w-9 h-9 rounded-full border-2 transition-transform ${accentDraft === a ? 'border-slate-900 scale-110' : 'border-transparent'}`} style={{ background: a }} />
              ))}
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/i.test(accentDraft) ? accentDraft : '#F2A93B'}
                onChange={(e) => setAccentDraft(e.target.value.toUpperCase())}
                aria-label="Custom colour"
                title="Pick any colour"
                className="w-9 h-9 rounded-full border-2 border-dashed border-slate-300 bg-transparent p-0 cursor-pointer"
              />
              <span className="text-xs text-slate-400">{accentDraft || 'Pick a colour'}</span>
              <div className="flex-1" />
            </div>
          </div>

          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-xs space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">Facility Identity</h3>
          </div>

          <form onSubmit={handleSaveCentreSettings} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Facility Official Name *
                </label>
                <input
                  type="text"
                  required
                  value={centreForm.centreName || ''}
                  onChange={(e) =>
                    setCentreForm({ ...centreForm, centreName: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Motto / Tagline</label>
                <input
                  type="text"
                  value={centreForm.tagline || ''}
                  onChange={(e) =>
                    setCentreForm({ ...centreForm, tagline: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <div className="flex items-end space-x-2">
                  <div className="flex-1">
                    <ModernSelect
                      label="Active Academic Session *"
                      value={centreForm.academicSession || ''}
                      onChange={(val) =>
                        setCentreForm({ ...centreForm, academicSession: val })
                      }
                      options={(settings.academicSessions || [settings.academicSession]).map((s) => ({
                        value: s,
                        label: s
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddSessionModal(true)}
                    className="h-[42px] px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg border border-slate-200 transition-colors shrink-0 flex items-center justify-center mb-[1px]"
                    title="Add new academic session"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>


              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  WhatsApp number (11 digits)
                </label>
                <input
                  type="tel"
                  required
                  inputMode="numeric"
                  maxLength={11}
                  value={centreForm.whatsapp || ''}
                  onChange={(e) =>
                    setCentreForm({ ...centreForm, whatsapp: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Facility Public Email
                </label>
                <input
                  type="email"
                  required
                  value={centreForm.email || ''}
                  onChange={(e) =>
                    setCentreForm({ ...centreForm, email: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Main Campus Physical Address
              </label>
              <input
                type="text"
                value={centreForm.address || ''}
                onChange={(e) =>
                  setCentreForm({ ...centreForm, address: e.target.value })
                }
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
              />
            </div>

            {/* Batch 249: Exam Programmes under Facility Identity. Ticking a
                registry programme offers it here; one Save creates the
                programmes, adds their registry subjects and archives the
                dropped ones. */}
            <div className="pt-2">
              <label className="block font-semibold text-slate-700 mb-1">Exam Programmes</label>
              <p className="text-[11px] text-slate-500 mb-2">
                Tap the box to open the list, then tick the exam programmes this facility runs. Saving adds each programme and its registry subjects; dropping one archives it.
              </p>
              {/* Batch 936 user ruling: a real dropdown, closed by default,
                  opens when the admin taps it, every registry programme
                  listed with a check mark. No native select. */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExamPickerOpen((v) => !v)}
                  className="w-full min-h-[46px] flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 cursor-pointer"
                >
                  <span className="text-sm font-bold text-slate-800 truncate">
                    {regPicks.length
                      ? `${regPicks.length} exam programme${regPicks.length === 1 ? '' : 's'} selected`
                      : 'Select exam programmes'}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${examPickerOpen ? 'rotate-180' : ''}`} />
                </button>
                {examPickerOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setExamPickerOpen(false)} />
                    <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-xl border border-slate-200 bg-white shadow-xl p-1.5 max-h-72 overflow-y-auto">
                      {regRows.map((r: any) => {
                        const on = regPicks.includes(r.name);
                        return (
                          <button
                            key={r.name}
                            type="button"
                            onClick={() =>
                              setRegPicks((prev) =>
                                prev.includes(r.name) ? prev.filter((n) => n !== r.name) : [...prev, r.name]
                              )
                            }
                            className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left cursor-pointer ${on ? 'bg-orange-50' : 'hover:bg-slate-50'}`}
                          >
                            <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'border-orange-600 bg-orange-600' : 'border-slate-300 bg-white'}`}>
                              {on && <Check className="w-3 h-3 text-white" />}
                            </span>
                            <span className="text-sm font-bold text-slate-800">{r.name}</span>
                            <span className="text-xs text-slate-500 ml-auto shrink-0">{(r.subjects || []).length} subjects</span>
                          </button>
                        );
                      })}
                      {regRows.length === 0 && (
                        <p className="text-sm text-slate-500 py-2">Loading exam programmes…</p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="submit"
                disabled={savingAll || accentBusy || policyBusy}
                className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm flex items-center space-x-1.5 disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingAll ? 'Saving…' : 'Save'}</span>
              </button>
            </div>
          </form>
          </div>
        </div>
      )}

      {/* Facility mode, section two: the website landing page editor. */}
      {mode === 'facility' && facilityView === 'landing' && (
        <div className="space-y-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Website Landing Page</h3>
          </div>
          <WebsiteLanding />
        </div>
      )}

      {/* Add New Session Modal */}
      {showAddSessionModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <Calendar className="w-5 h-5 text-orange-600" />
                <h3 className="font-bold text-base text-slate-900">Add Academic Session</h3>
              </div>
              <button
                onClick={() => setShowAddSessionModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddNewSession} className="mt-4 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Session Name / Period *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2026/2027 (Upcoming Session)"
                  value={newSessionName}
                  onChange={(e) => setNewSessionName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none font-medium"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddSessionModal(false)}
                  className="px-4 py-2 font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm"
                >
                  Add Session
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
