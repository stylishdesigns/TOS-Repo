import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Flag,
  Film,
  Info,
  Loader2,
  Megaphone,
  MessageSquare,
  Play,
  Pause,
  Plus,
  Send,
  Settings,
  Settings2,
  ShieldAlert,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { senderNameColor, readTickColor } from '../../lib/chatColors';
import { api } from '../tos/tosShared';
import { copyText, EmojiText, isEmojiOnly, makeLongPress, MessageActionSheet, ReactionChips } from './chatActions';
import { loadLastGood, saveLastGood } from '../../lib/lastGood';
// Batch 930: chat reference cards for study materials.
import { MaterialRefCard, MaterialPickerSheet, refToStudyMaterial, studyMaterialToRef, type MaterialRef } from './materialRef';
import { AssessmentRefCard, AssessmentPickerSheet, AssessmentRefViewer, cbtExamToRef, type AssessmentRef } from './assessmentRef';
import { TimetableRefCard, TimetablePickerSheet, TimetableRefViewer, timetableSlotToRef, type TimetableRef } from './timetableRef';
import { MaterialViewer } from '../common/MaterialViewer';
import type { StudyMaterial, CBTExam, TimetableSlot } from '../../types';

// ============================================================================
// CH1 centre admin chat screens (Step 4). Groups, settings and the reports
// inbox. Every rule stays on the server: this screen only collects choices and
// calls the /api/centre/chat routes, which re-check membership and role.
// ============================================================================

interface ChatAccess {
  mode: 'centre_default' | 'custom' | 'none';
  thresholdPercent: number | null;
}

interface ChatGroup {
  id: string;
  name: string;
  kind: 'announcements' | 'custom' | 'tos_channel' | 'personal';
  audience?: 'students' | 'tutors' | 'centre_admins' | 'all';
  peerUid?: string;
  peerUsername?: string;
  peerName?: string;
  peerAvatar?: string;
  photoUrl?: string | null;
  subject: string | null;
  access: ChatAccess;
  createdAt: string;
  lastMessage?: { text: string; at: number; removed: boolean; role: string; fileKind?: string | null } | null;
  // BATCH 999: this row's own unread count from the server, shown as a badge
  // on the row so the receiver can tell WHICH chat holds the unread messages.
  unread?: number;
}

interface ChatSettings {
  defaultThresholdPercent: number;
  minAnswers: number;
  // Batch 153: facility groups gate on the facility's own assessments.
  assessmentThresholdPercent: number;
  assessmentMinSubjects: number;
  videosAllowed: boolean;
  tutorsCanRemove: boolean;
  paused: boolean;
  muteDayOptions: number[];
  updatedAt?: string | null;
}

interface ChatReport {
  id: string;
  groupId: string;
  messageId: string;
  offenderUid: string;
  offenderUsername: string;
  offenderRole: string;
  messageExcerpt: string;
  reporterUid: string;
  reporterUsername: string;
  reason: string;
  status: 'pending' | 'resolved' | 'escalated';
  createdAt: string;
  resolution?: string;
  resolvedAt?: string;
}

interface Bootstrap {
  ok?: boolean;
  role: 'owner' | 'admin' | 'tutor';
  settings: ChatSettings;
  platform: {
    mockPracticeChannelName: string;
    mockPracticeThresholdPercent: number;
    defaultGroupSubjects: string[];
    photoMaxKb: number;
    retentionDays: number;
    messageMaxChars: number;
    postRateLimitPerDay: number;
    autoPosts: Record<string, boolean>;
  };
  groups: ChatGroup[];
  personalChats?: ChatGroup[];
  reports: ChatReport[];
}

function accessLabel(g: ChatGroup): string {
  if (g.kind === 'personal') return 'Private one-to-one chat';
  if (g.access.mode === 'none') return 'Open to everyone';
  if (g.access.mode === 'custom') return `Opens at ${g.access.thresholdPercent ?? 0}% assessment average`;
  return 'Facility default';
}

// Batch 989: facility groups carry an audience (students, tutors or the
// whole facility); this is its label on rows and in the pickers.
function audienceLabel(a: ChatGroup['audience']): string {
  return a === 'tutors' ? 'For tutors only' : a === 'students' ? 'For students only' : 'For everyone';
}

function kindLabel(kind: string): string {
  if (kind === 'personal') return 'Personal';
  if (kind === 'announcements') return 'Announcements';
  if (kind === 'tos_channel') return 'TOS channel';
  return 'Custom group';
}

function fmtDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
}

function fmtDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className="w-full flex items-center justify-between gap-3 py-2.5"
    >
      <span className="text-xs font-bold text-slate-700 text-left">{label}</span>
      <span
        className={`w-12 h-7 rounded-full p-1 transition ${on ? 'bg-orange-600' : 'bg-slate-300'}`}
      >
        <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );
}

// The last bootstrap kept in memory per centre so the chat screen renders
// straight away while a fresh sync runs behind it.
const bootstrapCache = new Map<string, Bootstrap>();

