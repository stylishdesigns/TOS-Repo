import React, { useState } from 'react';
import { ChatManager } from './ChatManager';
import { ChatModeToggle, ChatMode } from './ChatSplash';
import { StaffStatusScreen } from '../student-portal/tabs/StatusTab';
import TutorAiChat from '../tutor-ai/TutorAiChat';

/**
 * Admin chat entry: admins reach chat from their sidebar menu (no bottom
 * nav). The section opens on Status with the Status / Chat / Tutor AI toggle
 * at the top to switch between the three.
 */
export const AdminChatEntry: React.FC = () => {
  const [mode, setMode] = useState<ChatMode>('status');
  // Batch 298: tapping a status-reply quote in a chat opens the status it
  // answers, the same hand-off the tutor portal runs. The toggle jumps to
  // Status and the deep link opens the quoted update in the viewer at once;
  // onDeepLinkConsumed clears the link so reopening the section starts clean.
  const [deepLink, setDeepLink] = useState<{ ownerUid: string; statusId: string; ownerName?: string; ownerUsername?: string; nonce: number; kind?: string; text?: string; bg?: string; photoUrl?: string; videoUrl?: string } | null>(null);
  return (
    <div>
      <div className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur px-4 pt-4 pb-3">
        <ChatModeToggle mode={mode} onChange={setMode} />
      </div>
      {mode === 'status' ? <StaffStatusScreen deepLink={deepLink} onDeepLinkConsumed={() => setDeepLink(null)} /> : mode === 'tito' ? <div className="px-2 pb-4"><TutorAiChat embedded mode="light" portal="admin" /></div> : <ChatManager onOpenStatusReply={(link) => { setDeepLink({ ...link, nonce: Date.now() }); setMode('status'); }} />}
    </div>
  );
};
