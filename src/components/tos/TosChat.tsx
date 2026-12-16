import React, { useCallback, useEffect, useRef, useState } from 'react';
import { loadLastGood, saveLastGood } from '../../lib/lastGood';
import { channelPhotoOrTile } from '../../lib/subjectTile';
import { Loader2, RefreshCw, Send, Ban, Check, Plus, Megaphone, Settings2, ShieldAlert, Users, X, Camera, Paperclip, BookOpen } from 'lucide-react';
import { copyText, makeLongPress, MessageActionSheet, ReactionChips } from '../communications/chatActions';
import { api, Json } from './tosShared';
// Batch 930: the console references Library study materials in channel posts.
import { MaterialRefCard, MaterialPickerSheet, refToStudyMaterial, type MaterialRef } from '../communications/materialRef';
import { MaterialViewer } from '../common/MaterialViewer';
import type { StudyMaterial } from '../../types';
import { ModernSelect } from '../ui/ModernSelect';
import { TextComposer, MediaComposer, StatusViewer, Overlay } from '../student-portal/tabs/StatusTab';
import { getAuth } from 'firebase/auth';

// TOS chat screens (CH1 Step 5): the platform channel, the platform chat
// settings (saved with a plain Save button), and the escalation
// inbox. Everything here talks to the chat server routes; nothing is written
// straight to the databases from these screens.

type TosChatSettings = {
  defaultGroupSubjects: string[];
  mockPracticeThresholdPercent: number;
  mockPracticeMinSubjects: number;
  photoMaxKb: number;
  retentionDays: number;
  messageMaxChars: number;
  globalPullOffMinutes: number;
  postRateLimitPerDay: number;
  autoPosts: { mockOpen: boolean; resultsOut: boolean; practicePublished: boolean };
  status?: {
    enabled: boolean;
    allowText: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowMusic: boolean;
    allowReplies: boolean;
    adminsCanRemove: boolean;
    lastsHours: number;
    maxVideoSeconds: number;
    maxVideoMb: number;
    maxAudioMb: number;
    statusesPerDay: number;
    maxTextChars: number;
  };
  updatedAt?: string | null;
};

type ChannelMessage = {
  id: string;
  uid: string;
  username: string;
  role: string;
  text: string;
  photoUrl?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  fileKind?: string | null;
  fileSize?: number | null;
  // Batch 930: a study material reference carried with its snapshot.
  materialRef?: MaterialRef | null;
  at: number;
  removed: any;
  forwardedFrom?: string | null;
  replyTo?: { id: string; username: string; excerpt: string } | null;
  reactions?: Record<string, string> | null;
  mine?: boolean;
};

type ChannelState = {
  channel: { id: string; name: string; createdAt: string } | null;
  messages: ChannelMessage[];
  meta?: { lastReadAt?: Record<string, number>; msgCount?: number; pruned?: number };
};

type EscalatedReport = {
  id: string;
  groupId: string;
  messageId: string;
  centreId: string;
  centreName: string;
  reporterUsername: string;
  offenderUsername: string;
  messageExcerpt: string;
  reason: string;
  status: string;
  createdAt: string;
};

const TIME_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

const fmtWhen = (at: number): string => {
  if (!at) return '';
  return TIME_FMT.format(new Date(at));
};

const removedOf = (m: any): { byRole: string; at: number } | null => {
  const r = m && (m as any).removed;
  if (!r) return null;
  return { byRole: String(r.byRole || ''), at: Number(r.at) || 0 };
};

const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="bg-white/5 border border-white/10 rounded-2xl p-4 sm:p-5">{children}</div>
);

const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{children}</p>
);

const inputCls = 'w-full bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-orange-400/60 focus:outline-none';

// ---------------------------------------------------------------- Channel

// The last channel state, kept in memory so reopening the channel puts the
// conversation on screen straight away while a fresh sync runs behind it.
let lastChannelState: ChannelState | null = null;

const TRIO_EXAMS = ['jamb', 'waec', 'neco'];

// Batch 148: shrink a picked image to a small jpeg in the browser so the
// channel photo upload stays well inside the server's size cap.
async function shrinkChannelPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.85);
}

// Batch 161: the cached upload config for console attachments.
let tosUploadCfg: { cloud: string; preset: string; folder: string; at: number } | null = null;

