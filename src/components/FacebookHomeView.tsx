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
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  MessageCircle,
  Share2,
  Image as ImageIcon,
  Video,
  Mic,
  Square,
  Send,
  Plus,
  Sparkles,
  Users,
  Gift,
  Clapperboard,
  Flag,
  Ban,
  Trash2,
  EyeOff,
  Pencil,
  Reply,
  MapPin,
  Lock,
  Globe,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  UserPlus,
  UserCheck,
  Landmark,
  PauseCircle,
  Phone,
  Mail,
  Shield,
  LifeBuoy,
  Play,
  Eye,
  Bookmark,
  MoreHorizontal,
  ThumbsUp,
  Camera,
  ChevronDown,
  Check,
  SmilePlus,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { recordOrganicPointsEvent } from '../lib/monetization';
import { CONTACT_INFO } from '../lib/seedData';
import { formatCompactNumber, formatPkr } from '../lib/validation';
import {
  MAX_VIDEO_DURATION_SEC,
  MAX_VOICE_DURATION_SEC,
  compressImageFile,
  formatDurationSec,
  formatRelativeTime,
  getValidatedVideoDuration,
  uploadAuthenticatedMedia,
} from '../lib/media';
import { PrizeImage } from './PrizeImage';
import { CameraModal } from './CameraModal';
import { VerifiedBadge } from './VerifiedBadge';
import { EmojiPickerButton } from './EmojiPicker';
import {
  ReactionIcon,
  ReactionPickerBar,
  ReactionStack,
  getReactionMeta,
} from './Reactions';
import type {
  AppView,
  CustomPaymentMethod,
  PaymentSettings,
  PostComment,
  PrizeItem,
  PublicProfile,
  ReactionType,
  SiteSettings,
  SocialMediaType,
  SocialPost,
  StoryItem,
  UserProfile,
  UserRelation,
} from '../types';

interface FacebookHomeViewProps {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  prizes: PrizeItem[];
  paymentSettings: PaymentSettings;
  paymentMethods: CustomPaymentMethod[];
  siteSettings: SiteSettings;
  initialSection?: string;
  createPostNonce?: number;
  onSelectPrize: (prize: PrizeItem) => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onStartMessage: (peer: PublicProfile) => void;
  onOpenProfile?: (uid: string) => void;
}

const STORY_GRADIENTS = [
  'from-[#0E8FA8] via-[#22A7BE] to-[#56C2D6]',
  'from-[#129E86] via-[#2AB59E] to-[#6DD3C1]',
  'from-[#52657D] via-[#6E849E] to-[#9AB0C7]',
  'from-[#C98622] via-[#DC9E41] to-[#EBC17B]',
];

const REPORT_REASONS = [
  'Spam or misleading content',
  'Harassment or hate speech',
  'Scam or fraudulent promotion',
  'Inappropriate image or video',
  'Other violation',
];

const MAX_POST_IMAGES = 4;

function safeHandle(name: string, uid: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  return `${base || 'member'}_${uid.slice(0, 5).toLowerCase()}`;
}