export const ChatManager: React.FC<{
  onThreadOpenChange?: (open: boolean) => void;
  // Batch 278: tapping a status-reply quote opens the status it answers.
  onOpenStatusReply?: (link: { ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string }) => void;
}> = ({ onThreadOpenChange, onOpenStatusReply }) => {
  const { activeCentreId, addToast } = useApp();
  const cachedBoot: Bootstrap | null = activeCentreId
    ? (bootstrapCache.has(activeCentreId) ? bootstrapCache.get(activeCentreId) || null : loadLastGood<Bootstrap>(`chat:bootstrap:${activeCentreId}`))
    : null;
  const [data, setData] = useState<Bootstrap | null>(cachedBoot);
  const [loading, setLoading] = useState(() => !cachedBoot);
  const [error, setError] = useState('');
  const [view, setView] = useState<'personal' | 'groups' | 'channels' | 'settings' | 'reports'>('personal');
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const isAdmin = !!data && data.role !== 'tutor';

  const load = useCallback(async () => {
    if (!activeCentreId || activeCentreId === 'none') {
      setError('No facility is selected.');
      setLoading(false);
      return;
    }
    try {
      const res = await api(`/api/centre/chat/bootstrap?centreId=${encodeURIComponent(activeCentreId)}`);
      bootstrapCache.set(activeCentreId, res as Bootstrap);
      saveLastGood(`chat:bootstrap:${activeCentreId}`, res);
      setData(res as Bootstrap);
      setError('');
    } catch (e: any) {
      setError(String(e?.message || 'Chat settings could not be loaded. Try again.'));
    } finally {
      setLoading(false);
    }
  }, [activeCentreId]);

  useEffect(() => {
    load();
    // Batch 254: a message that arrives while the list is on screen must
    // show up on its own, so the list refreshes every 15 seconds while the
    // tab is visible and at once when the app comes back into focus. A
    // hidden tab waits for its next visible tick.
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    const t = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  const pendingReports = data?.reports.filter((r) => r.status === 'pending').length || 0;

  // One row of tabs for the chats themselves. Settings and Reports sit as
  // icons beside the heading, so the three chat tabs can use the full width
  // of a phone screen instead of overflowing it. Both stay owner/admin only;
  // the server enforces it too.
  const tabs: { id: 'personal' | 'groups' | 'channels'; label: string; icon: React.ElementType }[] = [
    { id: 'personal', label: 'Personal', icon: User },
    { id: 'groups', label: 'Groups', icon: Users },
    { id: 'channels', label: 'Channels', icon: Megaphone },
  ];

  // Batch 278: the chat list wears skeleton rows while its first sync runs.
  if (loading) {
    return (
      <div className="flex-1 overflow-y-auto" role="status" aria-label="Loading chats">
        <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm flex items-center gap-3 animate-pulse">
              <span className="w-11 h-11 rounded-2xl bg-slate-200/80 shrink-0" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3 w-1/3 rounded bg-slate-200/80" />
                <span className="block h-2.5 w-2/3 rounded bg-slate-100" />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 p-6 max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">Chat could not be loaded</p>
          <p className="text-xs text-slate-500 font-medium">{error}</p>
          <button onClick={load} className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-black active:scale-95 transition">
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5 pb-10">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Chat</h1>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPrivacyOpen(true)}
              aria-label="My chat privacy"
              className="w-9 h-9 rounded-xl flex items-center justify-center transition bg-white text-slate-500 border border-slate-200 active:scale-95"
            >
              {/* Batch 262: the tutor's chat settings icon is the same
                  Settings2 sliders the student chat uses, not the old
                  shield-check. */}
              <Settings2 className="w-4 h-4" />
            </button>
          {isAdmin && (
            <>
              <button
                onClick={() => setView('settings')}
                aria-label="Settings"
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition ${
                  view === 'settings' ? 'bg-orange-600 text-white shadow-sm shadow-orange-200' : 'bg-white text-slate-500 border border-slate-200'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                onClick={() => setView('reports')}
                aria-label="Reports"
                className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition ${
                  view === 'reports' ? 'bg-orange-600 text-white shadow-sm shadow-orange-200' : 'bg-white text-slate-500 border border-slate-200'
                }`}
              >
                <Flag className="w-4 h-4" />
                {!!pendingReports && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center bg-rose-500 text-white">
                    {pendingReports}
                  </span>
                )}
              </button>
            </>
          )}
          </div>
        </div>

        {tabs.length > 1 && (
        <div className="flex gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setView(t.id)}
              className={`flex-1 justify-center px-2 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition ${
                view === t.id ? 'bg-orange-600 text-white shadow-sm shadow-orange-200' : 'bg-white text-slate-500 border border-slate-200'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>
        )}

        {(view === 'personal' || view === 'groups' || view === 'channels') && data && <GroupsSection data={data} setData={setData} isAdmin={isAdmin} reload={load} addToast={addToast} centreId={activeCentreId || ''} onThreadOpenChange={onThreadOpenChange} onOpenStatusReply={onOpenStatusReply} staffFilter={view} />}
        {view === 'settings' && data && <SettingsSection data={data} isAdmin={isAdmin} reload={load} addToast={addToast} centreId={activeCentreId || ''} />}
        {view === 'reports' && data && <ReportsSection data={data} isAdmin={isAdmin} reload={load} addToast={addToast} centreId={activeCentreId || ''} />}
        {privacyOpen && activeCentreId && activeCentreId !== 'none' && (
          <StaffChatPrivacySheet onClose={() => setPrivacyOpen(false)} centreId={activeCentreId} />
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// GROUPS
// ---------------------------------------------------------------------------

interface SectionProps {
  data: Bootstrap;
  isAdmin: boolean;
  setData?: React.Dispatch<React.SetStateAction<Bootstrap | null>>;
  onThreadOpenChange?: (open: boolean) => void;
  reload: () => Promise<void>;
  addToast: (msg: string, kind?: string) => void;
  centreId: string;
  // Batch 278: tapping a status-reply quote opens the status it answers.
  onOpenStatusReply?: (link: { ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string }) => void;
}

const GroupsSection: React.FC<SectionProps & { staffFilter: 'personal' | 'groups' | 'channels' }> = ({ data, isAdmin, reload, addToast, centreId, onThreadOpenChange, setData, staffFilter, onOpenStatusReply }) => {
  const [listImage, setListImage] = useState('');
  const [listImageName, setListImageName] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'custom' | 'announcements'>('custom');
  const [audience, setAudience] = useState<'students' | 'tutors' | 'all'>('all');
  const [accessMode, setAccessMode] = useState<'centre_default' | 'custom' | 'none'>('centre_default');
  const [threshold, setThreshold] = useState('70');
  const [editingId, setEditingId] = useState<string | null>(null);
  // One-to-one chats live in the same groups list the server returns; the
  // Personal tab shows exactly those, so a chat opened from a student lands
  // under Personal and stays there.
  const personalChats = (data.groups || []).filter((g) => g.kind === 'personal');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // BATCH 999: opening a chat drops its unread badge at once; the server
  // marks the thread read (batch 998) and the next list poll confirms it.
  const zeroRowUnread = (id: string) => {
    if (!setData) return;
    setData((cur) => {
      if (!cur) return cur;
      const row = cur.groups.find((g) => g.id === id);
      if (!row || !row.unread) return cur;
      return { ...cur, groups: cur.groups.map((g) => (g.id === id ? { ...g, unread: 0 } : g)) };
    });
  };
  const openGroup = openId ? (data.groups.find((g) => g.id === openId) || data.personalChats?.find((g) => g.id === openId)) || null : null;
  const [editName, setEditName] = useState('');
  const [editAudience, setEditAudience] = useState<'students' | 'tutors' | 'all'>('all');
  const [editMode, setEditMode] = useState<'centre_default' | 'custom' | 'none'>('centre_default');
  const [editThreshold, setEditThreshold] = useState('70');

  // While a conversation is open the portal's bottom nav steps aside so the chat
  // reads like a normal messaging screen.
  useEffect(() => {
    onThreadOpenChange?.(!!openId);
    return () => onThreadOpenChange?.(false);
  }, [openId, onThreadOpenChange]);

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await api('/api/centre/chat/groups', {
        method: 'POST',
        body: {
          centreId,
          name: name.trim(),
          kind,
          audience,
          access: {
            mode: accessMode,
            thresholdPercent: accessMode === 'custom' ? Number(threshold) || 0 : null,
          },
        },
      });
      setName(''); setCreating(false);
      addToast('Group created');
      await reload();
    } catch (e: any) {
      addToast(String(e?.message || 'The group could not be created.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (g: ChatGroup) => {
    if (!editName.trim() || busy) return;
    setBusy(true);
    try {
      await api(`/api/centre/chat/groups/${g.id}`, {
        method: 'PUT',
        body: {
          centreId,
          name: editName.trim(),
          audience: editAudience,
          access: {
            mode: editMode,
            thresholdPercent: editMode === 'custom' ? Number(editThreshold) || 0 : null,
          },
        },
      });
      setEditingId(null);
      addToast('Group updated');
      await reload();
    } catch (e: any) {
      addToast(String(e?.message || 'The group could not be updated.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (g: ChatGroup) => {
    setEditingId(g.id);
    setEditName(g.name);
    setEditAudience(g.audience === 'tutors' || g.audience === 'students' ? g.audience : 'all');
    setEditMode(g.access.mode === 'none' ? 'centre_default' : g.access.mode);
    setEditThreshold(String(g.access.thresholdPercent ?? 70));
  };

  return (
    <div className="space-y-4">
      {openGroup ? (
        <ThreadPanel
          group={openGroup}
          centreId={centreId}
          messageMaxChars={data.platform.messageMaxChars}
          videosAllowed={data.settings.videosAllowed}
          forwardOptions={[
            ...data.groups.filter((g) => g.id !== openGroup.id && g.kind !== 'tos_channel'),
            ...personalChats,
          ].map((g) => ({ id: g.id, name: g.name, kind: g.kind }))}
          addToast={addToast}
          onBack={() => setOpenId(null)}
          onOpenStatusReply={onOpenStatusReply}
          isAdmin={isAdmin}
        />
      ) : (
      <>
      {isAdmin && staffFilter === 'groups' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <button
            onClick={() => setCreating(!creating)}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-black text-slate-800"
          >
            <span className="flex items-center gap-2"><Plus className="w-4 h-4 text-orange-600" /> Create a group</span>
            <span className="text-slate-400 text-lg leading-none">{creating ? '−' : '+'}</span>
          </button>
          {creating && (
            <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-4">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Group name, e.g. Physics JAMB 2027"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-orange-300"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as 'custom' | 'announcements')}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
                >
                  <option value="custom">Custom group</option>
                  <option value="announcements">Announcements</option>
                </select>
                <select
                  value={audience}
                  onChange={(e) => setAudience(e.target.value as 'students' | 'tutors' | 'all')}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
                  aria-label="Who the group is for"
                >
                  <option value="students">For students only</option>
                  <option value="tutors">For tutors only</option>
                  <option value="all">For everyone</option>
                </select>
              </div>
              {kind === 'announcements' && (
                <p className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-100 text-[11px] font-bold text-amber-800">Read-only for students</p>
              )}
              {audience !== 'tutors' && (
                <>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={accessMode}
                  onChange={(e) => setAccessMode(e.target.value as 'centre_default' | 'custom')}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
                >
                  <option value="centre_default">Facility default access</option>
                  <option value="custom">Custom threshold</option>
                </select>
                {accessMode === 'custom' ? (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                    <input
                      type="number" min={0} max={100} value={threshold}
                      onChange={(e) => setThreshold(e.target.value)}
                      className="w-16 bg-transparent text-sm font-black text-slate-800 focus:outline-none"
                    />
                    <span className="text-xs font-bold text-slate-500">% practice needed</span>
                  </div>
                ) : (
                  <div className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-500 flex items-center">
                    Facility default
                  </div>
                )}
              </div>
                  {accessMode === 'centre_default' && (
                    <p className="px-1 text-[11px] font-bold text-slate-500">Facility default: students need {data.settings.assessmentMinSubjects} subject(s) at {data.settings.assessmentThresholdPercent}% average to post. You can change this in Chat settings. Tutors always post.</p>
                  )}
                </>
              )}
              <button
                onClick={create}
                disabled={!name.trim() || busy}
                className="px-5 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-black active:scale-95 transition disabled:opacity-50 flex items-center gap-2"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Create group
              </button>
            </div>
          )}
        </div>
      )}

      {staffFilter === 'personal' && !openGroup && (
        <button
          onClick={() => setPickerOpen(true)}
          className="fixed bottom-24 right-4 z-30 w-14 h-14 rounded-full text-white flex items-center justify-center shadow-xl active:scale-95 transition"
          style={{ background: 'linear-gradient(145deg, var(--brand, #EA580C), color-mix(in oklab, var(--brand, #EA580C) 55%, black))' }}
          aria-label="Start a new chat"
        >
          <UserPlus className="w-6 h-6" />
        </button>
      )}

      {staffFilter === 'personal' && !openGroup && personalChats.length === 0 && (
        <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-1.5">
          <User className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-black text-slate-800">No personal chats yet</p>
          <p className="text-[13px] text-slate-700 font-medium">Tap New chat to message someone in your facility.</p>
        </div>
      )}

      {staffFilter === 'channels' && data.groups.filter((g) => g.kind === 'tos_channel').length === 0 && (
        <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-1.5">
          <Megaphone className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-black text-slate-800">No channels for you yet</p>
          <p className="text-[13px] text-slate-700 font-medium">Channels are posted by TOS. Yours will appear here.</p>
        </div>
      )}

      {staffFilter === 'groups' && data.groups.filter((g) => g.kind !== 'personal' && g.kind !== 'tos_channel').length === 0 && (
        <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-1.5">
          <Users className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-black text-slate-800">No groups yet</p>
          <p className="text-[13px] text-slate-700 font-medium">
            {isAdmin ? 'Create your first group above.' : 'Your facility admins have not created any groups yet.'}
          </p>
        </div>
      )}

      {(staffFilter === 'channels'
        ? data.groups.filter((g) => g.kind === 'tos_channel')
        : staffFilter === 'groups'
        ? data.groups.filter((g) => g.kind !== 'personal' && g.kind !== 'tos_channel')
        : personalChats
      ).map((g) => (
        <div
          key={g.id}
          onClick={() => { if (editingId !== g.id) { zeroRowUnread(g.id); setOpenId(g.id); } }}
          className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2 cursor-pointer active:scale-[0.995] transition"
        >
          {editingId === g.id ? (
            <div className="space-y-3">
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={80}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:border-orange-300"
              />
              <select
                value={editAudience}
                onChange={(e) => setEditAudience(e.target.value as 'students' | 'tutors' | 'all')}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
                aria-label="Who the group is for"
              >
                <option value="students">For students only</option>
                <option value="tutors">For tutors only</option>
                <option value="all">For everyone</option>
              </select>
              {editAudience !== 'tutors' && (
                <>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as 'centre_default' | 'custom')}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
                >
                  <option value="centre_default">Facility default access</option>
                  <option value="custom">Custom threshold</option>
                </select>
                {editMode === 'custom' && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                    <input
                      type="number" min={0} max={100} value={editThreshold}
                      onChange={(e) => setEditThreshold(e.target.value)}
                      className="w-16 bg-transparent text-sm font-black text-slate-800 focus:outline-none"
                    />
                    <span className="text-xs font-bold text-slate-500">% practice</span>
                  </div>
                )}
              </div>
                  {editMode === 'centre_default' && (
                    <p className="px-1 text-[11px] font-bold text-slate-500">Facility default: students need {data.settings.assessmentMinSubjects} subject(s) at {data.settings.assessmentThresholdPercent}% average to post. You can change this in Chat settings. Tutors always post.</p>
                  )}
                </>
              )}
              <div className="flex gap-2">
                <button onClick={() => setEditingId(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-black">
                  Cancel
                </button>
                <button
                  onClick={() => saveEdit(g)}
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-black flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              {g.kind === 'personal' ? (
                <span
                  onClick={(e) => { e.stopPropagation(); if (g.peerAvatar) { setListImage(g.peerAvatar); } else { setListImageName(g.name); } }}
                  className={`w-10 h-10 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-xs font-black overflow-hidden shrink-0 ${g.peerAvatar ? 'cursor-pointer' : ''}`}
                >
                  {g.peerAvatar ? <img src={g.peerAvatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : (initialsOf(g.name) || <User className="w-5 h-5" />)}
                </span>
              ) : g.photoUrl ? (
                <span onClick={(e) => { e.stopPropagation(); setListImage(String(g.photoUrl)); }} className="w-10 h-10 rounded-xl overflow-hidden shrink-0 cursor-pointer">
                  <img src={g.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </span>
              ) : (
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  g.kind === 'announcements' ? 'bg-amber-50 border-amber-100 text-amber-600' : 'bg-orange-50 border-orange-100 text-orange-600'
                }`}>
                  {g.kind === 'announcements' ? <Megaphone className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                </div>
              )}
              <div className="flex-1 min-w-0">
                {g.kind === 'personal' ? (
                <>
                  <p className="text-sm font-black text-slate-900 truncate">{g.name}</p>
                  {g.lastMessage && <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">{lastLineFor(g)}</p>}
                </>
              ) : (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-black text-slate-900 truncate">{g.name}</p>
                      {isAdmin && (
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-full shrink-0">{audienceLabel(g.audience)}</span>
                      )}
                    </div>
                    {g.lastMessage && <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">{lastLineFor(g)}</p>}
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {g.unread != null && g.unread > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center">
                    {g.unread > 99 ? '99+' : g.unread}
                  </span>
                )}
                {g.lastMessage && <span className="text-[10px] text-slate-400 font-bold">{fmtListTime(g.lastMessage.at)}</span>}
                {isAdmin && g.kind !== 'personal' && (
                  <button
                    onClick={(e) => { e.stopPropagation(); startEdit(g); }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-black active:scale-95 transition"
                  >
                    Edit
                  </button>
                )}
              </div>
              <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
            </div>
          )}
        </div>
      ))}
      </>
      )}
      {(listImage || listImageName) && (
        <div className="fixed inset-0 z-[60] bg-black flex items-center justify-center">
          <button onClick={() => { setListImage(''); setListImageName(''); }} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg flex items-center justify-center active:scale-95 transition" aria-label="Back">
            <ChevronLeft className="w-5 h-5" />
          </button>
          {listImage ? (
            <img src={listImage} alt="Profile photo" className="max-h-full max-w-full object-contain" />
          ) : (
            <div className="w-40 h-40 rounded-3xl bg-orange-50 border-2 border-orange-200 flex items-center justify-center">
              <span className="text-5xl font-black text-orange-600">{initialsOf(listImageName)}</span>
            </div>
          )}
        </div>
      )}

      {pickerOpen && (
        <StaffNewChatSheet
          centreId={centreId}
          onClose={() => setPickerOpen(false)}
          onOpenChat={async (chatId, name) => {
            setPickerOpen(false);
            // Straight into the room: the chat opens on the spot with an
            // optimistic entry while the fresh list loads behind it.
            if (setData) {
              setData((cur) => {
                if (!cur || cur.groups.some((g) => g.id === chatId)) return cur;
                return {
                  ...cur,
                  groups: [...cur.groups, {
                    id: chatId, name, kind: 'personal' as const, subject: null,
                    access: { mode: 'none' as const, thresholdPercent: null },
                    createdAt: '', peerUid: '', peerName: name, peerAvatar: '',
                  }],
                };
              });
            }
            setOpenId(chatId);
            addToast(`Chat with ${name} opened`);
            await reload();
          }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------

const SettingsSection: React.FC<SectionProps> = ({ data, isAdmin, reload, addToast, centreId }) => {
  const [s, setS] = useState<ChatSettings>(data.settings);
  const [busy, setBusy] = useState(false);
  const [threshold, setThreshold] = useState(String(data.settings.assessmentThresholdPercent));
  const [minSubjects, setMinSubjects] = useState(String(data.settings.assessmentMinSubjects));

  useEffect(() => {
    setS(data.settings);
    setThreshold(String(data.settings.assessmentThresholdPercent));
    setMinSubjects(String(data.settings.assessmentMinSubjects));
  }, [data.settings]);

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-2xl p-6 border border-slate-200 text-center">
        <p className="text-xs text-slate-500 font-medium">Only facility admins can change chat settings.</p>
      </div>
    );
  }

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next: ChatSettings = {
        ...s,
        assessmentThresholdPercent: Math.max(0, Math.min(100, Number(threshold) || 0)),
        assessmentMinSubjects: Math.max(0, Math.min(10, Number(minSubjects) || 0)),
      };
      const res = await api('/api/centre/chat/settings', {
        method: 'PUT',
        body: { centreId, settings: next },
      });
      setS((res as { settings: ChatSettings }).settings);
      addToast('Chat settings saved');
      await reload();
    } catch (e: any) {
      addToast(String(e?.message || 'The settings could not be saved.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const setDay = (day: number, on: boolean) => {
    const set = new Set<number>(s.muteDayOptions);
    if (on) set.add(day); else set.delete(day);
    setS({ ...s, muteDayOptions: Array.from(set as Set<number>).sort((a, b) => a - b) });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <p className="text-xs font-black text-slate-800 uppercase tracking-wider">Access defaults</p>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
          <select
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="bg-transparent text-sm font-black text-slate-800 focus:outline-none"
            aria-label="Assessment average needed to post in groups"
          >
            <option value="0">Off</option>
            {[20, 40, 60, 80, 100].map((n) => (
              <option key={n} value={n}>{n}%</option>
            ))}
          </select>
          <span className="text-xs font-bold text-slate-500">assessment average for new groups on facility default</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-bold text-slate-700">Subjects a student must be assessed in</span>
          <select
            value={minSubjects}
            onChange={(e) => setMinSubjects(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-700 focus:outline-none"
          >
            <option value="0">Off</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} subject{n === 1 ? '' : 's'}</option>)}
          </select>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-1">
        <p className="text-xs font-black text-slate-800 uppercase tracking-wider mb-1">Safety</p>
        <Toggle on={s.videosAllowed} onChange={(v) => setS({ ...s, videosAllowed: v })} label="Students can share videos" />
        <Toggle on={s.tutorsCanRemove} onChange={(v) => setS({ ...s, tutorsCanRemove: v })} label="Tutors can remove reported messages" />
        <Toggle on={s.paused} onChange={(v) => setS({ ...s, paused: v })} label="Pause chat for the whole facility" />
        <div className="pt-2">
          <p className="text-xs font-bold text-slate-700 mb-1.5">Mute lengths tutors can offer</p>
          <div className="flex gap-2">
            {[1, 3, 7, 30].map((d) => (
              <button
                key={d}
                onClick={() => setDay(d, !s.muteDayOptions.includes(d))}
                className={`px-3 py-2 rounded-xl text-xs font-black border transition ${
                  s.muteDayOptions.includes(d)
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-white text-slate-500 border-slate-200'
                }`}
              >
                {d} day{d > 1 ? 's' : ''}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        onClick={save}
        disabled={busy}
        className="w-full py-3 rounded-2xl bg-orange-600 text-white text-sm font-black shadow-sm shadow-orange-200 active:scale-[0.99] transition disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save settings
      </button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// REPORTS INBOX
// ---------------------------------------------------------------------------

const resolutionLabel: Record<string, string> = {
  message_removed: 'Message removed',
  muted: 'Student muted',
  dismissed: 'Dismissed',
};

const ReportsSection: React.FC<SectionProps> = ({ data, isAdmin, reload, addToast, centreId }) => {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const reports = filter === 'pending' ? data.reports.filter((r) => r.status === 'pending') : data.reports;
  const groupName = (id: string) => data.groups.find((g) => g.id === id)?.name;

  const act = async (report: ChatReport, action: string, days?: number) => {
    if (busyId) return;
    setBusyId(report.id);
    try {
      await api(`/api/centre/chat/reports/${report.id}/action`, {
        method: 'POST',
        body: { centreId, action, ...(action === 'mute' ? { days } : {}) },
      });
      addToast(action === 'remove' ? 'Message removed' : action === 'mute' ? 'Student muted' : action === 'dismiss' ? 'Report dismissed' : 'Report escalated to TOS');
      await reload();
    } catch (e: any) {
      addToast(String(e?.message || 'The action could not be completed.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button
          onClick={() => setFilter('pending')}
          className={`px-3.5 py-2 rounded-xl text-xs font-black transition ${filter === 'pending' ? 'bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)]' : 'bg-white text-slate-500 border border-slate-200'}`}
        >
          Pending
        </button>
        <button
          onClick={() => setFilter('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-black transition ${filter === 'all' ? 'bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)]' : 'bg-white text-slate-500 border border-slate-200'}`}
        >
          All
        </button>
      </div>

      {reports.length === 0 && (
        <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-1.5">
          <Flag className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-black text-slate-800">{filter === 'pending' ? 'Nothing to review' : 'No reports yet'}</p>
          <p className="text-[13px] text-slate-700 font-medium">
            {filter === 'pending' ? 'All reported messages have been handled.' : 'Reports from your students will appear here.'}
          </p>
        </div>
      )}

      {reports.map((r) => (
        <div key={r.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
              r.status === 'pending' ? 'bg-rose-100 text-rose-700' : r.status === 'escalated' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-500'
            }`}>
              {r.status === 'pending' ? 'Needs review' : r.status === 'escalated' ? 'With TOS' : resolutionLabel[r.resolution || ''] || 'Resolved'}
            </span>
            <span className="text-[10px] text-slate-400 font-bold">{fmtDateTime(r.createdAt)}</span>
          </div>
          <div className="bg-slate-50 rounded-xl p-3">
            <p className="text-[10px] font-black text-slate-500">{r.offenderUsername}{r.offenderRole && r.offenderRole !== 'student' ? ` · ${r.offenderRole}` : ''}</p>
            <p className="text-xs text-slate-700 font-medium mt-0.5">{r.messageExcerpt}</p>
          </div>
          <p className="text-[11px] text-slate-500 font-medium"><span className="font-black text-slate-700">Reason:</span> {r.reason}</p>
          <p className="text-[10px] text-slate-400 font-medium">
            Reported by {r.reporterUsername || 'a student'}{groupName(r.groupId) ? ` · in ${groupName(r.groupId)}` : ''}
          </p>

          {r.status === 'pending' && (
            <div className="flex flex-wrap gap-2 pt-1">
              {(isAdmin || data.settings.tutorsCanRemove) && (
                <button
                  onClick={() => act(r, 'remove')}
                  disabled={!!busyId}
                  className="px-3 py-2 rounded-xl bg-rose-600 text-white text-[11px] font-black active:scale-95 transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  {busyId === r.id && <Loader2 className="w-3 h-3 animate-spin" />} Remove message
                </button>
              )}
              {/* Batch 160: 30 days is the default mute length for facility admins; the
                  shorter lengths stay one tap away. */}
              {isAdmin && [...data.settings.muteDayOptions].sort((x, y) => y - x).map((d) => (
                <button
                  key={d}
                  onClick={() => act(r, 'mute', d)}
                  disabled={!!busyId}
                  className={`px-3 py-2 rounded-xl text-[11px] font-black active:scale-95 transition disabled:opacity-50 ${d === 30 ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-700'}`}
                >
                  Mute {d}d
                </button>
              ))}
              {isAdmin && (
                <>
                  <button
                    onClick={() => act(r, 'dismiss')}
                    disabled={!!busyId}
                    className="px-3 py-2 rounded-xl bg-slate-100 text-slate-600 text-[11px] font-black active:scale-95 transition disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                  <button
                    onClick={() => act(r, 'escalate')}
                    disabled={!!busyId}
                    className="px-3 py-2 rounded-xl bg-violet-600 text-white text-[11px] font-black active:scale-95 transition disabled:opacity-50"
                  >
                    Escalate to TOS
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// THREAD (Step 7): staff read and post in a group. Same rules as students;
// the server re-checks membership, pause, length and the rate limit.
// ---------------------------------------------------------------------------

interface ThreadMsg {
  id: string;
  uid: string;
  username: string;
  role: string;
  text: string;
  photoUrl: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  fileKind?: string | null;
  fileSize?: number | null;
  at: number;
  removed: boolean;
  mine: boolean;
  forwardedFrom?: string | null;
  replyTo?: { id: string; username: string; excerpt: string } | null;
  // Batch 255: context for a message that mirrors a status reply, so the
  // thread shows the status it answers at the head of the reply.
  // Batch 278: the ids let the chat open the status this reply answers.
  statusReply?: { ownerName: string; ownerUsername: string; kind: string; text: string; bg?: string; photoUrl?: string | null; videoUrl?: string | null; statusId?: string; ownerUid?: string } | null;
  reactions?: Record<string, string> | null;
  pending?: boolean;
  localUrl?: string;
  progress?: number;
  // Batch 930: a study material reference carried with its snapshot.
  materialRef?: MaterialRef | null;
  // Batch 932: assessment and timetable references ride the same way.
  assessmentRef?: AssessmentRef | null;
  timetableRef?: TimetableRef | null;
  status?: 'sent' | 'delivered' | 'seen';
}

/** What a chat attachment is, from its file type: image, video or document. */
function initialsOf(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');
}

function kindOf(file: File): string {
  const t = (file as any).type || '';
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  return 'file';
}

// The one line a chat list row shows under the name: the message itself, or
// what the media is when the last message carried none.
function lastLineFor(g: { lastMessage?: { text: string; removed: boolean; fileKind?: string | null } | null }): string {
  const lm = g.lastMessage;
  if (!lm) return '';
  if (lm.removed) return 'Message removed';
  return lm.text || (lm.fileKind === 'video' ? 'Video' : lm.fileKind === 'material' ? 'Study material' : lm.fileKind === 'assessment' ? 'Assessment' : lm.fileKind === 'timetable' ? 'Timetable class' : lm.fileKind ? 'File' : 'Photo');
}

function fmtListTime(at: number): string {
  if (!at) return '';
  const d = new Date(at);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor((now.getTime() - at) / 86400000);
  if (days > 0 && days < 7) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

const fmtVvTime = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '0:00';
  const sec = Math.floor(n % 60);
  const min = Math.floor(n / 60);
  return `${min}:${String(sec).padStart(2, '0')}`;
};

function roleChip(role: string): string {
  // Batch 254: automated staff messages (recorded payments and reminders)
  // carry the role 'staff', so they must read as Admin, never as student.
  if (role === 'tutor') return 'Tutor';
  if (role === 'student') return 'Student';
  return 'Admin';
}

function roleChipClass(role: string): string {
  if (role === 'tutor') return 'bg-amber-100 text-amber-700';
  if (role === 'student') return 'bg-slate-100 text-slate-500';
  return 'bg-orange-100 text-orange-600';
}

// The last thread shown for each group, kept in memory so reopening a chat puts
// the conversation on screen straight away while a fresh sync runs behind it.
const threadCache = new Map<string, ThreadMsg[]>();

const ThreadPanel: React.FC<{
  group: ChatGroup;
  centreId: string;
  messageMaxChars: number;
  videosAllowed: boolean;
  forwardOptions?: { id: string; name: string; kind: string }[];
  addToast: (msg: string, kind?: string) => void;
  onBack: () => void;
  // Batch 278: tapping a status-reply quote opens the status it answers.
  onOpenStatusReply?: (link: { ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string }) => void;
  // Batch 932: only staff reach the plus menu, and only a facility admin
  // reaches the timetable reference row.
  isAdmin?: boolean;
}> = ({ group, centreId, messageMaxChars, videosAllowed, forwardOptions, addToast, onBack, onOpenStatusReply, isAdmin }) => {
  // Batch 160: facility brand colours for sender names and read ticks, the
  // roster that resolves a sender's photo, and the clock under each message.
  const { brandAccent, students, studyMaterials, exams, timetable } = useApp();
  const nameColor = senderNameColor(String(brandAccent || ''));
  const tickColor = readTickColor(String(brandAccent || ''));
  const fmtClock = (at: number): string => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
  const senderAvatar = (uid: string): string => {
    if (!uid) return '';
    const s = (students as Array<{ uid?: string; id?: string; avatar?: string; photoUrl?: string }> || []).find((x) => (x?.uid || x?.id) === uid);
    const url = String(s?.avatar || s?.photoUrl || '');
    if (!/^https?:\/\//.test(url) && !url.startsWith('data:')) return '';
    if (url.includes('photo-1534528741775') || url.includes('photo-1517841905240')) return '';
    return url;
  };
  const [messages, setMessages] = useState<ThreadMsg[] | null>(() => threadCache.get(group.id) || null);
  const [text, setText] = useState('');
  const [attachPreview, setAttachPreview] = useState('');
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachModal, setAttachModal] = useState<{ kind: 'image' | 'video' | 'file'; url: string; file: File | null; dataUrl?: string } | null>(null);
  const [attachCaption, setAttachCaption] = useState('');
  const [attachProgress, setAttachProgress] = useState(0);
  const [attachSheet, setAttachSheet] = useState(false);
  // Batch 930: reference a study material instead of re-uploading one.
  const [refSheetOpen, setRefSheetOpen] = useState(false);
  const [refModal, setRefModal] = useState<StudyMaterial | null>(null);
  const [refCaption, setRefCaption] = useState('');
  const [refViewer, setRefViewer] = useState<StudyMaterial | null>(null);
  // Batch 932: assessment and timetable references from the plus menu, and
  // the popups tapping a shared card opens.
  const [assessSheetOpen, setAssessSheetOpen] = useState(false);
  const [assessModal, setAssessModal] = useState<CBTExam | null>(null);
  const [assessCaption, setAssessCaption] = useState('');
  const [assessViewer, setAssessViewer] = useState<AssessmentRef | null>(null);
  const [ttSheetOpen, setTtSheetOpen] = useState(false);
  const [ttModal, setTtModal] = useState<TimetableSlot | null>(null);
  const [ttCaption, setTtCaption] = useState('');
  const [ttViewer, setTtViewer] = useState<TimetableRef | null>(null);
  // The picker lists the facility's own materials from the last 30 days,
  // newest first, capped so the sheet never runs long.
  const pickerItems = useMemo(() => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return (studyMaterials || [])
      .filter((m) => m.uploadedAt && Date.parse(String(m.uploadedAt)) >= cutoff)
      .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')))
      .slice(0, 10);
  }, [studyMaterials]);
  // Batch 932: the assessment picker lists the facility's active assessments
  // (drafts and anything already past are not shareable), newest first,
  // capped at ten.
  const assessmentItems = useMemo(() => {
    const nowMs = Date.now();
    const today = new Date(nowMs);
    const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    return (exams || [])
      .filter((e: any) => e && e.status !== 'Draft' && e.frequency !== 'Mock')
      .filter((e: any) => {
        const end = e.endTime ? Date.parse(String(e.endTime)) : NaN;
        if (Number.isFinite(end) && end < nowMs) return false;
        const start = e.startTime ? Date.parse(String(e.startTime)) : NaN;
        return !(Number.isFinite(start) && start < todayMid);
      })
      .sort((a: any, b: any) => String(b.createdAt || b.startTime || '').localeCompare(String(a.createdAt || a.startTime || '')))
      .slice(0, 10);
  }, [exams]);
  // The timetable picker lists the facility's upcoming active classes,
  // soonest first, capped at ten.
  const timetableItems = useMemo(() => {
    const today = new Date();
    const y = today.getFullYear(); const mo = String(today.getMonth() + 1).padStart(2, '0'); const d = String(today.getDate()).padStart(2, '0');
    const todayIso = `${y}-${mo}-${d}`;
    return (timetable || [])
      .filter((sl: any) => sl && sl.status === 'active' && String(sl.date || '') >= todayIso)
      .sort((a: any, b: any) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || '')))
      .slice(0, 10);
  }, [timetable]);
  const [videoViewerUrl, setVideoViewerUrl] = useState('');
  const [videoPaused, setVideoPaused] = useState(false);
  const [vvAt, setVvAt] = useState(0);
  const [vvDur, setVvDur] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [canLoadEarlier, setCanLoadEarlier] = useState(true);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLInputElement | null>(null);
  const viewerVideoRef = useRef<HTMLVideoElement | null>(null);
  const docRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const uploadCfgRef = useRef<{ cloud: string; preset: string; folder: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [actionMsg, setActionMsg] = useState<ThreadMsg | null>(null);
  const [replyTo, setReplyTo] = useState<ThreadMsg | null>(null);
  const [flagTarget, setFlagTarget] = useState<ThreadMsg | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [sendingFlag, setSendingFlag] = useState(false);
  // Day separators, the full-screen photo viewer, the delete confirmation and
  // forwarding all work the same way they do in the student chat.
  const [imageViewerUrl, setImageViewerUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<ThreadMsg | null>(null);
  const [forwardTarget, setForwardTarget] = useState<ThreadMsg | null>(null);
  const [forwarding, setForwarding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api(`/api/centre/chat/groups/${group.id}/messages?centreId=${encodeURIComponent(centreId)}`);
      const d = res as { messages?: ThreadMsg[]; head?: string };
      setMessages(d.messages || []);
      threadCache.set(group.id, d.messages || []);
      setLoadErr('');
      return d;
    } catch (e: any) {
      setLoadErr(String(e?.message || 'The chat could not be loaded.'));
      return null;
    }
  }, [group.id, centreId]);

  useEffect(() => {
    let alive = true;
    let ticks = 0;
    let lastHead = '';
    const pull = async () => {
      const d = await load();
      if (d && typeof d.head === 'string') lastHead = String(d.head);
    };
    (async () => { await pull(); })();
    // Batch 161: live delivery. While the thread is open and the tab is
    // visible, a one-read head check runs every two seconds and a changed
    // head pulls the real messages, so a new post lands almost immediately.
    // A full refresh still runs every ten ticks to catch edits and reactions.
    const tick = async () => {
      if (!alive || document.hidden) return;
      ticks += 1;
      try {
        const h: any = await api(`/api/centre/chat/groups/${group.id}/messages?centreId=${encodeURIComponent(centreId)}&headOnly=1`);
        const head = String((h && h.head) || '');
        if (head && head !== lastHead) { await pull(); return; }
      } catch { /* the periodic full refresh keeps the thread fresh */ }
      if (ticks % 10 === 0) await pull();
    };
    const t = setInterval(tick, 2000);
    const wake = () => { if (alive && !document.hidden) pull(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
  }, [load]);

  // Older pages load behind the current view with the same before-cursor the
  // student room uses, so nothing in a long centre group is out of reach.
  const loadEarlier = async () => {
    const list = messages || [];
    if (loadingOlder || list.length === 0 || !canLoadEarlier) return;
    const oldest = Math.min(...list.map((m) => m.at || 0));
    if (!oldest) { setCanLoadEarlier(false); return; }
    setLoadingOlder(true);
    try {
      const res = await api(`/api/centre/chat/groups/${group.id}/messages?centreId=${encodeURIComponent(centreId)}&before=${oldest}&limit=50`);
      const older: ThreadMsg[] = (res as any)?.messages || [];
      const known = new Set(list.map((m) => m.id));
      const fresh = older.filter((m) => !known.has(m.id));
      if (older.length < 50) setCanLoadEarlier(false);
      if (fresh.length > 0) {
        const next = [...[...fresh].sort((a, b) => a.at - b.at), ...list];
        setMessages(next);
        threadCache.set(group.id, next);
      }
    } catch { /* the current view stays; the button can be pressed again */ }
    finally { setLoadingOlder(false); }
  };

  // Newest message sits at the bottom of the conversation, like any chat app.
  const shown = [...(messages || [])].sort((a, b) => a.at - b.at);

  const dayKey = (at: number): string => {
    const d = new Date(at);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const daySeparatorLabel = (at: number, prevAt: number | null): string | null => {
    if (prevAt != null && dayKey(at) === dayKey(prevAt)) return null;
    const d = new Date(at);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const that = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((today - that) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };
  // Messages grouped per day so each date separator sticks inside its own day
  // block instead of the whole scroll area.
  const dayGroups = (list: ThreadMsg[]): Array<{ key: string; label: string | null; msgs: ThreadMsg[] }> => {
    const groups: Array<{ key: string; label: string | null; msgs: ThreadMsg[] }> = [];
    list.forEach((m, i) => {
      const label = daySeparatorLabel(m.at, i > 0 ? list[i - 1].at : null);
      if (label) groups.push({ key: label + '-' + i, label, msgs: [] });
      if (groups.length) groups[groups.length - 1].msgs.push(m);
      else groups.push({ key: 'open', label: null, msgs: [m] });
    });
    return groups;
  };
  const followRef = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const stick = () => {
      followRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 90;
    };
    el.addEventListener('scroll', stick, { passive: true });
    return () => el.removeEventListener('scroll', stick);
  }, []);
  useEffect(() => {
    if (!followRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // The upload config comes from the centre's own chat settings, cached for
  // the session so every attachment after the first starts instantly.
  const uploadStaffFile = async (file: File, onProgress: (pct: number) => void): Promise<string> => {
    let cfg = uploadCfgRef.current;
    if (!cfg) {
      const res = await api(`/api/centre/chat/upload-config?centreId=${encodeURIComponent(centreId)}`);
      cfg = { cloud: String(res?.cloud || ''), preset: String(res?.preset || ''), folder: String(res?.folder || 'tos/chat') };
      if (!cfg.cloud || !cfg.preset) throw new Error('File sharing is not configured yet.');
      uploadCfgRef.current = cfg;
    }
    const kind = kindOf(file);
    const resource = kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'raw';
    const fd = new FormData();
    fd.append('file', file);
    fd.append('upload_preset', cfg.preset);
    fd.append('folder', cfg.folder);
    return await new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `https://api.cloudinary.com/v1_1/${cfg!.cloud}/${resource}/upload`);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText);
          if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) resolve(String(data.secure_url));
          else reject(new Error(String(data?.error?.message || 'The file could not be uploaded.')));
        } catch { reject(new Error('The file could not be uploaded.')); }
      };
      xhr.onerror = () => reject(new Error('The file could not be uploaded. Check your connection.'));
      xhr.send(fd);
    });
  };

  const send = async (override?: { preview?: string; file?: File | null; text?: string; material?: StudyMaterial; assessment?: CBTExam | null; timetableSlot?: TimetableSlot | null }) => {
    if (busy) return;
    const value = (override && override.text !== undefined ? override.text : text).trim();
    const preview = override ? override.preview ?? '' : attachPreview;
    const file = override ? override.file ?? null : attachFile;
    const material = override ? override.material ?? null : null;
    const assessment = override ? override.assessment ?? null : null;
    const timetableSlot = override ? override.timetableSlot ?? null : null;
    const rt = replyTo;
    if (!value && !preview && !file && !material && !assessment && !timetableSlot) return;
    setBusy(true);
    // The message shows in the room straight away, media included, with the
    // upload percentage on the media itself instead of a loading screen.
    const penId = `pending-${Date.now()}`;
    const kind = file ? kindOf(file) : null;
    const localUrl = file && (kind === 'image' || kind === 'video') ? URL.createObjectURL(file) : preview || undefined;
    const pen: ThreadMsg = {
      id: penId,
      uid: '',
      username: '',
      role: '',
      text: value,
      photoUrl: preview || null,
      fileUrl: file ? 'pending' : null,
      fileName: file ? file.name : null,
      fileKind: kind,
      fileSize: file ? file.size : null,
      at: Date.now(),
      removed: false,
      mine: true,
      pending: true,
      progress: 0,
      localUrl,
      // Batch 930: the card shows the same snapshot the server will store.
      materialRef: material ? studyMaterialToRef(material, 'centre') : null,
      // Batch 932: assessment and timetable references ride the same way.
      assessmentRef: assessment ? cbtExamToRef(assessment) : null,
      timetableRef: timetableSlot ? timetableSlotToRef(timetableSlot) : null,
    };
    setMessages((prev) => [...(prev || []), pen]);
    setText('');
    setAttachPreview('');
    setAttachFile(null);
    setAttachProgress(0);
    setReplyTo(null);
    try {
      let photoUrl: string | undefined;
      let fileUrl: string | undefined;
      if (preview) {
        const res = await api(`/api/centre/chat/photo?centreId=${encodeURIComponent(centreId)}`, { method: 'POST', body: { dataUrl: preview } });
        photoUrl = String(res?.url || '');
        if (!photoUrl) throw new Error('The photo could not be uploaded.');
      } else if (file) {
        fileUrl = await uploadStaffFile(file, (pct) => {
          setMessages((prev) => (prev || []).map((x) => (x.id === penId && x.pending ? { ...x, progress: pct } : x)));
          setAttachProgress(pct);
        });
      }
      const res = await api(`/api/centre/chat/groups/${group.id}/messages?centreId=${encodeURIComponent(centreId)}`, {
        method: 'POST',
        body: {
          text: value,
          photoUrl,
          fileUrl,
          fileName: file ? file.name : undefined,
          fileSize: file ? file.size : undefined,
          fileKind: file ? kindOf(file) : undefined,
          // Batch 930: only the id travels; the server writes the snapshot.
          materialId: material ? material.id : undefined,
          // Batch 932: only the id travels; the server writes the snapshot.
          assessmentId: assessment ? assessment.id : undefined,
          timetableId: timetableSlot ? timetableSlot.id : undefined,
          replyTo: rt ? rt.id : undefined,
        },
      });
      const saved = (res as any)?.message as ThreadMsg | undefined;
      if (saved) {
        setMessages((prev) => {
          const next = (prev || []).map((x) => (x.id === penId ? saved : x));
          threadCache.set(group.id, next);
          return next;
        });
      } else {
        await load();
      }
    } catch (e: any) {
      setMessages((prev) => (prev || []).filter((x) => x.id !== penId));
      addToast(String(e?.message || 'The message could not be sent.'), 'error');
    } finally {
      setAttachProgress(0);
      setBusy(false);
    }
  };

  const onPhotoPicked = (file: File | null | undefined) => {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { addToast('Only photos can be attached here.'); return; }
    if (file.size > 12 * 1024 * 1024) { addToast('That photo is too large. Choose a smaller one.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1400;
        const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || max) * scale));
        const h = Math.max(1, Math.round((img.height || max) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) { addToast('That photo could not be read. Try another.'); return; }
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/jpeg', 0.82);
        let q = 0.82;
        while (out.length * 0.75 > 900 * 1024 && q > 0.35) { q -= 0.15; out = canvas.toDataURL('image/jpeg', q); }
        setAttachModal({ kind: 'image', url: out, file: null, dataUrl: out });
      };
      img.onerror = () => addToast('That photo could not be read. Try another.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const onFilePicked = (file: File | null | undefined) => {
    if (!file) return;
    if (kindOf(file) === 'image') { onPhotoPicked(file); return; }
    if (file.size > 200 * 1024 * 1024) { addToast('That file is too large. Choose a smaller one.'); return; }
    const k = kindOf(file);
    const url = k === 'video' ? URL.createObjectURL(file) : '';
    setAttachModal({ kind: k === 'video' ? 'video' : 'file', url, file });
  };

  const closeAttachModal = () => {
    setAttachModal((cur) => {
      if (cur && cur.url.startsWith('blob:')) URL.revokeObjectURL(cur.url);
      return null;
    });
    setAttachCaption('');
  };

  const myUid = (messages || []).find((m) => m.mine)?.uid || '';

  const applyReaction = (msgId: string, uid: string, emoji: string | null) => {
    setMessages((prev) => (prev || []).map((m) => {
      if (m.id !== msgId) return m;
      const r: Record<string, string> = {};
      Object.entries(m.reactions || {}).forEach(([k, v]) => { if (typeof v === 'string' && v) r[k] = v; });
      if (emoji && r[uid] !== emoji) r[uid] = emoji;
      else delete r[uid];
      return { ...m, reactions: Object.keys(r).length ? r : null };
    }));
  };

  const doReact = async (m: ThreadMsg, emoji: string) => {
    const mineNow = (m.reactions || {})[myUid];
    applyReaction(m.id, myUid, mineNow === emoji ? null : emoji);
    try {
      await api(`/api/centre/chat/groups/${group.id}/messages/${m.id}/react?centreId=${encodeURIComponent(centreId)}`, { method: 'POST', body: { emoji } });
    } catch (e: any) {
      addToast(String(e?.message || 'Could not react. Try again.'), 'error');
      load();
    }
  };

  const doDelete = async (m: ThreadMsg) => {
    setBusy(true);
    try {
      await api(`/api/centre/chat/groups/${group.id}/messages/${m.id}/remove?centreId=${encodeURIComponent(centreId)}`, { method: 'POST', body: {} });
      setMessages((prev) => (prev || []).map((x) => (x.id === m.id ? { ...x, removed: true } : x)));
      if (messages) threadCache.set(group.id, messages.map((x) => (x.id === m.id ? { ...x, removed: true } : x)));
      addToast('Message removed', 'success');
    } catch (e: any) {
      addToast(String(e?.message || 'Could not remove the message. Try again.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const doCopy = async (m: ThreadMsg) => {
    const ok = await copyText(m.text || '');
    addToast(ok ? 'Copied' : 'Could not copy on this device', ok ? 'success' : 'error');
  };

  const doForward = async (toId: string) => {
    if (!forwardTarget || forwarding) return;
    setForwarding(true);
    try {
      await api('/api/centre/chat/forward', {
        method: 'POST',
        body: { centreId, fromGroupId: group.id, toGroupId: toId, msgId: forwardTarget.id },
      });
      addToast('Forwarded', 'success');
      setForwardTarget(null);
    } catch (e: any) {
      addToast(String(e?.message || 'The message could not be forwarded. Try again.'), 'error');
    } finally {
      setForwarding(false);
    }
  };

  // Same shell as the student room: a fixed screen with the header and the
  // composer both pinned, and only the messages scroll between them.
  return (
    <div className="fixed inset-y-0 right-0 left-0 lg:left-60 z-40 flex flex-col bg-[#FFF3E7]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="px-3 sm:px-5 py-3.5 flex items-center gap-2 bg-orange-600 shadow-sm shrink-0">
        <button onClick={onBack} className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0" aria-label="Back to groups">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 flex items-center justify-center gap-2.5">
          {group.kind === 'personal' ? (
            <span className="w-12 h-12 rounded-full bg-white/20 text-white flex items-center justify-center text-sm font-black overflow-hidden shrink-0">
              {group.peerAvatar ? <img src={group.peerAvatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : (initialsOf(group.name) || <User className="w-5 h-5" />)}
            </span>
          ) : group.photoUrl ? (
            <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center overflow-hidden shrink-0">
              <img src={group.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </span>
          ) : null}
          <p className={`${group.kind === 'personal' ? 'text-lg' : 'text-base'} font-black text-white truncate`}>{group.name}</p>
          {isAdmin && group.kind !== 'personal' && group.kind !== 'tos_channel' && (
            <span className="text-[9px] font-black uppercase tracking-wider text-white/90 bg-white/15 px-1.5 py-0.5 rounded-full shrink-0">{audienceLabel(group.audience)}</span>
          )}
        </div>
        <button
          onClick={() => setInfoOpen(true)}
          className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0"
          aria-label="Group info"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>

      {loadErr && (
        <div className="px-4 py-3 bg-rose-50 border-b border-rose-100">
          <p className="text-[11px] font-bold text-rose-700">{loadErr}</p>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {messages === null && (
          /* Batch 298: skeleton bubbles while the thread's first read runs,
             the same stand-in the student thread uses - the header and the
             composer are already real, the messages fade in over them. */
          <div className="flex-1 overflow-y-auto p-4 space-y-3" role="status" aria-label="Loading messages">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`flex ${i % 2 ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[70%] rounded-2xl px-3 py-2.5 space-y-1.5 animate-pulse ${i % 2 ? 'bg-orange-300/50' : 'bg-white'}`}>
                  <span className={`block h-2.5 w-36 rounded ${i % 2 ? 'bg-orange-100/70' : 'bg-slate-200/80'}`} />
                  <span className={`block h-2.5 w-24 rounded ${i % 2 ? 'bg-orange-100/70' : 'bg-slate-100'}`} />
                </div>
              </div>
            ))}
          </div>
        )}
        {messages !== null && messages.length === 0 && (
          <p className="text-center text-xs text-slate-400 font-medium py-8">No messages yet. Send the first one.</p>
        )}
        {messages !== null && canLoadEarlier && messages.length >= 20 && (
          <div className="flex justify-center py-1">
            <button
              onClick={loadEarlier}
              disabled={loadingOlder}
              className="px-4 py-1.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-500 active:scale-95 transition disabled:opacity-60"
            >
              {loadingOlder ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {/* Each day gets its own wrapper so its sticky separator releases
            when the next day scrolls up, exactly like the student chat. */}
        {dayGroups(shown).map((g) => (
          <div key={g.key} className="space-y-2.5">
            {g.label && (
              <div className="sticky top-0 z-20 flex justify-center py-1">
                <span className="bg-slate-900/85 text-white text-[10px] font-bold px-3 py-1 rounded-full shadow">
                  {g.label}
                </span>
              </div>
            )}
            {g.msgs.map((m) => {
          const press = makeLongPress(() => { if (!m.removed) setActionMsg(m); });
          const emojiOnly = !m.removed && !!m.text && isEmojiOnly(m.text);
          const mediaUrl = m.localUrl || m.photoUrl || m.fileUrl || null;
          const mediaKind = m.fileKind || (m.photoUrl ? 'image' : null);
          const uploading = !!m.pending && (m.progress ?? 0) < 100;
          return (
          <div key={m.id} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'} px-1`}>
            <div className="flex items-center gap-1.5 mb-0.5">
              {!m.mine && group.kind !== 'personal' && (
                <span className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 text-[9px] font-black text-slate-500 flex items-center justify-center overflow-hidden shrink-0 uppercase">
                  {senderAvatar(m.uid)
                    ? <img src={senderAvatar(m.uid)} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    : m.role === 'tos' ? 'Admin' : (m.username || '').slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="text-[10px] font-black" style={!m.mine && group.kind !== 'personal' ? { color: nameColor } : undefined}>{m.mine ? 'You' : m.role === 'tos' ? 'Admin' : m.username}</span>
              {!m.mine && m.role && m.role !== 'student' && m.role !== 'tos' && (
                <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full ${roleChipClass(m.role)}`}>{roleChip(m.role)}</span>
              )}
            </div>
            {m.forwardedFrom && (
              <p className={`text-[9px] font-bold italic ${m.mine ? 'text-orange-100' : 'text-slate-400'}`}>Forwarded from {m.forwardedFrom}</p>
            )}
            {/* Batch 930: a study material reference renders as its own card. */}
            {!m.removed && m.materialRef && (
              <MaterialRefCard
                mat={m.materialRef}
                mine={m.mine}
                pending={m.pending}
                onOpen={() => { if (!m.pending) setRefViewer(refToStudyMaterial(m.materialRef as MaterialRef)); }}
                pressAttrs={{ onClick: (e: React.MouseEvent) => e.stopPropagation() }}
              />
            )}
            {/* Batch 932: assessment and timetable references render as their own cards. */}
            {!m.removed && m.assessmentRef && (
              <AssessmentRefCard
                item={m.assessmentRef}
                mine={m.mine}
                pending={m.pending}
                onOpen={() => { if (!m.pending) setAssessViewer(m.assessmentRef as AssessmentRef); }}
                pressAttrs={{ onClick: (e: React.MouseEvent) => e.stopPropagation() }}
              />
            )}
            {!m.removed && m.timetableRef && (
              <TimetableRefCard
                item={m.timetableRef}
                mine={m.mine}
                pending={m.pending}
                onOpen={() => { if (!m.pending) setTtViewer(m.timetableRef as TimetableRef); }}
                pressAttrs={{ onClick: (e: React.MouseEvent) => e.stopPropagation() }}
              />
            )}
            {!m.removed && mediaUrl && mediaKind === 'image' && (
              <span
                {...press}
                className="relative block rounded-xl overflow-hidden w-44 h-64 bg-slate-100 cursor-pointer"
                onClick={() => { if (!m.pending) setImageViewerUrl(mediaUrl as string); }}
              >
                <img src={mediaUrl as string} alt="Shared photo" className={`w-full h-full object-cover block ${m.pending ? 'opacity-70' : ''}`} />
                {uploading && (
                  <span className="absolute inset-0 bg-black/45 flex items-center justify-center text-white text-xs font-black">{m.progress ?? 0}%</span>
                )}
              </span>
            )}
            {!m.removed && mediaUrl && mediaKind === 'video' && (
              <span className="relative block">
                <button
                  {...press}
                  onClick={() => { if (!m.pending) { setVvAt(0); setVvDur(0); setVideoViewerUrl(mediaUrl as string); } }}
                  className="relative rounded-xl overflow-hidden w-44 h-64 bg-slate-900 flex items-center justify-center"
                  aria-label="Play video"
                >
                  <video src={mediaUrl as string} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" className="absolute inset-0 w-full h-full object-cover" />
                  <span className="relative w-12 h-12 rounded-full bg-black/40 border border-white/50 flex items-center justify-center">
                    <Play className="w-5 h-5 text-white ml-0.5" fill="currentColor" />
                  </span>
                  <span className="absolute bottom-1.5 right-2 text-[9px] font-bold text-white/90 bg-black/50 rounded px-1">Video</span>
                </button>
                {uploading && (
                  <span className="absolute inset-0 rounded-xl bg-black/45 flex items-center justify-center text-white text-xs font-black pointer-events-none">{m.progress ?? 0}%</span>
                )}
              </span>
            )}
            {!m.removed && mediaUrl && mediaKind !== 'image' && mediaKind !== 'video' && (
              <span
                {...press}
                className="relative block"
              >
                <a
                  href={mediaUrl as string}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => { if (m.pending) e.preventDefault(); }}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 max-w-[250px] border ${m.mine ? 'bg-white/10 border-white/20' : 'bg-white border-slate-200 shadow-sm'}`}
                >
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-[10px] font-black uppercase ${m.mine ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'}`}>{(m.fileName || 'file').split('.').pop()?.slice(0, 4)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[12px] font-bold truncate ${m.mine ? 'text-white' : 'text-slate-800'}`}>{m.fileName || 'File'}</span>
                    <span className={`block text-[10px] font-medium ${m.mine ? 'text-white/70' : 'text-slate-400'}`}>{uploading ? `Uploading ${m.progress ?? 0}%` : 'Tap to open'}</span>
                  </span>
                  <FileText className={`w-4 h-4 shrink-0 ${m.mine ? 'text-white/80' : 'text-slate-400'}`} />
                </a>
              </span>
            )}
            <div
              {...press}
              className={`max-w-[85%] select-none px-3.5 py-2 rounded-2xl text-xs leading-relaxed cursor-pointer ${m.mine && !emojiOnly ? 'bg-orange-600 text-white' : 'bg-white text-slate-800 border border-slate-200'}`}
            >
              {m.statusReply && (
                /* Batch 278: when the mirror carried the status it answers, the
                   quote is a button that opens that status in the viewer,
                   WhatsApp-style. Older mirrors without the ids stay plain. */
                m.statusReply.statusId && m.statusReply.ownerUid && onOpenStatusReply ? (
                  <button
                    type="button"
                    onClick={() => onOpenStatusReply({ ownerUid: m.statusReply!.ownerUid as string, statusId: m.statusReply!.statusId as string, ownerName: m.statusReply!.ownerName, ownerUsername: m.statusReply!.ownerUsername, kind: m.statusReply!.kind, text: m.statusReply!.text, bg: m.statusReply!.bg, photoUrl: m.statusReply!.photoUrl || undefined, videoUrl: m.statusReply!.videoUrl || undefined })}
                    aria-label="Open the status this reply answers"
                    className={`mb-1 w-full text-left rounded-lg border-l-2 px-2 py-1 flex items-center gap-2 ${m.mine ? 'border-orange-200 bg-white/10' : 'border-orange-300 bg-orange-50/70'}`}
                  >
                    {m.statusReply.photoUrl ? (
                      <img src={m.statusReply.photoUrl} alt="" className="w-8 h-8 rounded-md object-cover shrink-0" referrerPolicy="no-referrer" />
                    ) : m.statusReply.videoUrl ? (
                      <span className={`w-8 h-8 rounded-md shrink-0 flex items-center justify-center text-[10px] font-black ${m.mine ? 'bg-white/15 text-orange-100' : 'bg-orange-100 text-orange-700'}`}>▶</span>
                    ) : (
                      <span className="w-8 h-8 rounded-md shrink-0" style={{ background: m.statusReply.bg || '#1e293b' }} />
                    )}
                    <span className="min-w-0 flex-1">
                      <p className={`text-[10px] font-black ${m.mine ? 'text-orange-100' : 'text-orange-700'}`}>Replied to {m.statusReply.ownerName || m.statusReply.ownerUsername || 'a status'}'s status</p>
                      <p className={`text-[10px] truncate ${m.mine ? 'text-orange-100/80' : 'text-slate-500'}`}>{m.statusReply.kind === 'photo' ? (m.statusReply.text || 'Photo status') : m.statusReply.kind === 'video' ? (m.statusReply.text || 'Video status') : (m.statusReply.text || 'Status')}</p>
                    </span>
                  </button>
                ) : (
                  <div className={`mb-1 rounded-lg border-l-2 px-2 py-1 flex items-center gap-2 ${m.mine ? 'border-orange-200 bg-white/10' : 'border-orange-300 bg-orange-50/70'}`}>
                    {m.statusReply.photoUrl ? (
                      <img src={m.statusReply.photoUrl} alt="" className="w-8 h-8 rounded-md object-cover shrink-0" referrerPolicy="no-referrer" />
                    ) : m.statusReply.videoUrl ? (
                      <span className={`w-8 h-8 rounded-md shrink-0 flex items-center justify-center text-[10px] font-black ${m.mine ? 'bg-white/15 text-orange-100' : 'bg-orange-100 text-orange-700'}`}>▶</span>
                    ) : (
                      <span className="w-8 h-8 rounded-md shrink-0" style={{ background: m.statusReply.bg || '#1e293b' }} />
                    )}
                    <span className="min-w-0 flex-1">
                      <p className={`text-[10px] font-black ${m.mine ? 'text-orange-100' : 'text-orange-700'}`}>Replied to {m.statusReply.ownerName || m.statusReply.ownerUsername || 'a status'}'s status</p>
                      <p className={`text-[10px] truncate ${m.mine ? 'text-orange-100/80' : 'text-slate-500'}`}>{m.statusReply.kind === 'photo' ? (m.statusReply.text || 'Photo status') : m.statusReply.kind === 'video' ? (m.statusReply.text || 'Video status') : (m.statusReply.text || 'Status')}</p>
                    </span>
                  </div>
                )
              )}
{m.replyTo && (
                <div className={`mb-1 rounded-lg border-l-2 px-2 py-1 ${m.mine ? 'border-orange-200 bg-white/10' : 'border-orange-300 bg-orange-50/70'}`}>
                  <p className={`text-[10px] font-black ${m.mine ? 'text-orange-100' : 'text-orange-700'}`}>{m.replyTo.username}</p>
                  <p className={`text-[10px] truncate ${m.mine ? 'text-orange-100/80' : 'text-slate-500'}`}>{m.replyTo.excerpt}</p>
                </div>
              )}
              {m.removed ? <span className="italic opacity-70">Message removed</span> : emojiOnly ? <span className="block text-3xl leading-snug whitespace-pre-wrap break-words">{m.text}</span> : <EmojiText text={m.text} mine={m.mine && !emojiOnly} className="whitespace-pre-wrap break-words" />}
            </div>
            {/* Batch 160: the time sits under the message, and the ticks with
                it, instead of a date stamp above every message. */}
            <div className={`flex items-center justify-end gap-1 mt-0.5 ${m.mine ? '' : 'text-slate-400'}`}>
              <span className="text-[9px] font-bold text-slate-400">{fmtClock(m.at)}</span>
              {m.mine && !m.removed && (
                m.pending ? (
                  <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                ) : (
                  <span className="inline-flex text-slate-400" style={m.status === 'seen' ? { color: tickColor } : undefined}>
                    {m.status === 'delivered' || m.status === 'seen' ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                  </span>
                )
              )}
            </div>
            {!m.removed && (
              <ReactionChips reactions={m.reactions} mineUid={myUid} onToggle={(emoji) => doReact(m, emoji)} />
            )}
          </div>
          );
        })}
          </div>
        ))}
      </div>

      <div className={`relative shrink-0 bg-white border-t border-slate-200 p-3 items-end gap-2 ${group.kind === 'tos_channel' ? 'hidden' : 'flex'}`}>
        {replyTo && (
          <div className="absolute bottom-full left-3 right-3 mb-1 flex items-start gap-2 rounded-xl bg-orange-50 border border-orange-100 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black text-orange-700">Replying to {replyTo.username}</p>
              <p className="text-[11px] text-slate-500 truncate">{replyTo.removed ? 'Message removed' : (replyTo.text || 'Photo')}</p>
            </div>
            <button onClick={() => setReplyTo(null)} className="rounded-full p-1 text-slate-400 hover:bg-orange-100" aria-label="Cancel reply">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => { setAttachSheet(false); onPhotoPicked(e.target.files && e.target.files[0]); e.target.value = ''; }}
        />
        <input
          ref={videoRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => { setAttachSheet(false); onFilePicked(e.target.files && e.target.files[0]); e.target.value = ''; }}
        />
        <input
          ref={docRef}
          type="file"
          className="hidden"
          onChange={(e) => { setAttachSheet(false); onFilePicked(e.target.files && e.target.files[0]); e.target.value = ''; }}
        />
        <button
          onClick={() => setAttachSheet(true)}
          className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center active:scale-95 transition shrink-0"
          aria-label="Attach a photo, video or document"
        >
          <Plus className="w-5 h-5" />
        </button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={messageMaxChars}
          rows={2}
          placeholder="Write a message…"
          className="flex-1 min-w-0 resize-none px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-base font-medium text-slate-800 focus:outline-none focus:border-orange-300"
        />
        <button
          onClick={() => send()}
          className="px-4 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-black active:scale-95 transition flex items-center gap-1.5 shrink-0"
        >
          <Send className="w-3.5 h-3.5" /> Send
        </button>
      </div>

      {attachModal && (
        <div className="fixed inset-0 z-[55] bg-black/85 flex flex-col" role="dialog" aria-label="Attachment preview">
          <div className="flex justify-end p-3">
            <button onClick={closeAttachModal} className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition" aria-label="Cancel">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center px-4">
            {attachModal.kind === 'image' && (
              <img src={attachModal.url} alt="Attachment preview" className="max-h-[70vh] max-w-full rounded-2xl object-contain" />
            )}
            {attachModal.kind === 'video' && (
              <video src={attachModal.url} controls autoPlay playsInline className="max-h-[70vh] max-w-full rounded-2xl" />
            )}
            {attachModal.kind === 'file' && (
              <div className="w-28 h-28 rounded-3xl bg-white/10 flex flex-col items-center justify-center gap-2 text-white">
                <FileText className="w-9 h-9" />
                <span className="text-[11px] font-bold">Ready to send</span>
              </div>
            )}
          </div>
          <div className="px-4 pb-1 w-full">
            <input
              type="text"
              value={attachCaption}
              onChange={(e) => setAttachCaption(e.target.value)}
              placeholder="Add a caption (optional)"
              aria-label="Caption for the attachment"
              className="tos-attach-caption w-full rounded-full px-4 py-3 text-[13px] font-medium outline-none"
            />
          </div>
          <div className="p-4 flex justify-end gap-3">
            <button onClick={closeAttachModal} className="px-5 py-3 rounded-2xl bg-white/10 text-white text-xs font-black active:scale-95 transition">Cancel</button>
            <button
              onClick={() => {
                const cur = attachModal;
                if (cur.url.startsWith('blob:')) URL.revokeObjectURL(cur.url);
                setAttachModal(null);
                setAttachCaption('');
                send({ preview: cur.dataUrl, file: cur.file, text: attachCaption.trim() });
              }}
              className="px-5 py-3 rounded-2xl bg-orange-600 text-white text-xs font-black flex items-center gap-2 active:scale-95 transition"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </div>
        </div>
      )}

      {attachSheet && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setAttachSheet(false)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-4 space-y-2 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-1 pb-1">
              <p className="text-sm font-black text-slate-900">Attach</p>
              <button onClick={() => setAttachSheet(false)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <button onClick={() => fileRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
                <span className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center"><Info className="w-4 h-4" /></span>
                <span>
                  <span className="block text-sm font-black text-slate-900">Photo</span>
                  <span className="block text-[11px] text-slate-500 font-medium">Take or choose a photo</span>
                </span>
            </button>
            {videosAllowed && (
            <button onClick={() => videoRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center"><Film className="w-4 h-4" /></span>
              <span>
                <span className="block text-sm font-black text-slate-900">Video</span>
                <span className="block text-[11px] text-slate-500 font-medium">Up to 60 seconds</span>
              </span>
            </button>
            )}
            <button onClick={() => docRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center"><FileText className="w-4 h-4" /></span>
              <span>
                <span className="block text-sm font-black text-slate-900">Document</span>
                <span className="block text-[11px] text-slate-500 font-medium">PDF, slides, anything else</span>
              </span>
            </button>
            {/* Batch 930: reference a study material already on file. */}
            <button onClick={() => { setAttachSheet(false); setRefSheetOpen(true); }} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center"><BookOpen className="w-4 h-4" /></span>
              <span>
                <span className="block text-sm font-black text-slate-900">Study material</span>
                <span className="block text-[11px] text-slate-500 font-medium">Share one from your facility's materials</span>
              </span>
            </button>
            {/* Batch 932: reference an active assessment. */}
            <button onClick={() => { setAttachSheet(false); setAssessSheetOpen(true); }} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center"><ClipboardList className="w-4 h-4" /></span>
              <span>
                <span className="block text-sm font-black text-slate-900">Assessment</span>
                <span className="block text-[11px] text-slate-500 font-medium">Share one of your facility's active assessments</span>
              </span>
            </button>
            {/* Batch 932: an admin can reference an upcoming timetable class. */}
            {isAdmin && (
              <button onClick={() => { setAttachSheet(false); setTtSheetOpen(true); }} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
                <span className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center"><CalendarDays className="w-4 h-4" /></span>
                <span>
                  <span className="block text-sm font-black text-slate-900">Timetable</span>
                  <span className="block text-[11px] text-slate-500 font-medium">Share an upcoming class from your timetable</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Batch 932: the assessment and timetable pickers and their previews. */}
      <AssessmentPickerSheet
        open={assessSheetOpen}
        items={assessmentItems}
        emptyNote="No active assessments in your facility yet. Assessments set in the Assessments section appear here once they are live or scheduled."
        onPick={(e) => { setAssessSheetOpen(false); setAssessModal(e); setAssessCaption(''); }}
        onClose={() => setAssessSheetOpen(false)}
      />
      <TimetablePickerSheet
        open={ttSheetOpen}
        items={timetableItems}
        emptyNote="No upcoming classes on your facility's timetable yet."
        onPick={(sl) => { setTtSheetOpen(false); setTtModal(sl); setTtCaption(''); }}
        onClose={() => setTtSheetOpen(false)}
      />
      {assessModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setAssessModal(null)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-4 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-1 pb-1">
              <p className="text-sm font-black text-slate-900">Share assessment</p>
              <button onClick={() => setAssessModal(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex justify-center py-1">
              <AssessmentRefCard item={cbtExamToRef(assessModal)} mine={false} onOpen={() => {}} />
            </div>
            <textarea value={assessCaption} onChange={(e) => setAssessCaption(e.target.value)} rows={2} placeholder="Add a caption (optional)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-200 resize-none" />
            <div className="flex gap-2">
              <button onClick={() => setAssessModal(null)} className="flex-1 h-11 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 font-extrabold text-xs transition cursor-pointer">Cancel</button>
              <button
                onClick={() => { const e = assessModal; setAssessModal(null); setAssessCaption(''); send({ assessment: e, text: assessCaption.trim() }); }}
                disabled={busy}
                className="flex-1 h-11 rounded-xl bg-orange-600 text-white hover:bg-orange-500 font-extrabold text-xs transition cursor-pointer disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
      {ttModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setTtModal(null)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-4 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-1 pb-1">
              <p className="text-sm font-black text-slate-900">Share timetable class</p>
              <button onClick={() => setTtModal(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex justify-center py-1">
              <TimetableRefCard item={timetableSlotToRef(ttModal)} mine={false} onOpen={() => {}} />
            </div>
            <textarea value={ttCaption} onChange={(e) => setTtCaption(e.target.value)} rows={2} placeholder="Add a caption (optional)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-200 resize-none" />
            <div className="flex gap-2">
              <button onClick={() => setTtModal(null)} className="flex-1 h-11 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 font-extrabold text-xs transition cursor-pointer">Cancel</button>
              <button
                onClick={() => { const sl = ttModal; setTtModal(null); setTtCaption(''); send({ timetableSlot: sl, text: ttCaption.trim() }); }}
                disabled={busy}
                className="flex-1 h-11 rounded-xl bg-orange-600 text-white hover:bg-orange-500 font-extrabold text-xs transition cursor-pointer disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Batch 930: the study material picker and its preview. */}
      <MaterialPickerSheet
        open={refSheetOpen}
        items={pickerItems}
        emptyNote="Nothing shared in the last 30 days. Upload one from the Study materials tab first."
        onPick={(m) => { setRefSheetOpen(false); setRefModal(m); setRefCaption(''); }}
        onClose={() => setRefSheetOpen(false)}
      />
      {refModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setRefModal(null)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-4 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-1 pb-1">
              <p className="text-sm font-black text-slate-900">Share study material</p>
              <button onClick={() => setRefModal(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex justify-center py-1">
              <MaterialRefCard mat={refToStudyMaterial(studyMaterialToRef(refModal, 'centre'))} mine={false} onOpen={() => {}} />
            </div>
            <textarea value={refCaption} onChange={(e) => setRefCaption(e.target.value)} rows={2} placeholder="Add a caption (optional)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-200 resize-none" />
            <div className="flex gap-2">
              <button onClick={() => setRefModal(null)} className="flex-1 h-11 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 font-extrabold text-xs transition cursor-pointer">Cancel</button>
              <button
                onClick={() => { const m = refModal; setRefModal(null); setRefCaption(''); send({ material: m, text: refCaption.trim() }); }}
                disabled={busy}
                className="flex-1 h-11 rounded-xl bg-orange-600 text-white hover:bg-orange-500 font-extrabold text-xs transition cursor-pointer disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
      {refViewer && <MaterialViewer material={refViewer} onClose={() => setRefViewer(null)} />}
      {assessViewer && <AssessmentRefViewer item={assessViewer} onClose={() => setAssessViewer(null)} />}
      {ttViewer && <TimetableRefViewer item={ttViewer} onClose={() => setTtViewer(null)} />}
      {infoOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setInfoOpen(false)}>
          <div className="bg-white rounded-t-3xl w-full max-w-md p-5 space-y-3 animate-in slide-in-from-bottom duration-300" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-black text-slate-900">{group.kind === 'personal' ? 'Contact info' : 'Group info'}</p>
              <button onClick={() => setInfoOpen(false)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              {group.kind === 'personal' ? (
                <>
                  <div className="flex items-center gap-3">
                    <span className="w-12 h-12 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-sm font-black overflow-hidden shrink-0">
                      {group.peerAvatar ? <img src={group.peerAvatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : (initialsOf(group.name) || <User className="w-5 h-5" />)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-slate-900 truncate">{group.name}</p>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {group.peerRole === 'tutor' ? 'Tutor' : group.peerRole === 'admin' ? 'Facility admin' : group.peerRole === 'student' ? 'Student' : ''}
                        {group.peerUsername ? ` · @${group.peerUsername}` : ''}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 font-medium">Only the two of you can read this conversation.</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-black text-slate-900 break-words">{group.name}</p>
                  <p className="text-[11px] text-slate-500 font-medium">{kindLabel(group.kind)}{group.kind !== 'tos_channel' ? ` · ${audienceLabel(group.audience)}` : ''}</p>
                  <p className="text-[11px] text-slate-500 font-medium">{accessLabel(group)}</p>
                  <p className="text-[11px] text-slate-400 font-medium">
                    {group.kind === 'tos_channel'
                      ? 'This channel is posted by TOS. You can read and react, but only TOS posts.'
                      : group.kind === 'announcements'
                      ? 'Only your facility can post in Announcements. Everyone can read.'
                      : 'Everyone in this chat can post.'}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {videoViewerUrl && (
        <div className="fixed inset-0 z-[60] bg-black flex flex-col">
          <button onClick={() => { setVideoViewerUrl(''); setVvAt(0); setVvDur(0); }} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg flex items-center justify-center active:scale-95 transition" aria-label="Back">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 w-full flex items-center justify-center cursor-pointer relative" onClick={() => { const v = viewerVideoRef.current; if (v) { if (v.paused) { v.play().catch(() => {}); } else { v.pause(); } } }} aria-label={videoPaused ? 'Play video' : 'Pause video'}>
            <video
              ref={viewerVideoRef}
              src={videoViewerUrl}
              controls={false}
              playsInline
              autoPlay
              onCanPlay={() => { const v = viewerVideoRef.current; if (v && v.paused) v.play().catch(() => undefined); }}
              onPlay={() => setVideoPaused(false)}
              onPause={() => setVideoPaused(true)}
              onTimeUpdate={(e) => setVvAt(e.currentTarget.currentTime || 0)}
              onLoadedMetadata={(e) => setVvDur(e.currentTarget.duration || 0)}
              onEnded={() => setVideoPaused(true)}
              className="max-h-full max-w-full object-contain"
            />
            {videoPaused && (
              <span className="absolute w-16 h-16 rounded-full bg-black/40 border border-white/50 flex items-center justify-center pointer-events-none">
                <Play className="w-7 h-7 text-white ml-1" fill="currentColor" />
              </span>
            )}
          </div>
          <div className="w-full px-4 pb-5 pt-3 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <span className="text-[10px] font-bold text-white/80 tabular-nums">{fmtVvTime(vvAt)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(vvDur, 0.1)}
              step={0.1}
              value={Math.min(vvAt, vvDur || 0)}
              onChange={(e) => {
                const t = Number(e.target.value);
                setVvAt(t);
                if (viewerVideoRef.current) viewerVideoRef.current.currentTime = t;
              }}
              className="flex-1 h-1 accent-orange-600"
              aria-label="Video timeline"
            />
            <span className="text-[10px] font-bold text-white/80 tabular-nums">{fmtVvTime(vvDur)}</span>
          </div>
        </div>
      )}

      {actionMsg && (
        <MessageActionSheet
          message={actionMsg}
          onClose={() => setActionMsg(null)}
          onReact={(emoji) => doReact(actionMsg, emoji)}
          onReply={() => setReplyTo(actionMsg)}
          onDelete={() => setConfirmDelete(actionMsg)}
          onForward={forwardOptions && forwardOptions.length > 0 ? () => setForwardTarget(actionMsg) : undefined}
          onCopy={actionMsg.text ? () => doCopy(actionMsg) : undefined}
          onReport={!actionMsg.removed && !actionMsg.mine ? () => setFlagTarget(actionMsg) : undefined}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 flex items-center justify-center p-6" onClick={() => setConfirmDelete(null)}>
          <div className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <p className="text-base font-black text-slate-900 text-center">Delete this message?</p>
            <p className="text-xs text-slate-500 text-center font-medium">It will be removed for everyone in this chat.</p>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setConfirmDelete(null)} className="py-3 rounded-2xl bg-slate-100 text-slate-600 text-sm font-black active:scale-[0.98] transition">Cancel</button>
              <button
                onClick={() => { const m = confirmDelete; setConfirmDelete(null); if (m) doDelete(m); }}
                className="py-3 rounded-2xl bg-rose-600 text-white text-sm font-black active:scale-[0.98] transition"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {forwardTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex flex-col justify-end" onClick={() => { if (!forwarding) setForwardTarget(null); }}>
          <div className="bg-white rounded-t-3xl max-h-[70vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white rounded-t-3xl border-b border-slate-100 px-5 pt-4 pb-3 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">Forward to</h2>
              <button onClick={() => setForwardTarget(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-2">
              {(forwardOptions || []).filter((o) => o.id !== group.id).map((o) => (
                <button
                  key={o.id}
                  onClick={() => doForward(o.id)}
                  disabled={forwarding}
                  className="w-full flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 active:scale-[0.99] transition disabled:opacity-50 text-left"
                >
                  <span className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                    {o.kind === 'personal' ? <User className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black text-slate-900 truncate">{o.name}</span>
                    <span className="block text-[10px] text-slate-400 font-medium">{o.kind === 'personal' ? 'Personal chat' : kindLabel(o.kind)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {imageViewerUrl && (
        <div className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center">
          <button onClick={() => setImageViewerUrl('')} className="absolute top-4 left-4 z-10 w-10 h-10 rounded-full bg-white text-slate-900 shadow-lg flex items-center justify-center active:scale-95 transition" aria-label="Close photo">
            <X className="w-5 h-5" />
          </button>
          <img src={imageViewerUrl} alt="Photo" className="max-w-full max-h-full object-contain" />
        </div>
      )}

      {flagTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => { if (!sendingFlag) setFlagTarget(null); }}>
          <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-600">
                <Flag className="w-4 h-4" />
                <span className="text-sm font-black">Flag message</span>
              </div>
              <button onClick={() => setFlagTarget(null)} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-50 rounded-2xl p-3">
              <p className="text-[10px] font-black text-slate-500">{flagTarget.username}</p>
              <p className="text-xs text-slate-700 font-medium line-clamp-3">{flagTarget.text}</p>
            </div>
            <textarea
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Why are you flagging this message? (optional)"
              className="w-full px-4 py-3 rounded-2xl bg-white border border-slate-200 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-rose-300 resize-none"
            />
            <div className="flex gap-2">
              <button onClick={() => setFlagTarget(null)} className="flex-1 py-3 rounded-2xl bg-slate-100 text-slate-600 text-sm font-black active:scale-[0.99] transition">Cancel</button>
              <button
                onClick={async () => {
                  if (sendingFlag) return;
                  setSendingFlag(true);
                  try {
                    await api(`/api/centre/chat/groups/${group.id}/report?centreId=${encodeURIComponent(centreId)}`, {
                      method: 'POST',
                      body: { messageId: flagTarget.id, reason: flagReason },
                    });
                    setFlagTarget(null);
                    setFlagReason('');
                    addToast('Flagged. It is now in your Reports list.');
                  } catch (e: any) {
                    addToast(String(e?.message || 'The flag could not be sent. Try again.'));
                  } finally {
                    setSendingFlag(false);
                  }
                }}
                disabled={sendingFlag}
                className="flex-1 py-3 rounded-2xl bg-rose-600 text-white text-sm font-black active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {sendingFlag && <Loader2 className="w-4 h-4 animate-spin" />} Send flag
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Staff new-chat sheet: one centre, no friend requests. Everyone inside the
// centre is directly chattable; the server rejects anyone outside it.
// ============================================================================

interface StaffDirectoryEntry { uid: string; username?: string; name?: string; avatar?: string }

const StaffNewChatSheet: React.FC<{
  centreId: string;
  onClose: () => void;
  onOpenChat: (chatId: string, name: string) => Promise<void> | void;
}> = ({ centreId, onClose, onOpenChat }) => {
  const [directory, setDirectory] = useState<{ students: StaffDirectoryEntry[]; staff: StaffDirectoryEntry[] } | null>(null);
  const [busyUid, setBusyUid] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const initials = (name: string): string =>
    name.trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');
  const matches = (label: string): boolean => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return label.toLowerCase().includes(q);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api(`/api/centre/chat/directory?centreId=${encodeURIComponent(centreId)}`);
        if (alive) setDirectory(res as any);
      } catch (e: any) {
        if (alive) setError(String(e?.message || 'Your facility members could not be loaded.'));
      }
    })();
    return () => { alive = false; };
  }, [centreId]);

  const openWith = async (uid: string) => {
    if (busyUid) return;
    setBusyUid(uid);
    setError('');
    try {
      const res: any = await api('/api/centre/chat/personal', {
        method: 'POST',
        body: { centreId, uid },
      });
      await onOpenChat(res.chatId, res.name || 'Chat');
    } catch (e: any) {
      setError(String(e?.message || 'That chat could not be opened.'));
    } finally {
      setBusyUid('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-label="New chat">
      <button className="absolute inset-0 bg-slate-950/40" onClick={onClose} aria-label="Close new chat" />
      <div className="relative bg-white rounded-t-3xl max-h-[80vh] overflow-y-auto animate-in slide-in-from-bottom duration-300">
        <div className="sticky top-0 bg-white rounded-t-3xl border-b border-slate-100 px-5 pt-4 pb-3 flex items-center justify-between">
          <h2 className="text-base font-black text-slate-900">New chat</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-4 space-y-5">
          {error && <p className="text-[11px] font-bold text-rose-600 bg-rose-50 rounded-xl px-3 py-2">{error}</p>}
          {directory && (
            <>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name"
                className="w-full px-4 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-orange-300"
              />
              {directory.students.length === 0 && directory.staff.length === 0 && (
                <p className="text-[11px] text-slate-400 font-medium">No one to chat with yet.</p>
              )}
              {directory.students.filter((s) => matches(`${s.name || ''} ${s.username || ''}`)).length > 0 && (
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">Students</p>
                  <div className="space-y-2">
                    {directory.students.filter((s) => matches(`${s.name || ''} ${s.username || ''}`)).map((s) => (
                      <div key={s.uid} className="flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5">
                        <span className="w-10 h-10 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-xs font-black shrink-0 overflow-hidden">
                          {s.avatar
                            ? <img src={s.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            : (initials(s.name || s.username || '') || <User className="w-5 h-5" />)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-black text-slate-900 truncate">{s.name || s.username}</span>
                          <span className="block text-[10px] text-slate-400 font-medium">Student</span>
                        </span>
                        <button
                          onClick={() => openWith(s.uid)}
                          disabled={busyUid === s.uid}
                          className="shrink-0 px-3.5 py-2 rounded-xl bg-orange-600 text-white text-[11px] font-black flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                          aria-label={`Chat with ${s.name || s.username}`}
                        >
                          {busyUid === s.uid && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Chat
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {directory.staff.filter((st) => matches(st.name || '')).length > 0 && (
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">Staff</p>
                  <div className="space-y-2">
                    {directory.staff.filter((st) => matches(st.name || '')).map((st) => (
                      <div key={st.uid} className="flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5">
                        <span className="w-10 h-10 rounded-full bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center text-xs font-black shrink-0 overflow-hidden">
                          {st.avatar
                            ? <img src={st.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            : (initials(st.name || '') || <User className="w-5 h-5" />)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-black text-slate-900 truncate">{st.name}</span>
                          <span className="block text-[10px] text-slate-400 font-medium">{st.role === 'admin' ? 'Facility admin' : 'Tutor'}</span>
                        </span>
                        <button
                          onClick={() => openWith(st.uid)}
                          disabled={busyUid === st.uid}
                          className="shrink-0 px-3.5 py-2 rounded-xl bg-orange-600 text-white text-[11px] font-black flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                          aria-label={`Chat with ${st.name}`}
                        >
                          {busyUid === st.uid && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Chat
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {!directory && !error && (
            <div className="flex items-center justify-center py-6 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Batch 157: My chat privacy (staff). Admins and tutors carry the messages
// choice on their own record, so a staff member's choice is theirs alone and
// never touches anyone else's. The server checks the other person's choice
// on every one-to-one chat open; this sheet only collects the choice.
// Batch 989: the friend-request choice is gone from the staff sheet. Staff
// only ever meet people from their own facility, where no friend request is
// ever needed; students keep theirs because the leaderboard shows them
// students from other facilities.
// ---------------------------------------------------------------------------

type StaffPrivacyValues = { friendRequests: string; messages: string };

const STAFF_MESSAGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'everyone', label: 'Everybody' },
  { value: 'nobody', label: 'Nobody' },
];

export const StaffChatPrivacySheet: React.FC<{ onClose: () => void; centreId: string }> = ({ onClose, centreId }) => {
  const [values, setValues] = useState<StaffPrivacyValues | null>(null);
  const [saved, setSaved] = useState<StaffPrivacyValues | null>(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d: any = await api(`/api/staff/chat/settings?centreId=${encodeURIComponent(centreId)}`);
        if (!alive) return;
        if (d && d.ok) {
          setValues(d.settings);
          setSaved(d.settings);
        } else setErr(String(d?.error || 'Your chat settings could not load.'));
      } catch (e: any) {
        if (alive) setErr(String(e?.message || 'Your chat settings could not load.'));
      }
    })();
    return () => { alive = false; };
  }, [centreId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pick = (key: keyof StaffPrivacyValues, value: string) => {
    if (!values) return;
    setValues({ ...values, [key]: value });
  };
  const changed = !!values && !!saved && (values.friendRequests !== saved.friendRequests || values.messages !== saved.messages);

  const save = async () => {
    if (!values) return;
    setSaving(true);
    setErr('');
    try {
      const d: any = await api('/api/staff/chat/settings', { method: 'POST', body: { centreId, ...values } });
      if (d && d.ok) {
        setSaved(d.settings);
        setValues(d.settings);
        onClose();
      } else {
        setErr(String(d?.error || 'That change could not be saved.'));
      }
    } catch (e: any) {
      setErr(String(e?.message || 'That change could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const group = (title: string, hint: string, key: keyof StaffPrivacyValues, options: Array<{ value: string; label: string }>) => (
    <div className="space-y-1">
      <p className="text-xs font-black text-slate-900">{title}</p>
      <p className="text-[10px] text-slate-500 font-medium">{hint}</p>
      <div className="flex flex-wrap gap-2 pt-0.5">
        {options.map((o) => {
          const active = values?.[key] === o.value;
          return (
            <button
              key={o.value}
              type="button"
              disabled={!values || saving}
              onClick={() => pick(key, o.value)}
              className={`px-3.5 min-h-[40px] rounded-full text-xs font-black transition ${active ? 'bg-orange-600 text-white' : 'bg-white border border-slate-200 text-slate-600'} ${values && !saving ? 'cursor-pointer' : 'opacity-60'}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="My chat privacy">
      <div className="absolute inset-0 bg-slate-950/50 animate-in fade-in duration-100" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-lg bg-slate-50 rounded-t-3xl shadow-2xl max-h-[85vh] overflow-y-auto animate-in slide-in-from-bottom-2 fade-in duration-150 p-5 pb-8 space-y-4">
        <div className="w-10 h-1.5 rounded-full bg-slate-300 mx-auto" />
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-black text-[#0F172A] tracking-tight">My chat privacy</h3>
            <p className="text-[11px] text-slate-500 font-medium">Your choices, for you alone</p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition shrink-0"
            aria-label="Close my chat privacy"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {err && <p className="text-[11px] text-red-600 font-bold">{err}</p>}
        {values ? (
          <>
            {group('Who can message me', 'Your choice covers new chats from anyone. Students at your facility can always reach you while it says Everybody.', 'messages', STAFF_MESSAGE_OPTIONS)}
            <button
              onClick={save}
              disabled={!changed || saving}
              className={`w-full py-3.5 rounded-2xl text-sm font-black tracking-wide shadow-sm transition ${changed && !saving ? 'bg-orange-600 text-white cursor-pointer active:scale-[0.99]' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
            >
              {saving ? 'Saving…' : changed ? 'Save changes' : 'Saved'}
            </button>
          </>
        ) : (
          !err && <p className="text-xs text-slate-400 font-medium">Loading your settings…</p>
        )}
      </div>
    </div>
  );
};
