import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  MessageSquare,
  Send,
  Image as ImageIcon,
  Video,
  Mic,
  Square,
  Check,
  CheckCheck,
  Ban,
  Flag,
  ArrowLeft,
  Search,
  Loader2,
  X,
  AlertCircle,
  CheckCircle2,
  Lock,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_SEC,
  buildConversationId,
  compressImageFile,
  formatDurationSec,
  formatRelativeTime,
  getValidatedVideoDuration,
  uploadAuthenticatedMedia,
} from '../lib/media';
import { EmojiPickerButton } from './EmojiPicker';
import type {
  AppView,
  ChatMessage,
  ConversationRecord,
  PublicProfile,
  UserProfile,
  UserRelation,
} from '../types';

interface MessagesViewProps {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  initialPeer: PublicProfile | null;
  onClearInitialPeer: () => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

const REPORT_REASONS = [
  'Harassment or abuse',
  'Scam or fraud attempt',
  'Inappropriate media',
  'Spam messages',
  'Other violation',
];

export function MessagesView({
  firebaseUser,
  userProfile,
  initialPeer,
  onClearInitialPeer,
  onNavigate,
}: MessagesViewProps) {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [relations, setRelations] = useState<Record<string, UserRelation>>({});
  const [activePeer, setActivePeer] = useState<PublicProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConvos, setLoadingConvos] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewChatPicker, setShowNewChatPicker] = useState(false);

  // Composer state
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Voice recording state (voice messages <= 60s ONLY — no voice/video calls)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voiceUrl, setVoiceUrl] = useState('');
  const [voiceMime, setVoiceMime] = useState('audio/webm');
  const [voiceDuration, setVoiceDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef(0);

  // Report modal
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const myUid = firebaseUser?.uid || '';
  const myDisplayName = (
    userProfile?.fullName ||
    firebaseUser?.displayName ||
    firebaseUser?.email?.split('@')[0] ||
    'Cashbook Member'
  ).slice(0, 80);

  const activeConvId = useMemo(() => {
    if (!myUid || !activePeer) return null;
    return buildConversationId(myUid, activePeer.uid);
  }, [myUid, activePeer]);

  // Apply initialPeer when jumping from SocialView "Message" button
  useEffect(() => {
    if (initialPeer) {
      setActivePeer(initialPeer);
      onClearInitialPeer();
    }
  }, [initialPeer, onClearInitialPeer]);

  // Clean up voice preview URL and active recording streams on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (voiceUrl) URL.revokeObjectURL(voiceUrl);
    };
  }, [voiceUrl]);

  // Load conversations where current user is a participant
  useEffect(() => {
    if (!myUid) {
      setConversations([]);
      setLoadingConvos(false);
      return;
    }
    const q = query(
      collection(db, 'conversations'),
      where('participants', 'array-contains', myUid),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ConversationRecord, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              a.lastMessageAt && typeof a.lastMessageAt === 'object' && 'toMillis' in a.lastMessageAt
                ? (a.lastMessageAt as { toMillis: () => number }).toMillis()
                : 0;
            const tb =
              b.lastMessageAt && typeof b.lastMessageAt === 'object' && 'toMillis' in b.lastMessageAt
                ? (b.lastMessageAt as { toMillis: () => number }).toMillis()
                : 0;
            return tb - ta;
          });
        setConversations(list);
        setLoadingConvos(false);
      },
      (err) => {
        console.error('conversations listener error:', err);
        setLoadingConvos(false);
      }
    );
    return () => unsub();
  }, [myUid]);

  // Load directory for starting new chats
  useEffect(() => {
    if (!myUid) {
      setMembers([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'public_profiles'), limit(80)),
      (snap) => {
        setMembers(
          snap.docs.map((d) => ({
            ...(d.data() as PublicProfile),
            uid: d.id,
          }))
        );
      }
    );
    return () => unsub();
  }, [myUid]);

  // Load block/mute list
  useEffect(() => {
    if (!myUid) {
      setRelations({});
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'user_relations'), where('ownerUid', '==', myUid)),
      (snap) => {
        const map: Record<string, UserRelation> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<UserRelation, 'id'>;
          map[data.targetUid] = { id: d.id, ...data };
        });
        setRelations(map);
      }
    );
    return () => unsub();
  }, [myUid]);

  // Listen to messages in active conversation and mark incoming messages read
  useEffect(() => {
    if (!myUid || !activeConvId || !activePeer) {
      setMessages([]);
      return;
    }

    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(120)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);

        // Scroll to latest message
        window.setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);

        // Mark incoming unread messages as read
        list.forEach((msg) => {
          if (msg.recipientId === myUid && msg.status !== 'read') {
            void updateDoc(doc(db, 'conversations', activeConvId, 'messages', msg.id), {
              status: 'read',
              readAt: serverTimestamp(),
            }).catch(() => {});
          }
        });
      },
      () => {
        // Conversation document may not exist yet before first message
        setMessages([]);
      }
    );

    // Clear unread counter on parent conversation doc if it exists
    const clearUnread = async () => {
      const convRef = doc(db, 'conversations', activeConvId);
      const snap = await getDoc(convRef).catch(() => null);
      if (snap?.exists()) {
        const data = snap.data() as ConversationRecord;
        if ((data.unreadBy?.[myUid] || 0) > 0) {
          await updateDoc(convRef, {
            unreadBy: { ...data.unreadBy, [myUid]: 0 },
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    };
    void clearUnread();

    return () => unsub();
  }, [myUid, activeConvId, activePeer]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((curr) => (curr === msg ? '' : curr)), 3200);
  };

  const ensureConversationDoc = async (
    convId: string,
    peer: PublicProfile,
    lastText: string,
    lastType: ChatMessage['type']
  ) => {
    const convRef = doc(db, 'conversations', convId);
    const snap = await getDoc(convRef);
    const myAvatar = members.find((m) => m.uid === myUid)?.avatarUrl || '';
    const myName = (members.find((m) => m.uid === myUid)?.displayName || myDisplayName).slice(0, 80);

    if (!snap.exists()) {
      const sorted = [myUid, peer.uid].sort();
      await setDoc(convRef, {
        participants: sorted,
        participantNames: { [myUid]: myName, [peer.uid]: peer.displayName.slice(0, 80) },
        participantAvatars: { [myUid]: myAvatar, [peer.uid]: peer.avatarUrl || '' },
        lastMessageText: lastText.slice(0, 200),
        lastMessageType: lastType,
        lastSenderId: myUid,
        unreadBy: { [myUid]: 0, [peer.uid]: 1 },
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() as ConversationRecord;
      const peerUnread = Number(existing.unreadBy?.[peer.uid] || 0) + 1;
      await updateDoc(convRef, {
        participantNames: {
          ...existing.participantNames,
          [myUid]: myName,
          [peer.uid]: peer.displayName.slice(0, 80),
        },
        participantAvatars: {
          ...existing.participantAvatars,
          [myUid]: myAvatar,
          [peer.uid]: peer.avatarUrl || '',
        },
        lastMessageText: lastText.slice(0, 200),
        lastMessageType: lastType,
        lastSenderId: myUid,
        unreadBy: { ...existing.unreadBy, [myUid]: 0, [peer.uid]: peerUnread },
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  const sendMessageRecord = async (params: {
    type: ChatMessage['type'];
    text: string;
    mediaUrl: string;
    durationSec?: number;
    summary: string;
  }) => {
    if (!myUid || !activePeer || !activeConvId) return;
    if (relations[activePeer.uid]?.blocked) {
      setErrorMsg('You have blocked this member. Unblock them to send messages.');
      return;
    }

    setSending(true);
    setErrorMsg('');
    try {
      // Must commit parent conversation before adding message so Firestore participant check sees it
      await ensureConversationDoc(activeConvId, activePeer, params.summary, params.type);

      const payload: Record<string, unknown> = {
        senderId: myUid,
        recipientId: activePeer.uid,
        type: params.type,
        text: params.text.slice(0, 1500),
        mediaUrl: params.mediaUrl,
        status: 'sent',
        createdAt: serverTimestamp(),
      };
      if (params.durationSec && params.durationSec > 0) {
        payload.mediaDurationSec = Math.min(60, Math.round(params.durationSec));
      }

      await addDoc(collection(db, 'conversations', activeConvId, 'messages'), payload);

      await addDoc(collection(db, 'notifications'), {
        userId: activePeer.uid,
        title: 'New Private Message',
        message: `${myDisplayName}: ${params.summary.slice(0, 80)}`,
        type: 'message',
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});

      setTextInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    await sendMessageRecord({
      type: 'text',
      text: trimmed,
      mediaUrl: '',
      summary: trimmed,
    });
  };

  const handleSendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (imageInputRef.current) imageInputRef.current.value = '';
    setErrorMsg('');
    try {
      const dataUrl = await compressImageFile(file, 960, 720, 400000);
      await sendMessageRecord({
        type: 'image',
        text: '',
        mediaUrl: dataUrl,
        summary: 'Sent a photo',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send image.');
    }
  };

  const handleSendVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    if (videoInputRef.current) videoInputRef.current.value = '';
    setErrorMsg('');
    try {
      const duration = await getValidatedVideoDuration(file);
      setSending(true);
      const uploaded = await uploadAuthenticatedMedia({
        blob: file,
        mimeType: file.type,
        durationSec: duration,
        scope: 'private',
        conversationId: activeConvId,
      });
      await sendMessageRecord({
        type: 'video',
        text: '',
        mediaUrl: uploaded.url,
        durationSec: duration,
        summary: `Sent a video (${formatDurationSec(duration)})`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not upload video.');
      setSending(false);
    }
  };

  const clearVoiceDraft = () => {
    if (voiceUrl) URL.revokeObjectURL(voiceUrl);
    setVoiceBlob(null);
    setVoiceUrl('');
    setVoiceDuration(0);
    setRecordingSec(0);
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setErrorMsg('');
    clearVoiceDraft();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      recordChunksRef.current = [];
      recordSecondsRef.current = 0;
      setVoiceMime(preferredMime);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordChunksRef.current, { type: preferredMime });
        if (blob.size > MAX_VOICE_BYTES) {
          setErrorMsg('Voice message is larger than 4 MB. Please record a shorter clip.');
          return;
        }
        if (blob.size > 0) {
          setVoiceBlob(blob);
          setVoiceUrl(URL.createObjectURL(blob));
          setVoiceDuration(Math.max(1, recordSecondsRef.current));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);

      recordTimerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordingSec(recordSecondsRef.current);
        if (recordSecondsRef.current >= MAX_VOICE_DURATION_SEC) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setErrorMsg('Microphone permission is required to record a voice message.');
    }
  };

  const handleSendVoice = async () => {
    if (!voiceBlob || !activeConvId) return;
    setSending(true);
    setErrorMsg('');
    try {
      const uploaded = await uploadAuthenticatedMedia({
        blob: voiceBlob,
        mimeType: voiceMime,
        durationSec: voiceDuration,
        scope: 'private',
        conversationId: activeConvId,
      });
      await sendMessageRecord({
        type: 'voice',
        text: '',
        mediaUrl: uploaded.url,
        durationSec: voiceDuration,
        summary: `Voice message (${formatDurationSec(voiceDuration)})`,
      });
      clearVoiceDraft();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send voice message.');
      setSending(false);
    }
  };

  const handleToggleBlockPeer = async () => {
    if (!myUid || !activePeer) return;
    const existing = relations[activePeer.uid];
    const nextBlocked = !(existing?.blocked ?? false);
    try {
      await setDoc(doc(db, 'user_relations', `${myUid}_${activePeer.uid}`), {
        ownerUid: myUid,
        targetUid: activePeer.uid,
        blocked: nextBlocked,
        muted: existing?.muted ?? false,
        updatedAt: serverTimestamp(),
      });
      showToast(nextBlocked ? `${activePeer.displayName} blocked.` : `${activePeer.displayName} unblocked.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update block status.');
    }
  };

  const handleReportPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myUid || !activePeer) return;
    setSubmittingReport(true);
    try {
      await addDoc(collection(db, 'social_reports'), {
        reporterUid: myUid,
        targetType: 'message',
        targetId: activeConvId || activePeer.uid,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 600),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowReportModal(false);
      setReportDetails('');
      showToast('Conversation reported to Cashbook moderation.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activePeer || !myUid) return;
    try {
      const convId = buildConversationId(myUid, activePeer.uid);
      await deleteDoc(doc(db, 'conversations', convId, 'messages', msgId));
      showToast('Message deleted.');
    } catch {
      setErrorMsg('Could not delete this message.');
    }
  };

  const peerFromConversation = (conv: ConversationRecord): PublicProfile => {
    const peerUid = conv.participants.find((id) => id !== myUid) || '';
    const existing = members.find((m) => m.uid === peerUid);
    if (existing) return existing;
    return {
      uid: peerUid,
      displayName: conv.participantNames?.[peerUid] || 'Cashbook Member',
      handle: peerUid.slice(0, 8),
      bio: '',
      city: 'Pakistan',
      avatarUrl: conv.participantAvatars?.[peerUid] || '',
      isVerifiedMember: false,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      profileVisibility: 'public',
      messagePrivacy: 'everyone',
    };
  };

  const filteredStartMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (m.uid === myUid) return false;
      if (m.messagePrivacy === 'nobody') return false;
      if (relations[m.uid]?.blocked) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.handle.toLowerCase().includes(q) ||
        m.city.toLowerCase().includes(q)
      );
    });
  }, [members, myUid, relations, searchQuery]);

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4 cb-fade-in">
        <div className="w-16 h-16 rounded-3xl bg-[linear-gradient(145deg,#FFFFFF,#F2F6FA)] dark:bg-white/10 border border-[#0F172A]/[0.08] dark:border-white/15 shadow-[0_12px_28px_rgba(15,23,42,0.08)] flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7 text-[#0E8FA8]" />
        </div>
        <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9]">
          Private Messaging
        </h1>
        <p className="text-sm text-[#5E6673] dark:text-[#A6B0BE] max-w-md mx-auto">
          Sign in to exchange private text, photo, voice messages, and short videos up to 60 seconds with Cashbook members.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('auth')}
          className="cb-glacier-btn px-6 py-2.5 rounded-2xl text-sm font-semibold cursor-pointer"
        >
          Login / Register
        </button>
      </div>
    );
  }

  const peerBlocked = activePeer ? Boolean(relations[activePeer.uid]?.blocked) : false;

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 cb-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0E8FA8] dark:text-[#63C8DC]">
            Participant-Only Inbox
          </p>
          <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9]">
            Private Messages
          </h1>
          <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] mt-0.5">
            Text, voice notes (≤60s), pictures, and short videos (≤60s). Voice and video calls are disabled.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewChatPicker((v) => !v)}
          className="cb-glacier-btn px-4 py-2 rounded-2xl text-sm font-semibold cursor-pointer"
        >
          {showNewChatPicker ? 'Close Directory' : 'New Message'}
        </button>
      </div>

      {toastMsg && (
        <div className="mb-4 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main Split Chat Shell — Apple Liquid Glass */}
      <div className="cb-chrome-card rounded-[26px] overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[580px]">
        {/* Left Conversation List */}
        <aside
          className={`md:col-span-4 border-b md:border-b-0 md:border-r border-[#0F172A]/[0.07] dark:border-white/10 flex flex-col bg-white/60 dark:bg-white/[0.02] ${
            activePeer ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-[#0F172A]/[0.06] dark:border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-[#788291] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search members or chats..."
                className="cb-input w-full rounded-full pl-9 pr-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#0F172A]/[0.05] dark:divide-white/5">
            {showNewChatPicker ? (
              <div className="p-2 space-y-1">
                <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#0E8FA8] dark:text-[#63C8DC]">
                  Start New Chat
                </p>
                {filteredStartMembers.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-[#5E6673] dark:text-[#A6B0BE]">No available members found.</p>
                ) : (
                  filteredStartMembers.map((m) => (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => {
                        setActivePeer(m);
                        setShowNewChatPicker(false);
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-left cursor-pointer transition-colors"
                    >
                      {m.avatarUrl ? (
                        <img
                          src={m.avatarUrl}
                          alt={m.displayName}
                          className="w-9 h-9 rounded-full object-cover border border-[#0F172A]/[0.08] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 border border-[#0E8FA8]/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#63C8DC] text-xs font-bold shrink-0">
                          {m.displayName.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F6F9] truncate">{m.displayName}</p>
                        <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] truncate">@{m.handle}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : loadingConvos ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                <Loader2 className="w-4 h-4 animate-spin text-[#0E8FA8]" />
                Loading inbox...
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare className="w-8 h-8 text-[#0E8FA8]/60 mx-auto" />
                <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F6F9]">No conversations yet</p>
                <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                  Click "New Message" to start a private chat with any member.
                </p>
              </div>
            ) : (
              conversations.map((conv) => {
                const peer = peerFromConversation(conv);
                const isSelected = activePeer?.uid === peer.uid;
                const unread = Number(conv.unreadBy?.[myUid] || 0);
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActivePeer(peer)}
                    className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#EEF6F9] dark:bg-[#0E8FA8]/15'
                        : 'hover:bg-[#F5F7FA] dark:hover:bg-white/5'
                    }`}
                  >
                    {peer.avatarUrl ? (
                      <img
                        src={peer.avatarUrl}
                        alt={peer.displayName}
                        className="w-10 h-10 rounded-full object-cover border border-[#0F172A]/[0.08] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 border border-[#0E8FA8]/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-sm shrink-0">
                        {peer.displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#111318] dark:text-[#F4F6F9] truncate">
                          {peer.displayName}
                        </span>
                        <span className="text-[10px] text-[#788291] shrink-0">
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] truncate font-emoji">
                          {conv.lastMessageText || 'Media message'}
                        </p>
                        {unread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0E8FA8] text-white force-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Active Conversation */}
        <section
          className={`md:col-span-8 flex flex-col bg-[radial-gradient(28rem_20rem_at_80%_10%,rgba(220,242,250,0.38),transparent_68%),radial-gradient(26rem_20rem_at_15%_90%,rgba(232,247,242,0.32),transparent_68%),#F9FAFC] dark:bg-[#171A20] ${
            activePeer ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activePeer ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
              <span className="w-14 h-14 rounded-2xl bg-white dark:bg-white/10 border border-[#0F172A]/[0.07] shadow-sm flex items-center justify-center mb-1">
                <MessageSquare className="w-7 h-7 text-[#0E8FA8]" />
              </span>
              <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F6F9]">Select a conversation</h2>
              <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] max-w-xs">
                Messages are strictly private between the two participants. Voice and video calls are not included.
              </p>
            </div>
          ) : (
            <>
              {/* Chat Header (NO voice/video call buttons!) */}
              <div className="px-4 py-3 border-b border-[#0F172A]/[0.07] dark:border-white/10 bg-white/85 dark:bg-[#1E222A]/90 backdrop-blur-md flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActivePeer(null)}
                    className="md:hidden p-1.5 rounded-lg text-[#424B5A] dark:text-[#CBD5E1] hover:bg-[#F2F4F8] dark:hover:bg-white/10 cursor-pointer"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  {activePeer.avatarUrl ? (
                    <img
                      src={activePeer.avatarUrl}
                      alt={activePeer.displayName}
                      className="w-9 h-9 rounded-full object-cover border border-[#0F172A]/[0.08] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 border border-[#0E8FA8]/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-sm shrink-0">
                      {activePeer.displayName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate">
                      {activePeer.displayName}
                    </p>
                    <p className="text-[11px] text-[#5E6673] dark:text-[#A6B0BE] truncate">
                      {peerBlocked ? 'Blocked' : activePeer.city || 'Private Chat'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleBlockPeer}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                      peerBlocked
                        ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                        : 'bg-[#F2F4F8] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-rose-600'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{peerBlocked ? 'Unblock' : 'Block'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReportModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F2F4F8] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-rose-600 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Report</span>
                  </button>
                </div>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[430px]">
                {messages.length === 0 ? (
                  <p className="text-center text-xs text-[#788291] py-12">
                    Say Assalam-o-Alaikum to start the conversation.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === myUid;
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`group relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 space-y-1.5 border ${
                            isMine
                              ? 'bg-[linear-gradient(135deg,#0E8FA8_0%,#129E86_100%)] border-[#0E8FA8]/25 text-white force-white shadow-[0_6px_16px_rgba(14,143,168,0.18)]'
                              : 'bg-white dark:bg-[#252932] border-[#0F172A]/[0.07] dark:border-white/10 text-[#111318] dark:text-[#F4F6F9] shadow-xs'
                          }`}
                        >
                          {msg.type === 'text' && (
                            <p className="text-sm whitespace-pre-wrap break-words font-emoji">{msg.text}</p>
                          )}

                          {msg.type === 'image' && msg.mediaUrl && (
                            <img
                              src={msg.mediaUrl}
                              alt="Shared picture"
                              className="rounded-xl max-h-64 w-auto object-contain bg-black"
                            />
                          )}

                          {msg.type === 'video' && msg.mediaUrl && (
                            <div className="space-y-1">
                              <video
                                src={msg.mediaUrl}
                                controls
                                preload="metadata"
                                className="rounded-xl max-h-64 w-full bg-black"
                              />
                              {msg.mediaDurationSec ? (
                                <p className={`text-[10px] font-mono ${isMine ? 'text-white/85 force-white' : 'text-[#0E8FA8]'}`}>
                                  Video · {formatDurationSec(msg.mediaDurationSec)}
                                </p>
                              ) : null}
                            </div>
                          )}

                          {msg.type === 'voice' && msg.mediaUrl && (
                            <div className="space-y-1 min-w-[220px]">
                              <audio src={msg.mediaUrl} controls preload="metadata" className="w-full h-9" />
                              {msg.mediaDurationSec ? (
                                <p className={`text-[10px] font-mono ${isMine ? 'text-white/85 force-white' : 'text-[#0E8FA8]'}`}>
                                  Voice note · {formatDurationSec(msg.mediaDurationSec)}
                                </p>
                              ) : null}
                            </div>
                          )}

                          <div
                            className={`flex items-center gap-1.5 text-[10px] ${
                              isMine ? 'justify-end text-white/85 force-white' : 'text-[#788291] dark:text-[#A6B0BE]'
                            }`}
                          >
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(msg.id)}
                                title="Delete message"
                                aria-label="Delete message"
                                className="opacity-70 hover:opacity-100 hover:text-rose-100 cursor-pointer mr-1"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                            <span>{formatRelativeTime(msg.createdAt)}</span>
                            {isMine && (
                              <span title={msg.status} aria-label={`Status: ${msg.status}`}>
                                {msg.status === 'read' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-white force-white" />
                                ) : msg.status === 'delivered' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-white/80 force-white" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-white/80 force-white" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <div className="p-3 border-t border-[#0F172A]/[0.07] dark:border-white/10 bg-white/85 dark:bg-[#1E222A]/90 backdrop-blur-md space-y-2.5">
                {errorMsg && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {errorMsg}
                  </p>
                )}

                {voiceUrl && (
                  <div className="flex flex-wrap items-center gap-2 bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20 rounded-xl px-3 py-2">
                    <audio src={voiceUrl} controls className="h-8 flex-1 min-w-[180px]" />
                    <span className="text-[11px] font-mono text-[#0E8FA8] dark:text-[#63C8DC]">
                      {formatDurationSec(voiceDuration)}
                    </span>
                    <button
                      type="button"
                      onClick={clearVoiceDraft}
                      className="p-1.5 text-[#5E6673] hover:text-rose-600 cursor-pointer"
                      aria-label="Discard voice note"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSendVoice()}
                      className="cb-glacier-btn px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Send Voice
                    </button>
                  </div>
                )}

                {isRecording ? (
                  <div className="flex items-center justify-between gap-3 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 rounded-xl px-4 py-2.5">
                    <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-200 font-medium">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                      <span>
                        Recording voice message · {formatDurationSec(recordingSec)} / 1:00
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white force-white text-xs font-semibold cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-white" />
                      Stop
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSendText} className="flex items-center gap-1.5 sm:gap-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSendImage}
                      className="hidden"
                    />
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      onChange={handleSendVideo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={sending || peerBlocked}
                      onClick={() => imageInputRef.current?.click()}
                      className="p-2 rounded-xl bg-[#F2F4F8] dark:bg-white/10 text-[#129E86] hover:bg-[#E7EBF2] disabled:opacity-40 cursor-pointer shrink-0"
                      title="Send photo"
                      aria-label="Send photo"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={sending || peerBlocked}
                      onClick={() => videoInputRef.current?.click()}
                      className="p-2 rounded-xl bg-[#F2F4F8] dark:bg-white/10 text-[#D94E6A] hover:bg-[#E7EBF2] disabled:opacity-40 cursor-pointer shrink-0"
                      title="Send video (up to 60s)"
                      aria-label="Send video (up to 60s)"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={sending || peerBlocked}
                      onClick={() => void startRecording()}
                      className="p-2 rounded-xl bg-[#F2F4F8] dark:bg-white/10 text-[#0E8FA8] hover:bg-[#E7EBF2] disabled:opacity-40 cursor-pointer shrink-0"
                      title="Record voice message (up to 60s)"
                      aria-label="Record voice message"
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                    <EmojiPickerButton
                      size="sm"
                      direction="up"
                      align="left"
                      onSelect={(emoji) => {
                        if (peerBlocked) return;
                        setTextInput((prev) => `${prev}${emoji}`);
                      }}
                    />

                    <input
                      type="text"
                      disabled={peerBlocked}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder={peerBlocked ? 'Unblock to send a message' : 'Write a message...'}
                      maxLength={1500}
                      className="cb-input flex-1 min-w-0 disabled:opacity-50 rounded-full px-4 py-2 text-sm font-emoji"
                    />

                    <button
                      type="submit"
                      disabled={sending || peerBlocked || !textInput.trim()}
                      className="cb-glacier-btn p-2.5 rounded-full disabled:opacity-40 text-[#0E8FA8] cursor-pointer shrink-0"
                      aria-label="Send message"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Report Modal */}
      {showReportModal && activePeer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleReportPeer}
            className="cb-chrome-card cb-modal-in w-full max-w-md rounded-[26px] p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#111318] dark:text-[#F4F6F9]">Report Conversation</h3>
                <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE]">Member: {activePeer.displayName}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#424B5A] dark:text-[#CBD5E1]">Reason</span>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="cb-input w-full rounded-xl px-3 py-2.5 text-sm"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#424B5A] dark:text-[#CBD5E1]">Details (Optional)</span>
              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                rows={3}
                maxLength={600}
                className="cb-input w-full rounded-xl px-3 py-2.5 text-sm resize-none"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="cb-btn-secondary px-4 py-2 rounded-xl text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white force-white text-sm font-semibold cursor-pointer"
              >
                {submittingReport && <Loader2 className="w-4 h-4 animate-spin" />}
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
