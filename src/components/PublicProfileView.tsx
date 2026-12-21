import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  MapPin,
  UserPlus,
  UserCheck,
  UserMinus,
  MessageCircle,
  MoreHorizontal,
  Heart,
  MessageSquare,
  Share2,
  Grid,
  Image as ImageIcon,
  Clapperboard,
  Info,
  ShieldAlert,
  VolumeX,
  Volume2,
  Ban,
  Edit3,
  X,
  Check,
  Clock,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { formatRelativeTime } from '../lib/media';
import { VerifiedBadge } from './VerifiedBadge';
import type {
  FriendRequestRecord,
  PublicProfile,
  SocialPost,
  UserProfile,
  UserRelation,
} from '../types';

interface PublicProfileViewProps {
  profileUid: string;
  firebaseUser: User | null;
  currentUserProfile: UserProfile | null;
  onBack: () => void;
  onRequireAuth: () => void;
  onEditOwnProfile: () => void;
  onMessageUser: (uid: string, name: string) => void;
  onOpenProfile: (uid: string) => void;
}

type ProfileTab = 'posts' | 'photos' | 'reels' | 'details';

export function PublicProfileView({
  profileUid,
  firebaseUser,
  currentUserProfile,
  onBack,
  onRequireAuth,
  onEditOwnProfile,
  onMessageUser,
}: PublicProfileViewProps) {
  const [targetProfile, setTargetProfile] = useState<PublicProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');

  // Relationship states
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [friendReq, setFriendReq] = useState<FriendRequestRecord | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [relation, setRelation] = useState<UserRelation | null>(null);

  // UI overlays
  const [menuOpen, setMenuOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or bullying');
  const [reportDetails, setReportDetails] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isSelf = Boolean(firebaseUser && firebaseUser.uid === profileUid);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 3200);
  };

  // Load target user's public_profile in real time
  useEffect(() => {
    if (!profileUid) {
      setLoadingProfile(false);
      setTargetProfile(null);
      return;
    }
    setLoadingProfile(true);
    setActiveTab('posts');
    setMenuOpen(false);
    const unsub = onSnapshot(
      doc(db, 'public_profiles', profileUid),
      (snap) => {
        if (snap.exists()) {
          setTargetProfile(snap.data() as PublicProfile);
        } else {
          setTargetProfile(null);
        }
        setLoadingProfile(false);
      },
      () => {
        setLoadingProfile(false);
      }
    );
    return () => unsub();
  }, [profileUid]);

  // Load target user's posts in real time
  useEffect(() => {
    if (!profileUid) return;
    setLoadingPosts(true);
    const q = query(collection(db, 'social_posts'), where('authorId', '==', profileUid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }))
          .filter((p) => p.status === 'active');
        // Sort newest first safely without composite index dependency
        list.sort((a, b) => {
          const tA =
            a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
              ? (a.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          const tB =
            b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
              ? (b.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          return tB - tA;
        });
        setPosts(list);
        setLoadingPosts(false);
      },
      () => {
        setLoadingPosts(false);
      }
    );
    return () => unsub();
  }, [profileUid]);

  // Load follow, friend request, and block/mute status when viewing someone else
  useEffect(() => {
    if (!firebaseUser || !profileUid || firebaseUser.uid === profileUid) {
      setIsFollowing(false);
      setFriendReq(null);
      setRelation(null);
      return;
    }

    const followId = `${firebaseUser.uid}_${profileUid}`;
    const unsubFollow = onSnapshot(
      doc(db, 'user_follows', followId),
      (snap) => setIsFollowing(snap.exists()),
      () => {}
    );

    const pairId = [firebaseUser.uid, profileUid].sort().join('_');
    const unsubFriend = onSnapshot(
      doc(db, 'friend_requests', pairId),
      (snap) => {
        if (snap.exists()) {
          setFriendReq({ id: snap.id, ...(snap.data() as Omit<FriendRequestRecord, 'id'>) });
        } else {
          setFriendReq(null);
        }
      },
      () => {}
    );

    const relId = `${firebaseUser.uid}_${profileUid}`;
    const unsubRel = onSnapshot(
      doc(db, 'user_relations', relId),
      (snap) => {
        if (snap.exists()) {
          setRelation({ id: snap.id, ...(snap.data() as Omit<UserRelation, 'id'>) });
        } else {
          setRelation(null);
        }
      },
      () => {}
    );

    return () => {
      unsubFollow();
      unsubFriend();
      unsubRel();
    };
  }, [firebaseUser, profileUid]);

  // Fallback display info if public_profile doc hasn't been synced yet for an older post author
  const displayProfile = useMemo(() => {
    if (targetProfile) return targetProfile;
    const samplePost = posts[0];
    if (!samplePost) return null;
    return {
      uid: profileUid,
      displayName: samplePost.authorName,
      handle: samplePost.authorName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18) || 'member',
      bio: '',
      city: samplePost.authorCity || 'Pakistan',
      avatarUrl: samplePost.authorAvatar || '',
      coverUrl: '',
      isOfficial: false,
      isVerifiedMember: Boolean(samplePost.authorVerified),
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      postsCount: posts.length,
      profileVisibility: 'public' as const,
      messagePrivacy: 'everyone' as const,
    };
  }, [targetProfile, posts, profileUid]);

  const photoItems = useMemo(() => {
    const out: { postId: string; url: string }[] = [];
    posts.forEach((p) => {
      if (p.mediaType === 'image') {
        if (Array.isArray(p.mediaUrls) && p.mediaUrls.length > 0) {
          p.mediaUrls.forEach((url) => out.push({ postId: p.id, url }));
        } else if (p.mediaUrl) {
          out.push({ postId: p.id, url: p.mediaUrl });
        }
      }
    });
    return out;
  }, [posts]);

  const reelItems = useMemo(
    () => posts.filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl)),
    [posts]
  );

  const handleToggleFollow = async () => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    if (isSelf || followBusy) return;
    setFollowBusy(true);
    const followId = `${firebaseUser.uid}_${profileUid}`;
    try {
      const targetRef = doc(db, 'public_profiles', profileUid);
      const myRef = doc(db, 'public_profiles', firebaseUser.uid);
      if (isFollowing) {
        await deleteDoc(doc(db, 'user_follows', followId));
        if (targetProfile) {
          await updateDoc(targetRef, {
            followersCount: Math.max(0, (targetProfile.followersCount || 0) - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        const mySnap = await getDoc(myRef);
        if (mySnap.exists()) {
          const curr = Number(mySnap.data().followingCount || 0);
          await updateDoc(myRef, {
            followingCount: Math.max(0, curr - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast('ok', `Unfollowed ${displayProfile?.displayName || 'member'}.`);
      } else {
        await setDoc(doc(db, 'user_follows', followId), {
          followerId: firebaseUser.uid,
          followingId: profileUid,
          createdAt: serverTimestamp(),
        });
        if (targetProfile) {
          await updateDoc(targetRef, {
            followersCount: increment(1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        const mySnap = await getDoc(myRef);
        if (mySnap.exists()) {
          await updateDoc(myRef, {
            followingCount: increment(1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast('ok', `Now following ${displayProfile?.displayName || 'member'}.`);
      }
    } catch {
      showToast('err', 'Could not update follow status.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleFriendAction = async () => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    if (isSelf || friendBusy) return;
    setFriendBusy(true);
    const pairId = [firebaseUser.uid, profileUid].sort().join('_');
    const reqRef = doc(db, 'friend_requests', pairId);

    try {
      if (!friendReq || friendReq.status === 'declined') {
        await setDoc(reqRef, {
          fromUid: firebaseUser.uid,
          toUid: profileUid,
          participants: [firebaseUser.uid, profileUid].sort(),
          fromName: (currentUserProfile?.fullName || firebaseUser.displayName || 'Member').slice(0, 80),
          toName: (displayProfile?.displayName || 'Member').slice(0, 80),
          fromAvatar: currentUserProfile?.avatarUrl || '',
          toAvatar: displayProfile?.avatarUrl || '',
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('ok', 'Friend request sent.');
      } else if (friendReq.status === 'pending' && friendReq.toUid === firebaseUser.uid) {
        await updateDoc(reqRef, {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
        showToast('ok', 'Friend request accepted!');
      } else {
        await deleteDoc(reqRef);
        showToast(
          'ok',
          friendReq.status === 'accepted' ? 'Removed from friends.' : 'Friend request cancelled.'
        );
      }
    } catch {
      showToast('err', 'Could not update friend connection.');
    } finally {
      setFriendBusy(false);
    }
  };

  const handleToggleRelation = async (field: 'muted' | 'blocked') => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    const relId = `${firebaseUser.uid}_${profileUid}`;
    const nextMuted = field === 'muted' ? !relation?.muted : Boolean(relation?.muted);
    const nextBlocked = field === 'blocked' ? !relation?.blocked : Boolean(relation?.blocked);
    try {
      await setDoc(doc(db, 'user_relations', relId), {
        ownerUid: firebaseUser.uid,
        targetUid: profileUid,
        muted: nextMuted,
        blocked: nextBlocked,
        updatedAt: serverTimestamp(),
      });
      setMenuOpen(false);
      showToast(
        'ok',
        field === 'blocked'
          ? nextBlocked
            ? 'User blocked.'
            : 'User unblocked.'
          : nextMuted
            ? 'User muted.'
            : 'User unmuted.'
      );
    } catch {
      showToast('err', 'Could not update preference.');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    try {
      const id = doc(collection(db, 'social_reports')).id;
      await setDoc(doc(db, 'social_reports', id), {
        reporterUid: firebaseUser.uid,
        targetType: 'user',
        targetId: profileUid,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 600),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportOpen(false);
      setReportDetails('');
      showToast('ok', 'Report submitted for review.');
    } catch {
      showToast('err', 'Could not submit report.');
    }
  };

  return (
    <section className="max-w-3xl mx-auto px-2 sm:px-4 pt-3 pb-28 cb-fade-in">
      {/* Back Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl cb-chrome-btn text-[13px] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        {displayProfile && (
          <span className="text-[12.5px] font-semibold text-[#5C6478] dark:text-[#A6AEC4] truncate">
            @{displayProfile.handle}
          </span>
        )}
      </div>

      {loadingProfile && loadingPosts ? (
        <div className="cb-chrome-card rounded-[28px] overflow-hidden">
          <div className="h-44 sm:h-56 cb-skeleton" />
          <div className="p-5 space-y-3">
            <div className="w-24 h-24 rounded-full -mt-16 border-4 border-white cb-skeleton" />
            <div className="h-6 w-48 rounded cb-skeleton" />
            <div className="h-4 w-72 rounded cb-skeleton" />
          </div>
        </div>
      ) : !displayProfile ? (
        <div className="cb-chrome-card rounded-[28px] p-10 text-center space-y-3">
          <h2 className="font-display text-[19px] font-extrabold text-[#181B26] dark:text-white">
            Profile unavailable
          </h2>
          <p className="text-[13px] text-[#5C6478] dark:text-[#A6AEC4]">
            This member profile could not be found or is set to private.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-2xl cb-btn-primary text-[13px] cursor-pointer"
          >
            Go Back
          </button>
        </div>
      ) : (
        <>
          {/* Hero Profile Card */}
          <div className="cb-chrome-card rounded-[28px] overflow-visible">
            {/* Cover Photo */}
            <div className="relative h-44 sm:h-56 rounded-t-[28px] overflow-hidden bg-[radial-gradient(36rem_20rem_at_12%_20%,rgba(220,242,248,0.82),transparent_64%),radial-gradient(32rem_20rem_at_88%_30%,rgba(215,244,236,0.74),transparent_64%),radial-gradient(28rem_18rem_at_50%_95%,rgba(232,238,247,0.7),transparent_64%),linear-gradient(135deg,#F7F9FB_0%,#EAEFF4_100%)] dark:bg-[linear-gradient(135deg,#181C26_0%,#212838_55%,#1A2430_100%)]">
              {displayProfile.coverUrl && (
                <img
                  src={displayProfile.coverUrl}
                  alt={`${displayProfile.displayName} cover`}
                  onClick={() => setLightboxUrl(displayProfile.coverUrl || null)}
                  className="w-full h-full object-cover cursor-pointer"
                />
              )}
            </div>

            {/* Avatar + Name + Action Bar */}
            <div className="px-4 sm:px-6 pb-5">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 -mt-14 sm:-mt-16 mb-3">
                <div className="relative w-28 h-28 sm:w-32 sm:h-32 shrink-0 rounded-full p-1 bg-white/95 dark:bg-[#1B1F2E] shadow-[0_12px_30px_rgba(34,42,72,0.16)]">
                  {displayProfile.avatarUrl ? (
                    <img
                      src={displayProfile.avatarUrl}
                      alt={displayProfile.displayName}
                      onClick={() => setLightboxUrl(displayProfile.avatarUrl)}
                      className="w-full h-full rounded-full object-cover cursor-pointer"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-gradient-to-br from-[#EAF2F7] via-[#F4F6F9] to-[#E6F4F0] text-[#243242] font-display text-[38px] font-extrabold flex items-center justify-center">
                      {displayProfile.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 relative">
                  {isSelf ? (
                    <button
                      type="button"
                      onClick={onEditOwnProfile}
                      className="px-4 py-2 rounded-2xl cb-btn-primary text-[13px] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                      Edit Profile
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={followBusy}
                        onClick={() => void handleToggleFollow()}
                        className={`px-4 py-2 rounded-2xl text-[13px] inline-flex items-center gap-1.5 cursor-pointer ${
                          isFollowing ? 'cb-chrome-btn' : 'cb-btn-primary'
                        }`}
                      >
                        {isFollowing ? (
                          <>
                            <Check className="w-4 h-4 text-[#14A38B]" />
                            Following
                          </>
                        ) : (
                          'Follow'
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => void handleFriendAction()}
                        className="px-3.5 py-2 rounded-2xl cb-chrome-btn text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {friendReq?.status === 'accepted' ? (
                          <>
                            <UserCheck className="w-4 h-4 text-[#14A38B]" />
                            Friends
                          </>
                        ) : friendReq?.status === 'pending' && friendReq.fromUid === firebaseUser?.uid ? (
                          <>
                            <Clock className="w-4 h-4 text-[#D98A1C]" />
                            Requested
                          </>
                        ) : friendReq?.status === 'pending' && friendReq.toUid === firebaseUser?.uid ? (
                          <>
                            <UserCheck className="w-4 h-4 text-[#0E8FA8]" />
                            Accept
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-4 h-4 text-[#14A38B]" />
                            Add Friend
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!firebaseUser) {
                            onRequireAuth();
                            return;
                          }
                          onMessageUser(profileUid, displayProfile.displayName);
                        }}
                        className="px-3.5 py-2 rounded-2xl cb-chrome-btn text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4 text-[#0E95B8]" />
                        Message
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setMenuOpen((p) => !p)}
                          aria-label="More options"
                          className="w-9 h-9 rounded-2xl cb-chrome-btn flex items-center justify-center cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {menuOpen && (
                          <div className="cb-popover absolute right-0 top-11 z-30 w-48 rounded-2xl p-1.5 space-y-0.5 cb-fade-in">
                            <button
                              type="button"
                              onClick={() => void handleToggleRelation('muted')}
                              className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-semibold flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              {relation?.muted ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                              {relation?.muted ? 'Unmute User' : 'Mute User'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleRelation('blocked')}
                              className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-semibold flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              {relation?.blocked ? <UserMinus className="w-4 h-4" /> : <Ban className="w-4 h-4 text-rose-500" />}
                              {relation?.blocked ? 'Unblock User' : 'Block User'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                if (!firebaseUser) {
                                  onRequireAuth();
                                  return;
                                }
                                setReportOpen(true);
                              }}
                              className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <ShieldAlert className="w-4 h-4" />
                              Report Profile
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Identity */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="font-display text-[22px] sm:text-[25px] font-extrabold tracking-[-0.025em] text-[#181B26] dark:text-white leading-tight">
                  {displayProfile.displayName}
                </h1>
                {(displayProfile.isOfficial || displayProfile.isVerifiedMember) && (
                  <VerifiedBadge
                    variant={displayProfile.isOfficial ? 'official' : 'verified'}
                    size="md"
                  />
                )}
              </div>
              <p className="text-[12.5px] font-medium text-[#5C6478] dark:text-[#A6AEC4]">
                @{displayProfile.handle}
              </p>

              {displayProfile.bio && (
                <p className="mt-2.5 text-[14px] leading-relaxed text-[#252A3A] dark:text-[#E2E6F2] whitespace-pre-wrap">
                  {displayProfile.bio}
                </p>
              )}

              {displayProfile.city && (
                <div className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                  <MapPin className="w-3.5 h-3.5 text-[#14A38B]" />
                  <span>{displayProfile.city}</span>
                </div>
              )}

              {/* Stats Row */}
              <div className="mt-4 grid grid-cols-4 gap-2 pt-4 border-t border-[#E2E6F0]/80 dark:border-white/10">
                {[
                  { label: 'Posts', value: posts.length },
                  { label: 'Followers', value: displayProfile.followersCount || 0 },
                  { label: 'Following', value: displayProfile.followingCount || 0 },
                  { label: 'Friends', value: displayProfile.friendsCount || 0 },
                ].map((stat) => (
                  <div key={stat.label} className="text-center">
                    <div className="font-display text-[17px] font-extrabold text-[#181B26] dark:text-white tabular-nums">
                      {stat.value}
                    </div>
                    <div className="text-[11px] font-semibold text-[#5C6478] dark:text-[#A6AEC4]">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>

              {/* Navigation Tabs */}
              <div className="mt-4 pt-3 border-t border-[#E2E6F0]/80 dark:border-white/10 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'posts', label: 'Posts', icon: Grid },
                    { id: 'photos', label: 'Photos', icon: ImageIcon },
                    { id: 'reels', label: 'Reels', icon: Clapperboard },
                    { id: 'details', label: 'Details', icon: Info },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`px-4 py-2 rounded-2xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all ${
                        active
                          ? 'bg-white dark:bg-white/20 text-[#181B26] dark:text-white shadow-[0_4px_12px_rgba(34,42,72,0.08)] border border-white/95 dark:border-white/20'
                          : 'text-[#5C6478] dark:text-[#A6AEC4] hover:bg-white/55 dark:hover:bg-white/5'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tab Content */}
          <div className="mt-4 space-y-3">
            {activeTab === 'posts' && (
              posts.length === 0 ? (
                <div className="cb-card p-8 text-center text-[13.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                  No public posts shared yet.
                </div>
              ) : (
                posts.map((post) => (
                  <article key={post.id} className="cb-card p-4 space-y-3">
                    <div className="flex items-center gap-2.5">
                      {post.authorAvatar ? (
                        <img
                          src={post.authorAvatar}
                          alt={post.authorName}
                          className="w-10 h-10 rounded-full object-cover"
                        />
                      ) : (
                        <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#EAF2F7] to-[#E6F4F0] font-bold text-sm flex items-center justify-center text-[#243242]">
                          {post.authorName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div>
                        <div className="flex items-center gap-1 text-[14px] font-bold text-[#181B26] dark:text-white">
                          {post.authorName}
                          {(displayProfile.isOfficial || post.authorVerified) && (
                            <VerifiedBadge
                              variant={displayProfile.isOfficial ? 'official' : 'verified'}
                              size="xs"
                            />
                          )}
                        </div>
                        <div className="text-[11.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                          {formatRelativeTime(post.createdAt)}
                        </div>
                      </div>
                    </div>

                    {post.content && (
                      <p className="text-[14px] leading-relaxed text-[#252A3A] dark:text-[#E2E6F2] whitespace-pre-wrap">
                        {post.content}
                      </p>
                    )}

                    {post.mediaType === 'image' && post.mediaUrl && (
                      <img
                        src={post.mediaUrl}
                        alt=""
                        onClick={() => setLightboxUrl(post.mediaUrl)}
                        className="w-full max-h-[460px] object-cover rounded-2xl cursor-pointer"
                      />
                    )}

                    {post.mediaType === 'video' && post.mediaUrl && (
                      <video
                        src={post.mediaUrl}
                        controls
                        playsInline
                        className="w-full max-h-[460px] rounded-2xl bg-black"
                      />
                    )}

                    <div className="pt-2 border-t border-[#E2E6F0]/70 dark:border-white/10 flex items-center gap-5 text-[12px] font-semibold text-[#5C6478] dark:text-[#A6AEC4]">
                      <span className="inline-flex items-center gap-1.5">
                        <Heart className="w-4 h-4 text-[#E04F6E]" />
                        {post.likesCount || 0}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MessageSquare className="w-4 h-4 text-[#0E95B8]" />
                        {post.commentsCount || 0}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Share2 className="w-4 h-4 text-[#14A38B]" />
                        {post.sharesCount || 0}
                      </span>
                    </div>
                  </article>
                ))
              )
            )}

            {activeTab === 'photos' && (
              photoItems.length === 0 ? (
                <div className="cb-card p-8 text-center text-[13.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                  No photos uploaded yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {photoItems.map((img, i) => (
                    <button
                      key={`${img.postId}_${i}`}
                      type="button"
                      onClick={() => setLightboxUrl(img.url)}
                      className="aspect-square rounded-2xl overflow-hidden cb-card cursor-pointer group"
                    >
                      <img
                        src={img.url}
                        alt=""
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              )
            )}

            {activeTab === 'reels' && (
              reelItems.length === 0 ? (
                <div className="cb-card p-8 text-center text-[13.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                  No reels posted yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {reelItems.map((reel) => (
                    <div key={reel.id} className="cb-card overflow-hidden">
                      <video
                        src={reel.mediaUrl}
                        controls
                        playsInline
                        className="w-full aspect-[9/12] object-cover bg-black"
                      />
                      {reel.content && (
                        <p className="p-3 text-[13px] text-[#252A3A] dark:text-[#E2E6F2] line-clamp-2">
                          {reel.content}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )
            )}

            {activeTab === 'details' && (
              <div className="cb-card p-5 space-y-3">
                <h2 className="font-display text-[15px] font-bold text-[#181B26] dark:text-white">
                  About {displayProfile.displayName}
                </h2>
                <div className="space-y-2.5 text-[13.5px] text-[#353B4E] dark:text-[#D5DBEC]">
                  <div className="flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 text-[#14A38B]" />
                    <span>Lives in {displayProfile.city || 'Pakistan'}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <VerifiedBadge
                      variant={displayProfile.isOfficial ? 'official' : 'verified'}
                      size="sm"
                    />
                    <span>
                      {displayProfile.isOfficial
                        ? 'Official Cashbook Account'
                        : displayProfile.isVerifiedMember
                          ? 'Verified Cashbook Member'
                          : 'Cashbook Community Member'}
                    </span>
                  </div>
                  {displayProfile.bio && (
                    <p className="pt-2 border-t border-[#E2E6F0]/70 dark:border-white/10 leading-relaxed">
                      {displayProfile.bio}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Lightbox Modal */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-lg flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close photo"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white force-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88dvh] object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <div
          className="fixed inset-0 z-[85] bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form onSubmit={handleSubmitReport} className="cb-chrome-card cb-modal-in w-full max-w-sm rounded-[24px] p-5 space-y-3">
            <h3 className="font-display text-[17px] font-extrabold text-[#181B26] dark:text-white">
              Report Profile
            </h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="cb-input w-full px-3 py-2 text-[13px]"
            >
              <option>Harassment or bullying</option>
              <option>Fake account or impersonation</option>
              <option>Spam or scam</option>
              <option>Inappropriate content</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details..."
              className="cb-input w-full px-3 py-2 text-[13px] resize-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 rounded-xl cb-chrome-btn text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-white force-white text-[13px] font-semibold cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[95] cb-toast-in px-4 py-2.5 rounded-2xl text-[13px] font-semibold shadow-xl border ${
            toast.type === 'ok'
              ? 'bg-emerald-600 text-white force-white border-emerald-400/50'
              : 'bg-rose-600 text-white force-white border-rose-400/50'
          }`}
        >
          {toast.text}
        </div>
      )}
    </section>
  );
}
