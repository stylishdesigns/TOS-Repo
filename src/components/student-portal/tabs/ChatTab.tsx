import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  Send,
  Settings2,
  ShieldAlert,
  Star,
  User,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { Student } from '../../../types';
// Batch 930: a study material reference renders as its own card.
import { MaterialRefCard, refToStudyMaterial, type MaterialRef } from '../../communications/materialRef';
import { AssessmentRefCard, AssessmentRefViewer, type AssessmentRef } from '../../communications/assessmentRef';
import { TimetableRefCard, TimetableRefViewer, type TimetableRef } from '../../communications/timetableRef';
import { MaterialViewer } from '../../common/MaterialViewer';
import type { StudyMaterial } from '../../../types';
import { api } from '../../tos/tosShared';
import { channelPhotoOrTile } from '../../../lib/subjectTile';
import { loadLastGood, saveLastGood } from '../../../lib/lastGood';
import { personalUnread, splitGroupsAndChannels } from './chatNav';
import { PersonalNewChatSheet } from './PersonalChat';
import { copyText, EmojiText, isEmojiOnly, makeLongPress, MessageActionSheet, ReactionChips } from '../../communications/chatActions';
import { useApp } from '../../../context/AppContext';
import { senderNameColor, readTickColor } from '../../../lib/chatColors';

// The one line a chat list row shows under the name: the message itself, or
// what the media is when the last message carried none.
const lastLineFor = (g: { lastMessage: { text: string; removed: boolean; fileKind?: string | null } | null }): string =>
  g.lastMessage
    ? g.lastMessage.removed
      ? 'Message removed'
      : g.lastMessage.text || (g.lastMessage.fileKind === 'video' ? 'Video' : g.lastMessage.fileKind === 'material' ? 'Study material' : g.lastMessage.fileKind === 'assessment' ? 'Assessment' : g.lastMessage.fileKind === 'timetable' ? 'Timetable class' : g.lastMessage.fileKind ? 'File' : 'Photo')
    : 'No messages yet';

// ============================================================================
// CH1 student chat (Step 3). The screens are thin: every rule (entitlement,
// membership, the 7-day practice gate, mutes, rate limits) is decided by the
// server routes this tab calls. Nothing here is a security check.
// ============================================================================

interface ChatGroupSummary {
  id: string;
  name: string;
  kind: 'subject' | 'announcements' | 'custom' | 'tos_channel' | 'personal';
  peerUid?: string;
  peerUsername?: string;
  peerName?: string;
  peerAvatar?: string;
  peerRole?: string;
  subject: string | null;
  photoUrl?: string | null;
  unread: number;
  locked: boolean;
  thresholdPercent: number;
  minSubjects: number;
  myPercent: number;
  mySubjects: number;
  lastMessage: { text: string; at: number; removed: boolean; role: string; fileKind?: string | null } | null;
  canPost: boolean;
  commentsEnabled?: boolean;
}

interface ChatOverview {
  ok?: boolean;
  username: string;
  videosAllowed: boolean;
  paused: boolean;
  messageMaxChars: number;
  myPercent: number;
  mySubjects: number;
  minSubjects: number;
  groups: ChatGroupSummary[];
}

interface ChatMessage {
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
  status?: 'sent' | 'delivered' | 'seen';
  commentCount?: number;
  // An optimistic message the sender is still uploading: it shows in the
  // room right away with its progress on the media itself.
  pending?: boolean;
  progress?: number;
  localUrl?: string;
  // Batch 930: a study material reference carried with its snapshot.
  materialRef?: MaterialRef | null;
  // Batch 932: assessment and timetable references ride the same way.
  assessmentRef?: AssessmentRef | null;
  timetableRef?: TimetableRef | null;
  forwardedFrom?: string | null;
  replyTo?: { id: string; username: string; excerpt: string } | null;
  // Batch 255: context for a message that mirrors a status reply, so the
  // thread shows the status it answers at the head of the reply.
  // Batch 278: the ids let the chat open the status this reply answers.
  statusReply?: { ownerName: string; ownerUsername: string; kind: string; text: string; bg?: string; photoUrl?: string | null; videoUrl?: string | null; statusId?: string; ownerUid?: string } | null;
  reactions?: Record<string, string> | null;
}

let chatUploadCfg: { cloud: string; preset: string; folder: string; at: number } | null = null;

interface ChatComment {
  id: string;
  uid: string;
  name: string;
  role: string;
  text: string;
  at: number;
  mine: boolean;
}

interface StarredItem {
  key: string;
  groupId: string;
  groupName: string;
  msgId: string;
  username: string;
  role: string;
  text: string;
  photoUrl: string | null;
  at: number;
  starredAt: number;
}

interface MessagesResp {
  head?: string;
  ok?: boolean;
  locked?: boolean;
  groupName?: string;
  myPercent?: number;
  thresholdPercent?: number;
  minSubjects?: number;
  mySubjects?: number;
  useGate?: boolean;
  kind?: string;
  canPost?: boolean;
  messageMaxChars?: number;
  messages?: ChatMessage[];
  unread?: number;
  meta?: { msgCount: number; pruned: number };
  myLastReadCount?: number;
}

function lagosParts(at: number): { y: number; m: number; d: number; hhmm: string } {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(at));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return {
    y: Number(get('year')),
    m: Number(get('month')),
    d: Number(get('day')),
    hhmm: `${get('hour')}:${get('minute')}`,
  };
}

function fmtTime(at: number): string {
  if (!at) return '';
  const { hhmm } = lagosParts(at);
  return hhmm;
}

