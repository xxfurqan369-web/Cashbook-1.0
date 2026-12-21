import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  Heart,
  MessageCircle,
  Share2,
  Image as ImageIcon,
  Video,
  Send,
  UserPlus,
  UserCheck,
  Flag,
  Ban,
  VolumeX,
  Volume2,
  Trash2,
  EyeOff,
  Search,
  MapPin,
  Settings,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Globe,
  Users,
  Lock,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { recordOrganicPointsEvent } from '../lib/monetization';
import { FriendsNetworkPanel } from './FriendsNetworkPanel';
import { VerifiedBadge } from './VerifiedBadge';
import { EmojiPickerButton } from './EmojiPicker';
import { ReactionIcon } from './Reactions';
import {
  MAX_VIDEO_DURATION_SEC,
  compressImageFile,
  formatDurationSec,
  formatRelativeTime,
  getValidatedVideoDuration,
  uploadAuthenticatedMedia,
} from '../lib/media';
import type {
  AppView,
  PostComment,
  PublicProfile,
  SocialPost,
  UserProfile,
  UserRelation,
} from '../types';

interface SocialViewProps {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  initialSection?: string;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onStartMessage: (peer: PublicProfile) => void;
  onOpenProfile?: (uid: string) => void;
}

type SocialTab = 'feed' | 'members' | 'profile';

const REPORT_REASONS = [
  'Spam or misleading content',
  'Harassment or hate speech',
  'Scam or fraudulent promotion',
  'Inappropriate image or video',
  'Impersonation',
  'Other policy violation',
];

function makeSafeHandle(name: string, uid: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 18);
  return `${base || 'member'}_${uid.slice(0, 5).toLowerCase()}`;
}