const ChannelTab: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const [state, setState] = useState<ChannelState | null>(() => lastChannelState || loadLastGood<ChannelState>('tos:chat:state'));
  const [loading, setLoading] = useState(() => !(lastChannelState || loadLastGood<ChannelState>('tos:chat:state')));
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState<ChannelMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Batch 148: the channels screen is the exam dropdown, the General and
  // Subjects toggles, and the list. Creating a channel, editing one, its
  // profile picture and its exams all happen in the right slide-in panel.
  const [channels, setChannels] = useState<{ id: string; name: string; commentsEnabled?: boolean; allowStudentPosts?: boolean; pullOffMinutes?: number; audience?: string; subject?: string | null; photoUrl?: string | null; examTypes?: string[] }[]>([]);
  const [exams, setExams] = useState<{ id: string; name: string }[]>([]);
  // 'all' shows every channel; 'trio' is the combined JAMB/WAEC/NECO view;
  // any other value is one exam programme's key.
  const [examPick, setExamPick] = useState<string>('trio');
  const [channelTab, setChannelTab] = useState<'general' | 'subjects'>('general');
  const [sideOpen, setSideOpen] = useState(false);
  const [sideMode, setSideMode] = useState<'create' | 'edit'>('create');
  const [sideId, setSideId] = useState('');
  const [sideSubject, setSideSubject] = useState(false);
  const [sideName, setSideName] = useState('');
  const [sideAudience, setSideAudience] = useState('students');
  const [sideComments, setSideComments] = useState(false);
  const [sideAllowPosts, setSideAllowPosts] = useState(false);
  const [sidePullOff, setSidePullOff] = useState('0');
  const [sidePhotoUrl, setSidePhotoUrl] = useState('');
  const [sidePhotoPreview, setSidePhotoPreview] = useState('');
  const [sideExams, setSideExams] = useState<string[]>([]);
  const [sideBusy, setSideBusy] = useState(false);
  const [sideError, setSideError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [planMsg, setPlanMsg] = useState('');
  const [planRows, setPlanRows] = useState<string[]>([]);
  const [planAction, setPlanAction] = useState<'' | 'create' | 'cleanup'>('');
  const [planBusy, setPlanBusy] = useState<'' | 'preview' | 'run' | 'cleanup-preview' | 'cleanup-run'>('');
  // Batch 161: the console can attach a photo, a video or any file to a post.
  const [attachFile, setAttachFile] = useState<File | null>(null);
  // Batch 930: reference a Library study material in a channel post.
  const [refSheetOpen, setRefSheetOpen] = useState(false);
  const [refItems, setRefItems] = useState<StudyMaterial[]>([]);
  const [refLoading, setRefLoading] = useState(false);
  const [pendingRef, setPendingRef] = useState<StudyMaterial | null>(null);
  const [refViewer, setRefViewer] = useState<StudyMaterial | null>(null);
  const [attachUploading, setAttachUploading] = useState(false);
  const [attachProgress, setAttachProgress] = useState(0);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const headRef = useRef('');

  const loadChannel = useCallback(async (channelId?: string) => {
    try {
      const r: Json = channelId
        ? await api(`/api/tos/chat/channel?channelId=${encodeURIComponent(channelId)}`)
        : await api('/api/tos/chat/channel');
      if (r && r.ok) {
        lastChannelState = r as unknown as ChannelState;
        if ((r as any).head) headRef.current = String((r as any).head);
        saveLastGood('tos:chat:state', lastChannelState);
        setState(r as unknown as ChannelState);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not load the channel.');
    } finally {
      setLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const list: Json = await api('/api/tos/chat/channel/list');
      const chans = list && (list as any).ok ? ((list as any).channels as { id: string; name: string; commentsEnabled?: boolean; allowStudentPosts?: boolean; pullOffMinutes?: number; audience?: string; subject?: string | null; photoUrl?: string | null; examTypes?: string[] }[]) : [];
      setChannels(chans);
      const cachedId = lastChannelState?.channel?.id;
      const wanted = (cachedId && chans.some((c) => c.id === cachedId)) ? cachedId : (chans[0]?.id || '');
      if (wanted) await loadChannel(wanted);
      else { lastChannelState = null; saveLastGood('tos:chat:state', null); setState({ channel: null, messages: [] }); }
    } catch (e: any) {
      setError(e?.message || 'Could not load the channels.');
    } finally {
      setLoading(false);
    }
  }, [loadChannel]);

  const selectChannel = async (channelId: string) => {
    await loadChannel(channelId);
  };

  // Batch 161: one attachment upload. The browser uploads straight to the
  // file host, with a percentage riding along, and posts the hosted URL.
  const uploadAttach = useCallback(async (file: File): Promise<string> => {
    let cached = tosUploadCfg && Date.now() - tosUploadCfg.at < 10 * 60 * 1000 ? tosUploadCfg : null;
    if (!cached) {
      const cfg = await api('/api/tos/chat/upload-config');
      cached = { cloud: String((cfg as any)?.cloud || ''), preset: String((cfg as any)?.preset || ''), folder: String((cfg as any)?.folder || 'tos/chat'), at: Date.now() };
      tosUploadCfg = cached;
    }
    const { cloud, preset, folder } = cached;
    if (!cloud || !preset) throw new Error('File hosting is not configured. Try again later.');
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') || file.type.startsWith('audio/') ? 'video' : 'raw';
    const form = new FormData();
    form.append('upload_preset', preset);
    form.append('folder', folder);
    form.append('file', file);
    setAttachProgress(1);
    return await new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloud}/${kind}/upload`);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) setAttachProgress(Math.max(1, Math.round((e.loaded / e.total) * 100))); };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) resolve(String(data.secure_url));
          else reject(new Error((data && data.error && data.error.message) || 'The file could not be uploaded. Try again.'));
        } catch { reject(new Error('The file could not be uploaded. Try again.')); }
      };
      xhr.onerror = () => reject(new Error('The file could not be uploaded. Try again.'));
      xhr.send(form);
    });
  }, []);

  // Batch 161: live delivery. While the console is open and the tab visible,
  // a one-read head check runs every two seconds and a changed head pulls the
  // real messages, so a new post lands almost immediately.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const cid = lastChannelState?.channel?.id;
      if (!alive || document.hidden || !cid) return;
      try {
        const h: any = await api(`/api/tos/chat/channel?channelId=${encodeURIComponent(cid)}&headOnly=1`);
        const head = String((h && h.head) || '');
        if (head && head !== headRef.current) await loadChannel(cid);
      } catch { /* the next tick tries again */ }
    };
    const t = setInterval(tick, 2000);
    const wake = () => { const cid = lastChannelState?.channel?.id; if (alive && !document.hidden && cid) loadChannel(cid); };
    document.addEventListener('visibilitychange', wake);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, [loadChannel]);

  useEffect(() => { load(); }, [load]);

  // The exam programmes for the dropdown and the sidebar's exam picker.
  useEffect(() => {
    api('/api/tos/exam-types')
      .then((r) => { if (r && (r as any).ok) setExams(((r as any).exams || []).map((e: any) => ({ id: String(e.id || ''), name: String(e.name || '') }))); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [state?.messages.length]);

  const examKeyOfId = (id: string) => String(id || '').replace(/^exam-/, '');

  // Which channels the picked dropdown option shows: an untagged channel
  // (like an older general channel) belongs to every exam, and the combined
  // trio option pools the three exams that share their channels.
  const matchesExam = (c: { examTypes?: string[] }) => {
    if (examPick === 'all') return true;
    const tags = c.examTypes || [];
    if (tags.length === 0) return true;
    return tags.some((k) => (examPick === 'trio' ? TRIO_EXAMS : [examPick]).includes(k));
  };
  const generalList = channels.filter((c) => !c.subject && matchesExam(c));
  const subjectList = channels.filter((c) => Boolean(c.subject) && matchesExam(c));
  const shownList = channelTab === 'general' ? generalList : subjectList;
  const examNamesOf = (keys: string[]) => keys.map((k) => exams.find((e) => examKeyOfId(e.id) === k)?.name || k).join(' · ');
  const audienceLabel = (a?: string) => (a === 'tutors' ? 'Tutors' : a === 'centre_admins' ? 'Admins' : 'Students');

  const openCreate = () => {
    setSideMode('create');
    setSideId('');
    setSideSubject(false);
    setSideName('');
    setSideAudience('students');
    setSideComments(false);
    setSideAllowPosts(false);
    setSidePullOff('0');
    setSidePhotoUrl('');
    setSidePhotoPreview('');
    setSideExams(TRIO_EXAMS.filter((k) => exams.some((e) => examKeyOfId(e.id) === k)));
    setSideError('');
    setSideOpen(true);
  };

  const openEdit = (c: { id: string; name: string; commentsEnabled?: boolean; allowStudentPosts?: boolean; pullOffMinutes?: number; audience?: string; subject?: string | null; photoUrl?: string | null; examTypes?: string[] }) => {
    setSideMode('edit');
    setSideId(c.id);
    setSideSubject(Boolean(c.subject));
    setSideName(c.name);
    setSideAudience(c.audience === 'tutors' ? 'tutors' : c.audience === 'centre_admins' ? 'centre_admins' : 'students');
    setSideComments(c.commentsEnabled === true);
    setSideAllowPosts(c.allowStudentPosts === true);
    setSidePullOff(String(Math.round(Number(c.pullOffMinutes) || 0)));
    setSidePhotoUrl(c.photoUrl || '');
    setSidePhotoPreview(c.photoUrl || '');
    setSideExams(c.subject ? [] : [...(c.examTypes || [])]);
    setSideError('');
    setSideOpen(true);
  };

  const closeSide = () => {
    setSideOpen(false);
    setPlanMsg('');
    setPlanRows([]);
    setPlanAction('');
  };

  const toggleExam = (key: string) => setSideExams((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const pickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setSideError('');
    try {
      const dataUrl = await shrinkChannelPhoto(file);
      setSidePhotoPreview(dataUrl);
      const r: Json = await api('/api/tos/chat/channel-photo', { method: 'POST', body: { dataUrl } });
      if (r && (r as any).ok && (r as any).url) setSidePhotoUrl(String((r as any).url));
      else setSideError((r && (r as any).error) || 'Could not upload the picture.');
    } catch (err: any) {
      setSideError(err?.message || 'Could not upload the picture.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const clearPhoto = () => {
    setSidePhotoUrl('');
    setSidePhotoPreview('');
  };

  const saveSide = async () => {
    if (sideBusy) return;
    const name = sideName.trim();
    if (!name) { setSideError('Name the channel first.'); return; }
    setSideBusy(true);
    setSideError('');
    try {
      if (sideMode === 'create') {
        const r: Json = await api('/api/tos/chat/channel/create', { method: 'POST', body: { name, commentsEnabled: sideComments, allowStudentPosts: sideAllowPosts, pullOffMinutes: Math.round(Number(sidePullOff) || 0), audience: sideAudience, photoUrl: sidePhotoUrl, examTypes: sideExams } });
        if (r && r.ok) { setSideOpen(false); await load(); onChanged(); }
        else setSideError((r && (r as any).error) || 'Could not create the channel.');
      } else {
        const body: Record<string, unknown> = { channelId: sideId, name, commentsEnabled: sideComments, allowStudentPosts: sideAllowPosts, pullOffMinutes: Math.round(Number(sidePullOff) || 0), audience: sideAudience, photoUrl: sidePhotoUrl };
        // A subject channel's exam list belongs to the registry, so only a
        // custom channel sends its exam programmes back.
        if (!sideSubject) body.examTypes = sideExams;
        const r: Json = await api('/api/tos/chat/channel/update', { method: 'POST', body });
        if (r && r.ok) { setSideOpen(false); await load(); onChanged(); }
        else setSideError((r && (r as any).error) || 'Could not save the channel.');
      }
    } catch (e: any) {
      setSideError(e?.message || 'Could not save the channel.');
    } finally {
      setSideBusy(false);
    }
  };

  const previewSubjectChannels = async () => {
    setPlanBusy('preview'); setError(''); setPlanMsg(''); setPlanRows([]); setPlanAction('');
    try {
      const r: Json = await api('/api/tos/chat/subject-channels/preview');
      if (r && (r as any).ok) {
        const create: any[] = (r as any).toCreate || [];
        const extend: any[] = (r as any).toExtend || [];
        if (create.length === 0 && extend.length === 0) {
          setPlanMsg('Every registry subject already has its channel. Nothing to do.');
          return;
        }
        setPlanAction('create');
        setPlanMsg(`Will create ${create.length} new subject channel(s) and extend ${extend.length} existing one(s) with another exam. Confirm to run.`);
        setPlanRows([...create.map((c) => `New: ${c.subject} (${(c.exams || []).join(', ') || 'no exam'})`), ...extend.map((c) => `Extend: ${c.subject} + ${(c.exams || []).join(', ')}`)].slice(0, 12));
      } else setError((r && (r as any).error) || 'Could not build the plan.');
    } catch (e: any) {
      setError(e?.message || 'Could not build the plan.');
    } finally { setPlanBusy(''); }
  };

  const runSubjectBackfill = async () => {
    setPlanBusy('run'); setError('');
    try {
      const r: Json = await api('/api/tos/chat/subject-channels/backfill', { method: 'POST', body: {} });
      if (r && (r as any).ok) {
        setPlanMsg(`Done: ${(r as any).created} channel(s) created, ${(r as any).extended} extended with another exam.`);
        setPlanRows([]); setPlanAction('');
        await load(); onChanged();
      } else setError((r && (r as any).error) || 'Could not create the channels.');
    } catch (e: any) {
      setError(e?.message || 'Could not create the channels.');
    } finally { setPlanBusy(''); }
  };

  const previewCleanup = async () => {
    setPlanBusy('cleanup-preview'); setError(''); setPlanMsg(''); setPlanRows([]); setPlanAction('');
    try {
      const r: Json = await api('/api/tos/chat/subject-groups/preview');
      if (r && (r as any).ok) {
        const count = Number((r as any).count || 0);
        if (count === 0) { setPlanMsg('No old facility subject groups found. Nothing to remove.'); return; }
        setPlanAction('cleanup');
        setPlanMsg(`${count} old facility subject group(s) will be removed, messages included. Confirm to delete.`);
        setPlanRows(((r as any).groups || []).slice(0, 12).map((g: any) => `${g.name} · ${g.centreName}`));
      } else setError((r && (r as any).error) || 'Could not list the old groups.');
    } catch (e: any) {
      setError(e?.message || 'Could not list the old groups.');
    } finally { setPlanBusy(''); }
  };

  const runCleanup = async () => {
    setPlanBusy('cleanup-run'); setError('');
    try {
      const r: Json = await api('/api/tos/chat/subject-groups/delete', { method: 'POST', body: { confirm: 'DELETE' } });
      if (r && (r as any).ok) {
        setPlanMsg(`Done: ${(r as any).deleted} old subject group(s) removed.`);
        setPlanRows([]); setPlanAction('');
        await load(); onChanged();
      } else setError((r && (r as any).error) || 'Could not remove the old groups.');
    } catch (e: any) {
      setError(e?.message || 'Could not remove the old groups.');
    } finally { setPlanBusy(''); }
  };

  // Batch 930: the picker reads the Library (last 30 days, capped) when it
  // opens, so the sheet never runs long and never shows stale shares.
  const openRefSheet = async () => {
    setRefSheetOpen(true);
    setRefLoading(true);
    try {
      const r = await api('/api/tos/tos-materials');
      const list = ((r as any)?.materials || (r as any)?.items || []) as StudyMaterial[];
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      setRefItems(list
        .filter((m) => m.uploadedAt && Date.parse(String(m.uploadedAt)) >= cutoff)
        .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')))
        .slice(0, 10));
    } catch { setRefItems([]); }
    finally { setRefLoading(false); }
  };

  const post = async () => {
    const text = draft.trim();
    if (!text && !attachFile && !pendingRef) return;
    setPosting(true);
    setError('');
    try {
      const body: Record<string, unknown> = { text, channelId: state?.channel?.id, replyTo: replyTo ? replyTo.id : undefined };
      // Batch 930: only the id travels; the server writes the snapshot.
      if (pendingRef) body.materialId = pendingRef.id;
      if (attachFile) {
        setAttachUploading(true);
        const url = await uploadAttach(attachFile);
        if (attachFile.type.startsWith('image/')) body.photoUrl = url;
        else {
          body.fileUrl = url;
          body.fileName = attachFile.name.slice(0, 120);
          body.fileKind = attachFile.type.startsWith('video/') ? 'video' : 'file';
          body.fileSize = attachFile.size;
        }
      }
      const r: Json = await api('/api/tos/chat/channel/messages', { method: 'POST', body });
      if (r && r.ok) { setDraft(''); setReplyTo(null); setAttachFile(null); setPendingRef(null); await loadChannel(state?.channel?.id || undefined); }
      else setError((r && (r as any).error) || 'Could not post.');
    } catch (e: any) {
      setError(e?.message || 'Could not post.');
    } finally { setPosting(false); setAttachUploading(false); setAttachProgress(0); }
  };

  const myUid = (state?.messages || []).find((m) => m.mine)?.uid || '';

  const applyReaction = (msgId: string, uid: string, emoji: string | null) => {
    setState((prev) => {
      if (!prev) return prev;
      const msgs = (prev.messages || []).map((m) => {
        if (m.id !== msgId) return m;
        const r: Record<string, string> = {};
        Object.entries(m.reactions || {}).forEach(([k, v]) => { if (typeof v === 'string' && v) r[k] = v; });
        if (emoji && r[uid] !== emoji) r[uid] = emoji;
        else delete r[uid];
        return { ...m, reactions: Object.keys(r).length ? r : null };
      });
      return { ...prev, messages: msgs };
    });
  };

  const doReact = async (m: ChannelMessage, emoji: string) => {
    const mineNow = (m.reactions || {})[myUid];
    applyReaction(m.id, myUid, mineNow === emoji ? null : emoji);
    try {
      await api(`/api/tos/chat/channel/messages/${m.id}/react`, { method: 'POST', body: { emoji } });
    } catch (e: any) {
      setError(e?.message || 'Could not react.');
      load();
    }
  };

  const doDelete = async (m: ChannelMessage) => {
    setError('');
    try {
      await api(`/api/tos/chat/channel/messages/${m.id}/remove`, { method: 'POST', body: {} });
      await load();
    } catch (e: any) {
      setError(e?.message || 'Could not remove the message.');
    }
  };

  const doCopy = async (m: ChannelMessage) => {
    const ok = await copyText(m.text || '');
    if (!ok) setError('Could not copy on this device.');
  };

  const sidePanel = (
    <div className={`fixed inset-0 z-50 ${sideOpen ? '' : 'hidden'}`}>
      <div className="absolute inset-0 bg-black/60" onClick={closeSide} />
      <div role="dialog" aria-label="Channel settings" className="absolute right-0 top-0 h-full w-full max-w-sm bg-slate-900 border-l border-white/10 shadow-2xl overflow-y-auto p-4 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-slate-100">{sideMode === 'create' ? 'New channel' : 'Channel settings'}</p>
          <button onClick={closeSide} aria-label="Close" className="rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-200"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl overflow-hidden bg-slate-950/60 border border-white/10 shrink-0 flex items-center justify-center">
            {sidePhotoPreview ? <img src={sidePhotoPreview} alt="Channel picture" className="w-full h-full object-cover" /> : <Camera className="w-5 h-5 text-slate-500" />}
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-white/10 text-slate-200 hover:border-white/25 cursor-pointer w-fit ${photoBusy ? 'opacity-60' : ''}`}>
              {photoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              {sidePhotoUrl || sidePhotoPreview ? 'Change picture' : 'Add profile picture'}
              <input type="file" accept="image/*" className="hidden" onChange={pickPhoto} disabled={photoBusy} />
            </label>
            {(sidePhotoUrl || sidePhotoPreview) && (
              <button onClick={clearPhoto} className="text-[10px] text-slate-400 underline w-fit">Remove picture</button>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Channel name</Label>
          <input value={sideName} onChange={(e) => setSideName(e.target.value)} placeholder="Channel name, e.g. Mock and Practice" className={inputCls} />
        </div>
        <div className="space-y-1.5">
          <Label>Who reads it</Label>
          <select value={sideAudience} onChange={(e) => setSideAudience(e.target.value)} aria-label="Who this channel reaches" className={inputCls}>
            <option value="students">Students</option>
            <option value="tutors">Tutors</option>
            <option value="centre_admins">Facility admins</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-300 font-medium cursor-pointer select-none w-fit">
          <input type="checkbox" checked={sideComments} onChange={(e) => setSideComments(e.target.checked)} className="accent-orange-500 w-4 h-4" />
          Allow comments on posts
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-300 font-medium cursor-pointer select-none w-fit">
          <input type="checkbox" checked={sideAllowPosts} onChange={(e) => setSideAllowPosts(e.target.checked)} className="accent-orange-500 w-4 h-4" />
          Let members post here
        </label>
        {sideAllowPosts && (
          <div className="space-y-1.5">
            <Label>Pull-off before a member posts again</Label>
            <select value={sidePullOff} onChange={(e) => setSidePullOff(e.target.value)} aria-label="Pull-off before a member posts again" className={inputCls}>
              <option value="0">Follow the TOS-wide setting</option>
              <option value="-1">No pull-off in this channel</option>
              <option value="5">5 minutes</option>
              <option value="10">10 minutes</option>
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">1 hour</option>
              <option value="120">2 hours</option>
              <option value="360">6 hours</option>
              <option value="720">12 hours</option>
              <option value="1440">1 day</option>
            </select>
          </div>
        )}
        {!sideSubject && (
          <div className="space-y-1.5">
            <Label>Exam programmes</Label>
            <p className="text-[10px] text-slate-400">Leave every chip off and the channel shows under every exam.</p>
            <div className="flex flex-wrap gap-1.5">
              {exams.map((e) => {
                const key = examKeyOfId(e.id);
                const on = sideExams.includes(key);
                return (
                  <button key={e.id} onClick={() => toggleExam(key)} aria-pressed={on} className={`px-2.5 py-1.5 rounded-full text-[10px] font-bold border ${on ? 'bg-orange-500 text-white border-orange-500' : 'text-slate-300 border-white/10 hover:border-white/25'}`}>
                    {e.name}
                  </button>
                );
              })}
              {exams.length === 0 && <p className="text-[10px] text-slate-500">No exams in the registry yet.</p>}
            </div>
          </div>
        )}
        <button onClick={saveSide} disabled={sideBusy} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50">
          {sideBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {sideMode === 'create' ? 'Create channel' : 'Save changes'}
        </button>
        {sideError && <p className="text-xs text-red-300">{sideError}</p>}
        <div className="pt-3 border-t border-white/10 space-y-2">
          <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Subject channels</p>
          <p className="text-[11px] text-slate-400">Subject channels are created from the exam registry, one per unique subject, each with its own icon. Students only see the subjects they are enrolled in.</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={previewSubjectChannels} disabled={planBusy !== ''} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-orange-500 text-white disabled:opacity-50">
              {planBusy === 'preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Create from the registry
            </button>
            <button onClick={previewCleanup} disabled={planBusy !== ''} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold text-red-300 border border-red-400/30 disabled:opacity-50">
              {planBusy === 'cleanup-preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />} Remove old facility subject groups
            </button>
          </div>
          {planMsg && <p className="text-[11px] text-slate-300 whitespace-pre-wrap">{planMsg}</p>}
          {planRows.length > 0 && (
            <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 space-y-0.5">
              {planRows.map((row, i) => <p key={i} className="text-[10px] text-slate-400 truncate">{row}</p>)}
            </div>
          )}
          {planAction === 'create' && (
            <button onClick={runSubjectBackfill} disabled={planBusy !== ''} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-orange-500 text-white disabled:opacity-50">
              {planBusy === 'run' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Confirm create
            </button>
          )}
          {planAction === 'cleanup' && (
            <button onClick={runCleanup} disabled={planBusy !== ''} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold bg-red-500 text-white disabled:opacity-50">
              {planBusy === 'cleanup-run' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Confirm delete
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (loading && !state) {
    // Batch 298: skeleton panel while the channels' first sync runs, the
    // same stand-in the portals' chat list uses - quiet rows instead of a
    // spinner, so the section holds its shape until the channels land.
    return (
      <Card>
        <div className="space-y-3" role="status" aria-label="Loading channels">
          <span className="block h-4 w-24 rounded bg-white/10 animate-pulse" />
          <span className="block h-9 w-full rounded-xl bg-white/5 animate-pulse" />
          <div className="flex gap-2">
            <span className="h-9 flex-1 rounded-xl bg-white/5 animate-pulse" />
            <span className="h-9 flex-1 rounded-xl bg-white/5 animate-pulse" />
          </div>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-xl border border-white/10">
              <span className="w-9 h-9 rounded-xl bg-white/10 shrink-0 animate-pulse" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3 w-1/3 rounded bg-white/10 animate-pulse" />
                <span className="block h-2.5 w-2/3 rounded bg-white/5 animate-pulse" />
              </span>
            </div>
          ))}
        </div>
      </Card>
    );
  }

  if (!state || !state.channel) {
    return (
      <>
        <Card>
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-500/15 flex items-center justify-center shrink-0"><Megaphone className="w-4.5 h-4.5 text-orange-300" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-100">No channels yet</p>
              <p className="text-xs text-slate-400 mt-1">Each channel reaches one audience: students, tutors or facility admins. Only TOS posts; that audience reads. Create as many as you need.</p>
              <div className="mt-3">
                <button onClick={openCreate} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-orange-500 text-white hover:bg-orange-600"><Plus className="w-4 h-4" /> New channel</button>
              </div>
              {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
            </div>
          </div>
        </Card>
        {sidePanel}
      </>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm font-bold text-slate-100">Channels</p>
            <div className="flex gap-2">
              <button onClick={load} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-300 border border-white/10 hover:border-white/25"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
              <button onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-orange-500 text-white hover:bg-orange-600"><Plus className="w-3.5 h-3.5" /> New channel</button>
            </div>
          </div>
          <p className="text-xs text-slate-400">Pick an exam programme, then flip between the general channels and the subject channels. Only TOS posts unless a channel opens posting to its members.</p>
          <select aria-label="Exam programme" value={examPick} onChange={(e) => setExamPick(e.target.value)} className={inputCls}>
            <option value="all">All exams ({channels.length})</option>
            <option value="trio">JAMB · WAEC · NECO ({channels.filter((c) => (c.examTypes || []).length === 0 || (c.examTypes || []).some((k) => TRIO_EXAMS.includes(k))).length})</option>
            {exams.filter((e) => !TRIO_EXAMS.includes(examKeyOfId(e.id))).map((e) => {
              const key = examKeyOfId(e.id);
              return <option key={e.id} value={key}>{e.name} ({channels.filter((c) => (c.examTypes || []).includes(key)).length})</option>;
            })}
          </select>
          <div className="flex gap-2">
            <button aria-pressed={channelTab === 'general'} onClick={() => setChannelTab('general')} className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border ${channelTab === 'general' ? 'bg-orange-500 text-white border-orange-500' : 'text-slate-300 border-white/10 hover:border-white/25'}`}>General ({generalList.length})</button>
            <button aria-pressed={channelTab === 'subjects'} onClick={() => setChannelTab('subjects')} className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border ${channelTab === 'subjects' ? 'bg-orange-500 text-white border-orange-500' : 'text-slate-300 border-white/10 hover:border-white/25'}`}>Subjects ({subjectList.length})</button>
          </div>
          {shownList.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">Nothing under this pick yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {shownList.map((c) => {
                const active = state.channel && state.channel.id === c.id;
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => selectChannel(c.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectChannel(c.id); } }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl border text-left cursor-pointer ${active ? 'bg-orange-500/15 border-orange-400/40' : 'border-white/10 hover:border-white/25'}`}
                  >
                    <div className="w-9 h-9 rounded-xl overflow-hidden bg-slate-950/60 border border-white/10 shrink-0 flex items-center justify-center">
                      {c.subject
                        ? <img src={channelPhotoOrTile(c.subject, c.photoUrl) || ''} alt="" className="w-full h-full object-cover" />
                        : c.photoUrl ? <img src={c.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : <Megaphone className="w-4 h-4 text-orange-300" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-100 truncate">
                        {c.name}
                        <span className={`ml-1.5 text-[9px] font-black uppercase tracking-wider ${active ? 'text-orange-200' : 'text-slate-500'}`}>{c.subject ? 'Subject' : audienceLabel(c.audience)}</span>
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {c.subject
                          ? (examNamesOf(c.examTypes || []) || 'No exam')
                          : `${(c.examTypes || []).length ? examNamesOf(c.examTypes || []) : 'All exams'}${c.commentsEnabled ? ' · comments on' : ' · announcement'}${c.allowStudentPosts ? ' · posting open' : ''}`}
                      </p>
                    </div>
                    <button onClick={(e) => { e.stopPropagation(); openEdit(c); }} aria-label={`Settings for ${c.name}`} className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/10"><Settings2 className="w-4 h-4" /></button>
                  </div>
                );
              })}
            </div>
          )}
          {error && <p className="text-xs text-red-300">{error}</p>}
        </div>
      </Card>
      <Card>
        <div ref={listRef} className="h-[calc(100dvh-330px)] min-h-[320px] overflow-y-auto space-y-2.5 pr-1">
          {state.messages.length === 0 && <p className="text-xs text-slate-500 py-6 text-center">No messages yet.</p>}
          {state.messages.slice().sort((a, b) => a.at - b.at).map((m) => {
            const removed = removedOf(m);
            const press = makeLongPress(() => { if (!removed) setActionMsg(m); });
            return (
              <div key={m.id} className={`rounded-xl px-3 py-2 border ${removed ? 'border-red-400/20 bg-red-500/5' : m.role === 'tos' ? 'border-orange-400/25 bg-orange-500/10' : 'border-white/10 bg-slate-950/40'}`}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-100">{m.role === 'tos' ? 'Admin' : (m.username || 'Member')}</span>
                  {m.role === 'tos' && <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300">Admin</span>}
                  <span className="text-[10px] text-slate-500">{fmtWhen(m.at)}</span>
                </div>
                {m.forwardedFrom && <p className="text-[10px] font-bold italic text-slate-500 mt-1">Forwarded from {m.forwardedFrom}</p>}
                {removed
                  ? <p className="text-xs text-red-300/80 italic mt-1">Removed by {removed.byRole === 'tos' ? 'TOS' : 'the facility'}.</p>
                  : (
                    <div {...press} className="cursor-pointer select-none">
                      {m.replyTo && (
                        <div className="mt-1 mb-1 rounded-lg border-l-2 border-orange-400/50 bg-white/5 px-2 py-1">
                          <p className="text-[10px] font-black text-orange-300">{m.replyTo.username}</p>
                          <p className="text-[10px] truncate text-slate-400">{m.replyTo.excerpt}</p>
                        </div>
                      )}
                      {m.materialRef && (
                        <div className="mt-1.5">
                          <MaterialRefCard mat={m.materialRef} mine={m.role === 'tos'} onOpen={() => setRefViewer(refToStudyMaterial(m.materialRef as MaterialRef))} />
                        </div>
                      )}
                      {(m.photoUrl || m.fileUrl) && (
                        <div className="mt-1.5">
                          {m.photoUrl && <img src={m.photoUrl} alt="Attached photo" className="rounded-lg max-h-64 w-auto max-w-full block cursor-pointer" onClick={() => window.open(m.photoUrl as string, '_blank', 'noopener')} />}
                          {!m.photoUrl && m.fileUrl && m.fileKind === 'video' && <video src={m.fileUrl as string} controls className="rounded-lg max-h-72 w-auto max-w-full block" />}
                          {!m.photoUrl && m.fileUrl && m.fileKind !== 'video' && (
                            <a href={m.fileUrl as string} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-[11px] font-bold text-slate-200 hover:border-white/30">
                              <Paperclip className="w-3.5 h-3.5 text-orange-300 shrink-0" />
                              <span className="truncate">{m.fileName || 'File'}</span>
                            </a>
                          )}
                        </div>
                      )}
                      {m.text && <p className="text-xs text-slate-200 mt-1 whitespace-pre-wrap break-words">{m.text}</p>}
                    </div>
                  )}
                {!removed && (
                  <ReactionChips reactions={m.reactions} mineUid={myUid} onToggle={(emoji) => doReact(m, emoji)} />
                )}
              </div>
            );
          })}
        </div>
        {replyTo && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-orange-400/30 bg-orange-500/10 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black text-orange-300">Replying to {replyTo.username}</p>
              <p className="text-[11px] text-slate-400 truncate">{replyTo.text || 'Message'}</p>
            </div>
            <button onClick={() => setReplyTo(null)} className="rounded-full p-1 text-slate-400 hover:bg-white/10" aria-label="Cancel reply">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {attachFile && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-orange-400/30 bg-orange-500/10 px-3 py-2">
            <Paperclip className="w-3.5 h-3.5 text-orange-300 shrink-0" />
            <span className="text-[11px] text-slate-300 truncate flex-1">{attachFile.name}</span>
            {attachUploading && <span className="text-[10px] font-black text-orange-300">{attachProgress}%</span>}
            <button onClick={() => setAttachFile(null)} disabled={attachUploading} className="rounded-full p-1 text-slate-400 hover:bg-white/10 disabled:opacity-40" aria-label="Remove attachment"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        {pendingRef && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2">
            <BookOpen className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span className="text-[11px] text-slate-300 truncate flex-1">{pendingRef.title || 'Study material'}</span>
            <button onClick={() => setPendingRef(null)} className="rounded-full p-1 text-slate-400 hover:bg-white/10" aria-label="Remove reference"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        <div className="mt-3 flex items-end gap-2">
          <input ref={attachInputRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) { setAttachFile(f); setError(''); } }} />
          <button
            onClick={() => { void openRefSheet(); }}
            disabled={posting || attachUploading}
            className="shrink-0 w-10 h-10 rounded-xl border border-white/15 bg-slate-950/40 text-slate-300 hover:border-white/30 hover:text-white flex items-center justify-center disabled:opacity-40"
            title="Reference a study material"
            aria-label="Reference a study material"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            onClick={() => { if (attachInputRef.current) attachInputRef.current.click(); }}
            disabled={posting || attachUploading}
            className="shrink-0 w-10 h-10 rounded-xl border border-white/15 bg-slate-950/40 text-slate-300 hover:border-white/30 hover:text-white flex items-center justify-center disabled:opacity-40"
            title="Attach a photo, video or file"
            aria-label="Attach a photo, video or file"
          >
            <Plus className="w-4 h-4" />
          </button>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} placeholder="Write to every facility..." className={inputCls + ' resize-none'} />
          <button onClick={post} disabled={posting || (!draft.trim() && !attachFile && !pendingRef)} className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-40">
            {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Post
          </button>
        </div>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      </Card>

      {/* Batch 930: the Library picker and the material viewer. */}
      <MaterialPickerSheet
        open={refSheetOpen}
        items={refItems}
        emptyNote={refLoading ? 'Loading the Library…' : 'Nothing in the Library yet for the last 30 days.'}
        dark
        onPick={(m) => { setRefSheetOpen(false); setPendingRef(m); }}
        onClose={() => setRefSheetOpen(false)}
      />
      {refViewer && <MaterialViewer material={refViewer} onClose={() => setRefViewer(null)} />}
      {actionMsg && (
        <MessageActionSheet
          message={actionMsg}
          onClose={() => setActionMsg(null)}
          onReact={(emoji) => doReact(actionMsg, emoji)}
          onReply={() => setReplyTo(actionMsg)}
          onDelete={() => doDelete(actionMsg)}
          onCopy={actionMsg.text ? () => doCopy(actionMsg) : undefined}
        />
      )}
      {sidePanel}
    </div>
  );
};

// ---------------------------------------------------------------- Settings

const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string; hint: string }> = ({ on, onChange, label, hint }) => (
  <button onClick={() => onChange(!on)} className="w-full flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/40 px-3.5 py-3 text-left hover:border-white/25 transition-colors">
    <span>
      <span className="block text-xs font-bold text-slate-100">{label}</span>
      <span className="block text-[11px] text-slate-400 mt-0.5">{hint}</span>
    </span>
    <span className={`shrink-0 w-10 h-6 rounded-full relative transition-colors ${on ? 'bg-orange-500' : 'bg-white/15'}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  </button>
);

const SettingsTab: React.FC<{ onSaved: () => void }> = ({ onSaved }) => {
  const [s, setS] = useState<TosChatSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    try {
      const r: Json = await api('/api/tos/chat/settings');
      if (r && r.ok) setS((r as any).settings as TosChatSettings);
    } catch (e: any) {
      setError(e?.message || 'Could not load the chat settings.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const set = (key: keyof TosChatSettings, value: any) => {
    setDone(false);
    setS((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  // Nested setter for the status limits block in the settings screen.
  const setSt = (key: string, value: any) => {
    setS((prev) => prev ? { ...prev, status: { ...(prev.status || {}), [key]: value } as TosChatSettings['status'] } : prev);
  };

  const save = async () => {
    if (!s) return;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      const r: Json = await api('/api/tos/chat/settings', { method: 'PUT', body: { settings: s } });
      if (r && r.ok) {
        setS((r as any).settings as TosChatSettings);
        setDone(true);
        onSaved();
      } else {
        setError((r && (r as any).error) || 'Could not save.');
      }
    } catch (e: any) {
      setError(e?.message || 'Could not save.');
    } finally { setBusy(false); }
  };

  if (!s) {
    return error
      ? <Card><p className="text-xs text-red-300">{error}</p></Card>
      : (
        <Card>
          {/* Batch 298: quiet form skeleton while the settings' first read
              runs, the same stand-in the other chat surfaces use. */}
          <div className="space-y-3" role="status" aria-label="Loading settings">
            <span className="block h-4 w-32 rounded bg-white/10 animate-pulse" />
            <span className="block h-3 w-2/3 rounded bg-white/5 animate-pulse" />
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i: number) => (
                <div key={i} className="space-y-2">
                  <span className="block h-2.5 w-1/2 rounded bg-white/10 animate-pulse" />
                  <span className="block h-9 w-full rounded-xl bg-white/5 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        </Card>
      );
  }

  const changed = true; // A plain Save button; nothing to confirm.

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-sm font-bold text-slate-100 mb-1">Platform chat limits</p>
        <p className="text-xs text-slate-400 mb-4">These apply to every facility. Facility settings sit inside these limits; they can be stricter, never wider.</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Practice average to post or comment (%)</Label>
            <ModernSelect
              value={s.mockPracticeThresholdPercent}
              onChange={(v: unknown) => set('mockPracticeThresholdPercent', Number(v))}
              options={[
                { value: 0, label: 'Off' },
                { value: 30, label: '30%' },
                { value: 40, label: '40%' },
                { value: 50, label: '50%' },
                { value: 60, label: '60%' },
                { value: 70, label: '70%' },
                { value: 80, label: '80%' },
                { value: 90, label: '90%' },
              ]}
            />
            <p className="text-[11px] text-slate-500 font-medium mt-1">Students below this rolling 7-day practice average cannot post or comment in channels. Off keeps every channel open to everyone.</p>
          </div>
          <div>
            <Label>Subjects a student must practice</Label>
            <ModernSelect
              value={s.mockPracticeMinSubjects}
              onChange={(v: unknown) => set('mockPracticeMinSubjects', Number(v))}
              options={[
                { value: 0, label: 'Off' },
                { value: 1, label: '1 subject' },
                { value: 2, label: '2 subjects' },
                { value: 3, label: '3 subjects' },
                { value: 4, label: '4 subjects' },
                { value: 5, label: '5 subjects' },
                { value: 6, label: '6 subjects' },
                { value: 7, label: '7 subjects' },
                { value: 8, label: '8 subjects' },
                { value: 9, label: '9 subjects' },
                { value: 10, label: '10 subjects' },
              ]}
            />
            <p className="text-[11px] text-slate-500 font-medium mt-1">How many different subjects a student must have practiced in their last 7 days before posting or commenting anywhere. Works with the average above: a student must meet both.</p>
          </div>
          <div>
            <Label>Message length cap (characters)</Label>
            <input type="number" min={100} max={8000} value={s.messageMaxChars} onChange={(e) => set('messageMaxChars', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Photo size cap (KB)</Label>
            <input type="number" min={10} max={10240} value={s.photoMaxKb} onChange={(e) => set('photoMaxKb', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Message retention (days)</Label>
            <input type="number" min={1} max={365} value={s.retentionDays} onChange={(e) => set('retentionDays', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Pull-off before a member posts again (TOS-wide)</Label>
            <ModernSelect
              value={s.globalPullOffMinutes}
              onChange={(v: unknown) => set('globalPullOffMinutes', Number(v))}
              options={[
                { value: 0, label: 'Off' },
                { value: 5, label: '5 minutes' },
                { value: 10, label: '10 minutes' },
                { value: 15, label: '15 minutes' },
                { value: 30, label: '30 minutes' },
                { value: 60, label: '1 hour' },
                { value: 120, label: '2 hours' },
                { value: 360, label: '6 hours' },
                { value: 720, label: '12 hours' },
                { value: 1440, label: '1 day' },
              ]}
            />
            <p className="text-[11px] text-slate-500 font-medium mt-1">The gap every member waits between their own posts, in every channel at once. A channel can set its own pull-off to override this, or choose no pull-off to be exempt.</p>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mt-3">Ranges: messages 100 to 8000 characters, photos 10 to 10240 KB, retention 1 to 365 days, threshold 0 to 100%, subjects 0 to 10. Values outside are clamped on save.</p>
      </Card>

      <Card>
        <h3 className="text-sm font-black text-white mb-4">Status limits</h3>
        <p className="text-[11px] text-slate-400 mb-4">The same limits the student and staff status screens enforce, all stored here and checked on the server.</p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label>Updates stay up (hours)</Label>
            <input type="number" min={1} max={720} value={s.status?.lastsHours ?? 24} onChange={(e) => setSt('lastsHours', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Updates per member per day</Label>
            <input type="number" min={1} max={20} value={s.status?.statusesPerDay ?? 5} onChange={(e) => setSt('statusesPerDay', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Video length cap (seconds)</Label>
            <input type="number" min={5} max={600} value={s.status?.maxVideoSeconds ?? 60} onChange={(e) => setSt('maxVideoSeconds', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Video size cap (MB)</Label>
            <input type="number" min={1} max={500} value={s.status?.maxVideoMb ?? 50} onChange={(e) => setSt('maxVideoMb', Number(e.target.value))} className={inputCls} />
          </div>
          <div>
            <Label>Text update length (chars)</Label>
            <input type="number" min={20} max={1000} value={s.status?.maxTextChars ?? 280} onChange={(e) => setSt('maxTextChars', Number(e.target.value))} className={inputCls} />
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mt-3">What members may post: tap to turn on or off.</p>
        <div className="flex flex-wrap gap-2 mt-2">
          {([
            ['allowText', 'Text'],
            ['allowPhoto', 'Photos'],
            ['allowVideo', 'Videos'],
            ['allowReplies', 'Replies'],
          ] as const).map(([key, label]) => {
            const on = s.status ? s.status[key] !== false : true;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => setSt(key, !on)}
                className={`px-4 py-2 rounded-full text-xs font-black transition ${on ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <p className="text-sm font-bold text-slate-100 mb-1">Automatic TOS posts</p>
        <p className="text-xs text-slate-400 mb-3">These post into the channel on their own. Turning one off silences that announcement; it never blocks the work itself.</p>
        <div className="space-y-2">
          <Toggle on={s.autoPosts.mockOpen} onChange={(v) => set('autoPosts', { ...s.autoPosts, mockOpen: v })} label="Mock opened" hint="Posted when a mock's window opens." />
          <Toggle on={s.autoPosts.resultsOut} onChange={(v) => set('autoPosts', { ...s.autoPosts, resultsOut: v })} label="Results are out" hint="Posted when a mock's results are released." />
          <Toggle on={s.autoPosts.practicePublished} onChange={(v) => set('autoPosts', { ...s.autoPosts, practicePublished: v })} label="New practice questions published" hint="Posted when new practice questions go live." />
        </div>
      </Card>

      <Card>
        <p className="text-sm font-bold text-slate-100 mb-1">Save changes</p>
        <p className="text-xs text-slate-400 mb-3">Settings apply to what happens next; nothing is rewritten in old messages.</p>
        <div className="flex items-end gap-2 flex-wrap">
          <button onClick={save} disabled={busy || !changed} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-40">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save
          </button>
          {done && <span className="text-xs font-bold text-emerald-300 pb-2.5">Saved.</span>}
        </div>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        {s.updatedAt && <p className="mt-3 text-[11px] text-slate-500">Last saved {TIME_FMT.format(new Date(s.updatedAt))} Lagos time.</p>}
      </Card>
    </div>
  );
};

// ------------------------------------------------------------ Escalations

const EscalationsTab: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const [reports, setReports] = useState<EscalatedReport[] | null>(null);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r: Json = await api('/api/tos/chat/reports');
      if (r && r.ok) setReports(((r as any).reports || []) as EscalatedReport[]);
      else setError((r && (r as any).error) || 'Could not load escalated reports.');
    } catch (e: any) {
      setError(e?.message || 'Could not load escalated reports.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (report: EscalatedReport, action: 'remove' | 'dismiss') => {
    setBusyId(report.id);
    setError('');
    try {
      const r: Json = await api(`/api/tos/chat/reports/${report.id}/action`, { method: 'POST', body: { action } });
      if (r && r.ok) { await load(); onChanged(); }
      else setError((r && (r as any).error) || 'Could not act on that report.');
    } catch (e: any) {
      setError(e?.message || 'Could not act on that report.');
    } finally { setBusyId(''); }
  };

  if (reports === null) {
    return error
      ? <Card><p className="text-xs text-red-300">{error}</p></Card>
      : (
        <Card>
          {/* Batch 298: quiet report rows while the escalation list's first
              read runs, the same stand-in the channel list uses. */}
          <div className="space-y-3" role="status" aria-label="Loading reports">
            {[0, 1, 2, 3].map((i: number) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-xl border border-white/10">
                <span className="w-9 h-9 rounded-xl bg-white/10 shrink-0 animate-pulse" />
                <span className="min-w-0 flex-1 space-y-2">
                  <span className="block h-3 w-1/3 rounded bg-white/10 animate-pulse" />
                  <span className="block h-2.5 w-2/3 rounded bg-white/5 animate-pulse" />
                </span>
              </div>
            ))}
          </div>
        </Card>
      );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm font-bold text-slate-100">Escalated to TOS</p>
            <p className="text-xs text-slate-400">Reports facility admins chose to escalate. You see the reported message, the reason, and the facility's name. Nothing else.</p>
          </div>
          <button onClick={load} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-300 border border-white/10 hover:border-white/25"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
        </div>
      </Card>
      {reports.length === 0 && (
        <Card><p className="text-xs text-slate-500 py-6 text-center">Nothing escalated right now.</p></Card>
      )}
      {reports.map((rep) => (
        <Card key={rep.id}>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-100">{rep.centreName || 'Unknown facility'}</span>
                <span className="text-[10px] text-slate-500">{fmtWhen(Number(new Date(rep.createdAt).getTime() || 0))}</span>
              </div>
              <p className="text-xs text-slate-200 mt-2 whitespace-pre-wrap break-words">{rep.messageExcerpt || '(message text unavailable)'}</p>
              <div className="mt-2 flex flex-col gap-1 text-[11px] text-slate-400">
                <span><span className="text-slate-500 font-bold">Reported member:</span> {rep.offenderUsername || '(no username)'}</span>
                <span><span className="text-slate-500 font-bold">Reported by:</span> {rep.reporterUsername || '(no username)'}</span>
                <span><span className="text-slate-500 font-bold">Reason:</span> {rep.reason || '(no reason given)'}</span>
              </div>
            </div>
            <div className="flex flex-col gap-2 shrink-0">
              <button onClick={() => act(rep, 'remove')} disabled={busyId === rep.id} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-red-200 border border-red-400/30 hover:bg-red-500/10 disabled:opacity-40">
                {busyId === rep.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />} Remove the message
              </button>
              <button onClick={() => act(rep, 'dismiss')} disabled={busyId === rep.id} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-300 border border-white/10 hover:border-white/25 disabled:opacity-40">
                <Check className="w-3.5 h-3.5" /> Dismiss
              </button>
            </div>
          </div>
        </Card>
      ))}
      {error && <p className="text-xs text-red-300">{error}</p>}
    </div>
  );
};

// ------------------------------------------------------------- Status tab

// The platform's own status feed. Same settings and limits as the centres'
// status engine, stored under the reserved centre id '__tos__'; every
// student's status overview merges this feed in.
type TosStatusSettings = {
  allowText: boolean;
  allowPhoto: boolean;
  allowVideo: boolean;
  allowMusic: boolean;
  allowReplies: boolean;
  lastsHours: number;
  statusesPerDay: number;
  maxTextChars: number;
  maxVideoSeconds: number;
  maxVideoMb: number;
  maxAudioMb: number;
  photoMaxKb: number;
};

type TosStatusOverview = {
  ok: boolean;
  enabled: boolean;
  settings?: TosStatusSettings;
  me?: {
    name: string;
    username: string;
    avatar?: string;
    latest: {
      statusId: string; kind: string; at: number; expiresAt: number; text: string;
      bg?: string; photoUrl?: string; videoUrl?: string; audioUrl?: string; durationSeconds?: number;
    } | null;
  };
};


// The TOS status preview as a circle, the same look students see in their
// status rail, so the card reads as a status and not a text note.
const TosStatusCircle: React.FC<{ latest: { statusId: string; kind: string; at: number; expiresAt: number; text: string } }> = ({ latest }) => {
  const life = Math.max(1, latest.expiresAt - latest.at);
  const remain = Math.max(0, latest.expiresAt - Date.now());
  const f = Math.max(0, Math.min(1, remain / life));
  const RING = 2 * Math.PI * 30;
  return (
    <span className="relative block w-14 h-14 shrink-0">
      <svg viewBox="0 0 64 64" className="w-14 h-14" aria-hidden="true">
        <circle cx="32" cy="32" r="30" fill="none" stroke="#334155" strokeWidth="3.5" />
        <circle cx="32" cy="32" r="30" fill="none" stroke="#EA580C" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - f)} transform="rotate(-90 32 32)" />
      </svg>
      <span className="absolute inset-[5px] rounded-full overflow-hidden bg-orange-500/15 border border-orange-500/40 flex items-center justify-center text-[10px] font-black text-orange-200">
        {latest.kind === 'text' ? 'Aa' : latest.kind === 'photo' ? 'Pic' : 'Vid'}
      </span>
    </span>
  );
};

const TosStatusTab: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const [data, setData] = useState<TosStatusOverview | null>(() => loadLastGood<TosStatusOverview>('tos:status:overview'));
  const [err, setErr] = useState('');
  const [composingText, setComposingText] = useState(false);
  const [viewing, setViewing] = useState(false);
  const myUid = getAuth().currentUser?.uid || '';
  const [media, setMedia] = useState<{ kind: 'photo' | 'video' | 'music'; file: File } | null>(null);
  const [note, setNote] = useState('');
  const photoRef = React.useRef<HTMLInputElement>(null);
  const videoRef = React.useRef<HTMLInputElement>(null);

  const call = React.useCallback((path: string, opts?: any) => api('/api/tos/chat/status' + path, opts), []);

  React.useEffect(() => {
    let alive = true;
    call('/overview')
      .then((d: any) => {
        if (!alive) return;
        if (d && d.ok) { setData(d); saveLastGood('tos:status:overview', d); setErr(''); }
        else setErr(String(d?.error || 'The status overview could not load.'));
      })
      .catch(() => { if (alive) setErr('The status overview could not load.'); });
    return () => { alive = false; };
  }, [call]);

  const flash = (text: string) => { setNote(text); window.setTimeout(() => setNote(''), 2500); };

  const applyPosted = (status: Record<string, any>) => {
    setComposingText(false);
    setMedia(null);
    setData((prev) => (prev ? { ...prev, me: { name: 'TOS', username: '', ...(prev.me || {}), latest: status } } : prev));
    saveLastGood('tos:status:overview', { ...(data || {}), me: { name: 'TOS', username: '', latest: status } } as TosStatusOverview);
    onChanged();
  };

  const removeLatest = async () => {
    const latest = data?.me?.latest;
    if (!latest) return;
    try {
      await call('/delete', { method: 'POST', body: { statusId: latest.statusId } });
      setData((prev) => (prev ? { ...prev, me: { name: 'TOS', username: '', ...(prev.me || {}), latest: null } } : prev));
      flash('Status removed');
      onChanged();
    } catch (e: any) {
      setErr(String(e?.message || 'The status could not be removed. Try again.'));
    }
  };

  const latest = data?.me?.latest || null;
  const settings = data?.settings || null;
  const kinds: Array<{ key: 'text' | 'photo' | 'video'; label: string; allowed: boolean; pick: () => void }> = [
    { key: 'text', label: 'Text', allowed: !!settings?.allowText, pick: () => setComposingText(true) },
    { key: 'photo', label: 'Photo', allowed: !!settings?.allowPhoto, pick: () => photoRef.current?.click() },
    { key: 'video', label: 'Video', allowed: !!settings?.allowVideo, pick: () => videoRef.current?.click() },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 space-y-2">
        <p className="text-sm font-black text-orange-300">TOS status</p>
        {!data && !err ? (
          /* Batch 298: skeleton rows while the TOS status overview's first
             sync runs, instead of the nothing-up line the empty state owns. */
          <div className="space-y-2" role="status" aria-label="Loading status">
            <div className="flex items-center gap-3">
              <span className="w-12 h-12 rounded-full bg-white/10 shrink-0 animate-pulse" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3 w-2/3 rounded bg-white/10 animate-pulse" />
                <span className="block h-2.5 w-1/2 rounded bg-white/5 animate-pulse" />
              </span>
            </div>
          </div>
        ) : latest ? (
          <div
            className="space-y-1 cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label="Preview my status"
            onClick={() => { if (myUid) setViewing(true); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && myUid) setViewing(true); }}
          >
            <div className="flex items-center gap-3">
              <TosStatusCircle latest={latest} />
              <div className="min-w-0">
                <p className="text-xs text-slate-300 truncate">
                  {latest.kind === 'text' ? (latest.text || '') : latest.kind} · posted {fmtWhen(latest.at)}
                </p>
                <p className="text-[11px] text-slate-500">Live in every student's status feed until it expires. Tap to view it the way students see it.</p>
              </div>
            </div>
            <button type="button" onClick={removeLatest} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-red-500/40 text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer">
              <Ban className="w-3.5 h-3.5" /> Remove
            </button>
          </div>
        ) : (
          <p className="text-xs text-slate-400">Nothing is up right now. Post one below; students see it in their status feed.</p>
        )}
        {note && <p className="text-[11px] text-emerald-300 font-bold">{note}</p>}
        {err && <p className="text-[11px] text-red-300 font-bold">{err}</p>}
      </div>

      {settings && (
        <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 space-y-3">
          <p className="text-sm font-black text-orange-300">Post a status</p>
          <div className="flex gap-2 flex-wrap">
            {kinds.map((k) => (
              <button
                key={k.key}
                type="button"
                disabled={!k.allowed}
                onClick={k.allowed ? k.pick : undefined}
                title={k.allowed ? undefined : 'Off in status settings'}
                className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${k.allowed ? 'border-orange-500/40 text-orange-300 hover:bg-orange-500/10 cursor-pointer' : 'border-white/10 text-slate-600 cursor-not-allowed'}`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">Limits come from the platform status settings: {settings.lastsHours}h life, {settings.statusesPerDay}/day, text {settings.maxTextChars} chars, video {settings.maxVideoSeconds}s / {settings.maxVideoMb} MB, audio {settings.maxAudioMb} MB, photos {settings.photoMaxKb} KB.</p>
        </div>
      )}

      <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setMedia({ kind: 'photo', file: f }); }} />
      <input ref={videoRef} type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setMedia({ kind: 'video', file: f }); }} />

      {composingText && settings && (
        <Overlay>
          <TextComposer call={call} settings={settings} onClose={() => setComposingText(false)} onPosted={applyPosted} />
        </Overlay>
      )}
      {media && settings && (
        <Overlay>
          <MediaComposer kind={media.kind} file={media.file} call={call} settings={settings} onClose={() => setMedia(null)} onPosted={applyPosted} />
        </Overlay>
      )}
      {viewing && settings && myUid && (
        <Overlay>
          <StatusViewer
            person={{ uid: myUid, name: 'TOS', username: '' }}
            mine={true}
            seed={latest ? [{
              statusId: latest.statusId,
              kind: latest.kind,
              at: latest.at,
              expiresAt: latest.expiresAt,
              text: latest.text,
              bg: latest.bg,
              photoUrl: latest.photoUrl,
              videoUrl: latest.videoUrl,
              audioUrl: latest.audioUrl,
              durationSeconds: latest.durationSeconds,
            }] : undefined}
            call={call}
            settings={settings}
            onClose={() => setViewing(false)}
            onSeenUpdate={() => undefined}
          />
        </Overlay>
      )}
    </div>
  );
};


// ------------------------------------------------------------------ Shell

export type TosChatProps = { refreshKey?: number };

export const TosChat: React.FC<TosChatProps> = ({ refreshKey }) => {
  const [tab, setTab] = useState<'channel' | 'settings' | 'escalations' | 'status'>('channel');
  const [refreshTick, setRefreshTick] = useState(0);

  const tabs: Array<{ id: typeof tab; label: string; icon: React.ElementType }> = [
    { id: 'channel', label: 'Channel', icon: Megaphone },
    { id: 'status', label: 'Status', icon: Camera },
    { id: 'settings', label: 'Settings', icon: Settings2 },
    { id: 'escalations', label: 'Escalations', icon: ShieldAlert },
  ];

  // A change anywhere refreshes the counters elsewhere on the platform.
  useEffect(() => { setRefreshTick((k) => k + 1); }, [refreshKey]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold border transition-colors ${tab === t.id ? 'bg-orange-500/15 text-orange-300 border-orange-500/40' : 'text-slate-300 border-white/10 hover:border-white/25 bg-slate-950/40'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'channel' && <ChannelTab onChanged={() => setRefreshTick((k) => k + 1)} />}
      {tab === 'status' && <TosStatusTab onChanged={() => setRefreshTick((k) => k + 1)} />}
      {tab === 'settings' && <SettingsTab onSaved={() => setRefreshTick((k) => k + 1)} />}
      {tab === 'escalations' && <EscalationsTab onChanged={() => setRefreshTick((k) => k + 1)} />}
      {refreshTick < 0 && null}
      <p className="text-[11px] text-slate-500 flex items-center gap-1.5"><Users className="w-3 h-3" /> Escalations counts towards the platform's report totals on the Overview screen.</p>
    </div>
  );
};