function fmtListTime(at: number): string {
  if (!at) return '';
  const now = lagosParts(Date.now());
  const then = lagosParts(at);
  if (now.y === then.y && now.m === then.m && now.d === then.d) return then.hhmm;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${then.d} ${months[then.m - 1] || ''}`;
}

function groupIcon(kind: string, size: string) {
  if (kind === 'personal') return <User className={size} />;
  if (kind === 'announcements') return <Megaphone className={size} />;
  if (kind === 'tos_channel') return <Zap className={size} />;
  if (kind === 'subject') return <BookOpen className={size} />;
  return <Users className={size} />;
}

const RULES_SEEN_KEY = 'tos-chat-rules-seen-v1';

interface ChatTabProps {
  student: Student;
  onGoToPractice?: () => void;
  onHideBottomNav?: (hide: boolean) => void;
  // Phase 1 A: the orb badge in the shell reads this instead of polling.
  onUnreadTotal?: (total: number) => void;
  // Phase 1 C/D: which fan section opened this tab.
  view?: 'chats' | 'channels';
  // Batch 278: tapping a status-reply quote opens the status it answers,
  // the way WhatsApp jumps from a reply bubble back to the story.
  onOpenStatusReply?: (link: { ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string }) => void;
}

// The chat list's last good copy, scoped to this student and kept across
// full reloads, so the list renders straight away while the refresh runs
// behind it.
export const ChatTab: React.FC<ChatTabProps> = ({ student, onGoToPractice, onHideBottomNav, onUnreadTotal, view = 'chats', onOpenStatusReply }) => {
  const [listImage, setListImage] = useState('');
  const [listImageName, setListImageName] = useState('');
  const cachedOverview = loadLastGood<ChatOverview>(`chat:overview:${student.id}`);
  const [overview, setOverview] = useState<ChatOverview | null>(cachedOverview);
  const [loading, setLoading] = useState(() => !cachedOverview);
  const [error, setError] = useState('');
  const [showRules, setShowRules] = useState(() => {
    try {
      return localStorage.getItem(RULES_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [starredOpen, setStarredOpen] = useState(false);
  // Batch 155: the friend-request inbox (badge + screen) and the profile card
  // a tapped name opens.
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const refreshFriendRequests = useCallback(async () => {
    try {
      const d: any = await api('/api/student/chat/friends');
      setPendingCount(Array.isArray(d?.incoming) ? d.incoming.length : 0);
    } catch { /* the badge waits for the next refresh */ }
  }, []);
  useEffect(() => { refreshFriendRequests(); }, [refreshFriendRequests]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatFilter, setChatFilter] = useState<'groups' | 'personal' | 'channels'>('personal');
  const [pickerOpen, setPickerOpen] = useState(false);
  // Batch 146: the Channels screen splits into two toggles. "Subjects" lists
  // the TOS subject channels for the subjects this student is enrolled in;
  // "General" lists the TOS-curated channels (Mock Practice, JAMB Latest
  // News and anything else TOS creates).
  const [channelFilter, setChannelFilter] = useState<'general' | 'subjects'>('general');

  const load = useCallback(async () => {
    try {
      const res = await api('/api/student/chat/overview');
      saveLastGood(`chat:overview:${student.id}`, res);
      setOverview(res as ChatOverview);
      onUnreadTotal?.(personalUnread((res as ChatOverview).groups || []));
      setError('');
    } catch (e: any) {
      setError(String(e?.message || 'Chat could not be loaded. Try again.'));
    } finally {
      setLoading(false);
    }
  }, [onUnreadTotal]);

  // Batch 254: new messages must feel like they arrive, not like they are
  // fetched. While the tab is visible the list refreshes every 12 seconds,
  // and coming back to the app refreshes at once; a hidden tab waits for
  // its next visible tick instead of burning reads in the background.
  useEffect(() => {
    load();
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    const t = setInterval(tick, 12000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  const refreshOverview = useCallback(() => {
    api('/api/student/chat/overview')
      .then((res) => {
        setOverview(res as ChatOverview);
        onUnreadTotal?.(personalUnread((res as ChatOverview).groups || []));
      })
      .catch(() => undefined);
  }, [onUnreadTotal]);

  const activeGroup = overview?.groups.find((g) => g.id === activeGroupId) || null;

  const openPersonalChat = useCallback(async (chatId: string, name: string) => {
    setPickerOpen(false);
    setOverview((cur) => {
      const groups = cur?.groups ?? [];
      if (groups.some((g) => g.id === chatId)) return cur;
      const entry: ChatGroupSummary = {
        id: chatId,
        name,
        kind: 'personal',
        subject: null,
        unread: 0,
        locked: false,
        thresholdPercent: 0,
        myPercent: 0,
        mySubjects: 0,
        minSubjects: 0,
        lastMessage: null,
        canPost: true,
      };
      return cur ? { ...cur, groups: [...groups, entry] } : cur;
    });
    setActiveGroupId(chatId);
    refreshOverview();
  }, [refreshOverview]);

  // Phase 1 C/D: the fan's two entries share this component. Chats lists
  // every group except TOS-owned channels; Channels lists only kind
  // 'tos_channel'. The split never drops or duplicates a group.
  const overviewGroups: ChatGroupSummary[] = overview?.groups ?? [];
  const splitLists = splitGroupsAndChannels(overviewGroups);
  // Channels merged under Chats: the same screen lists Personal, Groups and
  // TOS-owned Channels as three filters, so the fan no longer needs its own
  // Channels entry.
  const isChannelsView = view === 'channels' || chatFilter === 'channels';
  const subjectChannels = splitLists.channels.filter((g) => Boolean(g.subject));
  const generalChannels = splitLists.channels.filter((g) => !g.subject);
  const channelList = channelFilter === 'subjects' ? subjectChannels : generalChannels;
  const listForView = isChannelsView
    ? channelList
    : chatFilter === 'personal'
      ? splitLists.groups.filter((g) => g.kind === 'personal')
      : splitLists.groups.filter((g) => g.kind !== 'personal');

  if (activeGroupId) {
    return (
      <GroupRoom
        key={activeGroupId}
        groupId={activeGroupId}
        group={activeGroup}
        videosAllowed={overview?.videosAllowed ?? false}
        chatPaused={!!overview?.paused}
        onBack={() => {
          setActiveGroupId(null);
          refreshOverview();
        }}
        onGoToPractice={onGoToPractice}
        onHideBottomNav={onHideBottomNav}
        onOpenChat={openPersonalChat}
        onOpenStatusReply={onOpenStatusReply}
        postableGroups={(overview?.groups || [])
          .filter((g) => g.id !== activeGroupId && g.canPost && !g.locked && g.kind !== 'announcements' && g.kind !== 'tos_channel')
          .map((g) => ({ id: g.id, name: g.name }))}
      />
    );
  }

  if (starredOpen) {
    return <StarredScreen onBack={() => setStarredOpen(false)} />;
  }


  if (showRules) {
    return (
      <div className="p-4 sm:p-5 max-w-lg mx-auto space-y-4 animate-in fade-in duration-300">
        <div className="pt-1">
          <h2 className="text-xl font-black text-[#0F172A] tracking-tight">Student Chat</h2>
        </div>
        <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center">
            <MessageSquare className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-black text-slate-900 tracking-tight">House rules</h3>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed font-medium">
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>Be respectful. Everyone here is working towards the same exams.</li>
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>No sharing answers or exam content while a mock is live.</li>
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>Some groups open based on your last 7 days of practice. Keep practising to unlock them.</li>
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>Announcements are read-only. You can react by messaging in your other groups.</li>
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>You can report any message. Reports go privately to your facility, never to the person you reported.</li>
            <li className="flex gap-2"><span className="text-orange-600 font-black">•</span>Your facility can remove messages and mute accounts that break these rules.</li>
          </ul>
          <button
            onClick={() => {
              try {
                localStorage.setItem(RULES_SEEN_KEY, '1');
              } catch { /* private mode: rules simply show again next time */ }
              setShowRules(false);
            }}
            className="w-full py-3 rounded-2xl bg-orange-600 text-white text-sm font-black tracking-wide shadow-sm shadow-orange-200 active:scale-[0.99] transition"
          >
            Got it
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-5 max-w-lg mx-auto space-y-4 animate-in fade-in duration-300">
      {/* Batch 158: friend requests open as a splash pop-up over the chat
          screen instead of a separate page. */}
      {requestsOpen && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
          <button onClick={() => setRequestsOpen(false)} className="absolute inset-0 bg-black/50" aria-label="Close friend requests" />
          <div className="relative w-full sm:max-w-lg bg-[#FFF3E7] rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto shadow-2xl animate-in slide-in-from-bottom-4 duration-300">
            <FriendRequestsScreen
              onBack={() => {
                setRequestsOpen(false);
                refreshFriendRequests();
              }}
              onCount={setPendingCount}
            />
          </div>
        </div>
      )}
      <div className="pt-1 flex items-end justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="min-w-0">
            <h2 className="text-xl font-black text-[#0F172A] tracking-tight">
              {'Chats'}
            </h2>
            {view === 'channels' && (
              <p className="text-[11px] text-slate-500 font-medium">Run by Tutorial OS</p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setRequestsOpen(true)}
            className="relative w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition"
            aria-label="Friend requests"
          >
            <UserPlus className={`w-4 h-4 ${pendingCount > 0 ? 'fo-blink' : ''}`} />
            {pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-orange-600 text-white text-[9px] font-black flex items-center justify-center">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setStarredOpen(true)}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition"
            aria-label="Favourites"
          >
            <Star className="w-4 h-4" />
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition"
            aria-label="Chat settings"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </div>


      {view !== 'channels' && (
        <div className="flex gap-2 w-full" aria-label="Chats filter">
          <button
            type="button"
            aria-pressed={chatFilter === 'personal'}
            onClick={() => setChatFilter('personal')}
            className={`flex-1 py-2 rounded-full text-xs font-black shadow-sm transition ${chatFilter === 'personal' ? 'bg-orange-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
          >
            Personal
          </button>
          <button
            type="button"
            aria-pressed={chatFilter === 'groups'}
            onClick={() => setChatFilter('groups')}
            className={`flex-1 py-2 rounded-full text-xs font-black shadow-sm transition ${chatFilter === 'groups' ? 'bg-orange-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
          >
            Groups
          </button>
          <button
            type="button"
            aria-pressed={chatFilter === 'channels'}
            onClick={() => setChatFilter('channels')}
            className={`flex-1 py-2 rounded-full text-xs font-black shadow-sm transition ${chatFilter === 'channels' ? 'bg-orange-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
          >
            Channels
          </button>
        </div>
      )}

      {isChannelsView && (
        // Batch 934: the toggle is a plain white knob on a quiet track, the
        // same look as the Personal/Library toggle; no brand fill.
        <div className="flex w-full rounded-full bg-slate-100 p-1" aria-label="Channels filter">
          <button
            type="button"
            aria-pressed={channelFilter === 'general'}
            onClick={() => setChannelFilter('general')}
            className={`flex-1 py-2 rounded-full text-xs font-black transition ${channelFilter === 'general' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
          >
            General
          </button>
          <button
            type="button"
            aria-pressed={channelFilter === 'subjects'}
            onClick={() => setChannelFilter('subjects')}
            className={`flex-1 py-2 rounded-full text-xs font-black transition ${channelFilter === 'subjects' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
          >
            Subjects
          </button>
        </div>
      )}

      {error && (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-2">
          <div className="flex items-center gap-2 text-rose-600">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-sm font-bold">Chat is unavailable</span>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">{error}</p>
        </div>
      )}

      {!error && overview?.paused && (
        <div className="bg-amber-50 rounded-3xl p-4 border border-amber-100 flex items-center gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
          <p className="text-xs font-bold text-amber-800">Chat is paused for your facility right now.</p>
        </div>
      )}

      {!error && overview && !loading && (view === 'channels' || chatFilter === 'channels') && listForView.length === 0 && (
        <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto">
            <Zap className="w-7 h-7" />
          </div>
          <h3 className="text-base font-black text-slate-900 tracking-tight">{channelFilter === 'subjects' ? 'No subject channels yet' : 'No channels yet'}</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium max-w-xs mx-auto">
            {channelFilter === 'subjects' ? 'Subject channels for the subjects you offer will appear here.' : 'Channels will appear here.'}
          </p>
        </div>
      )}

      {!error && view !== 'channels' && chatFilter === 'personal' && (
        <button
          onClick={() => setPickerOpen(true)}
          className="fixed bottom-24 right-4 z-40 w-14 h-14 rounded-full text-white flex items-center justify-center shadow-xl active:scale-95 transition"
          style={{ background: 'linear-gradient(145deg, var(--brand, #EA580C), color-mix(in oklab, var(--brand, #EA580C) 60%, black))' }}
          aria-label="Start a new chat"
        >
          <UserPlus className="w-6 h-6" />
        </button>
      )}

      {!error && overview && listForView.map((g) => (
        g.kind === 'tos_channel' && isChannelsView ? (
          <div
            key={g.id}
            role="button"
            tabIndex={0}
            onClick={() => setActiveGroupId(g.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveGroupId(g.id); } }}
            className="w-full text-left rounded-2xl p-3.5 shadow-sm flex items-center gap-3 active:scale-[0.99] transition cursor-pointer bg-white border border-slate-200/90"
          >
            <div className="w-11 h-11 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center shrink-0 overflow-hidden">
              {g.subject
                ? <img src={channelPhotoOrTile(g.subject, g.photoUrl) || ''} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                : g.photoUrl ? <img src={g.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : groupIcon(g.kind, 'w-5 h-5')}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-black text-slate-900 truncate">{g.name}</p>
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                {lastLineFor(g)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[10px] text-slate-400 font-bold">{g.lastMessage ? fmtListTime(g.lastMessage.at) : ''}</span>
              {g.unread > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center">
                  {g.unread > 99 ? '99+' : g.unread}
                </span>
              )}
            </div>
            <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
          </div>
        ) : (
        <button
          key={g.id}
          onClick={() => setActiveGroupId(g.id)}
          className="w-full text-left bg-white rounded-2xl p-3.5 border border-slate-200/90 shadow-sm flex items-center gap-3 active:scale-[0.99] transition"
        >
          <div
            onClick={(e) => { if (g.kind === 'personal') { e.stopPropagation(); if (g.peerAvatar) { setListImage(g.peerAvatar); } else { setListImageName(g.name); } } }}
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
              g.kind === 'announcements'
                ? 'bg-amber-50 border-amber-100 text-amber-600'
                : g.kind === 'tos_channel'
                  ? 'bg-orange-50 border-orange-100 text-orange-600'
                  : g.locked
                    ? 'bg-slate-50 border-slate-200 text-slate-400'
                    : 'bg-orange-50 border-orange-100 text-orange-600'
            }`}
          >
            {g.locked ? <Lock className="w-5 h-5" /> : g.kind === 'personal' ? (
              g.peerAvatar ? (
                <img src={g.peerAvatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="text-xs font-black">{initialsOf(g.name) || <User className="w-5 h-5" />}</span>
              )
            ) : g.photoUrl ? (
              <img src={g.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : groupIcon(g.kind, 'w-5 h-5')}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-black text-slate-900 truncate">{g.name}</p>
              {g.kind === 'announcements' && (
                <span className="text-[9px] font-black uppercase tracking-wider text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded-full shrink-0">Read only</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 font-medium truncate">
              {g.locked
                ? `Locked · your score ${g.myPercent}% · needs ${g.thresholdPercent}%`
                : lastLineFor(g)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <span className="text-[10px] text-slate-400 font-bold">{g.lastMessage ? fmtListTime(g.lastMessage.at) : ''}</span>
            {g.unread > 0 && (
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center">
                {g.unread > 99 ? '99+' : g.unread}
              </span>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
        </button>
        )
      ))}

      {/* Batch 278: the chat list wears skeleton rows while its first sync
          runs - the page reads as on its way, never as a spinning hole. */}
      {!error && loading && listForView.length === 0 && (
        <div className="space-y-2" role="status" aria-label="Loading chats">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-white rounded-3xl p-3 border border-slate-200/90 shadow-sm flex items-center gap-3 animate-pulse">
              <span className="w-11 h-11 rounded-2xl bg-slate-200/80 shrink-0" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3 w-1/3 rounded bg-slate-200/80" />
                <span className="block h-2.5 w-2/3 rounded bg-slate-100" />
              </span>
            </div>
          ))}
        </div>
      )}
      {(listImage || listImageName) && (
        <div className="fixed inset-0 z-[60] bg-black flex items-center justify-center">
          <button onClick={() => { setListImage(''); setListImageName(''); }} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition" aria-label="Back">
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
        <PersonalNewChatSheet onClose={() => setPickerOpen(false)} onOpenChat={openPersonalChat} />
      )}

      {settingsOpen && <ChatSettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Group room (S3/S4/S5/S6/S7): messages, the locked state, reports and info.
// ---------------------------------------------------------------------------

const PAGE_SIZE = 20; // how many messages one page of the chat history holds

// The last thread each group showed, kept in memory so reopening a chat puts the
// conversation on screen straight away while a fresh sync runs behind it.
const roomCache = new Map<string, ChatMessage[]>();
// The cache also survives a full app reload, so a chat the student has seen
// once reopens with its messages on screen instead of a spinner.
const roomCacheGet = (gid: string): ChatMessage[] =>
  roomCache.get(gid) || loadLastGood<ChatMessage[]>(`chat:room:${gid}`) || [];
const roomCacheHas = (gid: string): boolean =>
  roomCache.has(gid) || !!loadLastGood<ChatMessage[]>(`chat:room:${gid}`);
const initialsOf = (name: string): string => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');
};

interface GroupRoomProps {
  groupId: string;
  group: ChatGroupSummary | null;
  videosAllowed: boolean;
  onBack: () => void;
  onGoToPractice?: () => void;
  onHideBottomNav?: (hide: boolean) => void;
  onOpenChat: (chatId: string, name: string) => void;
  postableGroups: { id: string; name: string }[];
  // Batch 997: a paused facility locks the chat box itself.
  chatPaused: boolean;
  // Batch 278: tapping a status-reply quote opens the status it answers.
  onOpenStatusReply?: (link: { ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string }) => void;
}

const GroupRoom: React.FC<GroupRoomProps> = ({ groupId, group, videosAllowed, chatPaused, onBack, onGoToPractice, onHideBottomNav, onOpenChat, postableGroups, onOpenStatusReply }) => {
  // Batch 160: the facility's brand colours for sender names and read ticks,
  // and the roster that resolves a sender's photo for group avatars.
  const { brandAccent, students } = useApp();
  const accent = String(brandAccent || '');
  const nameColor = senderNameColor(accent);
  const tickColor = readTickColor(accent);
  const senderAvatar = (uid: string): string => {
    if (!uid) return '';
    const s = (students as Array<{ uid?: string; id?: string; avatar?: string; photoUrl?: string }> || []).find((x) => (x?.uid || x?.id) === uid);
    const url = String(s?.avatar || s?.photoUrl || '');
    if (!/^https?:\/\//.test(url) && !url.startsWith('data:')) return '';
    // The enrolment placeholders are stock faces, not real photos; the initials tile covers them.
    if (url.includes('photo-1534528741775') || url.includes('photo-1517841905240')) return '';
    return url;
  };
  const [resp, setResp] = useState<MessagesResp | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => roomCacheGet(groupId));
  const [loading, setLoading] = useState(() => !roomCacheHas(groupId));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  // Batch 155: the profile card a tapped name or comment opens, inside the
  // room so it overlays the conversation.
  const [profileCardUid, setProfileCardUid] = useState<string | null>(null);
  // Batch 153: the lock splash a locked student opens from the comment button.
  const [lockSplash, setLockSplash] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachProgress, setAttachProgress] = useState(0);
  const [attachSheet, setAttachSheet] = useState(false);
  const [attachModal, setAttachModal] = useState<{ kind: 'image' | 'video' | 'file'; url: string; file: File | null } | null>(null);
  const [attachCaption, setAttachCaption] = useState('');
  const photoRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLInputElement | null>(null);
  const docRef = useRef<HTMLInputElement | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  // Full-screen photo viewer: tapping an image message opens it the same way
  // a video opens, with a back button and nothing else on the screen.
  const [imageViewerUrl, setImageViewerUrl] = useState('');
  // Batch 930: the viewer a reference card opens.
  const [refViewer, setRefViewer] = useState<StudyMaterial | null>(null);
  // Batch 932: the popups tapping a shared assessment or timetable card opens.
  const [assessViewer, setAssessViewer] = useState<AssessmentRef | null>(null);
  const [ttViewer, setTtViewer] = useState<TimetableRef | null>(null);
  // Full-screen video playback without native controls: only a centre
  // play/pause icon and the timeline, nothing else on the player.
  const vvRef = useRef<HTMLVideoElement | null>(null);
  const [vvPlaying, setVvPlaying] = useState(false);
  const [vvAt, setVvAt] = useState(0);
  const [vvDur, setVvDur] = useState(0);
  const toggleVv = () => {
    const v = vvRef.current;
    if (!v) return;
    if (v.paused) { v.play().catch(() => undefined); } else { v.pause(); }
  };
  const fmtVvTime = (sec: number) => {
    const t = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  const openVideo = (url: string) => {
    setVideoUrl(url);
    setVvAt(0);
    setVvDur(0);
    setVvPlaying(true);
  };
  const [commentsFor, setCommentsFor] = useState<ChatMessage | null>(null);
  const [comments, setComments] = useState<ChatComment[] | null>(null);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [toast, setToast] = useState('');
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChatMessage | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // A chat thread takes the whole screen, so the portal's bottom nav steps aside
  // while it is open and comes back when the student goes back to the list.
  useEffect(() => {
    onHideBottomNav?.(true);
    return () => onHideBottomNav?.(false);
  }, [onHideBottomNav]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  }, []);

  // Which messages in this thread the student has already starred, so the star
  // button shows the right state and can take a star back off.
  const refreshStarred = useCallback(async () => {
    try {
      const d = await api('/api/student/chat/starred');
      setStarredIds(new Set<string>(((d.items || []) as StarredItem[]).map((it) => `${it.groupId}__${it.msgId}`)));
    } catch { /* favourites stay optional: everything else still works */ }
  }, []);
  useEffect(() => { refreshStarred(); }, [refreshStarred]);

  const mergeMessages = useCallback((page: ChatMessage[]) => {
    setMessages((prev) => {
      if (page.length === 0) return prev;
      // Batch 109: an optimistic copy whose real message never confirmed is
      // swept after two minutes, so a lost response can never leave a message
      // shown twice.
      const now = Date.now();
      const byId = new Map<string, ChatMessage>(
        prev.filter((m) => !m.pending || now - (m.at || 0) < 120000).map((m): [string, ChatMessage] => [m.id, m])
      );
      page.forEach((m) => byId.set(m.id, m));
      const merged = Array.from(byId.values()).sort((a, b) => a.at - b.at);
      roomCache.set(groupId, merged.slice(-200));
      saveLastGood(`chat:room:${groupId}`, merged.slice(-200));
      return merged;
    });
  }, [groupId]);

  const markRead = useCallback(async (r: MessagesResp) => {
    const meta = r.meta;
    if (!meta) return;
    const max = Math.max(0, meta.msgCount - meta.pruned);
    if ((r.myLastReadCount || 0) < max) {
      try {
        await api(`/api/student/chat/groups/${groupId}/read`, { method: 'POST', body: { lastReadCount: max } });
      } catch { /* the badge catches up on the next sync */ }
    }
  }, [groupId]);

  const loadLatest = useCallback(async (): Promise<MessagesResp | null> => {
    try {
      const r = (await api(`/api/student/chat/groups/${groupId}/messages?limit=${PAGE_SIZE}`)) as MessagesResp;
      setResp(r);
      if (!r.locked) {
        mergeMessages(r.messages || []);
        setHasOlder((r.messages || []).length >= PAGE_SIZE);
        markRead(r);
      }
      setError('');
      return r;
    } catch (e: any) {
      setError(String(e?.message || 'Messages could not be loaded. Try again.'));
      return null;
    }
  }, [groupId, mergeMessages, markRead]);

  useEffect(() => {
    let alive = true;
    let ticks = 0;
    let lastHead = '';
    const pull = async () => {
      const r = await loadLatest();
      if (r && typeof r.head === 'string') lastHead = String(r.head);
    };
    (async () => {
      await pull();
      if (alive) setLoading(false);
    })();
    // Batch 161: live delivery. While the room is open and the tab is
    // visible, a one-read head check runs every two seconds and a changed
    // head pulls the real messages, so a new message lands almost
    // immediately. A full refresh still runs every ten ticks to catch edits,
    // reactions and comment counts.
    const tick = async () => {
      if (!alive || document.hidden) return;
      ticks += 1;
      try {
        const h: any = await api(`/api/student/chat/groups/${groupId}/messages?headOnly=1`);
        const head = String((h && h.head) || '');
        if (head && head !== lastHead) { await pull(); return; }
      } catch { /* the periodic full refresh keeps the room fresh */ }
      if (ticks % 10 === 0) await pull();
    };
    const t = setInterval(tick, 2000);
    const wake = () => { if (alive && !document.hidden) pull(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
  }, [loadLatest]);

  const loadOlder = useCallback(async () => {
    if (messages.length === 0 || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const before = messages[0].at;
      const r = (await api(`/api/student/chat/groups/${groupId}/messages?limit=${PAGE_SIZE}&before=${before}`)) as MessagesResp;
      if (!r.locked) {
        mergeMessages(r.messages || []);
        setHasOlder((r.messages || []).length >= PAGE_SIZE);
      }
    } catch (e: any) {
      showToast(String(e?.message || 'Could not load earlier messages.'));
    } finally {
      setLoadingOlder(false);
    }
  }, [groupId, messages, loadingOlder, mergeMessages, showToast]);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(() => {
    if (!loading) scrollToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // A photo is compressed on the device first, then hosted when the message
  // goes out. The centre's own photo setting decides the size cap.
  // Any other file (video, PDF, audio, anything): it is handed to the host
  // directly from the browser and travels with the message as a URL plus its
  // name, kind and size, which the server re-checks before the message lands.
  const kindOf = (file: File): string => {
    if (/^video\//.test(file.type || '')) return 'video';
    if (/^image\//.test(file.type || '')) return 'image';
    if (/^audio\//.test(file.type || '')) return 'audio';
    if (/pdf/i.test(file.type || '')) return 'pdf';
    return 'file';
  };

  const onFileChosen = useCallback((file: File | null | undefined) => {
    if (!file) return;
    const cap = resp?.filesMaxMb || 0;
    if (cap && file.size > cap * 1024 * 1024) {
      showToast(`Files can be up to ${cap} MB.`);
      return;
    }
    if (file.size > 200 * 1024 * 1024) { showToast('That file is too large. Choose a smaller one.'); return; }
    const k = kindOf(file);
    const url = k === 'image' || k === 'video' ? URL.createObjectURL(file) : '';
    setAttachModal({ kind: k === 'image' || k === 'video' ? k : 'file', url, file });
  }, [resp, showToast]);

  const closeAttachModal = useCallback(() => {
    setAttachModal((cur) => {
      if (cur && cur.url.startsWith('blob:')) URL.revokeObjectURL(cur.url);
      return null;
    });
    setAttachCaption('');
  }, []);

  const uploadChatFile = useCallback(async (file: File, onProgress?: (pct: number) => void): Promise<string> => {
    let cached = chatUploadCfg && Date.now() - chatUploadCfg.at < 10 * 60 * 1000 ? chatUploadCfg : null;
    if (!cached) {
      const cfg = await api('/api/student/chat/upload-config');
      cached = {
        cloud: String((cfg as any)?.cloud || ''),
        preset: String((cfg as any)?.preset || ''),
        folder: String((cfg as any)?.folder || 'tos/chat'),
        at: Date.now(),
      };
      chatUploadCfg = cached;
    }
    const { cloud, preset, folder } = cached;
    if (!cloud || !preset) throw new Error('File hosting is not configured. Try again later.');
    const endpoint = kindOf(file) === 'image' ? 'image' : kindOf(file) === 'video' || kindOf(file) === 'audio' ? 'video' : 'raw';
    const form = new FormData();
    form.append('upload_preset', preset);
    form.append('folder', folder);
    form.append('file', file);
    setAttachProgress(1);
    const url = await new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloud}/${endpoint}/upload`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const pct = Math.max(1, Math.round((e.loaded / e.total) * 100));
          setAttachProgress(pct);
          if (onProgress) onProgress(pct);
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) resolve(String(data.secure_url));
          else reject(new Error(data?.error?.message || 'The file could not be uploaded. Try again.'));
        } catch { reject(new Error('The file could not be uploaded. Try again.')); }
      };
      xhr.onerror = () => reject(new Error('The file could not be uploaded. Try again.'));
      xhr.send(form);
    });
    setAttachProgress(100);
    if (onProgress) onProgress(100);
    return url;
  }, []);

  const send = useCallback(async (override?: { file?: File | null; text?: string }) => {
    const t = (override && override.text !== undefined ? override.text : text).trim();
    const file = override ? override.file ?? null : attachFile;
    if ((!t && !file) || sending) return;
    setSending(true);
    const rt = replyTo;
    // The message shows in the room straight away, media included, with the
    // upload percentage on the media itself instead of a loading screen.
    const penId = `pending-${Date.now()}`;
    const localUrl = file && (kindOf(file) === 'image' || kindOf(file) === 'video') ? URL.createObjectURL(file) : undefined;
    const pen: ChatMessage = {
      id: penId,
      uid: '',
      username: '',
      role: '',
      text: t,
      photoUrl: null,
      fileUrl: null,
      fileName: file ? file.name : null,
      fileKind: file ? kindOf(file) : null,
      fileSize: file ? file.size : null,
      at: Date.now(),
      removed: false,
      mine: true,
      pending: true,
      progress: 0,
      localUrl,
      replyTo: rt ? { id: rt.id, username: rt.username, excerpt: rt.text || (rt.fileKind === 'image' ? 'Photo' : rt.fileName || 'File') } : null,
    };
    setMessages((prev) => [...prev, pen]);
    setText('');
    setAttachFile(null);
    setAttachProgress(0);
    setReplyTo(null);
    scrollToBottom();
    try {
      let fileUrl: string | undefined;
      if (file) {
        fileUrl = await uploadChatFile(file, (pct) => {
          setMessages((prev) => prev.map((x) => (x.id === penId && x.pending ? { ...x, progress: pct } : x)));
        });
      }
      const res = await api(`/api/student/chat/groups/${groupId}/messages`, {
        method: 'POST',
        body: {
          text: t,
          fileUrl,
          fileName: file ? file.name : undefined,
          fileSize: file ? file.size : undefined,
          fileKind: file ? kindOf(file) : undefined,
          replyTo: rt ? rt.id : undefined,
        },
      });
      const saved = (res as any)?.message as ChatMessage | undefined;
      if (saved) {
        setMessages((prev) => {
          const next = prev.map((x) => (x.id === penId ? saved : x));
          roomCache.set(groupId, next.slice(-200));
          saveLastGood(`chat:room:${groupId}`, next.slice(-200));
          return next;
        });
        scrollToBottom();
      } else {
        // Batch 109: the write landed but the saved copy did not ride back,
        // so drop the optimistic one before the reload. Re-merging with the
        // copy still in the list is what made sent messages look duplicated.
        setMessages((prev) => prev.filter((x) => x.id !== penId));
        await loadLatest();
        scrollToBottom();
      }
    } catch (e: any) {
      setMessages((prev) => prev.filter((x) => x.id !== penId));
      showToast(String(e?.message || 'Your message could not be sent. Try again.'));
    } finally {
      setAttachProgress(0);
      setSending(false);
    }
  }, [groupId, text, sending, replyTo, attachFile, loadLatest, scrollToBottom, showToast]);

  const myUid = messages.find((m) => m.mine)?.uid || '';

  // Reactions update the thread straight away; the server is the one that
  // stores them and enforces one reaction per person.
  const applyReaction = useCallback((msgId: string, uid: string, emoji: string | null) => {
    setMessages((prev) => prev.map((m) => {
      if (m.id !== msgId) return m;
      const r: Record<string, string> = {};
      Object.entries(m.reactions || {}).forEach(([k, v]) => { if (typeof v === 'string' && v) r[k] = v; });
      if (emoji && r[uid] !== emoji) r[uid] = emoji;
      else delete r[uid];
      return { ...m, reactions: Object.keys(r).length ? r : null };
    }));
  }, []);

  const doReact = useCallback(async (m: ChatMessage, emoji: string) => {
    const mineNow = (m.reactions || {})[myUid];
    applyReaction(m.id, myUid, mineNow === emoji ? null : emoji);
    try {
      await api(`/api/student/chat/groups/${groupId}/messages/${m.id}/react`, { method: 'POST', body: { emoji } });
    } catch (e: any) {
      showToast(String(e?.message || 'Could not react. Try again.'));
      await loadLatest();
    }
  }, [groupId, myUid, applyReaction, loadLatest, showToast]);

  const doStar = useCallback(async (m: ChatMessage) => {
    const key = `${groupId}__${m.id}`;
    const starred = starredIds.has(key);
    setStarredIds((prev) => {
      const n = new Set(prev);
      if (starred) n.delete(key);
      else n.add(key);
      return n;
    });
    try {
      await api(starred ? '/api/student/chat/starred/unstar' : '/api/student/chat/starred', { method: 'POST', body: { groupId, msgId: m.id } });
      showToast(starred ? 'Removed from favourites' : 'Saved to your favourites');
    } catch (e: any) {
      setStarredIds((prev) => {
        const n = new Set(prev);
        if (starred) n.add(key);
        else n.delete(key);
        return n;
      });
      showToast(String(e?.message || 'Could not save that. Try again.'));
    }
  }, [groupId, starredIds, showToast]);

  const doDelete = useCallback(async (m: ChatMessage) => {
    setActionBusy(true);
    try {
      await api(`/api/student/chat/groups/${groupId}/messages/${m.id}/remove`, { method: 'POST', body: {} });
      setMessages((prev) => prev.filter((x) => x.id !== m.id));
      roomCache.set(groupId, messages.filter((x) => x.id !== m.id).slice(-200));
      showToast('Message deleted');
    } catch (e: any) {
      showToast(String(e?.message || 'Could not delete the message. Try again.'));
    } finally {
      setActionBusy(false);
    }
  }, [groupId, messages, showToast]);

  const doCopy = useCallback(async (m: ChatMessage) => {
    const ok = await copyText(m.text || '');
    showToast(ok ? 'Copied' : 'Could not copy on this device');
  }, [showToast]);

  const doForward = useCallback(async (m: ChatMessage, to: { id: string; name: string }) => {
    setActionBusy(true);
    try {
      await api('/api/student/chat/forward', { method: 'POST', body: { fromGroupId: groupId, msgId: m.id, toGroupId: to.id } });
      setForwardMsg(null);
      showToast(`Forwarded to ${to.name}`);
      await loadLatest();
    } catch (e: any) {
      showToast(String(e?.message || 'Could not forward. Try again.'));
    } finally {
      setActionBusy(false);
    }
  }, [groupId, loadLatest, showToast]);

  const openComments = useCallback(async (m: ChatMessage) => {
    // Batch 153: a locked student sees every post and comment; tapping the
    // comment button opens the lock splash instead of the comment field.
    if (resp?.locked) { setLockSplash(true); return; }
    setCommentsFor(m);
    setComments(null);
    setCommentText('');
    try {
      const d = await api(`/api/student/chat/channel-comments?groupId=${groupId}&messageId=${m.id}`);
      setComments((d.comments || []) as ChatComment[]);
    } catch (e: any) {
      showToast(String(e?.message || 'Comments could not load.'));
      setComments([]);
    }
  }, [groupId, showToast, resp]);

  const postComment = useCallback(async () => {
    if (!commentsFor || postingComment) return;
    const t = commentText.trim();
    if (!t) return;
    setPostingComment(true);
    try {
      await api('/api/student/chat/channel-comments', { method: 'POST', body: { groupId, messageId: commentsFor.id, text: t } });
      const d = await api(`/api/student/chat/channel-comments?groupId=${groupId}&messageId=${commentsFor.id}`);
      setComments((d.comments || []) as ChatComment[]);
      setCommentText('');
    } catch (e: any) {
      showToast(String(e?.message || 'Your comment could not be sent. Try again.'));
    } finally {
      setPostingComment(false);
    }
  }, [commentsFor, commentText, postingComment, groupId, showToast]);

  const kindLabel = resp?.kind === 'personal' ? 'Personal' : resp?.kind === 'announcements' ? 'Announcements' : resp?.kind === 'tos_channel' ? ((group as any)?.subject ? 'Subject channel' : 'Channel') : resp?.kind === 'subject' ? 'Subject group' : 'Group';
  const isPersonal = resp?.kind === 'personal' || group?.kind === 'personal';
  // Batch 152: the channel's own picture in the header, drawn locally when the
  // channel has no stored photo yet (subject tiles, same scheme as the console).
  const channelPhoto: string | null = (group as any)?.subject ? channelPhotoOrTile(String((group as any).subject), (group as any)?.photoUrl) : (((group as any)?.photoUrl as string | null) || null);

  if (loading) {
    // Batch 158: the header paints whole the instant the room is tapped: the
    // centred picture and name with the back and info buttons, while the
    // messages settle in underneath. The name no longer sits beside the back
    // button while the history loads.
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-[#FFF3E7] animate-in fade-in duration-300" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="px-3 sm:px-5 py-3.5 flex items-center gap-2 bg-orange-600 shadow-sm shrink-0">
          <button onClick={onBack} className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0" aria-label="Back">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0 flex items-center justify-center gap-2.5">
            {isPersonal ? (
              <span className="w-12 h-12 rounded-full bg-white/20 text-white flex items-center justify-center text-sm font-black overflow-hidden shrink-0">
                {(resp as any)?.peerAvatar || group?.peerAvatar ? <img src={((resp as any)?.peerAvatar || group?.peerAvatar) as string} alt="" className="w-full h-full object-cover" /> : initialsOf(resp?.groupName || group?.name || '')}
              </span>
            ) : (
              <span className="w-9 h-9 rounded-xl bg-white/20 text-white flex items-center justify-center overflow-hidden shrink-0">
                {channelPhoto ? <img src={channelPhoto} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : groupIcon((resp?.kind || (group as any)?.kind || 'custom') as 'custom', 'w-5 h-5')}
              </span>
            )}
            <p className={`${isPersonal ? 'text-lg' : 'text-base'} font-black text-white truncate`}>{resp?.groupName || group?.name}</p>
          </div>
          <button onClick={() => setShowInfo(true)} className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0" aria-label="Group info">
            <Info className="w-4 h-4" />
          </button>
        </div>
        {/* Batch 278: skeleton bubbles, not a spinner - the header and the
            composer are already real, the messages fade in over them. */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-3" role="status" aria-label="Loading messages">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={`flex ${i % 2 ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[70%] rounded-2xl px-3 py-2.5 space-y-1.5 animate-pulse ${i % 2 ? 'bg-orange-300/50' : 'bg-white'}`}>
                <span className={`block h-2.5 w-36 rounded ${i % 2 ? 'bg-orange-100/70' : 'bg-slate-200/80'}`} />
                <span className={`block h-2.5 w-24 rounded ${i % 2 ? 'bg-orange-100/70' : 'bg-slate-100'}`} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }


  // Batch 995: the composer's open/closed state reads the overview row the
  // moment the room opens, before the room response lands. Channels and
  // locked rooms never flash a composer that then locks away.
  // Batch 997: a paused facility locks the box before the room answers.
  const canPost = !chatPaused && (resp ? resp.canPost !== false : ((group as any)?.canPost !== false && !(group as any)?.locked));

  // Batch 153: the requirement itself, in the student's words. Channels speak
  // of practice; facility groups of the facility's own assessments.
  const gateLine = (() => {
    const t = typeof resp?.thresholdPercent === 'number' ? resp.thresholdPercent : 0;
    const m = typeof resp?.minSubjects === 'number' ? resp.minSubjects : 0;
    const subs = `${m} subject${m === 1 ? '' : 's'}`;
    if (m > 0 && t > 0) {
      return resp?.kind === 'tos_channel'
        ? `Practice at least ${subs} with an average of ${t}% to post or comment here.`
        : `Be assessed in at least ${subs} with an average of ${t}% to post here.`;
    }
    if (t > 0) {
      return resp?.kind === 'tos_channel'
        ? `Post and comment once your practice average reaches ${t}%.`
        : `Post once your assessment average reaches ${t}%.`;
    }
    if (m > 0) {
      return resp?.kind === 'tos_channel'
        ? `Practice at least ${subs} to post or comment here.`
        : `Be assessed in at least ${subs} to post here.`;
    }
    return '';
  })();

  // Batch 254: automated staff messages (recorded payments and reminders)
  // carry the role 'staff', so they must read as Admin, never as student.
  const roleChip = (m: ChatMessage) =>
    m.role === 'tutor' ? 'Tutor' : m.role === 'centre_admin' ? 'Admin' : m.role === 'staff' ? 'Admin' : m.role === 'tos' ? 'Admin' : '';

  const chipStyle = (m: ChatMessage) =>
    m.role === 'tutor'
      ? 'bg-amber-100 text-amber-700'
      : m.role === 'centre_admin' || m.role === 'staff'
        ? 'bg-sky-100 text-sky-700'
        : 'bg-orange-100 text-orange-700';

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

  // Messages grouped per day so each date separator sticks inside its own
  // day block instead of the whole scroll area.
  const dayGroups = (list: ChatMessage[]): Array<{ key: string; label: string | null; msgs: ChatMessage[] }> => {
    const groups: Array<{ key: string; label: string | null; msgs: ChatMessage[] }> = [];
    list.forEach((m, i) => {
      const label = daySeparatorLabel(m.at, i > 0 ? list[i - 1].at : null);
      if (label) groups.push({ key: label + '-' + i, label, msgs: [] });
      if (groups.length) groups[groups.length - 1].msgs.push(m);
      else groups.push({ key: 'open', label: null, msgs: [m] });
    });
    return groups;
  };

  const bubble = (m: ChatMessage) => {
    const chip = roleChip(m);
    const emojiOnly = !m.removed && !!m.text && isEmojiOnly(m.text);
    const press = makeLongPress(() => { if (!m.removed) setActionMsg(m); });
    // A message still uploading shows the file it will become, straight from
    // the phone, with its percentage on top.
    const mediaUrl = m.localUrl || m.fileUrl || m.photoUrl || null;
    const mediaKind = m.fileKind || (m.photoUrl ? 'image' : null);
    const uploading = !!m.pending && (m.progress ?? 0) < 100;
    return (
      <div key={m.id} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'} px-1`}>
        <div
          {...press}
          className={`max-w-[82%] select-none rounded-2xl px-3.5 py-2.5 ${
            m.mine && !emojiOnly
              ? 'bg-orange-600 text-white rounded-br-md'
              : 'bg-white text-slate-800 border border-slate-200/90 rounded-bl-md shadow-sm'
          }`}
        >
          {m.forwardedFrom && (
            <p className={`text-[9px] font-bold italic mb-0.5 ${m.mine ? 'text-orange-100' : 'text-slate-400'}`}>
              Forwarded from {m.forwardedFrom}
            </p>
          )}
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
          {!m.mine && (m.username || chip) && (
            <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
              {!isPersonal && (
                <span className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 text-[9px] font-black text-slate-500 flex items-center justify-center overflow-hidden shrink-0 uppercase">
                  {senderAvatar(m.uid)
                    ? <img src={senderAvatar(m.uid)} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    : m.role === 'tos' ? 'Admin' : ((m.username || '').slice(0, 2).toUpperCase() || <User className="w-2.5 h-2.5" />)}
                </span>
              )}
              {m.username && (m.role === 'tos' ? (
                <span className="text-[10px] font-black" style={isPersonal ? undefined : { color: nameColor }}>Admin</span>
              ) : (
                <button
                  type="button"
                  onClick={() => setProfileCardUid(m.uid)}
                  className={`text-[10px] font-black hover:underline ${isPersonal ? 'text-slate-500' : ''}`}
                  style={isPersonal ? undefined : { color: nameColor }}
                >
                  {m.username}
                </button>
              ))}
              {chip && m.role !== 'tos' && (
                <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full ${chipStyle(m)}`}>
                  {chip}
                </span>
              )}
            </div>
          )}
          {m.removed ? (
            <p className="text-[11px] italic text-slate-400 font-medium">Message removed</p>
          ) : m.text && isEmojiOnly(m.text) ? (
            <p className="text-3xl leading-snug whitespace-pre-wrap break-words">{m.text}</p>
          ) : m.text ? (
            <EmojiText
              text={m.text}
              mine={m.mine && !emojiOnly}
              className={`text-[13px] leading-relaxed font-medium whitespace-pre-wrap break-words ${m.mine ? 'text-white' : 'text-slate-800'}`}
            />
          ) : null}
          {!m.removed && m.materialRef && (
            <MaterialRefCard
              mat={m.materialRef}
              mine={m.mine}
              pending={m.pending}
              onOpen={() => { if (!m.pending) setRefViewer(refToStudyMaterial(m.materialRef as MaterialRef)); }}
              pressAttrs={{ onClick: (e: React.MouseEvent) => e.stopPropagation() }}
            />
          )}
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
            <span className="relative block rounded-xl overflow-hidden w-44 h-64">
              <img
                src={mediaUrl}
                alt="Shared photo"
                onClick={() => { if (!m.pending) setImageViewerUrl(mediaUrl as string); }}
                className="w-full h-full object-cover cursor-pointer block"
              />
              {uploading && (
                <span className="absolute inset-0 bg-black/45 flex items-center justify-center text-white text-xs font-black">{m.progress ?? 0}%</span>
              )}
            </span>
          )}
          {!m.removed && mediaUrl && mediaKind === 'video' && (
            <span className="relative block">
              <button
                onClick={() => { if (!m.pending) openVideo(mediaUrl as string); }}
                className="relative rounded-xl overflow-hidden w-44 h-64 bg-slate-900 flex items-center justify-center"
                aria-label="Play video"
              >
                <video src={mediaUrl} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" className="absolute inset-0 w-full h-full object-cover" />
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
            <span className="relative block">
              <a href={mediaUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl px-3 py-2 max-w-[250px] bg-white/10 border border-white/20">
                <span className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0 text-white font-black text-[10px] uppercase">{(m.fileName || 'file').split('.').pop()?.slice(0, 4)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-bold text-white truncate">{m.fileName || 'File'}</span>
                  <span className="block text-[10px] font-medium text-white/70">{uploading ? `Uploading ${m.progress ?? 0}%` : 'Tap to open'}</span>
                </span>
                <ExternalLink className="w-4 h-4 text-white/80 shrink-0" />
              </a>
            </span>
          )}
          <div className={`flex items-center justify-end gap-1 mt-1 ${m.mine ? 'text-orange-100' : 'text-slate-400'}`}>
            <span className="text-[9px] font-bold">{fmtTime(m.at)}</span>
            {m.mine && !m.removed && (
              m.pending ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : m.status === 'delivered' || m.status === 'seen' ? (
                <CheckCheck className="w-3.5 h-3.5" style={m.status === 'seen' ? { color: tickColor } : undefined} />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )
            )}
          </div>
        </div>
        {!m.removed && (
          <div className="max-w-[82%]">
            <ReactionChips reactions={m.reactions} mineUid={myUid} onToggle={(emoji) => doReact(m, emoji)} />
          </div>
        )}
        {!m.removed && (resp?.kind || (group as any)?.kind) === 'tos_channel' && (resp?.commentsEnabled !== undefined ? resp.commentsEnabled === true : (group as any)?.commentsEnabled === true) && (
          <button
            onClick={() => openComments(m)}
            className="mt-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-orange-50 border border-orange-100 text-[10px] font-black text-orange-700 active:scale-95 transition"
            aria-label="Comments"
          >
            <MessageSquare className="w-3 h-3" />
            {typeof m.commentCount === 'number' ? `Comments (${m.commentCount})` : 'Comments'}
          </button>
        )}
      </div>
    );
  };

  // WhatsApp-style room: a fixed screen with the header and the composer both
  // pinned, and only the messages scroll between them.
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#FFF3E7] animate-in fade-in duration-300" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="px-3 sm:px-5 py-3.5 flex items-center gap-2 bg-orange-600 shadow-sm shrink-0">
        <button
          onClick={onBack}
          className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0"
          aria-label="Back"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 flex items-center justify-center gap-2.5">
          {isPersonal ? (
            <span className="w-12 h-12 rounded-full bg-white/20 text-white flex items-center justify-center text-sm font-black overflow-hidden shrink-0">
              {(resp as any)?.peerAvatar || group?.peerAvatar ? <img src={((resp as any)?.peerAvatar || group?.peerAvatar) as string} alt="" className="w-full h-full object-cover" /> : initialsOf(resp?.groupName || group?.name || '')}
            </span>
          ) : (
            <span className="w-9 h-9 rounded-xl bg-white/20 text-white flex items-center justify-center overflow-hidden shrink-0">
              {channelPhoto ? <img src={channelPhoto} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : groupIcon(resp?.kind || 'custom', 'w-5 h-5')}
            </span>
          )}
          <p className={`${isPersonal ? 'text-lg' : 'text-base'} font-black text-white truncate`}>{resp?.groupName || group?.name}</p>
          {!isPersonal && resp && resp?.kind !== 'tos_channel' && <p className="text-[10px] font-bold uppercase tracking-wider text-orange-100">{kindLabel}</p>}
        </div>
        <button
          onClick={() => setShowInfo(true)}
          className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition shrink-0"
          aria-label="Group info"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <div className="mx-4 sm:mx-5 bg-white rounded-2xl p-4 border border-slate-200/90 shadow-sm space-y-2">
          <p className="text-xs text-slate-600 font-medium">{error}</p>
          <button
            onClick={() => { setLoading(true); loadLatest().then(() => setLoading(false)); }}
            className="px-3 py-2 rounded-xl bg-orange-600 text-white text-[11px] font-black active:scale-95 transition"
          >
            Try again
          </button>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 sm:px-5 py-2 space-y-2.5">
        {hasOlder && (
          <div className="flex justify-center py-1">
            <button
              onClick={loadOlder}
              disabled={loadingOlder}
              className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-[11px] font-black text-slate-500 active:scale-95 transition disabled:opacity-60"
            >
              {loadingOlder ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {messages.length === 0 && !error && (
          <div className="text-center py-10">
            <p className="text-xs text-slate-400 font-medium">No messages yet. Say hello.</p>
          </div>
        )}
        {/* Each day gets its own wrapper so its sticky separator releases
            when the next day scrolls up; without the wrapper every separator
            stuck to the top of the whole thread and stacked. */}
        {dayGroups(messages).map((g) => (
          <div key={g.key} className="space-y-2.5">
            {g.label && (
              <div className="sticky top-0 z-20 flex justify-center py-1">
                <span className="bg-slate-900/85 text-white text-[10px] font-bold px-3 py-1 rounded-full shadow">
                  {g.label}
                </span>
              </div>
            )}
            {g.msgs.map((m) => bubble(m))}
          </div>
        ))}
      </div>

      {chatPaused && (
        <div className="shrink-0 px-3 sm:px-4 pb-1">
          <div className="bg-amber-50 rounded-2xl p-3 border border-amber-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-xs font-bold text-amber-800">Chat is paused for your facility right now.</p>
          </div>
        </div>
      )}

      <div className="relative shrink-0 bg-white border-t border-slate-200 px-3 sm:px-4 pt-2 pb-2">
        {canPost && !resp?.locked ? (
          <div className="flex items-end gap-2">
            {replyTo && (
              <div className="absolute bottom-full left-4 right-4 mb-1 flex items-start gap-2 rounded-xl bg-orange-50 border border-orange-100 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-black text-orange-700">Replying to {replyTo.username}</p>
                  <p className="text-[11px] text-slate-500 truncate">{replyTo.removed ? 'Message removed' : (replyTo.text || 'Photo')}</p>
                </div>
                <button
                  onClick={() => setReplyTo(null)}
                  className="rounded-full p-1 text-slate-400 hover:bg-orange-100"
                  aria-label="Cancel reply"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={(e) => { setAttachSheet(false); onFileChosen(e.target.files && e.target.files[0]); e.target.value = ''; }} />
            <input ref={videoRef} type="file" accept="video/*" className="hidden" onChange={(e) => { setAttachSheet(false); onFileChosen(e.target.files && e.target.files[0]); e.target.value = ''; }} />
            <input ref={docRef} type="file" className="hidden" onChange={(e) => { setAttachSheet(false); onFileChosen(e.target.files && e.target.files[0]); e.target.value = ''; }} />
            <button
              onClick={() => setAttachSheet(true)}
              className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center active:scale-95 transition shrink-0"
              aria-label="Attach a file"
            >
              <Plus className="w-5 h-5" />
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder="Type a message"
              maxLength={typeof resp?.messageMaxChars === 'number' ? resp.messageMaxChars : undefined}
              className="flex-1 min-w-0 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-base font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-orange-300"
            />
            <button
              onClick={send}
              disabled={!text.trim() && !attachFile}
              className="w-11 h-11 rounded-2xl bg-orange-600 text-white flex items-center justify-center shadow-sm shadow-orange-200 active:scale-95 transition disabled:opacity-50 shrink-0"
              aria-label="Send"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : chatPaused || (canPost && resp?.locked) ? (
          // Batch 152: a practice-locked student still sees the same composer,
          // blocked with no caption explaining why. Batch 155: a channel whose
          // switch keeps posting off shows no composer at all. Batch 997: a
          // paused facility locks the box the same way.
          <div className="flex items-end gap-2 opacity-60">
            <button disabled className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0" aria-label="Attach a file">
              <Plus className="w-5 h-5" />
            </button>
            <input value="" disabled placeholder="Type a message" className="flex-1 min-w-0 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-base font-medium text-slate-800 placeholder:text-slate-400" />
            <button disabled className="w-11 h-11 rounded-2xl bg-orange-600 text-white flex items-center justify-center shrink-0" aria-label="Send">
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : null}
      </div>

      {actionMsg && (
        <MessageActionSheet
          message={actionMsg}
          busy={actionBusy}
          starred={starredIds.has(`${groupId}__${actionMsg.id}`)}
          onClose={() => { if (!actionBusy) setActionMsg(null); }}
          onReact={(emoji) => doReact(actionMsg, emoji)}
          onReply={canPost ? () => setReplyTo(actionMsg) : undefined}
          onStar={() => doStar(actionMsg)}
          onDelete={actionMsg.mine && !actionMsg.removed ? () => setConfirmDelete(actionMsg) : undefined}
          onCopy={actionMsg.text ? () => doCopy(actionMsg) : undefined}
          onForward={!actionMsg.removed && postableGroups.length > 0 ? () => setForwardMsg(actionMsg) : undefined}
        />
      )}

      {forwardMsg && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => { if (!actionBusy) setForwardMsg(null); }}>
          <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-black text-slate-900">Forward to which group?</p>
              <button onClick={() => setForwardMsg(null)} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {postableGroups.length === 0 && (
                <p className="text-xs text-slate-500">There is no other group you can post in yet.</p>
              )}
              {postableGroups.map((g) => (
                <button
                  key={g.id}
                  disabled={actionBusy}
                  onClick={() => doForward(forwardMsg, g)}
                  className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition disabled:opacity-60"
                >
                  <span className="text-sm font-bold text-slate-800">{g.name}</span>
                  <Send className="w-4 h-4 text-orange-600" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showInfo && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setShowInfo(false)}>
          <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-800">
                <Info className="w-4 h-4 text-orange-600" />
                <span className="text-sm font-black">{isPersonal ? 'Contact info' : resp?.kind === 'tos_channel' ? 'About this channel' : 'About this group'}</span>
              </div>
              <button onClick={() => setShowInfo(false)} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            {isPersonal ? (
              <div className="bg-slate-50 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-sm font-black overflow-hidden shrink-0">
                    {((resp as any)?.peerAvatar || group?.peerAvatar) ? <img src={((resp as any)?.peerAvatar || group?.peerAvatar) as string} alt="" className="w-full h-full object-cover" /> : initialsOf(resp?.groupName || group?.name || '')}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-black text-slate-900 truncate">{(resp as any)?.peerName || group?.peerName || resp?.groupName || group?.name}</p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {group?.peerRole === 'tutor' ? 'Tutor' : group?.peerRole === 'admin' ? 'Facility admin' : 'Student'}
                      {group?.peerUsername ? ` · @${group.peerUsername}` : ''}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 font-medium">Only the two of you can read this conversation.</p>
              </div>
            ) : (
              <div className="bg-slate-50 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center overflow-hidden shrink-0">
                    {channelPhoto ? <img src={channelPhoto} alt="" className="w-full h-full object-cover" /> : groupIcon(resp?.kind || 'custom', 'w-5 h-5')}
                  </span>
                  <p className="text-sm font-black text-slate-900">{resp?.groupName || group?.name}</p>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">{kindLabel}{resp?.kind === 'tos_channel' && group?.subject ? ` · ${group.subject}` : ''}</p>
              </div>
            )}
            {!isPersonal && (
            <div className="space-y-1.5 text-[11px] text-slate-600 font-medium">
              <p>• {resp?.kind === 'announcements' ? 'Only your facility can post here. Everyone can read.' : resp?.kind === 'tos_channel' ? (resp?.canPost ? 'Everyone can post here.' : ((resp as any)?.commentsEnabled === false ? 'Posting is closed in this channel. Everyone can read.' : 'Posting is closed in this channel. Everyone can comment.')) : 'Everyone in this group can post.'}</p>
              {gateLine && (
                <p>• {gateLine}</p>
              )}
              {gateLine && resp?.locked && (
                <p>• Right now: {resp.mySubjects || 0} subject{(resp.mySubjects || 0) === 1 ? '' : 's'} at {resp.myPercent || 0}%.</p>
              )}
              {resp?.kind !== 'tos_channel' && (
                <p>• Your facility can remove messages and mute accounts that break the house rules.</p>
              )}
            </div>
            )}
          </div>
        </div>
      )}

      {lockSplash && resp?.locked && (
        <div className="fixed inset-0 z-[60] bg-black/55 flex items-center justify-center p-4" role="dialog" aria-label="Locked">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4 text-center max-w-sm w-full">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-black text-slate-900 tracking-tight">{resp.groupName || group?.name || 'Group'} is locked</h3>
            <p className="text-xs text-slate-500 leading-relaxed font-medium max-w-xs mx-auto">{gateLine}</p>
            <div className="grid grid-cols-2 gap-2">
              {(resp.minSubjects || 0) > 0 && (
                <>
                  <div className="rounded-2xl bg-orange-50 border border-orange-100 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-orange-700">Your subjects</p>
                    <p className="text-2xl font-black text-[#0F172A]">{resp.mySubjects || 0}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Needed</p>
                    <p className="text-2xl font-black text-[#0F172A]">{resp.minSubjects}</p>
                  </div>
                </>
              )}
              {(resp.thresholdPercent || 0) > 0 && (
                <>
                  <div className="rounded-2xl bg-orange-50 border border-orange-100 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-orange-700">Your average</p>
                    <p className="text-2xl font-black text-[#0F172A]">{resp.myPercent || 0}%</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Needed</p>
                    <p className="text-2xl font-black text-[#0F172A]">{resp.thresholdPercent}%</p>
                  </div>
                </>
              )}
            </div>
            <p className="text-[11px] text-slate-400 font-medium">
              {resp.kind === 'tos_channel' ? 'From your practice in the last 7 days.' : 'From the assessments your facility has recorded.'}
            </p>
            {resp.kind === 'tos_channel' && onGoToPractice && (
              <button
                onClick={() => { setLockSplash(false); onGoToPractice(); }}
                className="w-full py-3 rounded-2xl bg-orange-600 text-white text-sm font-black tracking-wide shadow-sm shadow-orange-200 active:scale-[0.99] transition"
              >
                Practise to unlock
              </button>
            )}
            <button
              onClick={() => setLockSplash(false)}
              className="w-full py-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-black"
            >
              Close
            </button>
          </div>
        </div>
      )}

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
                <Paperclip className="w-9 h-9" />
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
                send({ file: cur.file, text: attachCaption.trim() });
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
          <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-2" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-black text-slate-900 mb-1">Attach</p>
            <button onClick={() => photoRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center text-orange-700"><ImageIcon className="w-4 h-4" /></span>
              <span className="text-sm font-bold text-slate-800">Photo</span>
            </button>
            {videosAllowed && (
            <button onClick={() => videoRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center text-orange-700"><Play className="w-4 h-4" /></span>
              <span className="text-sm font-bold text-slate-800">Video</span>
            </button>
            )}
            <button onClick={() => docRef.current?.click()} className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.99] transition">
              <span className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center text-orange-700"><Plus className="w-4 h-4" /></span>
              <span className="text-sm font-bold text-slate-800">Document</span>
            </button>
          </div>
        </div>
      )}

      {videoUrl && (
        <div className="fixed inset-0 z-[60] bg-black flex flex-col">
          <button onClick={() => setVideoUrl('')} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white active:scale-95 transition" aria-label="Back">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 w-full flex items-center justify-center cursor-pointer" onClick={toggleVv} aria-label={vvPlaying ? 'Pause video' : 'Play video'}>
            <video
              ref={vvRef}
              src={videoUrl}
              autoPlay
              playsInline
              preload="auto"
              className="max-h-full max-w-full object-contain"
              onPlay={() => setVvPlaying(true)}
              onPause={() => setVvPlaying(false)}
              onTimeUpdate={(e) => setVvAt(e.currentTarget.currentTime || 0)}
              onLoadedMetadata={(e) => setVvDur(e.currentTarget.duration || 0)}
              onEnded={() => setVvPlaying(false)}
            />
            {!vvPlaying && (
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
                if (vvRef.current) vvRef.current.currentTime = t;
              }}
              className="flex-1 h-1 accent-orange-600"
              aria-label="Video timeline"
            />
            <span className="text-[10px] font-bold text-white/80 tabular-nums">{fmtVvTime(vvDur)}</span>
          </div>
        </div>
      )}

      {imageViewerUrl && (
        <div className="fixed inset-0 z-[60] bg-black flex items-center justify-center">
          <button onClick={() => setImageViewerUrl('')} className="absolute top-3 left-3 z-10 w-10 h-10 rounded-xl bg-white text-slate-900 shadow-lg flex items-center justify-center active:scale-95 transition" aria-label="Close photo">
            <X className="w-5 h-5" />
          </button>
          <img src={imageViewerUrl} alt="Shared photo" className="max-h-full max-w-full object-contain" />
        </div>
      )}

      {refViewer && <MaterialViewer material={refViewer} onClose={() => setRefViewer(null)} />}
      {assessViewer && <AssessmentRefViewer item={assessViewer} onClose={() => setAssessViewer(null)} />}
      {ttViewer && <TimetableRefViewer item={ttViewer} onClose={() => setTtViewer(null)} />}

      {profileCardUid && (
        <MemberProfileCard uid={profileCardUid} onClose={() => setProfileCardUid(null)} />
      )}

      {commentsFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setCommentsFor(null)}>
          <div className="w-full max-w-lg bg-white rounded-t-3xl flex flex-col max-h-[80vh]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <p className="text-sm font-black text-slate-900">Comments</p>
              <button onClick={() => setCommentsFor(null)} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-2 space-y-3">
              {comments === null && (
                <div className="flex items-center justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-orange-600" /></div>
              )}
              {comments !== null && comments.length === 0 && (
                <p className="text-xs text-slate-400 font-medium py-4 text-center">No comments yet. Be the first.</p>
              )}
              {comments !== null && comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2">
                  <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full shrink-0 mt-0.5 ${c.role === 'tutor' ? 'bg-amber-100 text-amber-700' : c.role === 'centre_admin' ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-500'}`}>
                    {c.role === 'tutor' ? 'Tutor' : c.role === 'centre_admin' ? 'Admin' : c.role === 'tos' ? 'Admin' : c.mine ? 'You' : ''}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-black text-slate-500">
                      {c.role === 'tos' || c.mine ? (
                        c.name
                      ) : (
                        <button type="button" onClick={() => setProfileCardUid(c.uid)} className="hover:underline">{c.name}</button>
                      )}
                    </p>
                    <p className="text-xs text-slate-800 font-medium whitespace-pre-wrap break-words">{c.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-4 pb-4 pt-2 flex items-end gap-2">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); postComment(); } }}
                placeholder="Join the conversation"
                maxLength={500}
                className="flex-1 min-w-0 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-base font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-orange-300"
              />
              <button
                onClick={postComment}
                disabled={!commentText.trim() || postingComment}
                className="w-11 h-11 rounded-2xl bg-orange-600 text-white flex items-center justify-center active:scale-95 transition disabled:opacity-50 shrink-0"
                aria-label="Send comment"
              >
                {postingComment ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 flex items-center justify-center p-6" onClick={() => { if (!actionBusy) setConfirmDelete(null); }}>
          <div className="w-full max-w-xs bg-white rounded-3xl p-5 space-y-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-black text-slate-900">Delete this message?</p>
            <p className="text-xs text-slate-500 font-medium leading-relaxed">It will be removed for everyone in this chat, you and them. This cannot be undone.</p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setConfirmDelete(null)}
                className="flex-1 h-10 rounded-xl bg-slate-100 text-slate-700 text-xs font-black active:scale-95 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => { const m = confirmDelete; setConfirmDelete(null); if (m) doDelete(m); }}
                disabled={actionBusy}
                className="flex-1 h-10 rounded-xl bg-red-600 text-white text-xs font-black active:scale-95 transition disabled:opacity-50"
              >
                {actionBusy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-28 left-0 right-0 flex justify-center z-50 pointer-events-none">
          <div className="bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] text-xs font-bold px-4 py-2.5 rounded-full shadow-lg max-w-[85%] text-center">{toast}</div>
        </div>
      )}

    </div>
  );
};

// ---------------------------------------------------------------------------
// Favourites: every message the student starred, kept as a private copy so it
// survives even after the group's retention window removes the original.
// ---------------------------------------------------------------------------
const StarredScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [items, setItems] = useState<StarredItem[] | null>(null);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api('/api/student/chat/starred');
      setItems((d.items || []) as StarredItem[]);
      setError('');
    } catch (e: any) {
      setError(String(e?.message || 'Favourites could not be loaded. Try again.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const unstar = useCallback(async (it: StarredItem) => {
    setBusyKey(it.key);
    try {
      await api('/api/student/chat/starred/unstar', { method: 'POST', body: { groupId: it.groupId, msgId: it.msgId } });
      setItems((prev) => (prev || []).filter((x) => x.key !== it.key));
    } catch (e: any) {
      setError(String(e?.message || 'Could not remove that. Try again.'));
    } finally {
      setBusyKey('');
    }
  }, []);

  return (
    <div className="p-4 sm:p-5 max-w-lg mx-auto space-y-4 animate-in fade-in duration-300">
      <div className="pt-1 flex items-center gap-2">
        <button
          onClick={onBack}
          className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 active:scale-95 transition shrink-0"
          aria-label="Back"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-xl font-black text-[#0F172A] tracking-tight">Favourites</h2>
        </div>
      </div>

      {error && (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm">
          <p className="text-xs text-slate-600 font-medium">{error}</p>
          <button onClick={load} className="mt-2 px-3 py-2 rounded-xl bg-orange-600 text-white text-[11px] font-black active:scale-95 transition">
            Try again
          </button>
        </div>
      )}

      {items && items.length === 0 && (
        <div className="text-center py-14">
          <Star className="w-8 h-8 mx-auto text-slate-300" />
          <p className="mt-3 text-xs text-slate-400 font-medium">No favourites yet. Long-press a message and star it.</p>
        </div>
      )}

      {items && items.length > 0 && (
        <div className="space-y-2">
          {items.map((it) => (
            <div key={it.key} className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-3 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                  <span className="text-[10px] font-black text-orange-700">{it.groupName}</span>
                  <span className="text-[10px] font-black text-slate-400">·</span>
                  <span className="text-[10px] font-black text-slate-500">{it.username}</span>
                  <span className="text-[9px] font-bold text-slate-400">{fmtTime(it.at)}</span>
                </div>
                {it.photoUrl && !it.text ? (
                  <img src={it.photoUrl} alt="Saved photo" className="rounded-xl max-h-40 w-auto" />
                ) : (
                  <p className="text-[12px] text-slate-700 font-medium whitespace-pre-wrap break-words">{it.text}</p>
                )}
              </div>
              <button
                onClick={() => unstar(it)}
                disabled={busyKey === it.key}
                className="shrink-0 w-9 h-9 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-500 active:scale-95 transition disabled:opacity-60"
                aria-label="Remove from favourites"
              >
                {busyKey === it.key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4 fill-amber-400" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Batch 155: the friend system. The requests inbox (every friend request sent
// to this student, with Accept and Reject) and the profile card behind a
// tapped name in a channel or group. The server enforces every rule; these
// screens only show what it returns.
// ---------------------------------------------------------------------------

interface FriendRequestItem {
  id: string;
  uid: string;
  username: string;
  centreName?: string;
  at?: string;
  chatId?: string;
}

const FriendRequestsScreen: React.FC<{ onBack: () => void; onCount: (n: number) => void }> = ({ onBack, onCount }) => {
  const [incoming, setIncoming] = useState<FriendRequestItem[] | null>(null);
  const [outgoing, setOutgoing] = useState<FriendRequestItem[]>([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      const d: any = await api('/api/student/chat/friends');
      const inc = (d.incoming || []) as FriendRequestItem[];
      setIncoming(inc);
      setOutgoing((d.outgoing || []) as FriendRequestItem[]);
      onCount(inc.length);
      setError('');
    } catch (e: any) {
      setError(String(e?.message || 'Requests could not be loaded. Try again.'));
    }
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  const respond = async (it: FriendRequestItem, action: 'accept' | 'decline') => {
    setBusyId(it.id + action);
    setError('');
    try {
      await api('/api/student/chat/friends/respond', { method: 'POST', body: { requestId: it.id, action } });
      setIncoming((prev) => {
        const rest = (prev || []).filter((x) => x.id !== it.id);
        onCount(rest.length);
        return rest;
      });
    } catch (e: any) {
      setError(String(e?.message || 'That did not go through. Try again.'));
    } finally {
      setBusyId('');
    }
  };

  const whenSent = (at?: string) => {
    const t = Date.parse(String(at || ''));
    return Number.isFinite(t)
      ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      : '';
  };

  const initials = (name: string) => (name || '').trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');

  return (
    <div className="p-4 sm:p-5 max-w-lg mx-auto space-y-4 animate-in fade-in duration-300">
      <div className="pt-1 flex items-center gap-2">
        <button
          onClick={onBack}
          className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 active:scale-95 transition shrink-0"
          aria-label="Back"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-xl font-black text-[#0F172A] tracking-tight">Friend requests</h2>
          <p className="text-[11px] text-slate-400 font-medium">Students at other facilities who want to chat with you.</p>
        </div>
      </div>

      {error && <p className="text-[11px] font-bold text-rose-600 bg-rose-50 rounded-xl px-3 py-2">{error}</p>}

      {incoming === null && (
        <div className="flex items-center justify-center py-10 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      )}

      {incoming !== null && incoming.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-8 text-center">
          <UserPlus className="w-6 h-6 text-slate-300 mx-auto mb-2" />
          <p className="text-xs text-slate-400 font-medium">No friend requests yet.</p>
          <p className="text-[11px] text-slate-400 font-medium mt-1">When a student at another facility sends you one, it arrives here.</p>
        </div>
      )}

      {incoming !== null && incoming.map((it) => (
        <div key={it.id} className="bg-white border border-slate-200 rounded-2xl px-3.5 py-3 flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-xs font-black shrink-0 overflow-hidden">
            {initials(it.username) || <User className="w-5 h-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black text-slate-900 truncate">{it.username}</p>
            <p className="text-[10px] text-slate-400 font-medium truncate">
              {it.centreName || 'Another facility'}{whenSent(it.at) ? ` · sent ${whenSent(it.at)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => respond(it, 'accept')}
              disabled={busyId === it.id + 'accept' || busyId === it.id + 'decline'}
              className="px-3 py-2 rounded-xl bg-orange-600 text-white text-[11px] font-black active:scale-95 transition disabled:opacity-50"
              aria-label={`Accept ${it.username}`}
            >
              {busyId === it.id + 'accept' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Accept'}
            </button>
            <button
              onClick={() => respond(it, 'decline')}
              disabled={busyId === it.id + 'accept' || busyId === it.id + 'decline'}
              className="px-3 py-2 rounded-xl bg-white text-slate-600 border border-slate-200 text-[11px] font-black active:scale-95 transition disabled:opacity-50"
              aria-label={`Reject ${it.username}`}
            >
              Reject
            </button>
          </div>
        </div>
      ))}

      {outgoing.length > 0 && (
        <>
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 pt-1">Requests you sent</p>
          {outgoing.map((it) => (
            <div key={it.id} className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 flex items-center gap-3">
              <span className="w-9 h-9 rounded-full bg-slate-50 border border-slate-100 text-slate-400 flex items-center justify-center text-xs font-black shrink-0">
                {initials(it.username) || <User className="w-4 h-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-slate-900 truncate">{it.username}</p>
                <p className="text-[10px] text-slate-400 font-medium truncate">{it.centreName || 'Another facility'}</p>
              </div>
              <span className="shrink-0 text-[10px] font-black text-slate-400 bg-slate-50 border border-slate-100 px-2 py-1 rounded-full">Waiting</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
};

interface MemberProfile {
  uid: string;
  role: string;
  displayName: string;
  username: string;
  centreName: string;
  photoUrl: string;
  bestMockPercent: number | null;
  relation: string;
  requestId: string | null;
  acceptsRequests: boolean;
  canChat: boolean;
}

const MemberProfileCard: React.FC<{ uid: string; onClose: () => void }> = ({ uid, onClose }) => {
  const [p, setP] = useState<MemberProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const d: any = await api(`/api/student/chat/member-profile?uid=${encodeURIComponent(uid)}`);
      setP(d as MemberProfile);
      setError('');
    } catch (e: any) {
      setError(String(e?.message || 'This profile could not be loaded.'));
    }
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const respond = async (action: 'accept' | 'decline') => {
    if (!p?.requestId) return;
    setBusy(action);
    setNote('');
    try {
      await api('/api/student/chat/friends/respond', { method: 'POST', body: { requestId: p.requestId, action } });
      await load();
    } catch (e: any) {
      setNote(String(e?.message || 'That did not go through. Try again.'));
    } finally {
      setBusy('');
    }
  };

  const sendRequest = async () => {
    if (!p) return;
    setBusy('request');
    setNote('');
    try {
      const r: any = await api('/api/student/chat/friends/request', { method: 'POST', body: { username: p.username } });
      setNote(r?.status === 'accepted' ? 'You are friends now.' : 'Request sent.');
      await load();
    } catch (e: any) {
      setNote(String(e?.message || 'The request could not be sent.'));
    } finally {
      setBusy('');
    }
  };

  const roleLabel = p?.role === 'tutor' ? 'Tutor' : p?.role === 'admin' ? 'Admin' : 'Student';
  const initials = (p?.displayName || '').trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-t-3xl max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between px-5 pt-4 pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-14 h-14 rounded-full bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center text-base font-black shrink-0 overflow-hidden">
              {p?.photoUrl
                ? <img src={p.photoUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                : (initials || <User className="w-6 h-6" />)}
            </span>
            <div className="min-w-0">
              <p className="text-base font-black text-slate-900 truncate">{p ? p.displayName : (error ? '' : '...')}</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">{roleLabel}</span>
                {p?.centreName && <span className="text-[10px] text-slate-400 font-medium truncate">{p.centreName}</span>}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 shrink-0" aria-label="Close profile">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3">
          {error && <p className="text-[11px] font-bold text-rose-600 bg-rose-50 rounded-xl px-3 py-2">{error}</p>}
          {p && p.bestMockPercent !== null && p.relation !== 'self' && (
            <div className="bg-orange-50/70 border border-orange-100 rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
              <p className="text-[11px] font-black text-slate-600">Best mock score</p>
              <p className="text-sm font-black text-orange-700">{p.bestMockPercent}%</p>
            </div>
          )}
          {note && <p className="text-[11px] font-bold text-slate-600 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">{note}</p>}

          {p && p.relation === 'self' && (
            <p className="text-[11px] font-bold text-slate-400 text-center py-1">This is you.</p>
          )}

          {p && p.relation !== 'self' && (
            <div className="flex items-center gap-2">
              {p.role === 'student' && p.relation === 'request_received' && (
                <>
                  <button
                    onClick={() => respond('accept')}
                    disabled={busy === 'accept' || busy === 'decline'}
                    className="flex-1 px-4 py-3 rounded-2xl bg-orange-600 text-white text-xs font-black active:scale-95 transition disabled:opacity-60"
                  >
                    {busy === 'accept' ? <Loader2 className="w-4 h-4 animate-spin inline" /> : 'Accept request'}
                  </button>
                  <button
                    onClick={() => respond('decline')}
                    disabled={busy === 'accept' || busy === 'decline'}
                    className="px-4 py-3 rounded-2xl bg-white text-slate-600 border border-slate-200 text-xs font-black active:scale-95 transition disabled:opacity-60"
                  >
                    Reject
                  </button>
                </>
              )}

              {p.role === 'student' && p.relation === 'none' && (
                p.acceptsRequests ? (
                  <button
                    onClick={sendRequest}
                    disabled={busy === 'request'}
                    className="flex-1 px-4 py-3 rounded-2xl bg-white text-orange-700 border border-orange-200 text-xs font-black active:scale-95 transition disabled:opacity-60"
                  >
                    {busy === 'request' ? <Loader2 className="w-4 h-4 animate-spin inline" /> : 'Send friend request'}
                  </button>
                ) : (
                  <button
                    disabled
                    className="flex-1 px-4 py-3 rounded-2xl bg-white text-slate-400 border border-slate-200 text-xs font-black cursor-not-allowed"
                    title="They are not accepting friend requests right now"
                  >
                    Send friend request
                  </button>
                )
              )}

              {p.role === 'student' && p.relation === 'request_sent' && (
                <span className="flex-1 text-center px-4 py-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs font-black text-slate-400">Request sent</span>
              )}
            </div>
          )}

          {p && p.relation === 'friends' && (
            <p className="text-[11px] font-bold text-emerald-600 text-center">You are friends.</p>
          )}
          {p && p.relation === 'same_centre' && p.role === 'student' && (
            <p className="text-[11px] font-bold text-slate-400 text-center">You are in the same facility.</p>
          )}
        </div>
      </div>
    </div>
  );
};

// Chat settings (Friends and privacy). One screen, two choices, stored per
// person on the server; the server checks them wherever a friend request is
// sent or a one-to-one chat is opened, so these are real rules, not
// decoration. Defaults come from the server, never from this screen.
// Batch 157: the choices narrowed to Everyone or Nobody, and the automatic
// acceptance section is gone; every request is answered by hand now.
// ---------------------------------------------------------------------------

type ChatSettingsValues = { friendRequests: string; messages: string };

const FRIEND_REQUEST_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'nobody', label: 'Nobody' },
];
const MESSAGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'nobody', label: 'Nobody' },
];

// The saved settings are fetched once per app session and reused, so the
// sheet shows its choices the moment it is tapped instead of reloading them.
let chatSettingsFetch: Promise<any> | null = null;
const chatSettingsLoader = (): Promise<any> => {
  if (!chatSettingsFetch) {
    chatSettingsFetch = api('/api/student/chat/settings').catch((e) => {
      chatSettingsFetch = null;
      throw e;
    });
  }
  return chatSettingsFetch;
};

const ChatSettingsSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [values, setValues] = useState<ChatSettingsValues | null>(null);
  const [saved, setSaved] = useState<ChatSettingsValues | null>(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    chatSettingsLoader()
      .then((d: any) => {
        if (d && d.ok) {
          setValues(d.settings);
          setSaved(d.settings);
        } else setErr(String(d?.error || 'Your chat settings could not load.'));
      })
      .catch(() => setErr('Your chat settings could not load.'));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Choices wait on the phone; nothing is sent until Save is pressed.
  const pick = (key: keyof ChatSettingsValues, value: string) => {
    if (!values) return;
    setValues({ ...values, [key]: value });
  };
  const changedKeys = (): Array<keyof ChatSettingsValues> => {
    if (!values || !saved) return [];
    return (['friendRequests', 'messages'] as Array<keyof ChatSettingsValues>).filter((k) => values[k] !== saved[k]);
  };
  const dirty = changedKeys().length > 0;

  const save = async () => {
    if (!values) return;
    const patch: Partial<ChatSettingsValues> = {};
    for (const k of changedKeys()) patch[k] = values[k];
    if (Object.keys(patch).length === 0) { onClose(); return; }
    setSaving(true);
    setErr('');
    try {
      const d = await api('/api/student/chat/settings', { method: 'POST', body: patch });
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

  const group = (title: string, hint: string, key: keyof ChatSettingsValues, options: Array<{ value: string; label: string }>) => (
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
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Chat settings">
      <div className="absolute inset-0 bg-slate-950/50 animate-in fade-in duration-100" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-lg bg-slate-50 rounded-t-3xl shadow-2xl max-h-[85vh] overflow-y-auto animate-in slide-in-from-bottom-2 fade-in duration-150 p-5 pb-8 space-y-4">
        <div className="w-10 h-1.5 rounded-full bg-slate-300 mx-auto" />
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-black text-[#0F172A] tracking-tight">Chat settings</h3>
            <p className="text-[11px] text-slate-500 font-medium">Friends and privacy</p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition shrink-0"
            aria-label="Close chat settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {err && <p className="text-[11px] text-red-600 font-bold">{err}</p>}
        {values ? (
          <>
            {group('Who can send me a friend request', 'Requests only come from students at other facilities.', 'friendRequests', FRIEND_REQUEST_OPTIONS)}
            {group('Who can message me', 'Your choice covers new chats from anyone, in your facility and outside.', 'messages', MESSAGE_OPTIONS)}
            <button
              onClick={save}
              disabled={!dirty || saving}
              className={`w-full py-3.5 rounded-2xl text-sm font-black tracking-wide shadow-sm transition ${dirty && !saving ? 'bg-orange-600 text-white cursor-pointer active:scale-[0.99]' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
            >
              {saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
            </button>
          </>
        ) : (
          !err && <p className="text-xs text-slate-400 font-medium">Loading your settings…</p>
        )}
      </div>
    </div>
  );
};