export function SocialView({
  firebaseUser,
  userProfile,
  isAdmin,
  initialSection,
  onNavigate,
  onStartMessage,
  onOpenProfile,
}: SocialViewProps) {
  const [tab, setTab] = useState<SocialTab>(initialSection === 'members' ? 'members' : 'members');
  const [selectedProfile, setSelectedProfile] = useState<PublicProfile | null>(null);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [myPublicProfile, setMyPublicProfile] = useState<PublicProfile | null>(null);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [relations, setRelations] = useState<Record<string, UserRelation>>({});

  // Composer state
  const [postText, setPostText] = useState('');
  const [postVisibility, setPostVisibility] = useState<'public' | 'followers'>('public');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video'>('none');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [composerSuccess, setComposerSuccess] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Comments drawer per post
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<{ postId: string; commentId: string; name: string } | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'user';
    id: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Members search
  const [memberSearch, setMemberSearch] = useState('');

  // Profile editor state
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editCity, setEditCity] = useState('Swabi');
  const [editAvatar, setEditAvatar] = useState('');
  const [editProfileVis, setEditProfileVis] = useState<'public' | 'followers' | 'private'>('public');
  const [editMsgPrivacy, setEditMsgPrivacy] = useState<'everyone' | 'followers' | 'nobody'>('everyone');
  const [savingProfile, setSavingProfile] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // General feedback banner
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3600);
  };

  useEffect(() => {
    if (initialSection === 'feed') setTab('feed');
    else if (initialSection === 'profile') setTab('profile');
    else if (initialSection === 'members') setTab('members');
  }, [initialSection]);

  // Cleanup object URLs on unmount or change
  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  // Auto-ensure current user's public_profiles document exists
  useEffect(() => {
    if (!firebaseUser) {
      setMyPublicProfile(null);
      return;
    }
    const uid = firebaseUser.uid;
    const profileRef = doc(db, 'public_profiles', uid);
    let active = true;

    const ensureProfile = async () => {
      try {
        const snap = await getDoc(profileRef);
        if (!active) return;
        if (!snap.exists()) {
          const fallbackName = (
            userProfile?.fullName ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Cashbook Member'
          )
            .trim()
            .slice(0, 80);
          const safeName = fallbackName.length >= 2 ? fallbackName : 'Cashbook Member';
          const initialCity = (userProfile?.city || 'Swabi').trim().slice(0, 60) || 'Swabi';
          const payload = {
            uid,
            displayName: safeName,
            handle: makeSafeHandle(safeName, uid),
            bio: 'Member of the Cashbook community.',
            city: initialCity,
            avatarUrl: '',
            isVerifiedMember: false,
            followersCount: 0,
            followingCount: 0,
            postsCount: 0,
            profileVisibility: 'public' as const,
            messagePrivacy: 'everyone' as const,
            updatedAt: serverTimestamp(),
          };
          await setDoc(profileRef, payload);
        }
      } catch (err) {
        console.error('Could not initialize public profile:', err);
      }
    };

    void ensureProfile();

    const unsub = onSnapshot(
      profileRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = { ...(snap.data() as PublicProfile), uid: snap.id };
        setMyPublicProfile(data);
        setEditDisplayName(data.displayName);
        setEditHandle(data.handle);
        setEditBio(data.bio);
        setEditCity(data.city);
        setEditAvatar(data.avatarUrl);
        setEditProfileVis(data.profileVisibility);
        setEditMsgPrivacy(data.messagePrivacy);
      },
      (err) => console.error('public_profiles listener error:', err)
    );

    return () => {
      active = false;
      unsub();
    };
  }, [firebaseUser, userProfile]);

  // Live social posts feed
  useEffect(() => {
    const q = query(collection(db, 'social_posts'), orderBy('createdAt', 'desc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: SocialPost[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SocialPost, 'id'>),
        }));
        setPosts(list);
        setLoadingPosts(false);
      },
      (err) => {
        console.error('social_posts listener error:', err);
        setLoadingPosts(false);
      }
    );
    return () => unsub();
  }, []);

  // Members directory (signed-in only per rules)
  useEffect(() => {
    if (!firebaseUser) {
      setMembers([]);
      return;
    }
    const q = query(collection(db, 'public_profiles'), limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as PublicProfile),
          uid: d.id,
        }));
        setMembers(list);
      },
      (err) => console.error('members listener error:', err)
    );
    return () => unsub();
  }, [firebaseUser]);

  // Current user's likes, follows, and block/mute relations
  useEffect(() => {
    if (!firebaseUser) {
      setLikedPostIds(new Set());
      setFollowingIds(new Set());
      setRelations({});
      return;
    }
    const uid = firebaseUser.uid;
    const likesQ = query(collection(db, 'post_likes'), where('userId', '==', uid));
    const unsubLikes = onSnapshot(likesQ, (snap) => {
      const next = new Set<string>();
      snap.docs.forEach((d) => {
        const data = d.data() as { postId?: string };
        if (data.postId) next.add(data.postId);
      });
      setLikedPostIds(next);
    });

    const followsQ = query(collection(db, 'user_follows'), where('followerId', '==', uid));
    const unsubFollows = onSnapshot(followsQ, (snap) => {
      const next = new Set<string>();
      snap.docs.forEach((d) => {
        const data = d.data() as { followingId?: string };
        if (data.followingId) next.add(data.followingId);
      });
      setFollowingIds(next);
    });

    const relationsQ = query(collection(db, 'user_relations'), where('ownerUid', '==', uid));
    const unsubRelations = onSnapshot(relationsQ, (snap) => {
      const map: Record<string, UserRelation> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as Omit<UserRelation, 'id'>;
        map[data.targetUid] = { id: d.id, ...data };
      });
      setRelations(map);
    });

    return () => {
      unsubLikes();
      unsubFollows();
      unsubRelations();
    };
  }, [firebaseUser]);

  // Listen to comments for the currently expanded post
  useEffect(() => {
    if (!openCommentsPostId) return;
    const q = query(
      collection(db, 'post_comments'),
      where('postId', '==', openCommentsPostId),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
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
        setCommentsByPost((prev) => ({ ...prev, [openCommentsPostId]: rows }));
      },
      (err) => console.error('comments listener error:', err)
    );
    return () => unsub();
  }, [openCommentsPostId]);

  const clearSelectedMedia = () => {
    setMediaType('none');
    setImageDataUrl('');
    setVideoFile(null);
    setVideoDurationSec(0);
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
      setVideoPreviewUrl('');
    }
    if (imageInputRef.current) imageInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
  };

  const handleSelectImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComposerError('');
    try {
      const compressed = await compressImageFile(file, 960, 720, 400000);
      clearSelectedMedia();
      setMediaType('image');
      setImageDataUrl(compressed);
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Failed to process image.');
    }
  };

  const handleSelectVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComposerError('');
    try {
      const duration = await getValidatedVideoDuration(file);
      clearSelectedMedia();
      setMediaType('video');
      setVideoFile(file);
      setVideoDurationSec(duration);
      setVideoPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Invalid video selected.');
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const trimmed = postText.trim();
    if (!trimmed && mediaType === 'none') {
      setComposerError('Write a message or attach a picture or short video (up to 60s).');
      return;
    }
    if (trimmed.length > 1500) {
      setComposerError('Post text must be 1,500 characters or fewer.');
      return;
    }

    setPublishing(true);
    setComposerError('');
    setComposerSuccess('');

    try {
      let finalMediaUrl = '';
      let finalDuration = 0;

      if (mediaType === 'image') {
        finalMediaUrl = imageDataUrl;
      } else if (mediaType === 'video' && videoFile) {
        const uploaded = await uploadAuthenticatedMedia({
          blob: videoFile,
          mimeType: videoFile.type,
          durationSec: videoDurationSec,
          scope: 'public',
        });
        finalMediaUrl = uploaded.url;
        finalDuration = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(1, videoDurationSec));
      }

      const authorName = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      )
        .trim()
        .slice(0, 80);

      const postPayload: Record<string, unknown> = {
        authorId: firebaseUser.uid,
        authorName: authorName.length >= 2 ? authorName : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || '',
        authorCity: (myPublicProfile?.city || userProfile?.city || 'Swabi').slice(0, 60),
        authorVerified: Boolean(myPublicProfile?.isVerifiedMember),
        content: trimmed,
        mediaType,
        mediaUrl: finalMediaUrl,
        visibility: postVisibility,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (mediaType === 'video') {
        postPayload.videoDurationSec = finalDuration;
      }

      await addDoc(collection(db, 'social_posts'), postPayload);

      // Update own postsCount safely
      if (myPublicProfile) {
        await updateDoc(doc(db, 'public_profiles', firebaseUser.uid), {
          postsCount: (myPublicProfile.postsCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      setPostText('');
      clearSelectedMedia();
      setComposerSuccess('Your post is live on Cashbook Social.');
      showToast('success', 'Post published.');
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Could not publish post.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleLike = async (post: SocialPost) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const uid = firebaseUser.uid;
    const likeRef = doc(db, 'post_likes', `${post.id}_${uid}`);
    const postRef = doc(db, 'social_posts', post.id);
    try {
      await runTransaction(db, async (tx) => {
        const likeSnap = await tx.get(likeRef);
        const postSnap = await tx.get(postRef);
        if (!postSnap.exists()) return;
        const currLikes = Number(postSnap.data().likesCount || 0);
        if (likeSnap.exists()) {
          tx.delete(likeRef);
          tx.update(postRef, {
            likesCount: Math.max(0, currLikes - 1),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(likeRef, {
            postId: post.id,
            userId: uid,
            createdAt: serverTimestamp(),
          });
          tx.update(postRef, {
            likesCount: currLikes + 1,
            updatedAt: serverTimestamp(),
          });
        }
      });

      if (!likedPostIds.has(post.id) && post.authorId !== uid) {
        void recordOrganicPointsEvent({
          recipientUid: post.authorId,
          actorUid: uid,
          relatedPostId: post.id,
          eventType: 'like_received',
          deterministicEventId: `like_${post.id}_${uid}`,
          pointsAwarded: 1,
        });
        await addDoc(collection(db, 'notifications'), {
          userId: post.authorId,
          title: 'New Like on Your Post',
          message: `${myPublicProfile?.displayName || 'A Cashbook member'} liked your post.`,
          type: 'social',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update like.');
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
      const commenterName = (
        myPublicProfile?.displayName ||
        userProfile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);

      const commentPayload: Record<string, unknown> = {
        postId: post.id,
        authorId: firebaseUser.uid,
        authorName: commenterName.length >= 2 ? commenterName : 'Cashbook Member',
        authorAvatar: myPublicProfile?.avatarUrl || '',
        content: text.slice(0, 600),
        createdAt: serverTimestamp(),
      };
      if (replyTo && replyTo.postId === post.id) {
        commentPayload.parentCommentId = replyTo.commentId;
        commentPayload.replyToName = replyTo.name.slice(0, 80);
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
        await addDoc(collection(db, 'notifications'), {
          userId: post.authorId,
          title: 'New Comment',
          message: `${commenterName} commented on your post.`,
          type: 'social',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      setCommentInput('');
      if (replyTo && replyTo.postId === post.id) setReplyTo(null);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSharePost = async (post: SocialPost) => {
    const shareUrl = `${window.location.origin}/#social`;
    const shareText = `${post.authorName} on Cashbook: "${post.content.slice(0, 120)}"`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} — ${shareUrl}`);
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
      showToast('success', 'Post link copied to clipboard.');
    } catch {
      showToast('error', 'Could not copy link. Please copy it from the address bar.');
    }
  };

  const handleDeleteOrHidePost = async (post: SocialPost, action: 'delete' | 'hide') => {
    try {
      if (action === 'delete') {
        await deleteDoc(doc(db, 'social_posts', post.id));
        showToast('success', 'Post deleted.');
      } else {
        await updateDoc(doc(db, 'social_posts', post.id), {
          status: 'hidden',
          updatedAt: serverTimestamp(),
        });
        showToast('success', 'Post hidden from public feed.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update post.');
    }
  };

  const handleToggleFollow = async (target: PublicProfile) => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const uid = firebaseUser.uid;
    if (target.uid === uid) return;
    const followRef = doc(db, 'user_follows', `${uid}_${target.uid}`);
    const targetRef = doc(db, 'public_profiles', target.uid);
    const myRef = doc(db, 'public_profiles', uid);
    const isCurrentlyFollowing = followingIds.has(target.uid);

    try {
      if (isCurrentlyFollowing) {
        await deleteDoc(followRef);
        await updateDoc(targetRef, {
          followersCount: Math.max(0, (target.followersCount || 0) - 1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(myRef, {
          followingCount: Math.max(0, (myPublicProfile?.followingCount || 0) - 1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        showToast('success', `Unfollowed ${target.displayName}.`);
      } else {
        await setDoc(followRef, {
          followerId: uid,
          followingId: target.uid,
          createdAt: serverTimestamp(),
        });
        await updateDoc(targetRef, {
          followersCount: (target.followersCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(myRef, {
          followingCount: (myPublicProfile?.followingCount || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await addDoc(collection(db, 'notifications'), {
          userId: target.uid,
          title: 'New Follower',
          message: `${myPublicProfile?.displayName || 'A Cashbook member'} started following you.`,
          type: 'social',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
        showToast('success', `Following ${target.displayName}.`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update follow status.');
    }
  };

  const handleToggleRelation = async (targetUid: string, field: 'blocked' | 'muted') => {
    if (!firebaseUser) {
      onNavigate('auth');
      return;
    }
    const uid = firebaseUser.uid;
    if (targetUid === uid) return;
    const relId = `${uid}_${targetUid}`;
    const existing = relations[targetUid];
    const nextBlocked = field === 'blocked' ? !(existing?.blocked ?? false) : existing?.blocked ?? false;
    const nextMuted = field === 'muted' ? !(existing?.muted ?? false) : existing?.muted ?? false;

    try {
      await setDoc(doc(db, 'user_relations', relId), {
        ownerUid: uid,
        targetUid,
        blocked: nextBlocked,
        muted: nextMuted,
        updatedAt: serverTimestamp(),
      });
      showToast(
        'success',
        field === 'blocked'
          ? nextBlocked
            ? 'Member blocked. Their posts and messages are hidden.'
            : 'Member unblocked.'
          : nextMuted
            ? 'Member muted from your feed.'
            : 'Member unmuted.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update preference.');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !reportTarget) {
      onNavigate('auth');
      return;
    }
    setSubmittingReport(true);
    try {
      await addDoc(collection(db, 'social_reports'), {
        reporterUid: firebaseUser.uid,
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 600),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportTarget(null);
      setReportDetails('');
      showToast('success', 'Report submitted to the Cashbook moderation team.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 420, 420, 180000);
      setEditAvatar(compressed);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not process avatar.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanName = editDisplayName.trim();
    const cleanHandle = editHandle.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40);
    if (cleanName.length < 2) {
      showToast('error', 'Display name must be at least 2 characters.');
      return;
    }
    if (cleanHandle.length < 2) {
      showToast('error', 'Handle must be at least 2 letters or numbers.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateDoc(doc(db, 'public_profiles', firebaseUser.uid), {
        displayName: cleanName.slice(0, 80),
        handle: cleanHandle,
        bio: editBio.trim().slice(0, 280),
        city: editCity.trim().slice(0, 60) || 'Swabi',
        avatarUrl: editAvatar,
        profileVisibility: editProfileVis,
        messagePrivacy: editMsgPrivacy,
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Profile and privacy settings saved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const visiblePosts = useMemo(() => {
    return posts.filter((post) => {
      if (post.status !== 'active' && !isAdmin && post.authorId !== firebaseUser?.uid) {
        return false;
      }
      const rel = relations[post.authorId];
      if (rel?.blocked || rel?.muted) return false;
      if (
        post.visibility === 'followers' &&
        post.authorId !== firebaseUser?.uid &&
        !isAdmin &&
        !followingIds.has(post.authorId)
      ) {
        return false;
      }
      return true;
    });
  }, [posts, relations, firebaseUser, isAdmin, followingIds]);

  const filteredMembers = useMemo(() => {
    const term = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (m.uid === firebaseUser?.uid) return false;
      if (!isAdmin && m.profileVisibility === 'private') return false;
      if (!term) return true;
      return (
        m.displayName.toLowerCase().includes(term) ||
        m.handle.toLowerCase().includes(term) ||
        m.city.toLowerCase().includes(term)
      );
    });
  }, [members, memberSearch, firebaseUser, isAdmin]);

  const findProfileForAuthor = (authorId: string): PublicProfile => {
    const found = members.find((m) => m.uid === authorId);
    if (found) return found;
    const post = posts.find((p) => p.authorId === authorId);
    return {
      uid: authorId,
      displayName: post?.authorName || 'Cashbook Member',
      handle: makeSafeHandle(post?.authorName || 'member', authorId),
      bio: '',
      city: post?.authorCity || 'Pakistan',
      avatarUrl: post?.authorAvatar || '',
      isVerifiedMember: Boolean(post?.authorVerified),
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      profileVisibility: 'public',
      messagePrivacy: 'everyone',
    };
  };

  const blockedList = useMemo(() => {
    return Object.values(relations).filter((r) => r.blocked || r.muted);
  }, [relations]);

  return (
    <div className="max-w-3xl lg:max-w-5xl mx-auto px-3 sm:px-5 py-4 sm:py-6 cb-fade-in space-y-4">
      {/* Compact Header Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#1C1E21] dark:text-[#E4E6EB]">
            {tab === 'members' ? 'Friends' : tab === 'profile' ? 'Profile Settings' : 'Community Feed'}
          </h1>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
            {tab === 'members'
              ? 'Manage friend requests, your friends list, and people you may know.'
              : tab === 'profile'
                ? 'Update your public Cashbook profile and privacy controls.'
                : 'Posts, photos, and short videos from Cashbook members.'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              tab === 'members'
                ? 'bg-[#E8F4F8] text-[#0E8FA8] dark:bg-[#0E8FA8]/20 dark:text-[#7DD3FC]'
                : 'bg-white dark:bg-[#242526] text-[#65676B] dark:text-[#B0B3B8] border border-[#E4E6EB] dark:border-[#3E4042] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
            }`}
          >
            Friends
          </button>
          <button
            type="button"
            onClick={() => setTab('feed')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              tab === 'feed'
                ? 'bg-[#E8F4F8] text-[#0E8FA8] dark:bg-[#0E8FA8]/20 dark:text-[#7DD3FC]'
                : 'bg-white dark:bg-[#242526] text-[#65676B] dark:text-[#B0B3B8] border border-[#E4E6EB] dark:border-[#3E4042] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
            }`}
          >
            All Posts
          </button>
          {firebaseUser && (
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                tab === 'profile'
                  ? 'bg-[#E8F4F8] text-[#0E8FA8] dark:bg-[#0E8FA8]/20 dark:text-[#7DD3FC]'
                  : 'bg-white dark:bg-[#242526] text-[#65676B] dark:text-[#B0B3B8] border border-[#E4E6EB] dark:border-[#3E4042] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Privacy
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('messages')}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-[#242526] text-[#0E8FA8] dark:text-[#7DD3FC] border border-[#E4E6EB] dark:border-[#3E4042] hover:bg-[#E8F4F8] dark:hover:bg-[#3A3B3C] transition-colors cursor-pointer shrink-0"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Messages
          </button>
        </div>
      </div>

      {/* Inline Toast */}
      {toast && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
          role="status"
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* FEED TAB */}
      {tab === 'feed' && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Main Column */}
          <div className="lg:col-span-8 space-y-6">
            {/* Composer */}
            {firebaseUser ? (
              <form
                onSubmit={handlePublishPost}
                className="cb-card p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  {myPublicProfile?.avatarUrl ? (
                    <img
                      src={myPublicProfile.avatarUrl}
                      alt={myPublicProfile.displayName}
                      className="w-10 h-10 rounded-full object-cover border border-[#38BDF8]/40 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center text-[#0E8FA8] dark:text-[#7DD3FC] font-bold text-sm shrink-0">
                      {(myPublicProfile?.displayName || 'C').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <textarea
                    value={postText}
                    onChange={(e) => setPostText(e.target.value)}
                    placeholder="Share an update with the Cashbook community..."
                    rows={3}
                    maxLength={1500}
                    className="w-full bg-[#F4F6F9] dark:bg-[#3A3B3C] border border-[#0F172A]/[0.08] dark:border-[#3E4042] focus:border-[#0E8FA8] focus:bg-white dark:focus:bg-[#2F3134] rounded-2xl px-4 py-3 text-[15px] leading-relaxed text-[#111318] dark:text-[#E4E6EB] placeholder:text-[#65676B] dark:placeholder:text-[#B0B3B8] outline-none resize-none transition-colors"
                  />
                </div>

                {/* Selected Media Preview */}
                {mediaType === 'image' && imageDataUrl && (
                  <div className="relative rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042]">
                    <img
                      src={imageDataUrl}
                      alt="Selected upload"
                      className="w-full max-h-80 object-contain bg-black"
                    />
                    <button
                      type="button"
                      onClick={clearSelectedMedia}
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white force-white hover:bg-black cursor-pointer"
                      aria-label="Remove image"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {mediaType === 'video' && videoPreviewUrl && (
                  <div className="relative rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-black">
                    <video src={videoPreviewUrl} controls className="w-full max-h-80" />
                    <div className="absolute top-2 left-2 px-2.5 py-1 rounded-md bg-black/75 text-xs font-mono text-white force-white">
                      {formatDurationSec(videoDurationSec)} / 1:00 max
                    </div>
                    <button
                      type="button"
                      onClick={clearSelectedMedia}
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white force-white hover:bg-black cursor-pointer"
                      aria-label="Remove video"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {composerError && (
                  <p className="text-xs text-red-400 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {composerError}
                  </p>
                )}
                {composerSuccess && (
                  <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {composerSuccess}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042]">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSelectImage}
                      className="hidden"
                    />
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      onChange={handleSelectVideo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F4F6F9] dark:bg-[#3A3B3C] text-[#111318] dark:text-[#E4E6EB] hover:bg-[#ECF7F5] dark:hover:bg-[#4E4F50] text-[13px] font-semibold transition-all active:scale-95 cursor-pointer"
                    >
                      <ImageIcon className="w-[18px] h-[18px] text-[#129E86] shrink-0" strokeWidth={2.1} />
                      Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F4F6F9] dark:bg-[#3A3B3C] text-[#111318] dark:text-[#E4E6EB] hover:bg-[#FDF0F3] dark:hover:bg-[#4E4F50] text-[13px] font-semibold transition-all active:scale-95 cursor-pointer"
                    >
                      <Video className="w-[18px] h-[18px] text-[#D94E6A] shrink-0" strokeWidth={2.1} />
                      Video (≤60s)
                    </button>
                    <EmojiPickerButton
                      size="sm"
                      onSelect={(emoji) => setPostText((prev) => `${prev}${emoji}`.slice(0, 1500))}
                    />
                    <select
                      value={postVisibility}
                      onChange={(e) =>
                        setPostVisibility(e.target.value as 'public' | 'followers')
                      }
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-[#F4F6F9] dark:bg-[#3A3B3C] border border-[#0F172A]/[0.08] dark:border-[#3E4042] text-[13px] font-medium text-[#111318] dark:text-[#E4E6EB] outline-none cursor-pointer"
                      aria-label="Post visibility"
                    >
                      <option value="public">Public</option>
                      <option value="followers">Followers only</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={publishing}
                    className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-r from-[#0E8FA8] to-[#129E86] hover:from-[#0A7A90] hover:to-[#0F8974] text-white force-white disabled:opacity-60 font-bold text-[13px] shadow-[0_6px_16px_rgba(14,143,168,0.24)] transition-all active:scale-95 cursor-pointer"
                  >
                    {publishing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Publishing...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Post
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="cb-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Join the Conversation</h2>
                  <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
                    Sign in to publish posts, share short videos, follow members, and send private messages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('auth')}
                  className="px-5 py-2.5 rounded-lg cb-btn-primary font-semibold text-sm shrink-0 cursor-pointer"
                >
                  Login / Register
                </button>
              </div>
            )}

            {/* Feed List */}
            {loadingPosts ? (
              <div className="py-16 flex items-center justify-center gap-2 text-[#65676B] dark:text-[#B0B3B8] text-sm">
                <Loader2 className="w-5 h-5 animate-spin text-[#0E8FA8] dark:text-[#7DD3FC]" />
                Loading community feed...
              </div>
            ) : visiblePosts.length === 0 ? (
              <div className="cb-card p-12 text-center">
                <Users className="w-10 h-10 text-[#0E8FA8]/70 mx-auto mb-3" />
                <h3 className="text-base font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">No posts yet</h3>
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
                  Be the first member to share an update, photo, or short clip on Cashbook.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {visiblePosts.map((post) => {
                  const isOwn = firebaseUser?.uid === post.authorId;
                  const liked = likedPostIds.has(post.id);
                  const following = followingIds.has(post.authorId);
                  const commentsOpen = openCommentsPostId === post.id;
                  const comments = commentsByPost[post.id] || [];

                  return (
                    <article
                      key={post.id}
                      className={`cb-card border p-5 space-y-4 ${
                        post.status !== 'active'
                          ? 'border-amber-500/40 opacity-80'
                          : 'border-[#E4E6EB] dark:border-[#3E4042]'
                      }`}
                    >
                      {/* Author Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenProfile
                                ? onOpenProfile(post.authorId)
                                : setSelectedProfile(findProfileForAuthor(post.authorId))
                            }
                            className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/40 cursor-pointer"
                            aria-label={`View ${post.authorName}'s profile`}
                          >
                            {post.authorAvatar ? (
                              <img
                                src={post.authorAvatar}
                                alt={post.authorName}
                                className="w-10 h-10 rounded-full object-cover border border-white/80 shadow-xs"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center text-[#0E8FA8] dark:text-[#7DD3FC] font-semibold text-sm">
                                {post.authorName.charAt(0).toUpperCase()}
                              </div>
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenProfile
                                    ? onOpenProfile(post.authorId)
                                    : setSelectedProfile(findProfileForAuthor(post.authorId))
                                }
                                className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB] truncate hover:underline cursor-pointer text-left"
                              >
                                {post.authorName}
                              </button>
                              {post.authorVerified && (
                                <VerifiedBadge variant="verified" size="xs" />
                              )}
                              {post.status !== 'active' && (
                                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/30">
                                  {post.status}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {post.authorCity}
                              </span>
                              <span>·</span>
                              <span>{formatRelativeTime(post.createdAt)}</span>
                              <span>·</span>
                              {post.visibility === 'followers' ? (
                                <Lock className="w-3 h-3" aria-label="Followers only" />
                              ) : (
                                <Globe className="w-3 h-3" aria-label="Public" />
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {firebaseUser && !isOwn && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleFollow(findProfileForAuthor(post.authorId))}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                  following
                                    ? 'bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#1C1E21] dark:text-[#E4E6EB] border border-[#E4E6EB] dark:border-[#3E4042]'
                                    : 'bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] hover:bg-[#DCEEF4]'
                                }`}
                              >
                                {following ? (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5" />
                                    Following
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="w-3.5 h-3.5" />
                                    Follow
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onStartMessage(findProfileForAuthor(post.authorId))}
                                className="p-1.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#1C1E21] dark:text-[#E4E6EB] hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] transition-colors cursor-pointer"
                                title="Send private message"
                                aria-label="Send private message"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {(isOwn || isAdmin) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteOrHidePost(post, 'delete')}
                              className="p-1.5 rounded-lg text-[#65676B] dark:text-[#B0B3B8] hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                              title="Delete post"
                              aria-label="Delete post"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && post.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteOrHidePost(post, 'hide')}
                              className="p-1.5 rounded-lg text-[#65676B] dark:text-[#B0B3B8] hover:text-amber-300 hover:bg-amber-950/30 transition-colors cursor-pointer"
                              title="Hide post"
                              aria-label="Hide post"
                            >
                              <EyeOff className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Content */}
                      {post.content && (
                        <p className="text-sm text-[#1C1E21] dark:text-[#E4E6EB] whitespace-pre-wrap leading-relaxed">
                          {post.content}
                        </p>
                      )}

                      {/* Media */}
                      {post.mediaType === 'image' && post.mediaUrl && (
                        <div className="rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-black">
                          <img
                            src={post.mediaUrl}
                            alt="Post attachment"
                            className="w-full max-h-[460px] object-contain"
                            loading="lazy"
                          />
                        </div>
                      )}
                      {post.mediaType === 'video' && post.mediaUrl && (
                        <div className="rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-black relative">
                          <video
                            src={post.mediaUrl}
                            controls
                            preload="metadata"
                            className="w-full max-h-[460px]"
                          />
                          {post.videoDurationSec ? (
                            <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono text-white force-white">
                              {formatDurationSec(post.videoDurationSec)}
                            </span>
                          ) : null}
                        </div>
                      )}

                      {/* Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042]">
                        <div className="flex items-center gap-1.5 sm:gap-3">
                          <button
                            type="button"
                            onClick={() => handleToggleLike(post)}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-all active:scale-95 cursor-pointer tabular-nums ${
                              liked
                                ? 'text-[#E14A67] bg-[#FDF0F3] dark:bg-[#E14A67]/15'
                                : 'text-[#4F5867] dark:text-[#B0B3B8] hover:text-[#111318] dark:hover:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                            }`}
                          >
                            {liked ? (
                              <ReactionIcon type="love" size={18} />
                            ) : (
                              <Heart className="w-[18px] h-[18px]" strokeWidth={2} />
                            )}
                            <span>{post.likesCount || 0}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenCommentsPostId((prev) => (prev === post.id ? null : post.id))
                            }
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-all active:scale-95 cursor-pointer tabular-nums ${
                              commentsOpen
                                ? 'text-[#0E8FA8] dark:text-[#7DD3FC] bg-[#E8F4F8] dark:bg-[#0E8FA8]/20'
                                : 'text-[#4F5867] dark:text-[#B0B3B8] hover:text-[#111318] dark:hover:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                            }`}
                          >
                            <MessageCircle className="w-[18px] h-[18px]" strokeWidth={2} />
                            <span>{post.commentsCount || 0}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSharePost(post)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold text-[#4F5867] dark:text-[#B0B3B8] hover:text-[#111318] dark:hover:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-all active:scale-95 cursor-pointer tabular-nums"
                          >
                            <Share2 className="w-[18px] h-[18px]" strokeWidth={2} />
                            <span>{post.sharesCount || 0}</span>
                          </button>
                        </div>

                        {firebaseUser && !isOwn && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleRelation(post.authorId, 'muted')}
                              className="p-1.5 rounded-lg text-[#65676B] dark:text-[#B0B3B8] hover:text-amber-300 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors cursor-pointer"
                              title="Mute author"
                              aria-label="Mute author"
                            >
                              <VolumeX className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleRelation(post.authorId, 'blocked')}
                              className="p-1.5 rounded-lg text-[#65676B] dark:text-[#B0B3B8] hover:text-red-400 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors cursor-pointer"
                              title="Block author"
                              aria-label="Block author"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReportTarget({
                                  type: 'post',
                                  id: post.id,
                                  label: `Post by ${post.authorName}`,
                                })
                              }
                              className="p-1.5 rounded-lg text-[#65676B] dark:text-[#B0B3B8] hover:text-red-400 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors cursor-pointer"
                              title="Report post"
                              aria-label="Report post"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Comments Drawer */}
                      {commentsOpen && (
                        <div className="pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042] space-y-3">
                          {comments.length === 0 ? (
                            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">No comments yet. Start the discussion.</p>
                          ) : (
                            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                              {comments.map((c) => (
                                <div
                                  key={c.id}
                                  className={`bg-[#F0F2F5] dark:bg-[#3A3B3C] border border-[#E4E6EB] dark:border-[#3E4042] rounded-xl px-3.5 py-2.5 text-xs ${
                                    c.parentCommentId ? 'ml-6 border-l-2 border-l-[#38BDF8]/60' : ''
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 mb-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenProfile
                                            ? onOpenProfile(c.authorId)
                                            : setSelectedProfile(findProfileForAuthor(c.authorId))
                                        }
                                        className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB] hover:underline cursor-pointer"
                                      >
                                        {c.authorName}
                                      </button>
                                      {c.replyToName && (
                                        <span className="text-[10px] text-[#0E8FA8] dark:text-[#7DD3FC]">
                                          replying to {c.replyToName}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[#65676B] dark:text-[#B0B3B8]">
                                      {formatRelativeTime(c.createdAt)}
                                    </span>
                                  </div>
                                  <p className="text-[#1C1E21] dark:text-[#E4E6EB] whitespace-pre-wrap">{c.content}</p>
                                  {firebaseUser && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReplyTo({
                                          postId: post.id,
                                          commentId: c.id,
                                          name: c.authorName,
                                        })
                                      }
                                      className="mt-1 text-[10px] font-medium text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                                    >
                                      Reply
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {firebaseUser ? (
                            <div className="space-y-1.5">
                              {replyTo && replyTo.postId === post.id && (
                                <div className="flex items-center justify-between gap-2 text-[11px] text-[#0E8FA8] dark:text-[#7DD3FC] bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/30 rounded-lg px-2.5 py-1">
                                  <span>Replying to {replyTo.name}</span>
                                  <button
                                    type="button"
                                    onClick={() => setReplyTo(null)}
                                    className="text-[#65676B] dark:text-[#B0B3B8] hover:text-[#1C1E21] dark:hover:text-[#E4E6EB] cursor-pointer"
                                    aria-label="Cancel reply"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={commentInput}
                                  onChange={(e) => setCommentInput(e.target.value)}
                                  placeholder={
                                    replyTo && replyTo.postId === post.id
                                      ? `Reply to ${replyTo.name}...`
                                      : 'Write a comment...'
                                  }
                                  maxLength={600}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      void handleAddComment(post);
                                    }
                                  }}
                                  className="flex-1 bg-[#F4F6F9] dark:bg-[#3A3B3C] border border-[#E4E6EB] dark:border-[#3E4042] focus:border-[#0E8FA8] rounded-lg px-3 py-2 text-xs text-[#1C1E21] dark:text-[#E4E6EB] placeholder:text-[#65676B] dark:placeholder:text-[#B0B3B8] outline-none"
                                />
                                <EmojiPickerButton
                                  size="sm"
                                  onSelect={(emoji) => setCommentInput((prev) => `${prev}${emoji}`.slice(0, 600))}
                                />
                                <button
                                  type="button"
                                  disabled={submittingComment || !commentInput.trim()}
                                  onClick={() => void handleAddComment(post)}
                                  className="px-3.5 py-2 rounded-lg cb-btn-primary disabled:opacity-50 text-xs font-semibold cursor-pointer"
                                >
                                  {replyTo && replyTo.postId === post.id ? 'Post Reply' : 'Reply'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                              <button
                                type="button"
                                onClick={() => onNavigate('auth')}
                                className="text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                              >
                                Sign in
                              </button>{' '}
                              to post a comment.
                            </p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5">
            {myPublicProfile && (
              <div className="cb-card p-5 space-y-4">
                <div className="flex items-center gap-3">
                  {myPublicProfile.avatarUrl ? (
                    <img
                      src={myPublicProfile.avatarUrl}
                      alt={myPublicProfile.displayName}
                      className="w-12 h-12 rounded-full object-cover border border-[#38BDF8]/50"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center text-[#0E8FA8] dark:text-[#7DD3FC] font-bold text-lg">
                      {myPublicProfile.displayName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                        {myPublicProfile.displayName}
                      </h3>
                      {(myPublicProfile.isOfficial || myPublicProfile.isVerifiedMember) && (
                        <VerifiedBadge
                          variant={myPublicProfile.isOfficial ? 'official' : 'verified'}
                          size="xs"
                        />
                      )}
                    </div>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] font-mono truncate">
                      @{myPublicProfile.handle}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[#1C1E21] dark:text-[#E4E6EB] leading-relaxed">
                  {myPublicProfile.bio || 'No bio added yet.'}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042] text-center">
                  <div>
                    <p className="text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB] font-mono">
                      {myPublicProfile.postsCount || 0}
                    </p>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Posts</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB] font-mono">
                      {myPublicProfile.followersCount || 0}
                    </p>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Followers</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB] font-mono">
                      {myPublicProfile.followingCount || 0}
                    </p>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Following</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('profile')}
                  className="w-full py-2 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:hover:bg-[#4E4F50] border border-[#E4E6EB] dark:border-[#3E4042] text-xs font-medium text-[#1C1E21] dark:text-[#E4E6EB] cursor-pointer"
                >
                  Edit Profile & Privacy
                </button>
              </div>
            )}

            <div className="cb-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Community Safety</h3>
              <ul className="space-y-2 text-xs text-[#65676B] dark:text-[#B0B3B8] leading-relaxed">
                <li>• Videos are limited to 60 seconds and 12 MB for smooth playback.</li>
                <li>• Block or mute any member anytime to hide their posts and messages.</li>
                <li>• Report scams or harmful content directly to our moderation desk.</li>
                <li>• Private messaging supports text, images, voice notes, and short videos — no voice or video calls.</li>
              </ul>
            </div>

            {blockedList.length > 0 && (
              <div className="cb-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Blocked & Muted</h3>
                <div className="space-y-2">
                  {blockedList.map((rel) => {
                    const member = members.find((m) => m.uid === rel.targetUid);
                    return (
                      <div
                        key={rel.id}
                        className="flex items-center justify-between gap-2 text-xs bg-[#F0F2F5] dark:bg-[#3A3B3C] border border-[#E4E6EB] dark:border-[#3E4042] rounded-lg px-3 py-2"
                      >
                        <span className="text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                          {member?.displayName || rel.targetUid.slice(0, 10)}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {rel.muted && (
                            <button
                              type="button"
                              onClick={() => handleToggleRelation(rel.targetUid, 'muted')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#F0F2F5] dark:bg-[#3A3B3C] text-amber-300 hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] cursor-pointer"
                            >
                              <Volume2 className="w-3 h-3" />
                              Unmute
                            </button>
                          )}
                          {rel.blocked && (
                            <button
                              type="button"
                              onClick={() => handleToggleRelation(rel.targetUid, 'blocked')}
                              className="px-2 py-1 rounded bg-[#F0F2F5] dark:bg-[#3A3B3C] text-emerald-300 hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] cursor-pointer"
                            >
                              Unblock
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* MEMBERS / FRIENDS TAB */}
      {tab === 'members' && (
        <div className="space-y-4">
          {!firebaseUser ? (
            <div className="cb-card p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-[#0E8FA8] mx-auto" />
              <h3 className="text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Sign in to see Friends
              </h3>
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                Connect with people, accept friend requests, and view member profiles after signing in.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('auth')}
                className="cb-btn-primary px-5 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Login / Register
              </button>
            </div>
          ) : (
            <>
              <FriendsNetworkPanel
                currentUid={firebaseUser.uid}
                currentName={
                  myPublicProfile?.displayName ||
                  userProfile?.fullName ||
                  firebaseUser.displayName ||
                  'Cashbook Member'
                }
                currentAvatar={myPublicProfile?.avatarUrl || ''}
                members={members}
                followingIds={followingIds}
                onStartMessage={onStartMessage}
                onToggleFollow={handleToggleFollow}
                onSelectProfile={(p) =>
                  onOpenProfile ? onOpenProfile(p.uid) : setSelectedProfile(p)
                }
                showHeader={false}
              />

              {/* Directory Search */}
              <div className="cb-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[17px] font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    Browse All People
                  </h2>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search name, @handle, city..."
                      className="w-full h-9 rounded-full bg-[#F4F6F9] dark:bg-[#3A3B3C] pl-9 pr-4 text-xs text-[#1C1E21] dark:text-[#E4E6EB] placeholder:text-[#65676B] dark:placeholder:text-[#B0B3B8] focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/30"
                    />
                  </div>
                </div>

                {filteredMembers.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                    No matching members found.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredMembers.map((member) => {
                      const isFollowing = followingIds.has(member.uid);
                      const rel = relations[member.uid];
                      const canMessage =
                        !rel?.blocked &&
                        (member.messagePrivacy === 'everyone' ||
                          (member.messagePrivacy === 'followers' && isFollowing));

                      return (
                        <div
                          key={member.uid}
                          className="rounded-xl border border-[#E4E6EB] dark:border-[#3E4042] bg-white dark:bg-[#242526] p-4 flex flex-col justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onOpenProfile
                                ? onOpenProfile(member.uid)
                                : setSelectedProfile(member)
                            }
                            className="flex items-start gap-3 text-left cursor-pointer"
                          >
                            {member.avatarUrl ? (
                              <img
                                src={member.avatarUrl}
                                alt={member.displayName}
                                className="w-12 h-12 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042] shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] font-bold text-base flex items-center justify-center shrink-0">
                                {member.displayName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <h3 className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                                  {member.displayName}
                                </h3>
                                {(member.isVerifiedMember || member.isOfficial) && (
                                  <VerifiedBadge
                                    variant={member.isOfficial ? 'official' : 'verified'}
                                    size="xs"
                                  />
                                )}
                              </div>
                              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] truncate">
                                @{member.handle}
                              </p>
                              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] mt-0.5 inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {member.city}
                              </p>
                            </div>
                          </button>

                          {member.bio && (
                            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] line-clamp-2">
                              {member.bio}
                            </p>
                          )}

                          <div className="flex items-center gap-1.5 pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042]">
                            <button
                              type="button"
                              onClick={() => handleToggleFollow(member)}
                              className={`flex-1 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                isFollowing ? 'cb-btn-secondary' : 'cb-btn-primary'
                              }`}
                            >
                              {isFollowing ? 'Following' : 'Follow'}
                            </button>
                            <button
                              type="button"
                              disabled={!canMessage}
                              onClick={() => onStartMessage(member)}
                              className="h-8 px-3 rounded-lg cb-btn-secondary disabled:opacity-40 text-xs font-semibold cursor-pointer"
                              title={canMessage ? 'Send message' : 'Messaging restricted'}
                            >
                              Message
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReportTarget({
                                  type: 'user',
                                  id: member.uid,
                                  label: member.displayName,
                                })
                              }
                              className="w-8 h-8 rounded-lg text-[#65676B] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center justify-center cursor-pointer"
                              title="Report user"
                              aria-label="Report user"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* PROFILE & PRIVACY TAB */}
      {tab === 'profile' && firebaseUser && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-2xl cb-card p-5 sm:p-6 space-y-5"
        >
          <h2 className="text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            Public Profile &amp; Privacy Settings
          </h2>

          <div className="flex items-center gap-4">
            {editAvatar ? (
              <img
                src={editAvatar}
                alt="Profile avatar"
                className="w-16 h-16 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042]"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] font-bold text-2xl flex items-center justify-center">
                {(editDisplayName || 'C').charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="cb-btn-secondary px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Upload Profile Picture
              </button>
              {editAvatar && (
                <button
                  type="button"
                  onClick={() => setEditAvatar('')}
                  className="ml-2 text-xs text-[#65676B] hover:text-rose-600 cursor-pointer"
                >
                  Remove
                </button>
              )}
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] mt-1">
                JPEG, PNG, or WebP (auto-compressed).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Display Name</span>
              <input
                type="text"
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                maxLength={80}
                required
                className="cb-input w-full px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Handle</span>
              <input
                type="text"
                value={editHandle}
                onChange={(e) => setEditHandle(e.target.value)}
                maxLength={40}
                required
                className="cb-input w-full px-3.5 py-2.5 text-sm font-mono"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">City</span>
            <input
              type="text"
              value={editCity}
              onChange={(e) => setEditCity(e.target.value)}
              maxLength={60}
              required
              className="cb-input w-full px-3.5 py-2.5 text-sm"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Bio</span>
              <EmojiPickerButton
                size="sm"
                onSelect={(emoji) => setEditBio((prev) => `${prev}${emoji}`.slice(0, 280))}
              />
            </div>
            <textarea
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              rows={3}
              maxLength={280}
              className="cb-input w-full px-3.5 py-2.5 text-sm resize-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042]">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Profile Visibility</span>
              <select
                value={editProfileVis}
                onChange={(e) =>
                  setEditProfileVis(e.target.value as 'public' | 'followers' | 'private')
                }
                className="cb-input w-full px-3.5 py-2.5 text-sm"
              >
                <option value="public">Public (listed in directory)</option>
                <option value="followers">Followers only</option>
                <option value="private">Private (hidden from directory)</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Who Can Message Me</span>
              <select
                value={editMsgPrivacy}
                onChange={(e) =>
                  setEditMsgPrivacy(e.target.value as 'everyone' | 'followers' | 'nobody')
                }
                className="cb-input w-full px-3.5 py-2.5 text-sm"
              >
                <option value="everyone">Everyone</option>
                <option value="followers">People I follow</option>
                <option value="nobody">Nobody</option>
              </select>
            </label>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setTab('members')}
              className="cb-btn-secondary px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProfile}
              className="cb-btn-primary inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Save Settings
            </button>
          </div>
        </form>
      )}

      {/* PUBLIC PROFILE MODAL */}
      {selectedProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => setSelectedProfile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#242526] rounded-2xl overflow-hidden shadow-2xl border border-[#E4E6EB] dark:border-[#3E4042] cb-modal-in"
          >
            {/* Cover */}
            <div className="relative h-32 bg-[radial-gradient(24rem_14rem_at_15%_20%,rgba(220,242,248,0.85),transparent_65%),radial-gradient(20rem_12rem_at_85%_35%,rgba(215,244,236,0.75),transparent_65%),linear-gradient(135deg,#F7F9FB_0%,#EAEFF4_100%)] dark:bg-[linear-gradient(135deg,#181C26_0%,#212838_100%)]">
              {selectedProfile.coverUrl && (
                <img
                  src={selectedProfile.coverUrl}
                  alt="Cover"
                  className="w-full h-full object-cover"
                />
              )}
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                aria-label="Close profile"
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white force-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pb-5">
              <div className="-mt-12 mb-3 flex items-end justify-between gap-3">
                {selectedProfile.avatarUrl ? (
                  <img
                    src={selectedProfile.avatarUrl}
                    alt={selectedProfile.displayName}
                    className="w-24 h-24 rounded-full object-cover border-4 border-white dark:border-[#242526] shadow-md bg-white"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] font-extrabold text-3xl flex items-center justify-center border-4 border-white dark:border-[#242526] shadow-md">
                    {selectedProfile.displayName.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xl font-extrabold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {selectedProfile.displayName}
                  </h3>
                  {(selectedProfile.isVerifiedMember || selectedProfile.isOfficial) && (
                    <VerifiedBadge
                      variant={selectedProfile.isOfficial ? 'official' : 'verified'}
                      size="sm"
                    />
                  )}
                </div>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  @{selectedProfile.handle}
                  {selectedProfile.city ? ` · ${selectedProfile.city}` : ''}
                </p>
                {selectedProfile.bio && (
                  <p className="text-sm text-[#1C1E21] dark:text-[#E4E6EB] pt-1 leading-relaxed">
                    {selectedProfile.bio}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 my-4 py-3 border-y border-[#E4E6EB] dark:border-[#3E4042] text-center">
                <div>
                  <p className="text-base font-extrabold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {selectedProfile.postsCount || 0}
                  </p>
                  <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Posts</p>
                </div>
                <div>
                  <p className="text-base font-extrabold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {selectedProfile.followersCount || 0}
                  </p>
                  <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Followers</p>
                </div>
                <div>
                  <p className="text-base font-extrabold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {selectedProfile.followingCount || 0}
                  </p>
                  <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Following</p>
                </div>
              </div>

              {firebaseUser && selectedProfile.uid !== firebaseUser.uid && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleFollow(selectedProfile)}
                    className={`flex-1 h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      followingIds.has(selectedProfile.uid) ? 'cb-btn-secondary' : 'cb-btn-primary'
                    }`}
                  >
                    {followingIds.has(selectedProfile.uid) ? (
                      <>
                        <UserCheck className="w-4 h-4" />
                        Following
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" />
                        Follow
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const peer = selectedProfile;
                      setSelectedProfile(null);
                      onStartMessage(peer);
                    }}
                    className="flex-1 h-10 rounded-lg cb-btn-secondary text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Message
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* REPORT MODAL */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md bg-white dark:bg-[#242526] border border-[#E4E6EB] dark:border-[#3E4042] rounded-2xl p-5 space-y-4 shadow-2xl cb-modal-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  Submit Moderation Report
                </h3>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                  {reportTarget.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Reason</span>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="cb-input w-full px-3 py-2.5 text-sm"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                Additional Details (Optional)
              </span>
              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                rows={3}
                maxLength={600}
                placeholder="Describe what happened..."
                className="cb-input w-full px-3 py-2.5 text-sm resize-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="cb-btn-secondary px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white force-white text-sm font-semibold cursor-pointer"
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
