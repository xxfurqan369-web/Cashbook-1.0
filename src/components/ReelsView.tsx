import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Flag,
  Globe,
  Heart,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Reply,
  Send,
  Share2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { recordOrganicPointsEvent } from '../lib/monetization';
import {
  MAX_VIDEO_DURATION_SEC,
  formatDurationSec,
  formatRelativeTime,
  getValidatedVideoDuration,
  uploadAuthenticatedMedia,
} from '../lib/media';
import { formatCompactNumber } from '../lib/validation';
import { CameraModal } from './CameraModal';
import { VerifiedBadge } from './VerifiedBadge';
import { EmojiPickerButton } from './EmojiPicker';
import { ReactionIcon } from './Reactions';
import type {
  AppView,
  PostComment,
  PublicProfile,
  SocialPost,
  UserProfile,
  UserRelation,
} from '../types';

interface ReelsViewProps {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onStartMessage: (peer: PublicProfile) => void;
  onOpenProfile?: (uid: string) => void;
}

const REPORT_REASONS = [
  'Spam or misleading content',
  'Harassment or hate speech',
  'Scam or fraudulent promotion',
  'Inappropriate image or video',
  'Other violation',
];

const MUTE_STORAGE_KEY = 'cashbook_reels_muted_v1';

function safeHandle(name: string, uid: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  return `${base || 'member'}_${uid.slice(0, 5).toLowerCase()}`;
}

