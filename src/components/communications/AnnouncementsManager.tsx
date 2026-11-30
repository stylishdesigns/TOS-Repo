import React, { useState, useEffect } from 'react';
import { api } from '../tos/tosShared';
import { useApp } from '../../context/AppContext';
import { ModernSelect } from '../ui/ModernSelect';
import {
  Bell,
  Send,
  MessageSquare,
  Smartphone,
  Mail,
  Users,
  AlertTriangle,
  Clock,
  Plus,
  CheckCircle,
  X,
  Filter,
  Calendar,
  Image as ImageIcon,
  ChevronRight,
} from 'lucide-react';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  audience: string;
  channels: ('Student Group' | 'WhatsApp' | 'In-App' | 'Email')[];
  dateSent: string;
  isEmergency?: boolean;
  status: 'Delivered' | 'Scheduled';
  imageUrl?: string;
  targetGroups: ('Student' | 'Parents')[];
  groupName?: string;
}

export const AnnouncementsManager: React.FC = () => {
  const { programmes, addToast, activeCentreId, planCaps } = useApp();

  const [studentGroups, setStudentGroups] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [busy, setBusy] = useState(false);

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [historyTick, setHistoryTick] = useState(0);

  // The centre's own chat groups, pulled live so the Student Group channel
  // can target any group the centre has created.
  useEffect(() => {
    if (!activeCentreId || activeCentreId === 'none') return;
    let dead = false;
    (async () => {
      try {
        const res: any = await api(`/api/centre/chat/bootstrap?centreId=${encodeURIComponent(activeCentreId)}`);
        if (dead) return;
        const gs = (res?.groups || [])
          .filter((g: any) => g.kind === 'custom' || g.kind === 'announcements')
          .map((g: any) => ({ id: String(g.id), name: String(g.name || 'Group'), kind: String(g.kind || 'custom') }));
        setStudentGroups(gs);
        const pref = gs.find((g: any) => g.kind === 'announcements') || gs[0];
        setSelectedGroupId((prev) => (gs.some((g: any) => g.id === prev) ? prev : pref ? pref.id : ''));
      } catch { /* the page stays usable without the group list */ }
    })();
    return () => { dead = true; };
  }, [activeCentreId]);

  // Broadcast history comes from the server (the `announcements` collection):
  // every saved broadcast, delivered or scheduled, across reloads.
  useEffect(() => {
    if (!activeCentreId || activeCentreId === 'none') return;
    let dead = false;
    (async () => {
      try {
        const res: any = await api(`/api/centre/announcements?centreId=${encodeURIComponent(activeCentreId)}`);
        if (dead) return;
        const items: AnnouncementItem[] = (res?.items || []).map((v: any) => ({
          id: String(v.id),
          title: String(v.title || ''),
          body: String(v.body || ''),
          audience: String(v.audience || 'All Programs'),
          channels: Array.isArray(v.channels) ? v.channels : [],
          dateSent: v.status === 'Scheduled' && v.scheduledAt
            ? new Date(Number(v.scheduledAt)).toLocaleString()
            : new Date(Number(v.deliveredAt || v.createdAt || Date.now())).toLocaleString(),
          status: v.status === 'Scheduled' ? 'Scheduled' : 'Delivered',
          imageUrl: String(v.imageUrl || ''),
          targetGroups: Array.isArray(v.targetGroups) && v.targetGroups.length ? v.targetGroups : ['Student'],
          groupName: v.groupName || undefined,
        }));
        setAnnouncements(items);
      } catch { /* the page stays usable when history cannot load */ }
    })();
    return () => { dead = true; };
  }, [activeCentreId, historyTick]);

  const [showComposeModal, setShowComposeModal] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    body: '',
    audience: 'All Programs',
    channels: ['In-App', 'Student Group'] as ('Student Group' | 'WhatsApp' | 'In-App' | 'Email')[],
    sendMode: 'now' as 'now' | 'schedule',
    scheduleTime: '',
    imageUrl: '',
  });

  const handleToggleChannel = (ch: 'Student Group' | 'WhatsApp' | 'In-App' | 'Email') => {
    if (formData.channels.includes(ch)) {
      if (formData.channels.length === 1) return;
      setFormData({
        ...formData,
        channels: formData.channels.filter((c) => c !== ch),
      });
    } else {
      setFormData({
        ...formData,
        channels: [...formData.channels, ch],
      });
    }
  };

  const handleSend = async (target: 'Student' | 'Parents') => {
    if (!formData.title.trim() || !formData.body.trim()) {
      addToast({ type: 'error', title: 'Missing Info', description: 'Please fill in the title and body.' });
      return;
    }

    if (formData.sendMode === 'schedule' && !formData.scheduleTime) {
      addToast({ type: 'error', title: 'Missing Time', description: 'Please select a schedule time.' });
      return;
    }

    const wantsGroup = formData.channels.includes('Student Group');
    if (wantsGroup && !selectedGroupId) {
      addToast({ type: 'error', title: 'Select a Group', description: 'Choose the student group this announcement should go into.' });
      return;
    }

    let groupName = '';
    if (wantsGroup && activeCentreId && activeCentreId !== 'none') {
      if (busy) return;
      setBusy(true);
      try {
        let photoUrl: string | undefined;
        if (formData.imageUrl) {
          const up: any = await api(`/api/centre/chat/photo?centreId=${encodeURIComponent(activeCentreId)}`, { method: 'POST', body: { dataUrl: formData.imageUrl } });
          photoUrl = String(up?.url || '') || undefined;
        }
        await api(`/api/centre/chat/groups/${selectedGroupId}/messages?centreId=${encodeURIComponent(activeCentreId)}`, {
          method: 'POST',
          body: { text: `${formData.title.trim()}\n\n${formData.body.trim()}`, photoUrl },
        });
        groupName = (studentGroups.find((g) => g.id === selectedGroupId) || {}).name || '';
      } catch (e: any) {
        setBusy(false);
        addToast({ type: 'error', title: 'Not Delivered', description: String(e?.message || 'The announcement could not be posted to the selected group.') });
        return;
      }
      setBusy(false);
    }

    const wantsInApp = formData.channels.includes('In-App');
    const wantsEmail = formData.channels.includes('Email');
    if (busy) return;
    setBusy(true);
    try {
      const res: any = await api(`/api/centre/announcements/broadcast?centreId=${encodeURIComponent(activeCentreId || '')}`, {
        method: 'POST',
        body: {
          centreId: activeCentreId,
          title: formData.title.trim(),
          body: formData.body.trim(),
          audience: formData.audience,
          channels: formData.channels,
          target,
          imageUrl: formData.imageUrl,
          groupId: wantsGroup ? selectedGroupId : '',
          groupName: groupName || '',
          sendMode: formData.sendMode,
          scheduleTime: formData.scheduleTime,
        },
      });
      if (res?.status === 'Scheduled') {
        setShowComposeModal(false);
        setFormData({
          title: '',
          body: '',
          audience: 'All Programs',
          channels: ['In-App', 'Student Group'],
          sendMode: 'now',
          scheduleTime: '',
          imageUrl: '',
        });
        setHistoryTick((n) => n + 1);
        setBusy(false);
        addToast({
          type: 'success',
          title: 'Broadcast Scheduled',
          description: `It goes out automatically at the time you picked.`,
        });
        return;
      }
      const r = res?.results || {};
      const parts: string[] = [];
      if (wantsInApp) {
        const pushInfo = r.push?.sent !== undefined
          ? `${r.push.sent} phone notification${r.push.sent === 1 ? '' : 's'}${r.push.failed ? `, ${r.push.failed} failed` : ''}`
          : r.push?.queued ? `${r.push.queued} phone notifications` : '';
        const pushed = pushInfo ? `${r.inApp?.delivered || 0} in the bell, ${pushInfo}` : `${r.inApp?.delivered || 0} in the bell`;
        parts.push(`In-app: ${pushed}`);
      }
      if (wantsEmail) {
        const note = r.email?.skipped ? ` (${r.email.skipped})` : r.email?.noAddress ? `, ${r.email.noAddress} without an email address` : '';
        parts.push(`Email: ${r.email?.sent || 0} sent${note}`);
      }
      if (wantsGroup) parts.push(`Group: ${groupName || 'sent'}`);
      setShowComposeModal(false);
      setFormData({
        title: '',
        body: '',
        audience: 'All Programs',
        channels: ['In-App', 'Student Group'],
        sendMode: 'now',
        scheduleTime: '',
        imageUrl: '',
      });
      setHistoryTick((n) => n + 1);
      addToast({
        type: 'success',
        title: 'Broadcast Dispatched!',
        description: parts.join(' · ') || `Announcement sent to ${target}s for ${formData.audience}.`,
      });
    } catch (e: any) {
      setBusy(false);
      addToast({
        type: 'error',
        title: 'Not Delivered',
        description: String(e?.message || 'The broadcast could not be sent. Check the attached channels and try again.'),
      });
      return;
    }
    setBusy(false);
  };

  return (
    <div id="announcements-manager-page" className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight text-[22px] sm:text-[26px]">
            Announcements
          </h2>
          <p className="text-xs sm:text-sm font-black text-slate-900 mt-1 uppercase tracking-widest">
            Broadcast announcements to your facility's student groups, in-app and email.
          </p>
        </div>

        <button
          onClick={() => setShowComposeModal(true)}
          className="px-6 py-3 text-[11px] font-black uppercase tracking-[0.15em] text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-lg shadow-orange-500/20 transition-all flex items-center space-x-2 self-start sm:self-auto active:scale-95"
        >
          <Send className="w-4 h-4" />
          <span>Broadcast Announcement</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-sm">
          <div className="flex items-center space-x-2 text-slate-600">
            <Bell className="w-3.5 h-3.5 text-orange-600" />
            <span className="text-[9px] sm:text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">Broadcasts</span>
          </div>
          <p className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1.5">
            {announcements.length}
          </p>
          <p className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-tighter">Current Session</p>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-sm">
          <div className="flex items-center space-x-2 text-purple-600">
            <Users className="w-3.5 h-3.5 text-purple-600" />
            <span className="text-[9px] sm:text-[10px] font-black text-purple-600 uppercase tracking-[0.2em]">Student Groups</span>
          </div>
          <p className="text-2xl sm:text-3xl font-black text-purple-600 tracking-tight mt-1.5">
            {studentGroups.length}
          </p>
          <p className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-tighter">Created by your facility</p>
        </div>
      </div>

      {/* Broadcast History List */}
      <div className="space-y-4">
        <div className="flex items-center space-x-2">
           <div className="h-5 w-1.5 bg-orange-600 rounded-full" />
           <h3 className="text-sm font-black text-slate-900 uppercase tracking-widest">Broadcast History</h3>
        </div>

        <div className="space-y-4">
          {announcements.length === 0 ? (
            <div className="py-12 bg-white rounded-3xl border border-dashed border-slate-200 text-center">
              <Bell className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-medium text-slate-400 mt-3">No announcements sent yet.</p>
            </div>
          ) : announcements.map((ann) => (
            <div
              key={ann.id}
              className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-sm hover:border-slate-300 transition-all space-y-3.5 group relative overflow-hidden"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center flex-wrap gap-2.5">
                  <span className="px-3 py-1 rounded-lg text-[9px] font-black bg-slate-50 text-slate-600 border border-slate-200 uppercase tracking-widest">
                    {ann.audience}
                  </span>
                  <h4 className="font-black text-slate-900 text-base group-hover:text-orange-600 transition-colors">{ann.title}</h4>
                </div>

                <div className="flex items-center space-x-3 text-[10px] text-slate-400 font-bold self-start sm:self-auto uppercase tracking-tighter">
                  <span>{ann.dateSent}</span>
                  <span className="h-1 w-1 rounded-full bg-slate-300" />
                  <span className={`${ann.status === 'Delivered' ? 'text-emerald-600' : 'text-orange-600'} font-black flex items-center space-x-1.5`}>
                    {ann.status === 'Delivered' ? <CheckCircle className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                    <span>{ann.status}</span>
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-5">
                {ann.imageUrl && (
                  <div className="w-full sm:w-40 h-28 rounded-2xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200 shadow-inner">
                    <img src={ann.imageUrl} alt={ann.title} className="w-full h-full object-cover" />
                  </div>
                )}
                <p className="text-[13px] text-slate-600 leading-relaxed font-medium flex-1">{ann.body}</p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-4 border-t border-slate-100 gap-3">
                <div className="flex items-center space-x-3">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">Channels:</span>
                  <div className="flex items-center space-x-2">
                    {ann.channels.map((ch) => (
                      <span
                        key={ch}
                        className="px-2.5 py-1 rounded-lg text-[9px] font-black bg-slate-50 text-slate-600 border border-slate-100 uppercase"
                      >
                        {ch}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  {ann.targetGroups.map(g => (
                    <span key={g} className="px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest bg-orange-50 text-orange-600 border border-orange-100 shadow-sm">
                      To {g}
                    </span>
                  ))}
                  {ann.groupName && (
                    <span className="px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] shadow-sm">
                      {ann.groupName}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal: Compose Broadcast */}
      {showComposeModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 backdrop-blur-md overflow-y-auto">
          <div className="bg-white rounded-[32px] max-w-lg w-full p-8 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95 my-auto">
            <div className="flex items-center justify-between pb-5 border-b border-slate-100">
              <div className="flex items-center space-x-3">
                 <div className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center">
                    <Send className="w-5 h-5 text-orange-600" />
                 </div>
                 <h3 className="font-black text-slate-900 uppercase tracking-widest text-[14px]">New Broadcast</h3>
              </div>
              <button onClick={() => setShowComposeModal(false)} className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-50 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-6 space-y-6">
              <div>
                <label className="block font-black text-slate-700 mb-2 uppercase tracking-widest text-[10px]">Headline / Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Schedule for 2026 UTME Mock Series"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-900 font-bold focus:bg-white focus:border-orange-600 outline-none transition-all placeholder:text-slate-300"
                />
              </div>

              <div className="space-y-4">
                <div>
                  <ModernSelect
                    label="Target Audience"
                    value={formData.audience}
                    onChange={(val) => setFormData({ ...formData, audience: val })}
                    options={[
                      { value: 'All Programs', label: 'All Programs' },
                      ...programmes.map(p => ({ value: p.name, label: p.name }))
                    ]}
                  />
                </div>

                <div>
                  <label className="block font-black text-slate-700 mb-2 uppercase tracking-widest text-[10px]">Delivery Time</label>
                  <div className="flex bg-slate-100 p-1.5 rounded-2xl mb-2 w-fit mx-auto">
                    <button
                      onClick={() => setFormData({ ...formData, sendMode: 'now' })}
                      className={`px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                        formData.sendMode === 'now' ? 'bg-white text-orange-600 shadow-sm scale-[1.02]' : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      Now
                    </button>
                    <button
                      onClick={() => setFormData({ ...formData, sendMode: 'schedule' })}
                      className={`px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                        formData.sendMode === 'schedule' ? 'bg-white text-orange-600 shadow-sm scale-[1.02]' : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      Schedule
                    </button>
                  </div>
                  {formData.sendMode === 'schedule' && (
                    <div className="animate-in slide-in-from-top-2">
                      <p className="block sm:hidden font-black text-slate-400 mb-1 uppercase tracking-widest text-[9px]">Select Schedule Date & Time</p>
                      <input 
                        type="datetime-local"
                        value={formData.scheduleTime}
                        onChange={(e) => setFormData({...formData, scheduleTime: e.target.value})}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 font-bold outline-none focus:bg-white focus:border-orange-600 transition-all text-[11px]"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block font-black text-slate-700 uppercase tracking-widest text-[10px]">Message Body *</label>
                  <div className="relative">
                    <input 
                      type="file" 
                      id="announcement-image-upload" 
                      className="hidden" 
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setFormData({ ...formData, imageUrl: reader.result as string });
                            addToast({ type: 'success', title: 'Image Uploaded', description: 'Your image has been attached to the broadcast.' });
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                    <button 
                      type="button"
                      onClick={() => document.getElementById('announcement-image-upload')?.click()}
                      className="flex items-center space-x-1.5 text-[10px] font-black text-blue-600 hover:text-blue-700 uppercase tracking-[0.15em] transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>{formData.imageUrl ? 'Change Image' : 'Upload Image (Optional)'}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={4}
                  required
                  placeholder="Type announcement message here..."
                  value={formData.body}
                  onChange={(e) => setFormData({ ...formData, body: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-slate-700 font-medium focus:bg-white focus:border-orange-600 outline-none transition-all placeholder:text-slate-300"
                />
                {formData.imageUrl && (
                  <div className="mt-3 space-y-3 animate-in slide-in-from-top-2">
                    <div className="relative w-full aspect-video rounded-2xl bg-slate-100 overflow-hidden border border-slate-200 shadow-inner group/preview">
                       <img src={formData.imageUrl} alt="Broadcast preview" className="w-full h-full object-cover" />
                       <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/preview:opacity-100 transition-opacity flex items-center justify-center">
                          <button onClick={() => setFormData({ ...formData, imageUrl: '' })} className="bg-rose-500 text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-xl">Remove Image</button>
                       </div>
                    </div>
                    <div className="flex items-center justify-between bg-emerald-50 px-4 py-2.5 rounded-2xl border border-emerald-100">
                      <div className="flex items-center space-x-2.5 text-[10px] text-emerald-700 font-black uppercase tracking-widest">
                         <ImageIcon className="w-4 h-4" />
                         <span>Image Ready for Broadcast</span>
                      </div>
                      <button onClick={() => setFormData({ ...formData, imageUrl: '' })} className="text-rose-500 hover:text-rose-600 underline font-black text-[10px] uppercase tracking-widest">Remove</button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-black text-slate-700 mb-2.5 uppercase tracking-widest text-[10px]">
                  Delivery Channels
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(['In-App', 'Student Group', 'Email'] as const).map((ch) => {
                    const active = formData.channels.includes(ch);
                    return (
                      <button
                        type="button"
                        key={ch}
                        onClick={() => handleToggleChannel(ch)}
                        className={`p-3 rounded-2xl border text-center font-black text-[9px] uppercase tracking-[0.2em] transition-all ${
                          active
                            ? 'bg-orange-50 border-orange-200 text-orange-600 shadow-sm'
                            : 'bg-slate-50 border-slate-100 text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        {ch}
                      </button>
                    );
                  })}
                </div>

                {formData.channels.includes('Student Group') && (
                  <div className="mt-4 animate-in slide-in-from-top-2">
                    <ModernSelect
                      label="Student Group"
                      value={selectedGroupId}
                      onChange={(val) => setSelectedGroupId(val)}
                      options={
                        studentGroups.length
                          ? studentGroups.map((g) => ({ value: g.id, label: g.name }))
                          : [{ value: '', label: 'No student groups yet' }]
                      }
                    />
                    <p className="text-[10px] font-bold text-slate-400 mt-1.5 uppercase tracking-widest">
                      The announcement posts straight into the selected group.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-4 pt-6 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handleSend('Student')}
                  className="flex-1 py-4 font-black text-[var(--on-brand,#fff)] bg-[var(--brand,#0f172a)] hover:brightness-110 rounded-[20px] shadow-xl shadow-slate-200 flex items-center justify-center space-x-2.5 uppercase tracking-[0.2em] text-[10px] transition-all group active:scale-95"
                >
                  <Send className="w-4 h-4 text-orange-400 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
                  <span>Push to Student</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!planCaps?.whatsappNotifications) {
                      addToast({
                        type: 'info',
                        title: 'Premium Feature',
                        description: 'Push to Parents is a Premium feature. Upgrade to Premium to reach parents directly on WhatsApp: your announcements, fee reminders and results land right on their phones.',
                      });
                      return;
                    }
                    handleSend('Parents');
                  }}
                  className="flex-1 py-4 font-black text-orange-600 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-[20px] shadow-sm flex items-center justify-center space-x-2.5 uppercase tracking-[0.2em] text-[10px] transition-all active:scale-95"
                >
                  <Users className="w-4 h-4" />
                  <span>Push to Parents</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
