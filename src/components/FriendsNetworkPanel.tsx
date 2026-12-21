import { useEffect, useState, useMemo } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  serverTimestamp,
  limit,
} from 'firebase/firestore';
import {
  MessageCircle,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { followDocId, friendRequestDocId } from '../lib/monetization';
import { VerifiedBadge } from './VerifiedBadge';
import type { FriendRequestRecord, PublicProfile } from '../types';

interface FriendsNetworkPanelProps {
  currentUid: string;
  currentName: string;
  currentAvatar: string;
  members: PublicProfile[];
  followingIds: Set<string>;
  officialOwnerUid?: string;
  onStartMessage: (peer: PublicProfile) => void;
  onToggleFollow: (target: PublicProfile) => Promise<void>;
  onSelectProfile?: (profile: PublicProfile) => void;
  showHeader?: boolean;
}

export function FriendsNetworkPanel({
  currentUid,
  currentName,
  currentAvatar,
  members,
  followingIds,
  officialOwnerUid,
  onStartMessage,
  onToggleFollow,
  onSelectProfile,
  showHeader = true,
}: FriendsNetworkPanelProps) {
  const [subTab, setSubTab] = useState<'suggestions' | 'friends' | 'following'>('suggestions');
  const [friendRequests, setFriendRequests] = useState<FriendRequestRecord[]>([]);
  const [followerUids, setFollowerUids] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAllRequests, setShowAllRequests] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');

  const showNotice = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((p) => (p === text ? null : p)), 3500);
  };

  useEffect(() => {
    if (!currentUid) return;
    const reqQ = query(
      collection(db, 'friend_requests'),
      where('participants', 'array-contains', currentUid),
      limit(100)
    );
    const unsubReq = onSnapshot(
      reqQ,
      (snap) => {
        setFriendRequests(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<FriendRequestRecord, 'id'>),
            id: d.id,
          }))
        );
      },
      (err) => console.error('friend_requests listener:', err)
    );

    const followersQ = query(
      collection(db, 'user_follows'),
      where('followingId', '==', currentUid),
      limit(150)
    );
    const unsubFollowers = onSnapshot(
      followersQ,
      (snap) => {
        setFollowerUids(
          snap.docs
            .map((d) => String((d.data() as { followerId?: string }).followerId || ''))
            .filter(Boolean)
        );
      },
      (err) => console.error('followers listener:', err)
    );

    return () => {
      unsubReq();
      unsubFollowers();
    };
  }, [currentUid]);

  const memberMap = useMemo(() => {
    const map = new Map<string, PublicProfile>();
    for (const m of members) map.set(m.uid, m);
    return map;
  }, [members]);

  const incomingRequests = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.toUid === currentUid),
    [friendRequests, currentUid]
  );

  const outgoingRequests = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.fromUid === currentUid),
    [friendRequests, currentUid]
  );

  const acceptedFriends = useMemo(() => {
    return friendRequests
      .filter((r) => r.status === 'accepted')
      .map((r) => {
        const peerUid = r.fromUid === currentUid ? r.toUid : r.fromUid;
        const peerName = r.fromUid === currentUid ? r.toName : r.fromName;
        const peerAvatar = r.fromUid === currentUid ? r.toAvatar : r.fromAvatar;
        const full = memberMap.get(peerUid);
        return {
          reqId: r.id,
          profile:
            full ||
            ({
              uid: peerUid,
              displayName: peerName || 'Cashbook Member',
              handle: peerUid.slice(0, 8),
              bio: '',
              city: '',
              avatarUrl: peerAvatar || '',
              isVerifiedMember: false,
              followersCount: 0,
              followingCount: 0,
              postsCount: 0,
              profileVisibility: 'public',
              messagePrivacy: 'everyone',
            } as PublicProfile),
        };
      });
  }, [friendRequests, currentUid, memberMap]);

  const followersList = useMemo(
    () =>
      followerUids
        .map((uid) => memberMap.get(uid))
        .filter((p): p is PublicProfile => Boolean(p)),
    [followerUids, memberMap]
  );

  const followingList = useMemo(
    () =>
      Array.from(followingIds)
        .map((uid) => memberMap.get(uid))
        .filter((p): p is PublicProfile => Boolean(p)),
    [followingIds, memberMap]
  );

  const acceptedFriendIds = useMemo(
    () => new Set(acceptedFriends.map((f) => f.profile.uid)),
    [acceptedFriends]
  );

  const requestMap = useMemo(
    () => new Map(friendRequests.map((r) => [r.id, r])),
    [friendRequests]
  );

  const handleRespond = async (req: FriendRequestRecord, status: 'accepted' | 'declined') => {
    setBusyId(req.id);
    try {
      await updateDoc(doc(db, 'friend_requests', req.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      showNotice(
        status === 'accepted'
          ? `You are now friends with ${req.fromName}.`
          : 'Friend request removed.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `friend_requests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = async (reqId: string, name: string) => {
    setBusyId(reqId);
    try {
      await deleteDoc(doc(db, 'friend_requests', reqId));
      showNotice(`Removed ${name} from your friends.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `friend_requests/${reqId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendFriendRequest = async (target: PublicProfile) => {
    const reqId = friendRequestDocId(currentUid, target.uid);
    setBusyId(reqId);
    try {
      await setDoc(doc(db, 'friend_requests', reqId), {
        fromUid: currentUid,
        toUid: target.uid,
        participants: [currentUid, target.uid].sort(),
        fromName: currentName || 'Cashbook Member',
        toName: target.displayName || 'Cashbook Member',
        fromAvatar: currentAvatar || '',
        toAvatar: target.avatarUrl || '',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showNotice(`Friend request sent to ${target.displayName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `friend_requests/${reqId}`);
    } finally {
      setBusyId(null);
    }
  };

  const term = searchText.trim().toLowerCase();
  const matchesTerm = (p: PublicProfile) => {
    if (!term) return true;
    return (
      p.displayName.toLowerCase().includes(term) ||
      (p.handle || '').toLowerCase().includes(term) ||
      (p.city || '').toLowerCase().includes(term)
    );
  };

  const visibleIncoming = (showAllRequests ? incomingRequests : incomingRequests.slice(0, 4)).filter(
    (r) => !term || r.fromName.toLowerCase().includes(term)
  );

  const suggestions = members.filter(
    (m) =>
      m.uid !== currentUid &&
      !acceptedFriendIds.has(m.uid) &&
      !incomingRequests.some((r) => r.fromUid === m.uid) &&
      matchesTerm(m)
  );

  const filteredFriends = acceptedFriends.filter((f) => matchesTerm(f.profile));
  const filteredFollowing = followingList.filter(matchesTerm);
  const filteredFollowers = followersList.filter(matchesTerm);

  const mutualCountFor = (uid: string) => {
    // Count followers/friends overlap using loaded directory signals
    let count = 0;
    if (followerUids.includes(uid) && followingIds.has(uid)) count += 1;
    const p = memberMap.get(uid);
    if (p && p.city && acceptedFriends.some((f) => f.profile.city && f.profile.city === p.city)) {
      count += acceptedFriends.filter((f) => f.profile.city === p.city).length;
    }
    return count;
  };

  const openProfile = (profile: PublicProfile) => {
    onSelectProfile?.(profile);
  };

  return (
    <div className="cb-card overflow-hidden">
      {/* Facebook-style Friends Header */}
      <div className="px-4 sm:px-5 pt-4 pb-3 space-y-3 border-b border-[#E4E6EB] dark:border-[#3E4042]">
        {showHeader && (
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#1C1E21] dark:text-[#E4E6EB]">
              Friends
            </h2>
            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => !prev);
                if (searchOpen) setSearchText('');
              }}
              aria-label="Search friends"
              className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:hover:bg-[#4E4F50] text-[#1C1E21] dark:text-[#E4E6EB] flex items-center justify-center cursor-pointer transition-colors"
            >
              {searchOpen ? <X className="w-4 h-4" /> : <Search className="w-[18px] h-[18px]" />}
            </button>
          </div>
        )}

        {searchOpen && (
          <div className="relative cb-fade-in">
            <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              autoFocus
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search friends, requests, or people..."
              className="w-full h-10 pl-10 pr-9 rounded-full cb-input text-sm text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#5E6673] dark:placeholder:text-[#A6B0BE]"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#65676B] hover:text-[#1C1E21] dark:hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Pill Tabs matching Facebook Friends UI */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'suggestions', label: 'Suggestions' },
              { id: 'friends', label: `Your Friends (${acceptedFriends.length})` },
              { id: 'following', label: `Following (${followingList.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors ${
                subTab === t.id
                  ? 'cb-glacier-btn text-[#111318] dark:text-white'
                  : 'bg-[#F2F4F8] text-[#424B5A] hover:bg-[#E7EBF2] dark:bg-white/10 dark:text-[#CBD5E1] dark:hover:bg-white/15'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="mx-4 sm:mx-5 mt-3 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20 px-3.5 py-2.5 text-xs font-medium text-[#0E8FA8] dark:text-[#63C8DC]">
          {toast}
        </div>
      )}

      {/* SUGGESTIONS TAB (Friend Requests + People You May Know) */}
      {subTab === 'suggestions' && (
        <div className="p-4 sm:p-5 space-y-6">
          {/* Friend Requests Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-[17px] font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  Friend Requests
                </h3>
                {incomingRequests.length > 0 && (
                  <span className="text-[15px] font-bold text-[#E41E3F]">
                    {incomingRequests.length}
                  </span>
                )}
              </div>
              {incomingRequests.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllRequests((prev) => !prev)}
                  className="text-sm font-medium text-[#0E8FA8] dark:text-[#63C8DC] hover:underline cursor-pointer"
                >
                  {showAllRequests ? 'Show Less' : 'See All'}
                </button>
              )}
            </div>

            {visibleIncoming.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-1">
                No pending friend requests right now.
              </p>
            ) : (
              <div className="space-y-3">
                {visibleIncoming.map((req) => {
                  const full = memberMap.get(req.fromUid);
                  const mutuals = mutualCountFor(req.fromUid);
                  return (
                    <div
                      key={req.id}
                      className="flex items-center gap-3.5 p-1"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openProfile(
                            full || {
                              uid: req.fromUid,
                              displayName: req.fromName,
                              handle: req.fromUid.slice(0, 8),
                              bio: '',
                              city: '',
                              avatarUrl: req.fromAvatar || '',
                              isVerifiedMember: false,
                              followersCount: 0,
                              followingCount: 0,
                              postsCount: 0,
                              profileVisibility: 'public',
                              messagePrivacy: 'everyone',
                            }
                          )
                        }
                        className="shrink-0 cursor-pointer"
                      >
                        {req.fromAvatar ? (
                          <img
                            src={req.fromAvatar}
                            alt={req.fromName}
                            className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042]"
                          />
                        ) : (
                          <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-2xl flex items-center justify-center">
                            {req.fromName.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </button>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => full && openProfile(full)}
                              className="text-[15px] font-bold text-[#111318] dark:text-[#F4F6F9] hover:underline truncate flex items-center gap-1 cursor-pointer"
                            >
                              <span className="truncate">{req.fromName}</span>
                              {(full?.isVerifiedMember || full?.isOfficial) && (
                                <VerifiedBadge variant={full?.isOfficial ? 'official' : 'verified'} size="sm" />
                              )}
                            </button>
                            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                              {mutuals > 0
                                ? `${mutuals} mutual connection${mutuals === 1 ? '' : 's'}`
                                : full?.city || 'Cashbook member'}
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 max-w-xs">
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => void handleRespond(req, 'accepted')}
                            className="cb-btn-primary h-9 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => void handleRespond(req, 'declined')}
                            className="cb-btn-secondary h-9 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Sent / Outgoing Requests */}
            {outgoingRequests.length > 0 && (
              <div className="pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042] space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8]">
                  Sent Requests ({outgoingRequests.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {req.toAvatar ? (
                          <img
                            src={req.toAvatar}
                            alt={req.toName}
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-sm flex items-center justify-center shrink-0">
                            {req.toName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                            {req.toName}
                          </p>
                          <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                            Request sent
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleRemoveFriend(req.id, req.toName)}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-[#E4E6EB] dark:border-[#4E4F50] text-xs font-semibold text-[#1C1E21] dark:text-[#E4E6EB] hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] cursor-pointer shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* People You May Know */}
          <section className="pt-4 border-t border-[#E4E6EB] dark:border-[#3E4042] space-y-3.5">
            <h3 className="text-[17px] font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              People You May Know
            </h3>

            {suggestions.length === 0 ? (
              <div className="py-8 text-center space-y-1">
                <Users className="w-8 h-8 mx-auto text-[#65676B] dark:text-[#B0B3B8]" />
                <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                  {term ? 'No matching people found' : 'You are caught up with everyone'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {suggestions.map((m) => {
                  const rId = friendRequestDocId(currentUid, m.uid);
                  const existing = requestMap.get(rId);
                  const isPending = existing?.status === 'pending';
                  const isOfficial = Boolean(
                    m.isOfficial || (officialOwnerUid && m.uid === officialOwnerUid)
                  );
                  const mutuals = mutualCountFor(m.uid);

                  return (
                    <div key={m.uid} className="flex items-center gap-3.5 p-1">
                      <button
                        type="button"
                        onClick={() => openProfile(m)}
                        className="shrink-0 cursor-pointer"
                      >
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.displayName}
                            className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042]"
                          />
                        ) : (
                          <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-2xl flex items-center justify-center">
                            {m.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </button>

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => openProfile(m)}
                            className="text-[15px] font-bold text-[#111318] dark:text-[#F4F6F9] hover:underline truncate flex items-center gap-1 cursor-pointer"
                          >
                            <span className="truncate">{m.displayName}</span>
                            {(m.isVerifiedMember || isOfficial) && (
                              <VerifiedBadge variant={isOfficial ? 'official' : 'verified'} size="sm" />
                            )}
                          </button>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            {isOfficial
                              ? 'Official Cashbook'
                              : mutuals > 0
                                ? `${mutuals} mutual connection${mutuals === 1 ? '' : 's'}`
                                : m.city || `@${m.handle}`}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2 max-w-xs">
                          {isPending && existing ? (
                            <button
                              type="button"
                              disabled={busyId === rId}
                              onClick={() => void handleRemoveFriend(existing.id, m.displayName)}
                              className="cb-btn-secondary h-9 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              Cancel
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === rId}
                              onClick={() => void handleSendFriendRequest(m)}
                              className="cb-btn-primary h-9 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <UserPlus className="w-4 h-4" />
                              Add Friend
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openProfile(m)}
                            className="cb-btn-secondary h-9 rounded-lg text-sm font-semibold cursor-pointer"
                          >
                            Profile
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* YOUR FRIENDS TAB */}
      {subTab === 'friends' && (
        <div className="p-4 sm:p-5 space-y-3">
          <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            {filteredFriends.length} {filteredFriends.length === 1 ? 'Friend' : 'Friends'}
          </p>
          {filteredFriends.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Users className="w-9 h-9 mx-auto text-[#65676B] dark:text-[#B0B3B8]" />
              <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                {term ? 'No matching friends' : 'No friends yet'}
              </p>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Visit Suggestions to send friend requests and connect with members.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredFriends.map(({ reqId, profile }) => (
                <div
                  key={reqId}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E4E6EB] dark:border-[#3E4042] bg-white dark:bg-[#242526]"
                >
                  <button
                    type="button"
                    onClick={() => openProfile(profile)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    {profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt={profile.displayName}
                        className="w-12 h-12 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-base flex items-center justify-center shrink-0">
                        {profile.displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate flex items-center gap-1">
                        <span className="truncate">{profile.displayName}</span>
                        {(profile.isVerifiedMember || profile.isOfficial) && (
                          <VerifiedBadge variant={profile.isOfficial ? 'official' : 'verified'} size="xs" />
                        )}
                      </p>
                      <p className="text-xs text-[#129E86] inline-flex items-center gap-1">
                        <UserCheck className="w-3 h-3" /> Friends
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartMessage(profile)}
                      className="w-9 h-9 rounded-full bg-[#EEF6F9] hover:bg-[#E2F0F6] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] flex items-center justify-center cursor-pointer"
                      title="Message"
                      aria-label={`Message ${profile.displayName}`}
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === reqId}
                      onClick={() => void handleRemoveFriend(reqId, profile.displayName)}
                      className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-rose-50 dark:bg-[#3A3B3C] dark:hover:bg-rose-500/20 text-[#65676B] hover:text-rose-600 dark:text-[#B0B3B8] flex items-center justify-center cursor-pointer"
                      title="Unfriend"
                      aria-label={`Unfriend ${profile.displayName}`}
                    >
                      <UserMinus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FOLLOWING & FOLLOWERS TAB */}
      {subTab === 'following' && (
        <div className="p-4 sm:p-5 space-y-6">
          <section className="space-y-3">
            <h3 className="text-[15px] font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              Following ({filteredFollowing.length})
            </h3>
            {filteredFollowing.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                You are not following anyone yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredFollowing.map((m) => {
                  const isOfficial = Boolean(
                    m.isOfficial || (officialOwnerUid && m.uid === officialOwnerUid)
                  );
                  return (
                    <div
                      key={followDocId(currentUid, m.uid)}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E4E6EB] dark:border-[#3E4042]"
                    >
                      <button
                        type="button"
                        onClick={() => openProfile(m)}
                        className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.displayName}
                            className="w-11 h-11 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042] shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-sm flex items-center justify-center shrink-0">
                            {m.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate flex items-center gap-1">
                            <span className="truncate">{m.displayName}</span>
                            {(m.isVerifiedMember || isOfficial) && (
                              <VerifiedBadge variant={isOfficial ? 'official' : 'verified'} size="xs" />
                            )}
                          </p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            {isOfficial ? 'Official Cashbook' : `@${m.handle}`}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleFollow(m)}
                        className="cb-btn-secondary px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Following
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="pt-4 border-t border-[#E4E6EB] dark:border-[#3E4042] space-y-3">
            <h3 className="text-[15px] font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              Followers ({filteredFollowers.length})
            </h3>
            {filteredFollowers.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                No followers yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredFollowers.map((m) => {
                  const isFollowing = followingIds.has(m.uid);
                  return (
                    <div
                      key={`follower_${m.uid}`}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E4E6EB] dark:border-[#3E4042]"
                    >
                      <button
                        type="button"
                        onClick={() => openProfile(m)}
                        className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.displayName}
                            className="w-11 h-11 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042] shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-sm flex items-center justify-center shrink-0">
                            {m.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                            {m.displayName}
                          </p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            @{m.handle}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleFollow(m)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0 ${
                          isFollowing ? 'cb-btn-secondary' : 'cb-btn-primary'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow Back'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