export function ReelsView({
  firebaseUser,
  userProfile,
  isAdmin,
  onNavigate,
  onStartMessage,
  onOpenProfile,
}: ReelsViewProps) {
  const [rawPosts, setRawPosts] = useState<SocialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [profilesById, setProfilesById] = useState<Record<string, PublicProfile>>({});
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [relations, setRelations] = useState<Record<string, UserRelation>>({});

  const [feedTab, setFeedTab] = useState<'for_you' | 'following'>('for_you');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(MUTE_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [pausedIds, setPausedIds] = useState<Set<string>>(new Set());
  const [tapPulse, setTapPulse] = useState<{ id: string; kind: 'play' | 'pause' } | null>(null);
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [animatingLikeId, setAnimatingLikeId] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [expandedCaptionIds, setExpandedCaptionIds] = useState<Set<string>>(new Set());

  // Comments bottom-sheet drawer
  const [commentsReel, setCommentsReel] = useState<SocialPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<{ commentId: string; name: string } | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Upload reel modal
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState('');
  const [uploadDurationSec, setUploadDurationSec] = useState(0);
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadVisibility, setUploadVisibility] = useState<'public' | 'followers'>('public');
  const [uploadErr, setUploadErr] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Report modal
  const [reportTarget, setReportTarget] = useState<SocialPost | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Delete confirmation (no window.confirm in iFrame)
  const [deleteTarget, setDeleteTarget] = useState<SocialPost | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const singleTapTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  // Persist mute preference
  useEffect(() => {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, isMuted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    videoRefs.current.forEach((vid) => {
      vid.muted = isMuted;
    });
  }, [isMuted]);

  // Clean up upload object URL
  useEffect(() => {
    return () => {
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    };
  }, [uploadPreviewUrl]);

  // Live subscription: social_posts (client-filtered to video posts to avoid composite index)
  useEffect(() => {
    const q = query(
      collection(db, 'social_posts'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
        setRawPosts(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Live subscription: public_profiles
  useEffect(() => {
    const q = query(collection(db, 'public_profiles'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, PublicProfile> = {};
        snap.docs.forEach((d) => {
          const prof = { uid: d.id, ...(d.data() as Omit<PublicProfile, 'uid'>) };
          map[d.id] = prof;
        });
        setProfilesById(map);
      },
      () => {}
    );
    return () => unsub();
  }, []);

  // Signed-in user scoped subscriptions: likes, follows, relations
  useEffect(() => {
    if (!firebaseUser) {
      setLikedPostIds(new Set());
      setFollowingIds(new Set());
      setRelations({});
      return;
    }

    const unsubLikes = onSnapshot(
      query(collection(db, 'post_likes'), where('userId', '==', firebaseUser.uid)),
      (snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => {
          const pid = (d.data() as { postId?: string }).postId;
          if (pid) next.add(pid);
        });
        setLikedPostIds(next);
      },
      () => {}
    );

    const unsubFollows = onSnapshot(
      query(collection(db, 'user_follows'), where('followerId', '==', firebaseUser.uid)),
      (snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => {
          const fid = (d.data() as { followingId?: string }).followingId;
          if (fid) next.add(fid);
        });
        setFollowingIds(next);
      },
      () => {}
    );

    const unsubRels = onSnapshot(
      query(collection(db, 'user_relations'), where('ownerUid', '==', firebaseUser.uid)),
      (snap) => {
        const map: Record<string, UserRelation> = {};
        snap.docs.forEach((d) => {
          const rel = { id: d.id, ...(d.data() as Omit<UserRelation, 'id'>) };
          map[rel.targetUid] = rel;
        });
        setRelations(map);
      },
      () => {}
    );

    return () => {
      unsubLikes();
      unsubFollows();
      unsubRels();
    };
  }, [firebaseUser]);

  // Comments live subscription when drawer is open
  useEffect(() => {
    if (!commentsReel) {
      setComments([]);
      return;
    }
    setLoadingComments(true);
    const q = query(
      collection(db, 'post_comments'),
      where('postId', '==', commentsReel.id),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostComment, 'id'>) }));
        setComments(list);
        setLoadingComments(false);
      },
      () => {
        setLoadingComments(false);
      }
    );
    return () => unsub();
  }, [commentsReel]);

  const myPublicProfile = firebaseUser ? profilesById[firebaseUser.uid] : undefined;

  const reels = useMemo(() => {
    return rawPosts.filter((p) => {
      if (p.mediaType !== 'video' || !p.mediaUrl) return false;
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
      if (feedTab === 'following') {
        if (!firebaseUser) return false;
        return followingIds.has(p.authorId) || p.authorId === firebaseUser.uid;
      }
      return true;
    });
  }, [rawPosts, isAdmin, firebaseUser, relations, followingIds, feedTab]);

  // Keep activeIndex within bounds when list changes
  useEffect(() => {
    if (reels.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= reels.length) {
      setActiveIndex(reels.length - 1);
    }
  }, [reels.length, activeIndex]);

  // IntersectionObserver to detect active reel on vertical snap scroll
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || reels.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        entries.forEach((entry) => {
          const idxAttr = entry.target.getAttribute('data-reel-index');
          const idx = idxAttr ? Number(idxAttr) : -1;
          if (idx >= 0 && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0 && bestRatio >= 0.55) {
          setActiveIndex(bestIdx);
        }
      },
      { root, threshold: [0.25, 0.55, 0.85] }
    );

    slideRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [reels.length, feedTab]);

  // Auto-play active reel and pause others
  useEffect(() => {
    const activeReel = reels[activeIndex];
    videoRefs.current.forEach((vid, id) => {
      vid.muted = isMuted;
      if (activeReel && id === activeReel.id && !pausedIds.has(id) && !showUploadModal) {
        const playPromise = vid.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Browser blocked autoplay with sound — keep muted and retry once
            if (!vid.muted) {
              vid.muted = true;
              vid.play().catch(() => {});
            }
          });
        }
      } else {
        vid.pause();
      }
    });
  }, [activeIndex, reels, pausedIds, isMuted, showUploadModal]);

  const scrollToIndex = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(reels.length - 1, idx));
      const el = slideRefs.current.get(clamped);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setActiveIndex(clamped);
    },
    [reels.length]
  );

  // Keyboard ArrowUp / ArrowDown navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showUploadModal || commentsReel || reportTarget || deleteTarget) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, scrollToIndex, showUploadModal, commentsReel, reportTarget, deleteTarget]);

  const handleToggleLike = async (post: SocialPost, forceLikeOnly = false) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const alreadyLiked = likedPostIds.has(post.id);
    if (forceLikeOnly && alreadyLiked) {
      setHeartBurstId(post.id);
      window.setTimeout(() => setHeartBurstId((prev) => (prev === post.id ? null : prev)), 650);
      return;
    }

    setAnimatingLikeId(post.id);
    window.setTimeout(() => setAnimatingLikeId((prev) => (prev === post.id ? null : prev)), 360);
    if (!alreadyLiked) {
      setHeartBurstId(post.id);
      window.setTimeout(() => setHeartBurstId((prev) => (prev === post.id ? null : prev)), 650);
    }

    const likeRef = doc(db, 'post_likes', `${post.id}_${firebaseUser.uid}`);
    const postRef = doc(db, 'social_posts', post.id);
    try {
      await runTransaction(db, async (tx) => {
        const lSnap = await tx.get(likeRef);
        const pSnap = await tx.get(postRef);
        if (!pSnap.exists()) return;
        const count = Number(pSnap.data().likesCount || 0);
        if (lSnap.exists()) {
          if (!forceLikeOnly) {
            tx.delete(likeRef);
            tx.update(postRef, { likesCount: Math.max(0, count - 1), updatedAt: serverTimestamp() });
          }
        } else {
          tx.set(likeRef, { postId: post.id, userId: firebaseUser.uid, createdAt: serverTimestamp() });
          tx.update(postRef, { likesCount: count + 1, updatedAt: serverTimestamp() });
        }
      });
      if (!alreadyLiked && post.authorId !== firebaseUser.uid) {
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
      showToast('err', 'Could not update like right now.');
    }
  };

  const handleVideoTap = (post: SocialPost) => {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last.id === post.id && now - last.time < 280) {
      // Double-tap -> Like with heart burst
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { id: '', time: 0 };
      void handleToggleLike(post, true);
      return;
    }

    lastTapRef.current = { id: post.id, time: now };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      const vid = videoRefs.current.get(post.id);
      setPausedIds((prev) => {
        const next = new Set(prev);
        if (next.has(post.id)) {
          next.delete(post.id);
          vid?.play().catch(() => {});
          setTapPulse({ id: post.id, kind: 'play' });
        } else {
          next.add(post.id);
          vid?.pause();
          setTapPulse({ id: post.id, kind: 'pause' });
        }
        return next;
      });
      window.setTimeout(() => setTapPulse(null), 500);
    }, 220);
  };

  const handleToggleFollow = async (targetUid: string, targetName: string) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (targetUid === firebaseUser.uid) return;
    const followRef = doc(db, 'user_follows', `${firebaseUser.uid}_${targetUid}`);
    const already = followingIds.has(targetUid);
    const prof = profilesById[targetUid];
    try {
      if (already) {
        await deleteDoc(followRef);
        if (prof) {
          await updateDoc(doc(db, 'public_profiles', targetUid), {
            followersCount: Math.max(0, (prof.followersCount || 0) - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast('ok', `Unfollowed ${targetName}.`);
      } else {
        await setDoc(followRef, {
          followerId: firebaseUser.uid,
          followingId: targetUid,
          createdAt: serverTimestamp(),
        });
        if (prof) {
          await updateDoc(doc(db, 'public_profiles', targetUid), {
            followersCount: (prof.followersCount || 0) + 1,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast('ok', `Now following ${targetName}.`);
      }
    } catch {
      showToast('err', 'Could not update follow status.');
    }
  };

  const handleShare = async (post: SocialPost) => {
    try {
      const shareUrl = `${window.location.origin}/#reels`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${post.authorName} on Cashbook Reels: ${shareUrl}`);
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
      showToast('ok', 'Reel link copied to clipboard.');
    } catch {
      showToast('err', 'Could not copy link right now.');
    }
  };

  const handleMessageAuthor = (post: SocialPost) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (post.authorId === firebaseUser.uid) {
      onNavigate('messages');
      return;
    }
    const existing = profilesById[post.authorId];
    const peer: PublicProfile = existing || {
      uid: post.authorId,
      displayName: post.authorName,
      handle: safeHandle(post.authorName, post.authorId),
      bio: '',
      city: post.authorCity || '',
      avatarUrl: post.authorAvatar || '',
      isVerifiedMember: Boolean(post.authorVerified),
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      profileVisibility: 'public',
      messagePrivacy: 'everyone',
    };
    onStartMessage(peer);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (!commentsReel) return;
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
        postId: commentsReel.id,
        authorId: firebaseUser.uid,
        authorName: name.length >= 2 ? name : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || userProfile?.avatarUrl || '',
        content: text.slice(0, 600),
        createdAt: serverTimestamp(),
      };
      if (replyTo) {
        commentPayload.parentCommentId = replyTo.commentId;
        commentPayload.replyToName = replyTo.name;
      }

      const commentRef = await addDoc(collection(db, 'post_comments'), commentPayload);
      await updateDoc(doc(db, 'social_posts', commentsReel.id), {
        commentsCount: (commentsReel.commentsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      if (commentsReel.authorId !== firebaseUser.uid) {
        void recordOrganicPointsEvent({
          recipientUid: commentsReel.authorId,
          actorUid: firebaseUser.uid,
          relatedPostId: commentsReel.id,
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

  const clearUploadDraft = () => {
    setUploadFile(null);
    setUploadDurationSec(0);
    setUploadCaption('');
    setUploadVisibility('public');
    setUploadErr('');
    if (uploadPreviewUrl) {
      URL.revokeObjectURL(uploadPreviewUrl);
      setUploadPreviewUrl('');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSelectUploadVideo = async (file: File | null) => {
    if (!file) return;
    setUploadErr('');
    try {
      const duration = await getValidatedVideoDuration(file);
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
      setUploadFile(file);
      setUploadDurationSec(duration);
      setUploadPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Invalid video file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePublishReel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    if (!uploadFile) {
      setUploadErr('Select a short video (MP4, WebM, or MOV, up to 60 seconds and 12 MB).');
      return;
    }
    setUploading(true);
    setUploadErr('');
    try {
      const up = await uploadAuthenticatedMedia({
        blob: uploadFile,
        mimeType: uploadFile.type,
        durationSec: uploadDurationSec,
        scope: 'public',
      });
      const duration = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(1, uploadDurationSec));
      const authorName = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);

      await addDoc(collection(db, 'social_posts'), {
        authorId: firebaseUser.uid,
        authorName: authorName.length >= 2 ? authorName : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || userProfile?.avatarUrl || '',
        authorCity: (myPublicProfile?.city || userProfile?.city || 'Swabi').slice(0, 60),
        authorVerified: Boolean(myPublicProfile?.isVerifiedMember || firebaseUser.emailVerified),
        content: uploadCaption.trim().slice(0, 1500),
        mediaType: 'video',
        mediaUrl: up.url,
        videoDurationSec: duration,
        visibility: uploadVisibility,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (myPublicProfile) {
        await updateDoc(doc(db, 'public_profiles', firebaseUser.uid), {
          postsCount: (myPublicProfile.postsCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      clearUploadDraft();
      setShowUploadModal(false);
      setFeedTab('for_you');
      setActiveIndex(0);
      scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('ok', 'Your reel is now live!');
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Could not publish reel.');
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'social_posts', deleteTarget.id));
      if (commentsReel?.id === deleteTarget.id) setCommentsReel(null);
      setDeleteTarget(null);
      showToast('ok', 'Reel deleted.');
    } catch {
      showToast('err', 'Could not delete reel.');
    } finally {
      setDeleting(false);
    }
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

  const openUploadFlow = () => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    setShowUploadModal(true);
  };

  // Group comments into top-level and threaded replies
  const { topLevelComments, repliesByParent } = useMemo(() => {
    const top: PostComment[] = [];
    const map: Record<string, PostComment[]> = {};
    comments.forEach((c) => {
      if (c.parentCommentId) {
        if (!map[c.parentCommentId]) map[c.parentCommentId] = [];
        map[c.parentCommentId].push(c);
      } else {
        top.push(c);
      }
    });
    return { topLevelComments: top, repliesByParent: map };
  }, [comments]);

  // Live comment count for drawer header
  const liveCommentsReel = useMemo(
    () => (commentsReel ? reels.find((r) => r.id === commentsReel.id) || commentsReel : null),
    [commentsReel, reels]
  );

  return (
    <div className="relative w-full h-[calc(100dvh-3.5rem-5rem)] bg-[radial-gradient(52rem_34rem_at_10%_10%,rgba(220,240,250,0.62),transparent_62%),radial-gradient(46rem_30rem_at_90%_85%,rgba(232,246,242,0.55),transparent_64%),radial-gradient(36rem_24rem_at_82%_12%,rgba(240,234,248,0.42),transparent_64%),linear-gradient(180deg,#FFFFFF_0%,#F6F8FB_55%,#F2F5F9_100%)] dark:bg-[linear-gradient(180deg,#111317_0%,#161920_100%)] text-[#111318] dark:text-[#F4F6F9] overflow-hidden select-none">
      {/* Top Frosted Glass Control Bar */}
      <div className="absolute top-0 inset-x-0 z-30 flex items-center justify-between gap-2 px-3 sm:px-5 py-3 bg-white/76 dark:bg-[#161920]/76 backdrop-blur-xl border-b border-[#0F172A]/[0.06] dark:border-white/10">
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="w-9 h-9 rounded-2xl bg-[linear-gradient(145deg,#FFFFFF_0%,#F2F6FA_100%)] dark:bg-white/10 border border-[#0F172A]/[0.08] dark:border-white/15 shadow-[0_4px_12px_rgba(15,23,42,0.06),inset_0_1px_0_#FFFFFF] flex items-center justify-center">
            <Clapperboard className="w-[18px] h-[18px] text-[#D94E6A]" strokeWidth={2.2} />
          </span>
          <span className="text-[15px] font-bold tracking-tight text-[#111318] dark:text-[#F4F6F9] hidden sm:inline">
            Reels
          </span>
        </div>

        {/* For You / Following segmented glass switcher */}
        <div
          className="flex items-center gap-1 p-1 rounded-full bg-[#ECEFF4]/85 dark:bg-white/10 border border-[#0F172A]/[0.06] dark:border-white/10 shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]"
          role="tablist"
          aria-label="Reels feed filter"
        >
          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'for_you'}
            onClick={() => {
              setFeedTab('for_you');
              setActiveIndex(0);
              scrollerRef.current?.scrollTo({ top: 0 });
            }}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              feedTab === 'for_you'
                ? 'bg-white dark:bg-white/20 text-[#111318] dark:text-white shadow-[0_2px_8px_rgba(15,23,42,0.08)]'
                : 'text-[#5E6673] dark:text-[#A6B0BE] hover:text-[#111318] dark:hover:text-white'
            }`}
          >
            For You
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={feedTab === 'following'}
            onClick={() => {
              if (!firebaseUser) {
                onNavigate('auth');
                return;
              }
              setFeedTab('following');
              setActiveIndex(0);
              scrollerRef.current?.scrollTo({ top: 0 });
            }}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              feedTab === 'following'
                ? 'bg-white dark:bg-white/20 text-[#111318] dark:text-white shadow-[0_2px_8px_rgba(15,23,42,0.08)]'
                : 'text-[#5E6673] dark:text-[#A6B0BE] hover:text-[#111318] dark:hover:text-white'
            }`}
          >
            Following
          </button>
        </div>

        {/* Sophisticated Glacier Upload Button */}
        <button
          type="button"
          onClick={openUploadFlow}
          className="cb-glacier-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#111318] dark:text-white cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5 text-[#0E8FA8]" strokeWidth={2.3} />
          <span>Upload</span>
        </button>
      </div>

      {/* Floating Toast */}
      {toast && (
        <div
          role="status"
          className={`absolute top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-2 shadow-xl backdrop-blur-md cb-toast-in ${
            toast.type === 'ok'
              ? 'bg-emerald-600/95 text-white force-white'
              : 'bg-rose-600/95 text-white force-white'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="whitespace-nowrap">{toast.text}</span>
        </div>
      )}

      {/* Desktop Prev / Next Arrows */}
      {reels.length > 1 && (
        <div className="hidden lg:flex flex-col gap-2.5 absolute right-6 top-1/2 -translate-y-1/2 z-30">
          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => scrollToIndex(activeIndex - 1)}
            aria-label="Previous reel"
            className="w-11 h-11 rounded-full cb-chrome-btn disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
          >
            <ChevronUp className="w-5 h-5 text-[#111318] dark:text-white" />
          </button>
          <button
            type="button"
            disabled={activeIndex >= reels.length - 1}
            onClick={() => scrollToIndex(activeIndex + 1)}
            aria-label="Next reel"
            className="w-11 h-11 rounded-full cb-chrome-btn disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
          >
            <ChevronDown className="w-5 h-5 text-[#111318] dark:text-white" />
          </button>
        </div>
      )}

      {/* Vertical Snap-Scroll Stage */}
      {loading ? (
        <div className="w-full h-full flex items-center justify-center px-4 pt-14">
          <div className="flex flex-col items-center gap-3 text-[#5E6673] dark:text-[#A6B0BE]">
            <Loader2 className="w-8 h-8 animate-spin text-[#0E8FA8]" />
            <p className="text-sm font-medium">Loading reels...</p>
          </div>
        </div>
      ) : reels.length === 0 ? (
        <div className="w-full h-full flex items-center justify-center px-6 pt-14">
          <div className="cb-chrome-card max-w-md w-full rounded-[32px] p-9 sm:p-10 text-center space-y-5">
            {/* Multicolor Crystal Reels Emblem */}
            <div className="w-20 h-20 mx-auto rounded-[24px] bg-[linear-gradient(145deg,#FFFFFF_0%,#F2F6FA_58%,#ECF6F5_100%)] dark:bg-white/10 border border-[#0F172A]/[0.08] dark:border-white/15 shadow-[0_14px_34px_rgba(15,23,42,0.09),inset_0_1.5px_0_#FFFFFF] flex items-center justify-center">
              <svg viewBox="0 0 48 48" className="w-11 h-11" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="cbReelGrad" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#D94E6A" />
                    <stop offset="52%" stopColor="#0E8FA8" />
                    <stop offset="100%" stopColor="#129E86" />
                  </linearGradient>
                </defs>
                <rect x="6" y="10" width="36" height="30" rx="8" stroke="url(#cbReelGrad)" strokeWidth="3.2" fill="url(#cbReelGrad)" fillOpacity="0.10" />
                <path d="M6 19H42" stroke="url(#cbReelGrad)" strokeWidth="2.8" />
                <path d="M16 10L12 19M28 10L24 19M38 11L35 19" stroke="url(#cbReelGrad)" strokeWidth="2.8" strokeLinecap="round" />
                <path d="M21 24.5L30.5 30L21 35.5V24.5Z" fill="url(#cbReelGrad)" />
              </svg>
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[#111318] dark:text-white tracking-tight text-balance">
                {feedTab === 'following' ? 'No reels from people you follow' : 'No reels posted yet'}
              </h2>
              <p className="text-sm text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed max-w-xs mx-auto">
                {feedTab === 'following'
                  ? 'Follow creators on Cashbook or switch to For You to discover short vertical videos.'
                  : 'Share your first short vertical video (up to 60 seconds) to kick off Cashbook Reels.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              {feedTab === 'following' && (
                <button
                  type="button"
                  onClick={() => setFeedTab('for_you')}
                  className="cb-btn-secondary w-full sm:w-auto px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
                >
                  Browse For You
                </button>
              )}
              <button
                type="button"
                onClick={openUploadFlow}
                className="cb-glacier-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-sm font-semibold text-[#111318] dark:text-white cursor-pointer"
              >
                <span className="w-5 h-5 rounded-full bg-[#0E8FA8]/12 flex items-center justify-center">
                  <Plus className="w-3.5 h-3.5 text-[#0E8FA8]" strokeWidth={2.8} />
                </span>
                <span>Upload First Reel</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="w-full h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {reels.map((reel, idx) => {
            const isLiked = likedPostIds.has(reel.id);
            const isSelf = firebaseUser?.uid === reel.authorId;
            const isFollowing = followingIds.has(reel.authorId);
            const isPaused = pausedIds.has(reel.id);
            const canDelete = isSelf || isAdmin;
            const authorProf = profilesById[reel.authorId];
            const displayName = authorProf?.displayName || reel.authorName || 'Cashbook Member';
            const avatarUrl = authorProf?.avatarUrl || reel.authorAvatar || '';
            const isVerified = Boolean(authorProf?.isVerifiedMember || reel.authorVerified);
            const isExpanded = expandedCaptionIds.has(reel.id);
            const progressPct = progressMap[reel.id] || 0;
            const durationSec = reel.videoDurationSec || 0;

            return (
              <div
                key={reel.id}
                data-reel-index={idx}
                ref={(el) => {
                  if (el) slideRefs.current.set(idx, el);
                  else slideRefs.current.delete(idx);
                }}
                className="w-full h-full snap-start snap-always relative flex items-center justify-center pt-16 pb-2 md:py-20"
              >
                {/* Video Card Container (rounded light-framed 9:16 stage) */}
                <div className="relative w-full h-full md:w-auto md:h-full md:aspect-[9/16] md:max-w-[420px] md:rounded-[28px] overflow-hidden bg-black md:shadow-[0_24px_60px_rgba(15,23,42,0.18)] md:border md:border-white/90">
                  <video
                    ref={(el) => {
                      if (el) videoRefs.current.set(reel.id, el);
                      else videoRefs.current.delete(reel.id);
                    }}
                    src={reel.mediaUrl}
                    playsInline
                    loop
                    muted={isMuted}
                    preload={Math.abs(idx - activeIndex) <= 1 ? 'auto' : 'metadata'}
                    onClick={() => handleVideoTap(reel)}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget;
                      if (v.duration && Number.isFinite(v.duration)) {
                        const pct = Math.min(100, (v.currentTime / v.duration) * 100);
                        setProgressMap((prev) =>
                          Math.abs((prev[reel.id] || 0) - pct) >= 0.8
                            ? { ...prev, [reel.id]: pct }
                            : prev
                        );
                      }
                    }}
                    className="w-full h-full object-cover cursor-pointer"
                  />

                  {/* Subtle Bottom & Top Scrims for Legibility */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
                  />

                  {/* Paused indicator when user manually paused */}
                  {isPaused && !tapPulse && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="w-16 h-16 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center">
                        <Play className="w-8 h-8 text-white force-white translate-x-0.5" fill="currentColor" />
                      </span>
                    </div>
                  )}

                  {/* Single-tap Play/Pause pulse */}
                  {tapPulse && tapPulse.id === reel.id && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center cb-modal-in">
                        {tapPulse.kind === 'play' ? (
                          <Play className="w-8 h-8 text-white force-white translate-x-0.5" fill="currentColor" />
                        ) : (
                          <Pause className="w-8 h-8 text-white force-white" fill="currentColor" />
                        )}
                      </span>
                    </div>
                  )}

                  {/* Double-tap Heart Burst */}
                  {heartBurstId === reel.id && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="cb-like-pop drop-shadow-[0_10px_28px_rgba(235,66,95,0.55)]">
                        <ReactionIcon type="love" size={96} />
                      </span>
                    </div>
                  )}

                  {/* Right Vertical Action Rail */}
                  <div className="absolute right-2.5 sm:right-3 bottom-20 z-20 flex flex-col items-center gap-4">
                    {/* Author Avatar + quick Follow badge */}
                    <div className="relative mb-1">
                      <button
                        type="button"
                        onClick={() => (onOpenProfile ? onOpenProfile(reel.authorId) : onNavigate('profile', reel.authorId))}
                        className="block w-11 h-11 rounded-full overflow-hidden ring-2 ring-white/90 bg-gradient-to-br from-[#0E8FA8] to-[#129E86] shadow-lg cursor-pointer"
                        aria-label={`View ${displayName}`}
                      >
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt={displayName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="w-full h-full flex items-center justify-center text-sm font-bold text-white force-white">
                            {displayName.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </button>
                      {!isSelf && !isFollowing && (
                        <button
                          type="button"
                          onClick={() => void handleToggleFollow(reel.authorId, displayName)}
                          aria-label={`Follow ${displayName}`}
                          className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#0E8FA8] hover:bg-[#0A7388] ring-2 ring-white flex items-center justify-center cursor-pointer transition-transform active:scale-90"
                        >
                          <Plus className="w-3 h-3 text-white force-white" strokeWidth={3} />
                        </button>
                      )}
                    </div>

                    {/* Like */}
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(reel)}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                      aria-label={isLiked ? 'Unlike reel' : 'Like reel'}
                    >
                      <span
                        className={`w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/15 flex items-center justify-center transition-all group-hover:bg-black/60 active:scale-90 ${
                          animatingLikeId === reel.id ? 'cb-like-pop' : ''
                        }`}
                      >
                        {isLiked ? (
                          <ReactionIcon type="love" size={24} />
                        ) : (
                          <Heart className="w-[22px] h-[22px] text-white force-white" strokeWidth={2.1} />
                        )}
                      </span>
                      <span className="text-[11px] font-semibold text-white force-white drop-shadow tabular-nums">
                        {formatCompactNumber(reel.likesCount || 0)}
                      </span>
                    </button>

                    {/* Comments */}
                    <button
                      type="button"
                      onClick={() => {
                        setCommentsReel(reel);
                        setReplyTo(null);
                        setCommentInput('');
                      }}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                      aria-label="Open comments"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/15 flex items-center justify-center transition-all group-hover:bg-black/60 active:scale-90">
                        <MessageCircle className="w-[22px] h-[22px] text-white force-white" strokeWidth={2.1} />
                      </span>
                      <span className="text-[11px] font-semibold text-white force-white drop-shadow tabular-nums">
                        {formatCompactNumber(reel.commentsCount || 0)}
                      </span>
                    </button>

                    {/* Share */}
                    <button
                      type="button"
                      onClick={() => void handleShare(reel)}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                      aria-label="Share reel"
                    >
                      <span className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-sm flex items-center justify-center transition-colors group-hover:bg-black/60">
                        <Share2 className="w-5 h-5 text-white force-white" />
                      </span>
                      <span className="text-[11px] font-semibold text-white force-white drop-shadow">
                        {formatCompactNumber(reel.sharesCount || 0)}
                      </span>
                    </button>

                    {/* Message Author */}
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => handleMessageAuthor(reel)}
                        className="flex flex-col items-center gap-1 cursor-pointer group"
                        aria-label={`Message ${displayName}`}
                      >
                        <span className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-sm flex items-center justify-center transition-colors group-hover:bg-black/60">
                          <Send className="w-4 h-4 text-white force-white" />
                        </span>
                      </button>
                    )}

                    {/* Mute / Unmute */}
                    <button
                      type="button"
                      onClick={() => setIsMuted((prev) => !prev)}
                      className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-sm hover:bg-black/60 flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                    >
                      {isMuted ? (
                        <VolumeX className="w-5 h-5 text-white force-white" />
                      ) : (
                        <Volume2 className="w-5 h-5 text-white force-white" />
                      )}
                    </button>

                    {/* Delete (owner/admin) or Report */}
                    {canDelete ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(reel)}
                        className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-sm hover:bg-rose-600/80 flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="Delete reel"
                        title="Delete reel"
                      >
                        <Trash2 className="w-4 h-4 text-white force-white" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!firebaseUser) {
                            onNavigate('auth');
                            return;
                          }
                          setReportTarget(reel);
                        }}
                        className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-sm hover:bg-black/65 flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="Report reel"
                        title="Report reel"
                      >
                        <Flag className="w-4 h-4 text-white/85 force-white" />
                      </button>
                    )}
                  </div>

                  {/* Bottom-Left Author Info & Caption */}
                  <div className="absolute left-3.5 right-16 bottom-5 z-20 space-y-2 pointer-events-auto">
                    <div className="flex items-center flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => (onOpenProfile ? onOpenProfile(reel.authorId) : onNavigate('profile', reel.authorId))}
                        className="inline-flex items-center gap-1 text-sm font-bold text-white force-white drop-shadow cursor-pointer hover:underline"
                      >
                        <span className="truncate max-w-[170px]">{displayName}</span>
                        {(authorProf?.isOfficial || isVerified) && (
                          <VerifiedBadge variant={authorProf?.isOfficial ? 'official' : 'verified'} size="sm" />
                        )}
                      </button>

                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => void handleToggleFollow(reel.authorId, displayName)}
                          className={`px-3 py-0.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer backdrop-blur-md ${
                            isFollowing
                              ? 'bg-white/25 text-white force-white border border-white/35'
                              : 'bg-white/92 hover:bg-white text-[#111318] border border-white shadow-sm'
                          }`}
                        >
                          {isFollowing ? 'Following' : 'Follow'}
                        </button>
                      )}
                    </div>

                    {reel.content && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCaptionIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(reel.id)) next.delete(reel.id);
                            else next.add(reel.id);
                            return next;
                          })
                        }
                        className="block text-left cursor-pointer"
                      >
                        <p
                          className={`text-[13px] leading-snug text-white/95 force-white drop-shadow ${
                            isExpanded ? '' : 'line-clamp-2'
                          }`}
                        >
                          {reel.content}
                        </p>
                      </button>
                    )}

                    <div className="flex items-center gap-2.5 text-[11px] text-white/75 force-white">
                      {reel.authorCity && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {reel.authorCity}
                        </span>
                      )}
                      {durationSec > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-black/45 font-mono text-[10px]">
                          {formatDurationSec(durationSec)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        {reel.visibility === 'followers' ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Globe className="w-3 h-3" />
                        )}
                        {formatRelativeTime(reel.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Thin Glacier Playback Progress Bar */}
                  <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 z-20">
                    <div
                      className="h-full bg-gradient-to-r from-[#38BDF8] to-[#34D399] transition-[width] duration-150 ease-linear"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Comments Bottom-Sheet Drawer */}
      {liveCommentsReel && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => {
            setCommentsReel(null);
            setReplyTo(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cb-modal-in w-full md:max-w-md h-[72dvh] md:h-[580px] rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#242526] text-[#1C1E21] dark:text-[#E4E6EB] flex flex-col overflow-hidden shadow-2xl border border-[#E4E6EB] dark:border-[#3E4042]"
          >
            <div className="px-4 py-3 border-b border-[#E4E6EB] dark:border-[#3E4042] flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold">
                Comments ({formatCompactNumber(liveCommentsReel.commentsCount || comments.length)})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCommentsReel(null);
                  setReplyTo(null);
                }}
                aria-label="Close comments"
                className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {loadingComments ? (
                <div className="py-12 flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8]">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  <span className="text-xs">Loading comments...</span>
                </div>
              ) : topLevelComments.length === 0 ? (
                <div className="py-14 text-center space-y-1.5 text-[#65676B] dark:text-[#B0B3B8]">
                  <MessageCircle className="w-8 h-8 mx-auto opacity-50" />
                  <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                    No comments yet
                  </p>
                  <p className="text-xs">Start the conversation on this reel.</p>
                </div>
              ) : (
                topLevelComments.map((c) => {
                  const replies = repliesByParent[c.id] || [];
                  return (
                    <div key={c.id} className="space-y-2">
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCommentsReel(null);
                            if (onOpenProfile) onOpenProfile(c.authorId);
                            else onNavigate('profile', c.authorId);
                          }}
                          className="shrink-0 cursor-pointer"
                        >
                          {c.authorAvatar ? (
                            <img
                              src={c.authorAvatar}
                              alt={c.authorName}
                              className="w-8 h-8 rounded-full object-cover border border-white/80 dark:border-white/15"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0E8FA8] to-[#129E86] text-white force-white text-xs font-bold flex items-center justify-center">
                              {c.authorName.charAt(0).toUpperCase()}
                            </span>
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="inline-block rounded-2xl bg-[#F0F2F7] dark:bg-white/10 px-3 py-2 max-w-full">
                            <button
                              type="button"
                              onClick={() => {
                                setCommentsReel(null);
                                if (onOpenProfile) onOpenProfile(c.authorId);
                                else onNavigate('profile', c.authorId);
                              }}
                              className="text-xs font-bold hover:underline cursor-pointer"
                            >
                              {c.authorName}
                            </button>
                            <p className="text-[13px] break-words whitespace-pre-wrap">{c.content}</p>
                          </div>
                          <div className="flex items-center gap-3 mt-1 px-2 text-[11px] text-[#5C6478] dark:text-[#A6AEC4]">
                            <span>{formatRelativeTime(c.createdAt)}</span>
                            <button
                              type="button"
                              onClick={() => setReplyTo({ commentId: c.id, name: c.authorName })}
                              className="inline-flex items-center gap-1 font-semibold hover:text-[#0E8FA8] cursor-pointer"
                            >
                              <Reply className="w-3 h-3" />
                              Reply
                            </button>
                          </div>
                        </div>
                      </div>

                      {replies.length > 0 && (
                        <div className="pl-10 space-y-2">
                          {replies.map((r) => (
                            <div key={r.id} className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setCommentsReel(null);
                                  if (onOpenProfile) onOpenProfile(r.authorId);
                                  else onNavigate('profile', r.authorId);
                                }}
                                className="shrink-0 cursor-pointer"
                              >
                                {r.authorAvatar ? (
                                  <img
                                    src={r.authorAvatar}
                                    alt={r.authorName}
                                    className="w-6 h-6 rounded-full object-cover border border-white/80 dark:border-white/15"
                                  />
                                ) : (
                                  <span className="w-6 h-6 rounded-full bg-gradient-to-br from-[#0E8FA8] to-[#129E86] text-white force-white text-[10px] font-bold flex items-center justify-center">
                                    {r.authorName.charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="inline-block rounded-2xl bg-[#F0F2F7] dark:bg-white/10 px-3 py-1.5 max-w-full">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCommentsReel(null);
                                      if (onOpenProfile) onOpenProfile(r.authorId);
                                      else onNavigate('profile', r.authorId);
                                    }}
                                    className="text-xs font-bold hover:underline cursor-pointer"
                                  >
                                    {r.authorName}
                                  </button>
                                  <p className="text-xs break-words whitespace-pre-wrap">
                                    {r.replyToName && (
                                      <span className="text-[#0E8FA8] dark:text-[#63C8DC] font-semibold mr-1">
                                        @{r.replyToName}
                                      </span>
                                    )}
                                    {r.content}
                                  </p>
                                </div>
                                <p className="text-[10px] text-[#65676B] dark:text-[#B0B3B8] mt-0.5 px-2">
                                  {formatRelativeTime(r.createdAt)}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={(e) => void handleAddComment(e)}
              className="p-3 border-t border-[#E5E8EE] dark:border-white/10 space-y-2 shrink-0 bg-white/95 dark:bg-[#1B1E24]"
            >
              {replyTo && (
                <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#EEF6FA] dark:bg-white/10 text-xs text-[#0E8FA8] dark:text-[#63C8DC]">
                  <span>
                    Replying to <strong>{replyTo.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="cursor-pointer hover:opacity-75"
                  >
                    <X className="w-3.5 h-3.5" />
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
                  maxLength={600}
                  placeholder={firebaseUser ? 'Add a comment...' : 'Log in to comment'}
                  onFocus={() => {
                    if (!firebaseUser) onNavigate('auth');
                  }}
                  className="flex-1 rounded-full bg-[#F2F4F7] dark:bg-white/10 px-4 py-2 text-sm text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#828B99] focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/30"
                />
                <button
                  type="submit"
                  disabled={!commentInput.trim() || submittingComment}
                  className="cb-glacier-btn w-9 h-9 rounded-full disabled:opacity-45 text-[#0E8FA8] flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Send comment"
                >
                  {submittingComment ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Liquid Glass Upload Reel Modal */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/28 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => {
            if (!uploading) {
              setShowUploadModal(false);
              clearUploadDraft();
            }
          }}
        >
          <form
            onSubmit={(e) => void handlePublishReel(e)}
            onClick={(e) => e.stopPropagation()}
            className="cb-chrome-card cb-modal-in w-full max-w-md rounded-[30px] text-[#111318] dark:text-[#F4F6F9] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#0F172A]/[0.06] dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-[linear-gradient(145deg,#FFFFFF,#F2F6FA)] dark:bg-white/10 border border-[#0F172A]/[0.08] dark:border-white/15 shadow-sm flex items-center justify-center">
                  <Clapperboard className="w-4 h-4 text-[#D94E6A]" />
                </span>
                <div>
                  <h3 className="font-display text-[16px] font-bold leading-tight text-[#111318] dark:text-white">
                    Upload Reel
                  </h3>
                  <p className="text-[11px] text-[#5E6673] dark:text-[#A6B0BE]">
                    Share a short clip up to 60 seconds
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  setShowUploadModal(false);
                  clearUploadDraft();
                }}
                aria-label="Close upload modal"
                className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {uploadErr && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadErr}</span>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => void handleSelectUploadVideo(e.target.files?.[0] || null)}
              />

              {uploadPreviewUrl ? (
                <div className="relative rounded-2xl overflow-hidden bg-black aspect-[9/12] max-h-[260px] mx-auto flex items-center justify-center shadow-lg border border-white/80">
                  <video
                    src={uploadPreviewUrl}
                    controls
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/60 backdrop-blur-md text-white force-white text-[10.5px] font-mono">
                    {formatDurationSec(uploadDurationSec)}
                  </span>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      clearUploadDraft();
                    }}
                    className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/65 hover:bg-rose-600 text-white force-white flex items-center justify-center cursor-pointer"
                    aria-label="Remove video"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="rounded-[24px] p-6 border border-[#0F172A]/[0.07] dark:border-white/15 bg-[radial-gradient(18rem_12rem_at_20%_15%,rgba(220,240,250,0.52),transparent_68%),radial-gradient(16rem_12rem_at_85%_85%,rgba(232,246,242,0.48),transparent_68%),linear-gradient(180deg,rgba(255,255,255,0.92),rgba(246,248,251,0.88))] dark:bg-[linear-gradient(145deg,rgba(42,46,54,0.55),rgba(24,27,34,0.55))] shadow-[inset_0_1px_0_rgba(255,255,255,1),0_8px_22px_rgba(15,23,42,0.04)] flex flex-col items-center gap-3 text-center">
                  <span className="w-14 h-14 rounded-2xl bg-[linear-gradient(145deg,#FFFFFF,#F2F6FA)] dark:bg-white/10 border border-[#0F172A]/[0.08] dark:border-white/15 shadow-[0_6px_18px_rgba(15,23,42,0.07)] flex items-center justify-center">
                    <Upload className="w-6 h-6 text-[#0E8FA8]" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-[14.5px] font-bold text-[#111318] dark:text-white">
                      Choose or record a vertical reel
                    </p>
                    <p className="text-[11.5px] text-[#5E6673] dark:text-[#A6B0BE]">
                      MP4, WebM, or MOV · Up to 60s · Max 12 MB
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="cb-glacier-btn px-4 py-2 rounded-2xl text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer text-[#111318] dark:text-white"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#0E8FA8]" />
                      Choose Video
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="cb-glacier-btn px-4 py-2 rounded-2xl text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer text-[#111318] dark:text-white"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#D94E6A]" />
                      Record
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#424B5A] dark:text-[#C2C9DE]">
                    Caption
                  </label>
                  <EmojiPickerButton
                    size="sm"
                    direction="down"
                    align="right"
                    onSelect={(emoji) => setUploadCaption((prev) => `${prev}${emoji}`)}
                  />
                </div>
                <textarea
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  maxLength={1500}
                  rows={3}
                  placeholder="Write a caption for your reel..."
                  className="cb-input w-full px-3.5 py-2.5 text-sm resize-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#424B5A] dark:text-[#C2C9DE]">
                  Visibility
                </span>
                <div className="flex items-center gap-1 p-1 rounded-full bg-[#ECEFF4]/85 dark:bg-white/10 border border-[#0F172A]/[0.06] dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setUploadVisibility('public')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                      uploadVisibility === 'public'
                        ? 'bg-white dark:bg-white/20 text-[#111318] dark:text-white shadow-sm'
                        : 'text-[#5E6673] dark:text-[#A6B0BE]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 text-[#129E86]" />
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadVisibility('followers')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                      uploadVisibility === 'followers'
                        ? 'bg-white dark:bg-white/20 text-[#111318] dark:text-white shadow-sm'
                        : 'text-[#5E6673] dark:text-[#A6B0BE]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 text-[#5E6673]" />
                    Followers
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!uploadFile || uploading}
                className="cb-glacier-btn w-full py-2.5 rounded-2xl text-sm font-semibold text-[#111318] dark:text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#0E8FA8]" />
                    <span>Publishing reel...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 text-[#0E8FA8]" />
                    <span>Share Reel</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Camera Modal for Recording Reels */}
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        mode="video"
        title="Record Reel (up to 60s)"
        initialFacing="user"
        onCaptureVideo={(file, durationSec, previewUrl) => {
          if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
          setUploadErr('');
          setUploadFile(file);
          setUploadDurationSec(durationSec);
          setUploadPreviewUrl(previewUrl);
        }}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cb-chrome-card cb-modal-in w-full max-w-xs rounded-[26px] text-[#111318] dark:text-[#F4F6F9] p-5 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold">Delete this reel?</h3>
              <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                This permanently removes the reel from Cashbook Reels and your News Feed.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2 rounded-xl cb-btn-secondary text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white force-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !submittingReport && setReportTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            onClick={(e) => e.stopPropagation()}
            className="cb-chrome-card cb-modal-in w-full max-w-sm rounded-[26px] text-[#111318] dark:text-[#F4F6F9] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Report Reel</h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {REPORT_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex items-center gap-2.5 text-xs cursor-pointer py-1"
                >
                  <input
                    type="radio"
                    name="reel-report-reason"
                    checked={reportReason === r}
                    onChange={() => setReportReason(r)}
                    className="accent-[#0E8FA8]"
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
            <textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              maxLength={600}
              rows={2}
              placeholder="Optional details for moderation..."
              className="cb-input w-full rounded-xl px-3 py-2 text-xs resize-none"
            />
            <button
              type="submit"
              disabled={submittingReport}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white force-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submittingReport && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Submit Report</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