export function FacebookHomeView({
  firebaseUser,
  userProfile,
  isAdmin,
  prizes,
  paymentSettings,
  paymentMethods,
  siteSettings,
  initialSection,
  createPostNonce,
  onSelectPrize,
  onNavigate,
  onStartMessage,
  onOpenProfile,
}: FacebookHomeViewProps) {
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [myPublicProfile, setMyPublicProfile] = useState<PublicProfile | null>(null);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [reactionByPost, setReactionByPost] = useState<Record<string, ReactionType>>({});
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [reactionPickerPostId, setReactionPickerPostId] = useState<string | null>(null);
  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [feedMode, setFeedMode] = useState<'all' | 'saved'>(initialSection === 'saved' ? 'saved' : 'all');
  const [animatingLikeId, setAnimatingLikeId] = useState<string | null>(null);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [relations, setRelations] = useState<Record<string, UserRelation>>({});
  const composerTextRef = useRef<HTMLTextAreaElement | null>(null);
  const composerCardRef = useRef<HTMLFormElement | null>(null);

  // Post composer
  const [postText, setPostText] = useState('');
  const [postVisibility, setPostVisibility] = useState<'public' | 'followers'>('public');
  const [audienceMenuOpen, setAudienceMenuOpen] = useState(false);
  const longPressRef = useRef<number | null>(null);
  const [mediaType, setMediaType] = useState<SocialMediaType>('none');
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(0);

  // Voice recording for posts
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState('');
  const [voiceDurationSec, setVoiceDurationSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);

  const [publishing, setPublishing] = useState(false);
  const [composerErr, setComposerErr] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Edit own post modal
  const [editingPost, setEditingPost] = useState<SocialPost | null>(null);
  const [editText, setEditText] = useState('');
  const [editVisibility, setEditVisibility] = useState<'public' | 'followers'>('public');
  const [savingEdit, setSavingEdit] = useState(false);

  // Story creator & viewer
  const [showStoryCreator, setShowStoryCreator] = useState(false);
  const [storyCaption, setStoryCaption] = useState('');
  const [storyImageUrl, setStoryImageUrl] = useState('');
  const [storyVideoFile, setStoryVideoFile] = useState<File | null>(null);
  const [storyVideoPreviewUrl, setStoryVideoPreviewUrl] = useState('');
  const [storyVideoDuration, setStoryVideoDuration] = useState(0);
  const [storyGradient, setStoryGradient] = useState(STORY_GRADIENTS[0]);
  const [savingStory, setSavingStory] = useState(false);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const storyFileRef = useRef<HTMLInputElement | null>(null);
  const storyVideoRef = useRef<HTMLInputElement | null>(null);
  const [cameraTarget, setCameraTarget] = useState<'post' | 'story' | null>(null);

  // Comments & threaded replies
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<{ postId: string; commentId: string; name: string } | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report modal
  const [reportTarget, setReportTarget] = useState<{ id: string; label: string } | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Lightbox for viewing post photos
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((c) => (c?.text === text ? null : c)), 3500);
  };

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
      if (storyVideoPreviewUrl) URL.revokeObjectURL(storyVideoPreviewUrl);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [videoPreviewUrl, voicePreviewUrl, storyVideoPreviewUrl]);

  // React to Menu Drawer 'Saved Posts' route
  useEffect(() => {
    setFeedMode(initialSection === 'saved' ? 'saved' : 'all');
  }, [initialSection]);

  // React to Header '+' Create Post trigger
  useEffect(() => {
    if (!createPostNonce) return;
    setFeedMode('all');
    window.setTimeout(() => {
      composerCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      composerTextRef.current?.focus();
    }, 100);
  }, [createPostNonce]);

  // Close post three-dot menu / reaction picker / audience selector when clicking outside
  useEffect(() => {
    if (!openMenuPostId && !reactionPickerPostId && !audienceMenuOpen) return;
    const onDown = () => {
      setOpenMenuPostId(null);
      setReactionPickerPostId(null);
      setAudienceMenuOpen(false);
    };
    window.addEventListener('click', onDown);
    return () => window.removeEventListener('click', onDown);
  }, [openMenuPostId, reactionPickerPostId, audienceMenuOpen]);

  // Ensure current user has public_profiles record
  useEffect(() => {
    if (!firebaseUser) {
      setMyPublicProfile(null);
      return;
    }
    const uid = firebaseUser.uid;
    const ref = doc(db, 'public_profiles', uid);
    void (async () => {
      const snap = await getDoc(ref).catch(() => null);
      if (snap && !snap.exists()) {
        const displayName = (
          userProfile?.fullName ||
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          'Cashbook Member'
        ).slice(0, 80);
        await setDoc(ref, {
          uid,
          displayName: displayName.length >= 2 ? displayName : 'Cashbook Member',
          handle: userProfile?.username || safeHandle(displayName, uid),
          bio: 'Connected on Cashbook.',
          city: (userProfile?.city || 'Swabi').slice(0, 60),
          avatarUrl: userProfile?.avatarUrl || firebaseUser.photoURL || '',
          isVerifiedMember: Boolean(firebaseUser.emailVerified || userProfile?.phoneVerified),
          followersCount: 0,
          followingCount: 0,
          postsCount: 0,
          profileVisibility: 'public',
          messagePrivacy: 'everyone',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    })();

    return onSnapshot(ref, (snap) => {
      if (snap.exists()) {
        setMyPublicProfile({ ...(snap.data() as PublicProfile), uid: snap.id });
      }
    });
  }, [firebaseUser, userProfile]);

  // Live Stories (last 24h)
  useEffect(() => {
    const q = query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(24));
    return onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        setStories(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<StoryItem, 'id'>) }))
            .filter((s) => s.expiresAtMs > now)
        );
      },
      () => setStories([])
    );
  }, []);

  // Live News Feed
  useEffect(() => {
    const q = query(collection(db, 'social_posts'), orderBy('createdAt', 'desc'), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        setPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })));
        setLoadingPosts(false);
      },
      () => setLoadingPosts(false)
    );
  }, []);

  // Suggested people / contacts (signed-in)
  useEffect(() => {
    if (!firebaseUser) {
      setMembers([]);
      return;
    }
    return onSnapshot(query(collection(db, 'public_profiles'), limit(24)), (snap) => {
      setMembers(snap.docs.map((d) => ({ ...(d.data() as PublicProfile), uid: d.id })));
    });
  }, [firebaseUser]);

  // Likes / reactions / saved / follows / block+mute
  useEffect(() => {
    if (!firebaseUser) {
      setLikedPostIds(new Set());
      setReactionByPost({});
      setSavedPostIds(new Set());
      setFollowingIds(new Set());
      setRelations({});
      return;
    }
    const uid = firebaseUser.uid;
    const u1 = onSnapshot(
      query(collection(db, 'post_likes'), where('userId', '==', uid)),
      (snap) => {
        const s = new Set<string>();
        const rMap: Record<string, ReactionType> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as { postId?: string; reaction?: ReactionType };
          if (data.postId) {
            s.add(data.postId);
            rMap[data.postId] = data.reaction || 'like';
          }
        });
        setLikedPostIds(s);
        setReactionByPost(rMap);
      },
      () => {}
    );
    const uSaved = onSnapshot(
      query(collection(db, 'saved_posts'), where('userId', '==', uid)),
      (snap) => {
        const s = new Set<string>();
        snap.docs.forEach((d) => {
          const pid = (d.data() as { postId?: string }).postId;
          if (pid) s.add(pid);
        });
        setSavedPostIds(s);
      },
      () => {}
    );
    const u2 = onSnapshot(
      query(collection(db, 'user_follows'), where('followerId', '==', uid)),
      (snap) => {
        const s = new Set<string>();
        snap.docs.forEach((d) => {
          const fid = (d.data() as { followingId?: string }).followingId;
          if (fid) s.add(fid);
        });
        setFollowingIds(s);
      }
    );
    const u3 = onSnapshot(
      query(collection(db, 'user_relations'), where('ownerUid', '==', uid)),
      (snap) => {
        const map: Record<string, UserRelation> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<UserRelation, 'id'>;
          map[data.targetUid] = { id: d.id, ...data };
        });
        setRelations(map);
      }
    );
    return () => {
      u1();
      uSaved();
      u2();
      u3();
    };
  }, [firebaseUser]);

  // Comments listener
  useEffect(() => {
    if (!openCommentsPostId) return;
    const q = query(
      collection(db, 'post_comments'),
      where('postId', '==', openCommentsPostId),
      limit(100)
    );
    return onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PostComment, 'id'>) }))
        .sort((a, b) => {
          const ta =
            a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
              ? (a.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          const tb =
            b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
              ? (b.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          return ta - tb;
        });
      setCommentsByPost((prev) => ({ ...prev, [openCommentsPostId]: list }));
    });
  }, [openCommentsPostId]);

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

  const clearComposerMedia = () => {
    stopRecording();
    setMediaType('none');
    setImageDataUrls([]);
    setVideoFile(null);
    setVideoDurationSec(0);
    setVoiceBlob(null);
    setVoiceDurationSec(0);
    setRecordSeconds(0);
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
      setVideoPreviewUrl('');
    }
    if (voicePreviewUrl) {
      URL.revokeObjectURL(voicePreviewUrl);
      setVoicePreviewUrl('');
    }
    if (imageInputRef.current) imageInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
  };

  const startVoiceRecording = async () => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setComposerErr('Voice recording is not supported in this browser.');
      return;
    }
    try {
      clearComposerMedia();
      setComposerErr('');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      voiceChunksRef.current = [];
      let elapsed = 0;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: mimeType });
        if (blob.size > 0) {
          setVoiceBlob(blob);
          setVoicePreviewUrl(URL.createObjectURL(blob));
          setVoiceDurationSec(Math.max(1, Math.min(MAX_VOICE_DURATION_SEC, elapsed)));
          setMediaType('voice');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_DURATION_SEC) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setComposerErr('Microphone permission denied. Allow microphone access to record voice posts.');
    }
  };

  const handleSelectImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setComposerErr('');
    const slots = Math.max(0, MAX_POST_IMAGES - imageDataUrls.length);
    if (slots <= 0) {
      setComposerErr(`You can attach up to ${MAX_POST_IMAGES} photos per post.`);
      return;
    }
    const chosen = Array.from(files).slice(0, slots);
    try {
      // Compress tightly so up to 4 images safely fit within a single Firestore document
      const maxLen = chosen.length + imageDataUrls.length > 1 ? 175000 : 380000;
      const compressed: string[] = [];
      for (const file of chosen) {
        const dataUrl = await compressImageFile(file, 960, 720, maxLen);
        compressed.push(dataUrl);
      }
      if (mediaType !== 'image') {
        clearComposerMedia();
        setMediaType('image');
        setImageDataUrls(compressed);
      } else {
        setImageDataUrls((prev) => [...prev, ...compressed].slice(0, MAX_POST_IMAGES));
      }
    } catch (err) {
      setComposerErr(err instanceof Error ? err.message : 'Could not load selected image.');
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (isRecording) {
      stopRecording();
      return;
    }
    const text = postText.trim();
    if (!text && mediaType === 'none') {
      setComposerErr('Write something or attach photos, a short video (≤60s), or a voice note.');
      return;
    }
    setPublishing(true);
    setComposerErr('');
    try {
      let mediaUrl = '';
      let mediaUrls: string[] | undefined;
      let duration = 0;

      if (mediaType === 'image' && imageDataUrls.length > 0) {
        mediaUrl = imageDataUrls[0];
        if (imageDataUrls.length > 1) {
          mediaUrls = imageDataUrls;
        }
      } else if (mediaType === 'video' && videoFile) {
        const up = await uploadAuthenticatedMedia({
          blob: videoFile,
          mimeType: videoFile.type,
          durationSec: videoDurationSec,
          scope: 'public',
        });
        mediaUrl = up.url;
        duration = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(1, videoDurationSec));
      } else if (mediaType === 'voice' && voiceBlob) {
        const up = await uploadAuthenticatedMedia({
          blob: voiceBlob,
          mimeType: voiceBlob.type || 'audio/webm',
          durationSec: voiceDurationSec,
          scope: 'public',
        });
        mediaUrl = up.url;
        duration = Math.min(MAX_VOICE_DURATION_SEC, Math.max(1, voiceDurationSec));
      }

      const authorName = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);

      const payload: Record<string, unknown> = {
        authorId: firebaseUser.uid,
        authorName: authorName.length >= 2 ? authorName : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || userProfile?.avatarUrl || '',
        authorCity: (myPublicProfile?.city || userProfile?.city || 'Swabi').slice(0, 60),
        authorVerified: Boolean(myPublicProfile?.isVerifiedMember || firebaseUser.emailVerified),
        content: text.slice(0, 1500),
        mediaType,
        mediaUrl,
        visibility: postVisibility,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (mediaUrls && mediaUrls.length > 1) payload.mediaUrls = mediaUrls;
      if (mediaType === 'video') payload.videoDurationSec = duration;
      if (mediaType === 'voice') payload.mediaDurationSec = duration;

      await addDoc(collection(db, 'social_posts'), payload);
      if (myPublicProfile) {
        await updateDoc(doc(db, 'public_profiles', firebaseUser.uid), {
          postsCount: (myPublicProfile.postsCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      setPostText('');
      clearComposerMedia();
      showToast('ok', 'Post shared to your Cashbook feed.');
    } catch (err) {
      setComposerErr(err instanceof Error ? err.message : 'Could not publish post.');
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveEditPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost) return;
    setSavingEdit(true);
    try {
      await updateDoc(doc(db, 'social_posts', editingPost.id), {
        content: editText.trim().slice(0, 1500),
        visibility: editVisibility,
        updatedAt: serverTimestamp(),
      });
      setEditingPost(null);
      showToast('ok', 'Post updated.');
    } catch {
      showToast('err', 'Could not save changes to your post.');
    } finally {
      setSavingEdit(false);
    }
  };

  const clearStoryDraft = () => {
    setStoryCaption('');
    setStoryImageUrl('');
    setStoryVideoFile(null);
    setStoryVideoDuration(0);
    if (storyVideoPreviewUrl) {
      URL.revokeObjectURL(storyVideoPreviewUrl);
      setStoryVideoPreviewUrl('');
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const caption = storyCaption.trim();
    if (!caption && !storyImageUrl && !storyVideoFile) {
      showToast('err', 'Add a photo, short video (≤60s), or text for your story.');
      return;
    }
    setSavingStory(true);
    try {
      let mediaTypeStory: 'text' | 'image' | 'video' = 'text';
      let mediaUrlStory = '';
      if (storyVideoFile) {
        const up = await uploadAuthenticatedMedia({
          blob: storyVideoFile,
          mimeType: storyVideoFile.type,
          durationSec: storyVideoDuration,
          scope: 'public',
        });
        mediaTypeStory = 'video';
        mediaUrlStory = up.url;
      } else if (storyImageUrl) {
        mediaTypeStory = 'image';
        mediaUrlStory = storyImageUrl;
      }

      const authorName = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);

      const storyPayload: Record<string, unknown> = {
        authorId: firebaseUser.uid,
        authorName: authorName.length >= 2 ? authorName : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || userProfile?.avatarUrl || '',
        mediaType: mediaTypeStory,
        mediaUrl: mediaUrlStory,
        caption: caption.slice(0, 280),
        bgGradient: storyGradient,
        expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
        createdAt: serverTimestamp(),
      };
      if (mediaTypeStory === 'video') {
        storyPayload.videoDurationSec = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(1, storyVideoDuration));
      }

      await addDoc(collection(db, 'stories'), storyPayload);
      clearStoryDraft();
      setShowStoryCreator(false);
      showToast('ok', 'Story posted for 24 hours.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not post story.');
    } finally {
      setSavingStory(false);
    }
  };

  const handleDeleteStory = async (story: StoryItem) => {
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      setActiveStory(null);
      showToast('ok', 'Story deleted.');
    } catch {
      showToast('err', 'Could not delete story.');
    }
  };

  const handleToggleLike = async (post: SocialPost, chosenReaction?: ReactionType) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    setReactionPickerPostId(null);
    setAnimatingLikeId(post.id);
    window.setTimeout(() => setAnimatingLikeId((prev) => (prev === post.id ? null : prev)), 360);

    const likeRef = doc(db, 'post_likes', `${post.id}_${firebaseUser.uid}`);
    const postRef = doc(db, 'social_posts', post.id);
    const wasLiked = likedPostIds.has(post.id);
    const prevReaction = reactionByPost[post.id] || 'like';
    try {
      if (chosenReaction && wasLiked && prevReaction !== chosenReaction) {
        // Switching reaction without altering total reaction count
        await updateDoc(likeRef, { reaction: chosenReaction });
        return;
      }
      const nextReaction: ReactionType = chosenReaction || 'like';
      await runTransaction(db, async (tx) => {
        const lSnap = await tx.get(likeRef);
        const pSnap = await tx.get(postRef);
        if (!pSnap.exists()) return;
        const count = Number(pSnap.data().likesCount || 0);
        if (lSnap.exists()) {
          tx.delete(likeRef);
          tx.update(postRef, { likesCount: Math.max(0, count - 1), updatedAt: serverTimestamp() });
        } else {
          tx.set(likeRef, {
            postId: post.id,
            userId: firebaseUser.uid,
            reaction: nextReaction,
            createdAt: serverTimestamp(),
          });
          tx.update(postRef, { likesCount: count + 1, updatedAt: serverTimestamp() });
        }
      });
      if (!wasLiked && post.authorId !== firebaseUser.uid) {
        void recordOrganicPointsEvent({
          recipientUid: post.authorId,
          actorUid: firebaseUser.uid,
          relatedPostId: post.id,
          eventType: 'like_received',
          deterministicEventId: `like_${post.id}_${firebaseUser.uid}`,
          pointsAwarded: 1,
        });
      }
    } catch {
      showToast('err', 'Could not update reaction right now.');
    }
  };

  const handleToggleSave = async (post: SocialPost) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const saveRef = doc(db, 'saved_posts', `${post.id}_${firebaseUser.uid}`);
    const isSaved = savedPostIds.has(post.id);
    try {
      if (isSaved) {
        await deleteDoc(saveRef);
        showToast('ok', 'Removed from Saved Posts.');
      } else {
        await setDoc(saveRef, {
          postId: post.id,
          userId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        showToast('ok', 'Post saved to your collection.');
      }
    } catch {
      showToast('err', 'Could not update saved posts.');
    }
  };

  const handleAddComment = async (post: SocialPost) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const text = commentInput.trim();
    if (!text) return;
    setSubmittingComment(true);
    try {
      const name = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);

      const commentPayload: Record<string, unknown> = {
        postId: post.id,
        authorId: firebaseUser.uid,
        authorName: name.length >= 2 ? name : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || userProfile?.avatarUrl || '',
        content: text.slice(0, 600),
        createdAt: serverTimestamp(),
      };
      if (replyTo && replyTo.postId === post.id) {
        commentPayload.parentCommentId = replyTo.commentId;
        commentPayload.replyToName = replyTo.name;
      }

      const commentRef = await addDoc(collection(db, 'post_comments'), commentPayload);
      await updateDoc(doc(db, 'social_posts', post.id), {
        commentsCount: (post.commentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      if (post.authorId !== firebaseUser.uid) {
        void recordOrganicPointsEvent({
          recipientUid: post.authorId,
          actorUid: firebaseUser.uid,
          relatedPostId: post.id,
          eventType: 'comment_received',
          deterministicEventId: `comment_${commentRef.id}`,
          pointsAwarded: 2,
        });
      }
      setCommentInput('');
      setReplyTo(null);
    } catch {
      showToast('err', 'Could not post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleShare = async (post: SocialPost) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${post.authorName} on Cashbook: ${window.location.origin}/#home`);
      }
      if (firebaseUser) {
        await updateDoc(doc(db, 'social_posts', post.id), {
          sharesCount: (post.sharesCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        if (post.authorId !== firebaseUser.uid) {
          void recordOrganicPointsEvent({
            recipientUid: post.authorId,
            actorUid: firebaseUser.uid,
            relatedPostId: post.id,
            eventType: 'share_received',
            deterministicEventId: `share_${post.id}_${firebaseUser.uid}`,
            pointsAwarded: 3,
          });
        }
      }
      showToast('ok', 'Post link copied to clipboard.');
    } catch {
      showToast('err', 'Copy failed. Use your browser address bar.');
    }
  };

  const handleToggleFollow = async (target: PublicProfile) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const followRef = doc(db, 'user_follows', `${firebaseUser.uid}_${target.uid}`);
    const already = followingIds.has(target.uid);
    try {
      if (already) {
        await deleteDoc(followRef);
        await updateDoc(doc(db, 'public_profiles', target.uid), {
          followersCount: Math.max(0, (target.followersCount || 0) - 1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        await setDoc(followRef, {
          followerId: firebaseUser.uid,
          followingId: target.uid,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'public_profiles', target.uid), {
          followersCount: (target.followersCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch {
      showToast('err', 'Could not update follow status.');
    }
  };

  const handleBlockUser = async (targetUid: string) => {
    if (!firebaseUser || targetUid === firebaseUser.uid) return;
    await setDoc(doc(db, 'user_relations', `${firebaseUser.uid}_${targetUid}`), {
      ownerUid: firebaseUser.uid,
      targetUid,
      blocked: true,
      muted: true,
      updatedAt: serverTimestamp(),
    });
    showToast('ok', 'User blocked and hidden from your feed.');
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !reportTarget) return;
    setSubmittingReport(true);
    try {
      await addDoc(collection(db, 'social_reports'), {
        reporterUid: firebaseUser.uid,
        targetType: 'post',
        targetId: reportTarget.id,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 600),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportTarget(null);
      setReportDetails('');
      showToast('ok', 'Report submitted to Cashbook moderation.');
    } catch {
      showToast('err', 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const visiblePosts = useMemo(() => {
    return posts.filter((p) => {
      if (p.status !== 'active' && !isAdmin && p.authorId !== firebaseUser?.uid) return false;
      const rel = relations[p.authorId];
      if (rel?.blocked || rel?.muted) return false;
      if (
        p.visibility === 'followers' &&
        p.authorId !== firebaseUser?.uid &&
        !isAdmin &&
        !followingIds.has(p.authorId)
      ) {
        return false;
      }
      if (feedMode === 'saved' && !savedPostIds.has(p.id)) return false;
      return true;
    });
  }, [posts, relations, firebaseUser, isAdmin, followingIds, feedMode, savedPostIds]);

  const suggestedFriends = useMemo(
    () =>
      members
        .filter((m) => m.uid !== firebaseUser?.uid && !relations[m.uid]?.blocked)
        .slice(0, 5),
    [members, firebaseUser, relations]
  );

  const featuredPrizes = useMemo(
    () => prizes.filter((p) => p.isActive !== false).slice(0, 3),
    [prizes]
  );

  const activeMethodsCount = paymentMethods.filter((m) => m.enabled).length;

  const myDisplayName =
    myPublicProfile?.displayName ||
    userProfile?.fullName ||
    firebaseUser?.displayName ||
    'Member';
  const myAvatar = myPublicProfile?.avatarUrl || userProfile?.avatarUrl || firebaseUser?.photoURL || '';

  const findAuthorProfile = (authorId: string, name: string, avatar: string, city: string): PublicProfile =>
    members.find((m) => m.uid === authorId) || {
      uid: authorId,
      displayName: name,
      handle: safeHandle(name, authorId),
      bio: '',
      city,
      avatarUrl: avatar,
      isVerifiedMember: false,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      profileVisibility: 'public',
      messagePrivacy: 'everyone',
    };

  const renderPostImages = (post: SocialPost) => {
    const imgs =
      post.mediaUrls && post.mediaUrls.length > 0
        ? post.mediaUrls.slice(0, 4)
        : post.mediaUrl
          ? [post.mediaUrl]
          : [];
    if (imgs.length === 0) return null;

    if (imgs.length === 1) {
      return (
        <button
          type="button"
          onClick={() => setLightboxUrl(imgs[0])}
          className="block w-full overflow-hidden rounded-xl border border-[#E4E6EB] dark:border-[#3E4042] bg-[#F0F2F5] dark:bg-[#18191A] cursor-pointer"
        >
          <img
            src={imgs[0]}
            alt="Post attachment"
            loading="lazy"
            className="w-full max-h-[480px] object-cover hover:opacity-95 transition-opacity"
          />
        </button>
      );
    }

    return (
      <div
        className={`grid gap-1.5 rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] ${
          imgs.length === 2 ? 'grid-cols-2' : 'grid-cols-2'
        }`}
      >
        {imgs.map((url, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setLightboxUrl(url)}
            className={`relative overflow-hidden bg-[#F0F2F5] dark:bg-[#18191A] cursor-pointer ${
              imgs.length === 3 && idx === 0 ? 'col-span-2 aspect-[16/9]' : 'aspect-square'
            }`}
          >
            <img
              src={url}
              alt={`Attachment ${idx + 1}`}
              loading="lazy"
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
            />
          </button>
        ))}
      </div>
    );
  };

  return (
    <div id="top" className="max-w-[1440px] mx-auto px-2.5 sm:px-4 lg:px-5 py-4 sm:py-5 cb-fade-in">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT SIDEBAR — Facebook-style Profile & Shortcuts */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-3 sticky top-[72px]">
          <div className="cb-card p-2 space-y-1">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors text-left cursor-pointer"
              >
                {myAvatar ? (
                  <img
                    src={myAvatar}
                    alt={myDisplayName}
                    className="w-10 h-10 rounded-full object-cover border border-[#0F172A]/[0.08] dark:border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#0E8FA8] to-[#129E86] text-white force-white flex items-center justify-center font-bold text-sm shrink-0">
                    {myDisplayName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <p className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate">
                      {myDisplayName}
                    </p>
                    {(myPublicProfile?.isOfficial || myPublicProfile?.isVerifiedMember) && (
                      <VerifiedBadge
                        variant={myPublicProfile?.isOfficial ? 'official' : 'verified'}
                        size="sm"
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-[#5E6673] dark:text-[#A6B0BE] truncate">
                    {myPublicProfile?.city || userProfile?.city || 'Swabi, KPK'}
                  </p>
                </div>
              </button>
            ) : (
              <div className="p-3 space-y-2.5">
                <p className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9]">
                  Welcome to Cashbook
                </p>
                <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed">
                  Connect with friends, share photos, videos &amp; stories, and explore verified prizes.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('auth', 'login')}
                  className="cb-glacier-btn w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Log In or Sign Up
                </button>
              </div>
            )}

            <div className="border-t border-[#0F172A]/[0.06] dark:border-white/10 my-1 pt-1 space-y-0.5">
              {[
                { label: 'Reels', icon: Clapperboard, view: 'reels' as AppView, color: 'text-[#D94E6A]' },
                { label: 'Friends & People', icon: Users, view: 'social' as AppView, sec: 'members', color: 'text-[#129E86]' },
                { label: 'Prizes', icon: Gift, view: 'prizes' as AppView, color: 'text-[#C98622]' },
                { label: 'Messages', icon: MessageCircle, view: 'messages' as AppView, color: 'text-[#0E8FA8]' },
                { label: 'Support & Help', icon: LifeBuoy, view: 'prizes' as AppView, sec: 'support', color: 'text-[#4F6B88]' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onNavigate(item.view, item.sec)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold text-[#111318] dark:text-[#F4F6F9] hover:bg-[#F2F4F8] dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#F3F5F8] dark:bg-white/10 border border-[#0F172A]/[0.05] dark:border-white/10 flex items-center justify-center shrink-0">
                      <Icon className={`w-4 h-4 ${item.color}`} />
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold text-[#0E8FA8] dark:text-[#63C8DC] bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 hover:bg-[#E2F0F6] dark:hover:bg-[#0E8FA8]/25 border border-[#0E8FA8]/15 transition-colors cursor-pointer mt-1"
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>Admin Dashboard</span>
                </button>
              )}
            </div>
          </div>

          {/* Support Contact Card */}
          <div className="cb-card p-4 space-y-2.5 text-xs text-[#5E6673] dark:text-[#A6B0BE]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#111318] dark:text-[#F4F6F9]">
              Official Support
            </p>
            <a
              href={`https://wa.me/${CONTACT_INFO.whatsappDigits}?text=Assalam-o-Alaikum%2C%20I%20need%20help%20with%20Cashbook.`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 hover:text-[#111318] dark:hover:text-white transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#129E86] shrink-0" />
              <span className="font-mono">{CONTACT_INFO.whatsappDisplay}</span>
            </a>
            <a href={`tel:${CONTACT_INFO.additionalPhoneRaw}`} className="flex items-center gap-2 hover:text-[#111318] dark:hover:text-white">
              <Phone className="w-3.5 h-3.5 text-[#0E8FA8] shrink-0" />
              <span className="font-mono">{CONTACT_INFO.additionalPhoneDisplay}</span>
            </a>
            <a href={`mailto:${CONTACT_INFO.email}`} className="flex items-center gap-2 hover:text-[#111318] dark:hover:text-white break-all">
              <Mail className="w-3.5 h-3.5 text-[#4F6B88] shrink-0" />
              <span className="font-mono text-[11px]">{CONTACT_INFO.email}</span>
            </a>
            <p className="text-[11px] pt-2 border-t border-[#0F172A]/[0.06] dark:border-white/10">
              {siteSettings.businessLocation}
            </p>
          </div>
        </aside>

        {/* CENTER COLUMN — Stories + Post Composer + News Feed */}
        <section className="lg:col-span-6 space-y-4 min-w-0">
          {toast && (
            <div
              role="status"
              className={`cb-card px-4 py-2.5 flex items-center gap-2 text-xs font-medium cb-fade-in ${
                toast.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/12 text-rose-700 dark:text-rose-200'
              }`}
            >
              {toast.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          {/* Stories Carousel — Apple Liquid Glass */}
          <div className="cb-chrome-card rounded-[24px]">
            <div className="grid grid-cols-2 border-b border-[#0F172A]/[0.06] dark:border-white/10 px-2 pt-1">
              <div className="relative flex items-center justify-center gap-2 py-2.5 text-sm font-bold text-[#111318] dark:text-white">
                <Sparkles className="w-4 h-4 text-[#0E8FA8]" />
                <span>Stories</span>
                <span className="cb-glacier-indicator absolute bottom-0 inset-x-4 h-[3px] rounded-full" />
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reels')}
                className="flex items-center justify-center gap-2 py-2.5 rounded-t-xl text-sm font-semibold text-[#5E6673] dark:text-[#A6B0BE] hover:bg-[#F2F5F9]/80 dark:hover:bg-white/5 hover:text-[#111318] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Clapperboard className="w-4 h-4 text-[#D94E6A]" />
                <span>Reels</span>
              </button>
            </div>
            <div className="p-3">
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
                {/* Create Story Card — Bright Frosted Glacier */}
                <button
                  type="button"
                  onClick={() => (firebaseUser ? setShowStoryCreator(true) : onNavigate('auth'))}
                  className="relative w-[108px] sm:w-[116px] h-[170px] rounded-2xl overflow-hidden shrink-0 border border-[#0F172A]/[0.08] dark:border-white/15 bg-[linear-gradient(180deg,#FFFFFF_0%,#F3F6FA_100%)] dark:bg-[#232730] flex flex-col group cursor-pointer shadow-[0_6px_18px_rgba(15,23,42,0.05)]"
                >
                  <div className="flex-1 w-full overflow-hidden bg-[radial-gradient(6rem_6rem_at_50%_40%,rgba(206,236,247,0.7),rgba(242,245,249,0.95))] dark:bg-[#1B1F27] flex items-center justify-center">
                    {myAvatar ? (
                      <img
                        src={myAvatar}
                        alt=""
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <span className="w-14 h-14 rounded-full bg-white/95 dark:bg-white/15 border border-[#0F172A]/[0.08] shadow-sm flex items-center justify-center text-xl font-extrabold text-[#111318] dark:text-white">
                        {myDisplayName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="relative bg-white/95 dark:bg-[#1E222A] pt-5 pb-2.5 px-1 text-center border-t border-[#0F172A]/[0.05] dark:border-white/10">
                    <span className="cb-glacier-btn absolute -top-4 left-1/2 -translate-x-1/2 w-8 h-8 rounded-full ring-[3px] ring-white dark:ring-[#1E222A] flex items-center justify-center text-[#0E8FA8] group-hover:scale-105 transition-transform">
                      <Plus className="w-4 h-4" strokeWidth={2.5} />
                    </span>
                    <span className="text-[11px] font-bold text-[#111318] dark:text-[#F4F6F9]">
                      Create story
                    </span>
                  </div>
                </button>

                {stories.map((story) => (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => setActiveStory(story)}
                    className={`relative w-[108px] sm:w-[116px] h-[170px] rounded-2xl overflow-hidden shrink-0 cursor-pointer group bg-gradient-to-br ${story.bgGradient} shadow-[0_6px_18px_rgba(15,23,42,0.08)]`}
                  >
                    {story.mediaType === 'image' && story.mediaUrl ? (
                      <img
                        src={story.mediaUrl}
                        alt={story.authorName}
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : story.mediaType === 'video' && story.mediaUrl ? (
                      <>
                        <video
                          src={story.mediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/18">
                          <span className="w-9 h-9 rounded-full bg-white/90 text-[#111318] flex items-center justify-center shadow">
                            <Play className="w-4 h-4 fill-[#111318] ml-0.5" />
                          </span>
                        </span>
                      </>
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center p-2.5 text-center">
                        <p className="text-[11px] font-bold text-white force-white leading-snug line-clamp-4 font-emoji">
                          {story.caption}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/62 via-transparent to-black/12" />
                    <div className="absolute top-2.5 left-2.5 w-9 h-9 rounded-full ring-[2.5px] ring-white/90 overflow-hidden bg-white flex items-center justify-center text-xs font-bold text-[#0E8FA8] shadow">
                      {story.authorAvatar ? (
                        <img src={story.authorAvatar} alt="" className="w-full h-full object-cover" />
                      ) : (
                        story.authorName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <p className="absolute bottom-2 inset-x-2 text-[11px] font-semibold text-white force-white truncate text-left">
                      {story.authorName}
                    </p>
                  </button>
                ))}

                {stories.length === 0 && (
                  <div className="flex-1 min-w-[190px] h-[170px] rounded-2xl border border-dashed border-[#0F172A]/[0.12] dark:border-white/15 bg-[radial-gradient(12rem_9rem_at_25%_20%,rgba(220,242,250,0.45),transparent_70%),radial-gradient(12rem_9rem_at_85%_85%,rgba(232,247,242,0.45),transparent_70%),rgba(248,250,252,0.85)] dark:bg-white/[0.04] flex flex-col items-center justify-center p-4 text-center">
                    <span className="w-10 h-10 rounded-2xl bg-white dark:bg-white/10 border border-[#0F172A]/[0.07] shadow-xs flex items-center justify-center mb-2">
                      <Sparkles className="w-5 h-5 text-[#0E8FA8]" />
                    </span>
                    <p className="text-xs font-bold text-[#111318] dark:text-[#F4F6F9]">
                      Share a photo or video story
                    </p>
                    <p className="text-[11px] text-[#5E6673] dark:text-[#A6B0BE] mt-0.5">
                      Visible to friends for 24 hours
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Saved Posts Mode Banner */}
          {feedMode === 'saved' && (
            <div className="cb-chrome-card rounded-2xl px-4 py-3 flex items-center justify-between gap-2 bg-[#EEF6F9]/85 dark:bg-[#0E8FA8]/15 border-[#0E8FA8]/20">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0E8FA8] dark:text-[#63C8DC]">
                <Bookmark className="w-4 h-4 fill-current" />
                <span>Saved Posts ({savedPostIds.size})</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedMode('all')}
                className="text-xs font-semibold text-[#111318] dark:text-[#F4F6F9] hover:underline cursor-pointer"
              >
                Back to Feed
              </button>
            </div>
          )}

          {/* Create Post Composer — Apple Liquid Glass */}
          <form
            ref={composerCardRef}
            onSubmit={handlePublishPost}
            className={`cb-chrome-card rounded-[24px] p-4 sm:p-5 space-y-3.5 relative ${
              audienceMenuOpen ? 'z-40' : 'z-20 focus-within:z-30'
            }`}
          >
            <div className="flex items-start gap-3">
              {myAvatar ? (
                <img
                  src={myAvatar}
                  alt={myDisplayName}
                  className="w-11 h-11 rounded-full object-cover border border-[#0F172A]/[0.08] dark:border-white/15 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0E8FA8] to-[#129E86] text-white force-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
                  {myDisplayName.charAt(0).toUpperCase()}
                </div>
              )}
              <textarea
                ref={composerTextRef}
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                onFocus={() => {
                  if (!firebaseUser) onNavigate('auth');
                }}
                placeholder={
                  firebaseUser
                    ? `What's on your mind, ${myDisplayName.split(' ')[0]}?`
                    : "Sign in to share updates, photos, videos, or voice notes..."
                }
                rows={2}
                maxLength={1500}
                className="w-full min-h-[56px] rounded-2xl bg-[#F4F6F9] dark:bg-white/[0.08] border border-[#0F172A]/[0.07] dark:border-white/10 px-4 py-3 text-[15px] leading-relaxed text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#6E7887] dark:placeholder:text-[#9CA7B8] focus:outline-none focus:bg-white dark:focus:bg-white/[0.12] focus:ring-2 focus:ring-[#0E8FA8]/25 focus:border-[#0E8FA8]/40 resize-none font-emoji transition-colors"
              />
            </div>

            {/* Multiple Image Previews */}
            {mediaType === 'image' && imageDataUrls.length > 0 && (
              <div className="grid grid-cols-2 gap-2 relative">
                {imageDataUrls.map((url, idx) => (
                  <div key={idx} className="relative rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] aspect-[4/3] bg-[#F0F2F5] dark:bg-[#18191A]">
                    <img src={url} alt={`Selected ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => {
                        const next = imageDataUrls.filter((_, i) => i !== idx);
                        setImageDataUrls(next);
                        if (next.length === 0) setMediaType('none');
                      }}
                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/65 text-white force-white cursor-pointer"
                      aria-label="Remove photo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Video Preview */}
            {mediaType === 'video' && videoPreviewUrl && (
              <div className="relative rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-black">
                <video src={videoPreviewUrl} controls className="w-full max-h-72" />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-[11px] font-mono text-white force-white">
                  {formatDurationSec(videoDurationSec)} / 1:00
                </span>
                <button
                  type="button"
                  onClick={clearComposerMedia}
                  className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white force-white cursor-pointer"
                  aria-label="Remove video"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Active Voice Recording Indicator */}
            {isRecording && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                  Recording voice note... {formatDurationSec(recordSeconds)} / 1:00
                </div>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white force-white text-xs font-semibold cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-white" />
                  Stop
                </button>
              </div>
            )}

            {/* Recorded Voice Note Preview */}
            {mediaType === 'voice' && voicePreviewUrl && !isRecording && (
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20">
                <audio src={voicePreviewUrl} controls className="flex-1 h-9" />
                <span className="text-[11px] font-mono text-[#0E8FA8] dark:text-[#63C8DC] shrink-0">
                  {formatDurationSec(voiceDurationSec)}
                </span>
                <button
                  type="button"
                  onClick={clearComposerMedia}
                  className="p-1.5 rounded-full hover:bg-black/10 text-[#5E6673] dark:text-[#A6B0BE] cursor-pointer"
                  aria-label="Remove voice recording"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {composerErr && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{composerErr}</p>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-[#0F172A]/[0.07] dark:border-white/10">
              <div className="flex items-center flex-wrap gap-1">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleSelectImages(e.target.files)}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const dur = await getValidatedVideoDuration(f);
                      clearComposerMedia();
                      setMediaType('video');
                      setVideoFile(f);
                      setVideoDurationSec(dur);
                      setVideoPreviewUrl(URL.createObjectURL(f));
                    } catch (err) {
                      setComposerErr(err instanceof Error ? err.message : 'Invalid video.');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => (firebaseUser ? imageInputRef.current?.click() : onNavigate('auth'))}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-[#ECF7F5] dark:hover:bg-white/10 text-[13px] font-semibold text-[#111318] dark:text-[#E8ECF2] cursor-pointer transition-all active:scale-95"
                >
                  <ImageIcon className="w-[19px] h-[19px] text-[#129E86] shrink-0" strokeWidth={2.1} />
                  <span>Photo{imageDataUrls.length > 0 ? ` (${imageDataUrls.length}/${MAX_POST_IMAGES})` : ''}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (firebaseUser ? videoInputRef.current?.click() : onNavigate('auth'))}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-[#FDF0F3] dark:hover:bg-white/10 text-[13px] font-semibold text-[#111318] dark:text-[#E8ECF2] cursor-pointer transition-all active:scale-95"
                >
                  <Video className="w-[19px] h-[19px] text-[#D94E6A] shrink-0" strokeWidth={2.1} />
                  <span className="hidden sm:inline">Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => (firebaseUser ? setCameraTarget('post') : onNavigate('auth'))}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-[#EEF6FA] dark:hover:bg-white/10 text-[13px] font-semibold text-[#111318] dark:text-[#E8ECF2] cursor-pointer transition-all active:scale-95"
                  aria-label="Open camera"
                >
                  <Camera className="w-[19px] h-[19px] text-[#0E8FA8] shrink-0" strokeWidth={2.1} />
                  <span className="hidden sm:inline">Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => (isRecording ? stopRecording() : void startVoiceRecording())}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-semibold cursor-pointer transition-all active:scale-95 ${
                    isRecording
                      ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      : 'hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-[#111318] dark:text-[#E8ECF2]'
                  }`}
                >
                  <Mic className={`w-[19px] h-[19px] shrink-0 ${isRecording ? 'text-rose-500' : 'text-[#4F6B88] dark:text-[#8FB0CE]'}`} strokeWidth={2.1} />
                  <span className="hidden sm:inline">{isRecording ? 'Stop' : 'Voice'}</span>
                </button>
                <EmojiPickerButton
                  size="md"
                  direction="down"
                  align="left"
                  label="Emoji"
                  onSelect={(emoji) => {
                    if (!firebaseUser) {
                      onNavigate('auth');
                      return;
                    }
                    setPostText((prev) => `${prev}${emoji}`);
                  }}
                />
              </div>

              <div className="flex items-center justify-end gap-2 shrink-0">
                {/* Custom Apple Liquid Glass Audience Dropdown */}
                <div className="relative" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setAudienceMenuOpen((prev) => !prev)}
                    aria-label="Select post audience"
                    aria-expanded={audienceMenuOpen}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F3F5F8] hover:bg-[#E9EDF3] dark:bg-white/10 dark:hover:bg-white/15 border border-[#0F172A]/[0.07] dark:border-white/10 text-xs font-semibold text-[#111318] dark:text-[#F4F6F9] cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                  >
                    {postVisibility === 'public' ? (
                      <Globe className="w-3.5 h-3.5 text-[#0E8FA8] dark:text-[#63C8DC]" strokeWidth={2.2} />
                    ) : (
                      <Users className="w-3.5 h-3.5 text-[#129E86] dark:text-[#5FD4BC]" strokeWidth={2.2} />
                    )}
                    <span>{postVisibility === 'public' ? 'Public' : 'Followers'}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-[#5E6673] transition-transform ${audienceMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {audienceMenuOpen && (
                    <div className="cb-popover cb-modal-in absolute right-0 top-full mt-2 w-48 rounded-2xl p-1.5 z-50 space-y-0.5">
                      {(
                        [
                          { id: 'public' as const, label: 'Public', desc: 'Anyone on Cashbook', icon: Globe },
                          { id: 'followers' as const, label: 'Followers', desc: 'People following you', icon: Users },
                        ]
                      ).map((opt) => {
                        const OptIcon = opt.icon;
                        const active = postVisibility === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setPostVisibility(opt.id);
                              setAudienceMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#EEF6FA] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC]'
                                : 'hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-[#111318] dark:text-[#F4F6F9]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <OptIcon className="w-4 h-4 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold leading-tight">{opt.label}</p>
                                <p className="text-[10.5px] text-[#5E6673] dark:text-[#A6B0BE] truncate">
                                  {opt.desc}
                                </p>
                              </div>
                            </div>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={publishing || isRecording}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-[#0E8FA8] to-[#129E86] hover:from-[#0A7A90] hover:to-[#0F8974] text-white force-white text-[13px] font-bold shadow-[0_6px_16px_rgba(14,143,168,0.26)] cursor-pointer transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" strokeWidth={2.2} />}
                  <span>{publishing ? 'Posting...' : 'Post'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Feed Skeleton Loaders */}
          {loadingPosts ? (
            <div className="space-y-4">
              {[0, 1].map((i) => (
                <div key={i} className="cb-card p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full cb-skeleton" />
                    <div className="space-y-2 flex-1">
                      <div className="h-3 w-36 rounded cb-skeleton" />
                      <div className="h-2.5 w-24 rounded cb-skeleton" />
                    </div>
                  </div>
                  <div className="h-3 w-full rounded cb-skeleton" />
                  <div className="h-3 w-4/5 rounded cb-skeleton" />
                  <div className="h-44 w-full rounded-xl cb-skeleton" />
                </div>
              ))}
            </div>
          ) : visiblePosts.length === 0 ? (
            <div className="cb-chrome-card rounded-[24px] p-12 text-center space-y-2">
              {feedMode === 'saved' ? (
                <>
                  <Bookmark className="w-9 h-9 text-[#0E8FA8] mx-auto" />
                  <h3 className="text-base font-bold text-[#111318] dark:text-[#F4F6F9]">
                    No saved posts yet
                  </h3>
                  <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                    Tap Save on any post in your feed to bookmark it here for later.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFeedMode('all')}
                    className="mt-2 cb-glacier-btn px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Back to Feed
                  </button>
                </>
              ) : (
                <>
                  <Sparkles className="w-9 h-9 text-[#0E8FA8] mx-auto" />
                  <h3 className="text-base font-bold text-[#111318] dark:text-[#F4F6F9]">
                    Your News Feed is ready
                  </h3>
                  <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                    Be the first to share a post, photo, video, or voice note with friends on Cashbook.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visiblePosts.map((post) => {
                const isOwn = firebaseUser?.uid === post.authorId;
                const liked = likedPostIds.has(post.id);
                const following = followingIds.has(post.authorId);
                const commentsOpen = openCommentsPostId === post.id;
                const comments = commentsByPost[post.id] || [];

                return (
                  <article
                    key={post.id}
                    className={`cb-card cb-card-hover relative ${
                      openMenuPostId === post.id || reactionPickerPostId === post.id ? 'z-30' : 'z-0'
                    }`}
                  >
                    {/* Post Header */}
                    <div className="px-4 pt-4 pb-2.5 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(post.authorId)}
                          className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/35 cursor-pointer"
                          aria-label={`View ${post.authorName}'s profile`}
                        >
                          {post.authorAvatar ? (
                            <img
                              src={post.authorAvatar}
                              alt={post.authorName}
                              className="w-10 h-10 rounded-full object-cover border border-[#0F172A]/[0.08] dark:border-white/15 hover:opacity-90 transition-opacity"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] flex items-center justify-center font-bold text-sm">
                              {post.authorName.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenProfile?.(post.authorId)}
                              className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate hover:underline cursor-pointer text-left"
                            >
                              {post.authorName}
                            </button>
                            {(() => {
                              const ap = members.find((m) => m.uid === post.authorId);
                              const showOfficial = Boolean(ap?.isOfficial);
                              const showVerified = Boolean(ap?.isVerifiedMember || post.authorVerified);
                              return (showOfficial || showVerified) ? (
                                <VerifiedBadge variant={showOfficial ? 'official' : 'verified'} size="sm" />
                              ) : null;
                            })()}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-[#5E6673] dark:text-[#A6B0BE]">
                            <span>{formatRelativeTime(post.createdAt)}</span>
                            <span>·</span>
                            <MapPin className="w-3 h-3" />
                            <span className="truncate">{post.authorCity}</span>
                            <span>·</span>
                            {post.visibility === 'followers' ? (
                              <Lock className="w-3 h-3" aria-label="Followers only" />
                            ) : (
                              <Globe className="w-3 h-3" aria-label="Public" />
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 relative">
                        {firebaseUser && !isOwn && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleFollow(
                                findAuthorProfile(post.authorId, post.authorName, post.authorAvatar, post.authorCity)
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors ${
                              following
                                ? 'bg-[#F2F4F8] dark:bg-white/10 text-[#111318] dark:text-[#F4F6F9]'
                                : 'bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] border border-[#0E8FA8]/15 hover:bg-[#E2F0F6]'
                            }`}
                          >
                            {following ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                            <span className="hidden sm:inline">{following ? 'Following' : 'Follow'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuPostId((curr) => (curr === post.id ? null : post.id));
                          }}
                          className="w-9 h-9 rounded-full hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-[#5E6673] dark:text-[#A6B0BE] flex items-center justify-center cursor-pointer transition-colors"
                          aria-label="Post options"
                        >
                          <MoreHorizontal className="w-5 h-5" />
                        </button>

                        {openMenuPostId === post.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="cb-popover cb-modal-in absolute right-0 top-10 w-52 rounded-2xl p-1.5 z-30 space-y-0.5 text-xs font-semibold"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuPostId(null);
                                void handleToggleSave(post);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-left cursor-pointer"
                            >
                              <Bookmark
                                className={`w-4 h-4 ${
                                  savedPostIds.has(post.id) ? 'fill-[#0E8FA8] text-[#0E8FA8]' : ''
                                }`}
                              />
                              {savedPostIds.has(post.id) ? 'Unsave post' : 'Save post'}
                            </button>
                            {firebaseUser && !isOwn && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  onStartMessage(
                                    findAuthorProfile(post.authorId, post.authorName, post.authorAvatar, post.authorCity)
                                  );
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left cursor-pointer"
                              >
                                <MessageCircle className="w-4 h-4" />
                                Message {post.authorName.split(' ')[0]}
                              </button>
                            )}
                            {isOwn && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  setEditingPost(post);
                                  setEditText(post.content);
                                  setEditVisibility(post.visibility);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                                Edit post
                              </button>
                            )}
                            {isAdmin && post.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  void updateDoc(doc(db, 'social_posts', post.id), {
                                    status: 'hidden',
                                    updatedAt: serverTimestamp(),
                                  }).then(() => showToast('ok', 'Post hidden.'));
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-left cursor-pointer"
                              >
                                <EyeOff className="w-4 h-4" />
                                Hide post
                              </button>
                            )}
                            {(isOwn || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  void deleteDoc(doc(db, 'social_posts', post.id)).then(() =>
                                    showToast('ok', 'Post deleted.')
                                  );
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-left cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                                Delete post
                              </button>
                            )}
                            {firebaseUser && !isOwn && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuPostId(null);
                                    setReportTarget({ id: post.id, label: post.authorName });
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-left cursor-pointer"
                                >
                                  <Flag className="w-4 h-4" />
                                  Report post
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuPostId(null);
                                    void handleBlockUser(post.authorId);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-left cursor-pointer"
                                >
                                  <Ban className="w-4 h-4" />
                                  Block user
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Post Body */}
                    {post.content && (
                      <p className="px-4 pb-3 text-[15px] text-[#1C1E21] dark:text-[#E4E6EB] whitespace-pre-wrap leading-relaxed">
                        {post.content}
                      </p>
                    )}

                    {/* Post Media */}
                    {post.mediaType === 'image' && (
                      <div className="px-4 pb-3">{renderPostImages(post)}</div>
                    )}
                    {post.mediaType === 'video' && post.mediaUrl && (
                      <div className="px-4 pb-3">
                        <div className="relative rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-black">
                          <video src={post.mediaUrl} controls preload="metadata" className="w-full max-h-[460px]" />
                        </div>
                      </div>
                    )}
                    {post.mediaType === 'voice' && post.mediaUrl && (
                      <div className="px-4 pb-3">
                        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20">
                          <Mic className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0" />
                          <audio src={post.mediaUrl} controls preload="metadata" className="flex-1 h-9" />
                          {post.mediaDurationSec ? (
                            <span className="text-[11px] font-mono text-[#0E8FA8] dark:text-[#63C8DC]">
                              {formatDurationSec(post.mediaDurationSec)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    )}

                    {/* Reaction / Counts Bar */}
                    {(post.likesCount > 0 || post.commentsCount > 0 || post.sharesCount > 0) && (
                      <div className="px-4 pb-2.5 flex items-center justify-between text-[13px] text-[#5E6673] dark:text-[#A6B0BE]">
                        <span className="inline-flex items-center gap-2">
                          {post.likesCount > 0 && (
                            <>
                              <ReactionStack
                                types={
                                  liked && reactionByPost[post.id]
                                    ? [reactionByPost[post.id], reactionByPost[post.id] === 'love' ? 'like' : 'love']
                                    : ['like', 'love']
                                }
                                size={20}
                              />
                              <span className="tabular-nums font-semibold text-[#424B5A] dark:text-[#CBD5E1]">
                                {post.likesCount}
                              </span>
                            </>
                          )}
                        </span>
                        <div className="flex items-center gap-3 tabular-nums">
                          {post.commentsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setOpenCommentsPostId((p) => (p === post.id ? null : post.id))}
                              className="hover:underline cursor-pointer"
                            >
                              {post.commentsCount} {post.commentsCount === 1 ? 'comment' : 'comments'}
                            </button>
                          )}
                          {post.sharesCount > 0 && (
                            <span>
                              {post.sharesCount} {post.sharesCount === 1 ? 'share' : 'shares'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Action Bar with High-Resolution SVG Reaction Picker & Save */}
                    <div className="relative mx-3 sm:mx-4 py-1.5 border-t border-[#0F172A]/[0.07] dark:border-white/10 flex items-center justify-between gap-0.5 sm:gap-1">
                      {(() => {
                        const myReaction = liked ? reactionByPost[post.id] || 'like' : null;
                        const activeMeta = myReaction ? getReactionMeta(myReaction) : null;
                        return (
                          <div
                            className="relative flex-1 flex items-center"
                            onMouseEnter={() => {
                              if (window.matchMedia('(hover: hover)').matches) {
                                setReactionPickerPostId(post.id);
                              }
                            }}
                            onMouseLeave={() => {
                              if (window.matchMedia('(hover: hover)').matches) {
                                setReactionPickerPostId((curr) => (curr === post.id ? null : curr));
                              }
                            }}
                          >
                            {reactionPickerPostId === post.id && (
                              <div className="absolute bottom-full left-0 pb-2.5 z-40">
                                <ReactionPickerBar
                                  selected={myReaction}
                                  onSelect={(rxId) => {
                                    void handleToggleLike(post, rxId);
                                    setReactionPickerPostId(null);
                                  }}
                                />
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleLike(post)}
                              onTouchStart={() => {
                                longPressRef.current = window.setTimeout(() => {
                                  setReactionPickerPostId(post.id);
                                }, 360);
                              }}
                              onTouchEnd={() => {
                                if (longPressRef.current) {
                                  window.clearTimeout(longPressRef.current);
                                  longPressRef.current = null;
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setReactionPickerPostId((curr) => (curr === post.id ? null : post.id));
                              }}
                              className={`flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-[13px] font-semibold cursor-pointer transition-all active:scale-95 ${
                                activeMeta
                                  ? `${activeMeta.textClass} bg-[#F4F8FB] dark:bg-white/[0.06] hover:bg-[#EAF4F8] dark:hover:bg-white/10`
                                  : 'text-[#4F5867] dark:text-[#A6B0BE] hover:bg-[#F2F4F8] dark:hover:bg-white/10'
                              }`}
                            >
                              {activeMeta ? (
                                <ReactionIcon
                                  type={activeMeta.id}
                                  size={22}
                                  className={animatingLikeId === post.id ? 'cb-like-pop' : ''}
                                />
                              ) : (
                                <ThumbsUp
                                  className={`w-[19px] h-[19px] ${
                                    animatingLikeId === post.id ? 'cb-like-pop' : ''
                                  }`}
                                  strokeWidth={2}
                                />
                              )}
                              <span className="whitespace-nowrap">{activeMeta ? activeMeta.label : 'Like'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReactionPickerPostId((curr) => (curr === post.id ? null : post.id));
                              }}
                              aria-label="Choose reaction"
                              title="Choose reaction"
                              className="sm:hidden min-h-[42px] w-8 inline-flex items-center justify-center rounded-xl text-[#5E6673] hover:bg-[#F2F4F8] dark:hover:bg-white/10 cursor-pointer shrink-0"
                            >
                              <SmilePlus className="w-[18px] h-[18px]" strokeWidth={2} />
                            </button>
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => setOpenCommentsPostId((p) => (p === post.id ? null : post.id))}
                        className={`flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-[13px] font-semibold cursor-pointer transition-all active:scale-95 ${
                          commentsOpen
                            ? 'text-[#0E8FA8] dark:text-[#63C8DC] bg-[#EEF6F9] dark:bg-[#0E8FA8]/15'
                            : 'text-[#4F5867] dark:text-[#A6B0BE] hover:bg-[#F2F4F8] dark:hover:bg-white/10'
                        }`}
                      >
                        <MessageCircle className="w-[19px] h-[19px]" strokeWidth={2} />
                        <span className="hidden sm:inline whitespace-nowrap">Comment</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleShare(post)}
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-[13px] font-semibold text-[#4F5867] dark:text-[#A6B0BE] hover:bg-[#F2F4F8] dark:hover:bg-white/10 cursor-pointer transition-all active:scale-95"
                      >
                        <Share2 className="w-[19px] h-[19px]" strokeWidth={2} />
                        <span className="hidden sm:inline whitespace-nowrap">Share</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSave(post)}
                        className={`flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-[13px] font-semibold cursor-pointer transition-all active:scale-95 ${
                          savedPostIds.has(post.id)
                            ? 'text-[#0E8FA8] dark:text-[#63C8DC] hover:bg-[#EEF6F9] dark:hover:bg-[#0E8FA8]/15'
                            : 'text-[#4F5867] dark:text-[#A6B0BE] hover:bg-[#F2F4F8] dark:hover:bg-white/10'
                        }`}
                      >
                        <Bookmark
                          className={`w-[19px] h-[19px] ${savedPostIds.has(post.id) ? 'fill-current' : ''}`}
                          strokeWidth={2}
                        />
                        <span className="hidden sm:inline whitespace-nowrap">
                          {savedPostIds.has(post.id) ? 'Saved' : 'Save'}
                        </span>
                      </button>
                    </div>

                    {/* Comments & Threaded Replies */}
                    {commentsOpen && (
                      <div className="px-4 pt-2.5 pb-4 border-t border-[#0F172A]/[0.06] dark:border-white/10 space-y-2.5 bg-[#F8FAFC]/80 dark:bg-white/[0.02]">
                        {comments.map((c) => {
                          const isReply = Boolean(c.parentCommentId);
                          return (
                            <div
                              key={c.id}
                              className={`flex items-start gap-2 ${isReply ? 'ml-8' : ''}`}
                            >
                              <button
                                type="button"
                                onClick={() => onOpenProfile?.(c.authorId)}
                                className="shrink-0 mt-0.5 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/35 cursor-pointer"
                                aria-label={`View ${c.authorName}'s profile`}
                              >
                                {c.authorAvatar ? (
                                  <img
                                    src={c.authorAvatar}
                                    alt={c.authorName}
                                    className="w-7 h-7 rounded-full object-cover border border-[#0F172A]/[0.08] dark:border-white/15"
                                  />
                                ) : (
                                  <div className="w-7 h-7 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] text-[10px] font-bold flex items-center justify-center">
                                    {c.authorName.charAt(0).toUpperCase()}
                                  </div>
                                )}
                              </button>
                              <div className="flex-1 min-w-0">
                                <div className="inline-block max-w-full rounded-2xl bg-[#F2F4F8] dark:bg-white/10 px-3 py-2 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => onOpenProfile?.(c.authorId)}
                                    className="font-bold text-[#111318] dark:text-[#F4F6F9] hover:underline cursor-pointer"
                                  >
                                    {c.authorName}
                                  </button>
                                  {c.replyToName && (
                                    <span className="text-[#0E8FA8] dark:text-[#63C8DC] font-semibold ml-1.5">
                                      @{c.replyToName}
                                    </span>
                                  )}
                                  <p className="text-[#111318] dark:text-[#F4F6F9] mt-0.5 break-words font-emoji">
                                    {c.content}
                                  </p>
                                </div>
                                <div className="flex items-center gap-3 px-2 mt-0.5 text-[10px] font-semibold text-[#5E6673] dark:text-[#A6B0BE]">
                                  <span>{formatRelativeTime(c.createdAt)}</span>
                                  {firebaseUser && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReplyTo({
                                          postId: post.id,
                                          commentId: c.parentCommentId || c.id,
                                          name: c.authorName,
                                        })
                                      }
                                      className="inline-flex items-center gap-0.5 hover:text-[#0E8FA8] dark:hover:text-[#63C8DC] cursor-pointer"
                                    >
                                      <Reply className="w-3 h-3" />
                                      Reply
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {firebaseUser && (
                          <div className="space-y-1.5 pt-1">
                            {replyTo && replyTo.postId === post.id && (
                              <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 text-[11px] text-[#0E8FA8] dark:text-[#63C8DC]">
                                <span>
                                  Replying to <strong>{replyTo.name}</strong>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setReplyTo(null)}
                                  className="cursor-pointer hover:underline"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                            <div className="flex items-center gap-2">
                              <EmojiPickerButton
                                size="sm"
                                direction="up"
                                align="left"
                                onSelect={(emoji) => setCommentInput((prev) => `${prev}${emoji}`)}
                              />
                              <input
                                type="text"
                                value={commentInput}
                                onChange={(e) => setCommentInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    void handleAddComment(post);
                                  }
                                }}
                                placeholder={
                                  replyTo && replyTo.postId === post.id
                                    ? `Reply to ${replyTo.name}...`
                                    : 'Write a comment...'
                                }
                                className="flex-1 rounded-full bg-[#F2F4F8] dark:bg-white/10 px-4 py-2 text-xs text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#788291] dark:placeholder:text-[#9CA7B8] focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/25 font-emoji"
                              />
                              <button
                                type="button"
                                disabled={submittingComment || !commentInput.trim()}
                                onClick={() => void handleAddComment(post)}
                                className="cb-glacier-btn px-3.5 py-2 rounded-full text-xs font-semibold text-[#111318] dark:text-white cursor-pointer disabled:opacity-50"
                              >
                                Send
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT SIDEBAR — Payment Status, Featured Prizes & Contacts */}
        <aside className="lg:col-span-3 space-y-4 lg:sticky lg:top-[72px]">
          {/* Payment Methods Live Status */}
          <div className="cb-card p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#111318] dark:text-[#F4F6F9]">
                <Landmark className="w-4 h-4 text-[#0E8FA8]" />
                Payment Status
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  paymentSettings.globalFreeze
                    ? 'bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC]'
                    : 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {paymentSettings.globalFreeze ? 'Paused' : `${activeMethodsCount} Active`}
              </span>
            </div>
            <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed flex items-start gap-1.5">
              {paymentSettings.globalFreeze && (
                <PauseCircle className="w-3.5 h-3.5 text-[#0E8FA8] shrink-0 mt-0.5" />
              )}
              <span>{paymentSettings.maintenanceMessage}</span>
            </p>
            <button
              type="button"
              onClick={() => onNavigate('prizes')}
              className="cb-btn-secondary w-full py-2 rounded-xl text-xs cursor-pointer"
            >
              Explore Prizes &amp; Methods
            </button>
          </div>

          {/* Featured Prizes */}
          <div className="cb-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#5E6673] dark:text-[#A6B0BE]">
                Featured Prizes
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('prizes')}
                className="text-xs font-semibold text-[#0E8FA8] dark:text-[#63C8DC] hover:underline cursor-pointer"
              >
                See all
              </button>
            </div>
            <div className="space-y-2">
              {featuredPrizes.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPrize(p)}
                  className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[#F2F4F8] dark:hover:bg-white/10 transition-colors text-left cursor-pointer"
                >
                  <div className="w-14 h-12 rounded-lg overflow-hidden border border-[#0F172A]/[0.06] dark:border-white/10 shrink-0 bg-[#F2F4F8]">
                    <PrizeImage src={p.imageUrl} alt={p.title} category={p.category} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#111318] dark:text-[#F4F6F9] truncate">
                      {p.title}
                    </p>
                    <p className="text-[11px] font-mono font-semibold text-[#0E8FA8] dark:text-[#63C8DC] mt-0.5">
                      Entry: {formatPkr(p.entryFeePkr)}
                    </p>
                    <p className="text-[10px] text-[#5E6673] dark:text-[#A6B0BE]">
                      {formatCompactNumber(p.participantCount)}/{formatCompactNumber(p.maxParticipants)} joined
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Contacts & Suggested Friends */}
          {suggestedFriends.length > 0 && (
            <div className="cb-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#5E6673] dark:text-[#A6B0BE]">
                  People You May Know
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('social', 'members')}
                  className="text-xs font-semibold text-[#0E8FA8] dark:text-[#63C8DC] hover:underline cursor-pointer"
                >
                  See all
                </button>
              </div>
              <div className="space-y-2.5">
                {suggestedFriends.map((m) => {
                  const isF = followingIds.has(m.uid);
                  return (
                    <div key={m.uid} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(m.uid)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden border border-[#0F172A]/[0.06] dark:border-white/10">
                          {m.avatarUrl ? (
                            <img src={m.avatarUrl} alt={m.displayName} className="w-full h-full object-cover" />
                          ) : (
                            m.displayName.charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <p className="text-xs font-bold text-[#111318] dark:text-[#F4F6F9] truncate group-hover:underline">
                              {m.displayName}
                            </p>
                            {(m.isVerifiedMember || m.isOfficial) && (
                              <VerifiedBadge variant={m.isOfficial ? 'official' : 'verified'} size="xs" />
                            )}
                          </div>
                          <p className="text-[10px] text-[#5E6673] dark:text-[#A6B0BE] truncate">
                            {m.city || `@${m.handle}`}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleFollow(m)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer shrink-0 ${
                          isF ? 'cb-btn-secondary' : 'cb-glacier-btn'
                        }`}
                      >
                        {isF ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Edit Own Post Modal */}
      {editingPost && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditPost} className="cb-popover cb-modal-in w-full max-w-md rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E6EB] dark:border-[#3E4042] pb-3">
              <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Edit Post
              </h3>
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={4}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              maxLength={1500}
              className="cb-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={editVisibility}
                onChange={(e) => setEditVisibility(e.target.value as 'public' | 'followers')}
                className="cb-input rounded-lg px-3 py-2 text-xs font-medium"
              >
                <option value="public">Public</option>
                <option value="followers">Followers only</option>
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPost(null)}
                  className="cb-btn-secondary px-4 py-2 rounded-lg text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="cb-btn-primary px-4 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-55"
                >
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Create Story Modal (Text, Image, or Short Video ≤60s) */}
      {showStoryCreator && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateStory} className="cb-popover cb-modal-in w-full max-w-md rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E6EB] dark:border-[#3E4042] pb-3">
              <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Create Story
              </h3>
              <button
                type="button"
                onClick={() => {
                  clearStoryDraft();
                  setShowStoryCreator(false);
                }}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`h-48 rounded-2xl bg-gradient-to-br ${storyGradient} overflow-hidden relative flex items-center justify-center p-4`}>
              {storyVideoPreviewUrl ? (
                <video src={storyVideoPreviewUrl} controls className="w-full h-full object-cover" />
              ) : storyImageUrl ? (
                <img src={storyImageUrl} alt="Story preview" className="absolute inset-0 w-full h-full object-cover" />
              ) : (
                <p className="text-center text-base font-bold text-white force-white">
                  {storyCaption || 'Your 24h story preview...'}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={storyCaption}
                onChange={(e) => setStoryCaption(e.target.value)}
                maxLength={280}
                placeholder="Write a caption for your story..."
                className="cb-input flex-1 rounded-xl px-3.5 py-2.5 text-sm font-emoji"
              />
              <EmojiPickerButton
                size="sm"
                direction="up"
                align="right"
                onSelect={(emoji) => setStoryCaption((prev) => `${prev}${emoji}`)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {STORY_GRADIENTS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setStoryGradient(g)}
                    className={`w-6 h-6 rounded-full bg-gradient-to-br ${g} border-2 cursor-pointer transition-transform ${
                      storyGradient === g ? 'border-[#0E8FA8] scale-110 ring-2 ring-[#0E8FA8]/25' : 'border-white dark:border-[#242526]'
                    }`}
                    aria-label="Choose gradient"
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={storyFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const c = await compressImageFile(f, 800, 1200, 380000).catch(() => '');
                    if (c) {
                      setStoryVideoFile(null);
                      if (storyVideoPreviewUrl) {
                        URL.revokeObjectURL(storyVideoPreviewUrl);
                        setStoryVideoPreviewUrl('');
                      }
                      setStoryImageUrl(c);
                    }
                  }}
                />
                <input
                  ref={storyVideoRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const dur = await getValidatedVideoDuration(f);
                      setStoryImageUrl('');
                      setStoryVideoFile(f);
                      setStoryVideoDuration(dur);
                      if (storyVideoPreviewUrl) URL.revokeObjectURL(storyVideoPreviewUrl);
                      setStoryVideoPreviewUrl(URL.createObjectURL(f));
                    } catch (err) {
                      showToast('err', err instanceof Error ? err.message : 'Invalid video.');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => storyFileRef.current?.click()}
                  className="cb-btn-secondary px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                >
                  Photo
                </button>
                <button
                  type="button"
                  onClick={() => storyVideoRef.current?.click()}
                  className="cb-btn-secondary px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                >
                  Video ≤60s
                </button>
                <button
                  type="button"
                  onClick={() => setCameraTarget('story')}
                  className="cb-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0E95B8]" />
                  Camera
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={savingStory}
              className="cb-btn-primary w-full py-2.5 rounded-xl text-sm cursor-pointer disabled:opacity-60"
            >
              {savingStory ? 'Publishing...' : 'Share Story (24h)'}
            </button>
          </form>
        </div>
      )}

      {/* Story Viewer Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveStory(null)}
        >
          <div
            className={`cb-modal-in relative w-full max-w-sm h-[74vh] rounded-3xl overflow-hidden bg-gradient-to-br ${activeStory.bgGradient} shadow-2xl flex flex-col justify-between p-4`}
            onClick={(e) => e.stopPropagation()}
          >
            {activeStory.mediaType === 'image' && activeStory.mediaUrl && (
              <img
                src={activeStory.mediaUrl}
                alt={activeStory.caption}
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            {activeStory.mediaType === 'video' && activeStory.mediaUrl && (
              <video
                src={activeStory.mediaUrl}
                controls
                autoPlay
                playsInline
                className="absolute inset-0 w-full h-full object-cover bg-black"
              />
            )}
            <div className="relative z-10 flex items-center justify-between gap-2 bg-black/45 backdrop-blur-md rounded-2xl px-3 py-2">
              <button
                type="button"
                onClick={() => {
                  const uid = activeStory.authorId;
                  setActiveStory(null);
                  onOpenProfile?.(uid);
                }}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
              >
                <div className="w-8 h-8 rounded-full bg-white text-[#0E8FA8] font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                  {activeStory.authorAvatar ? (
                    <img src={activeStory.authorAvatar} alt={activeStory.authorName} className="w-full h-full object-cover" />
                  ) : (
                    activeStory.authorName.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white force-white truncate group-hover:underline">{activeStory.authorName}</p>
                  <p className="text-[10px] text-white/80 force-white flex items-center gap-1">
                    {formatRelativeTime(activeStory.createdAt)}
                    {activeStory.viewers && activeStory.authorId === firebaseUser?.uid && (
                      <>
                        <span>·</span>
                        <Eye className="w-3 h-3" />
                        {activeStory.viewers.length}
                      </>
                    )}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-1">
                {(activeStory.authorId === firebaseUser?.uid || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteStory(activeStory)}
                    className="p-1.5 rounded-full hover:bg-rose-500/80 text-white force-white cursor-pointer"
                    aria-label="Delete story"
                    title="Delete story"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStory(null)}
                  className="p-1 text-white force-white cursor-pointer"
                  aria-label="Close story"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            {activeStory.caption && (
              <div className="relative z-10 bg-black/50 backdrop-blur-md rounded-2xl p-3 text-sm text-white force-white text-center font-medium">
                {activeStory.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleSubmitReport} className="cb-popover cb-modal-in w-full max-w-md rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E6EB] dark:border-[#3E4042] pb-3">
              <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Report Post by {reportTarget.label}
              </h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="cb-input w-full rounded-xl px-3 py-2.5 text-sm"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details for moderation..."
              className="cb-input w-full rounded-xl px-3 py-2.5 text-sm resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="cb-btn-secondary px-4 py-2 rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white force-white text-xs font-semibold cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white force-white flex items-center justify-center cursor-pointer"
            aria-label="Close image"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full preview"
            className="max-w-full max-h-[88vh] rounded-xl object-contain cb-modal-in"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
      {/* Camera Capture Modal for Posts & Stories */}
      <CameraModal
        open={cameraTarget !== null}
        onClose={() => setCameraTarget(null)}
        mode="both"
        title={cameraTarget === 'story' ? 'Story Camera' : 'Post Camera'}
        onCapturePhoto={(dataUrl) => {
          if (cameraTarget === 'story') {
            setStoryVideoFile(null);
            if (storyVideoPreviewUrl) {
              URL.revokeObjectURL(storyVideoPreviewUrl);
              setStoryVideoPreviewUrl('');
            }
            setStoryImageUrl(dataUrl);
          } else {
            if (mediaType === 'video' || mediaType === 'voice') {
              clearComposerMedia();
            }
            setMediaType('image');
            setImageDataUrls((prev) => (prev.length >= MAX_POST_IMAGES ? prev : [...prev, dataUrl]));
          }
          setCameraTarget(null);
        }}
        onCaptureVideo={(file, durationSec, previewUrl) => {
          if (cameraTarget === 'story') {
            setStoryImageUrl('');
            setStoryVideoFile(file);
            setStoryVideoDuration(durationSec);
            if (storyVideoPreviewUrl) URL.revokeObjectURL(storyVideoPreviewUrl);
            setStoryVideoPreviewUrl(previewUrl);
          } else {
            clearComposerMedia();
            setMediaType('video');
            setVideoFile(file);
            setVideoDurationSec(durationSec);
            setVideoPreviewUrl(previewUrl);
          }
          setCameraTarget(null);
        }}
      />
    </div>
  );
}
