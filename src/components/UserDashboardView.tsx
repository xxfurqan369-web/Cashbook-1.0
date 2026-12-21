import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { signOut, sendEmailVerification, reload, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  Clapperboard,
  Clock,
  Gift,
  Globe,
  History,
  Image as ImageIcon,
  Info,
  LifeBuoy,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Palette,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  ThumbsUp,
  Trophy,
  Upload,
  User as UserIcon,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile, formatRelativeTime } from '../lib/media';
import {
  formatCompactNumber,
  formatFirestoreDate,
  formatPakistaniPhoneDisplay,
  formatPkr,
  isAtLeast18,
  isValidFullName,
  normalizePakistaniPhone,
  phoneToDocKey,
  VALIDATION_LIMITS,
} from '../lib/validation';
import { PAKISTAN_CITIES } from '../lib/seedData';
import { IdentityVerificationPanel } from './IdentityVerificationPanel';
import { CreatorMonetizationPanel } from './CreatorMonetizationPanel';
import { ThemeToggle } from './ThemeToggle';
import { CameraModal } from './CameraModal';
import { VerifiedBadge } from './VerifiedBadge';
import { EmojiPickerButton } from './EmojiPicker';
import type {
  AppView,
  NotificationItem,
  ParticipationRecord,
  PrizeItem,
  PublicProfile,
  SocialPost,
  SupportTicket,
  UserProfile,
  WinnerRecord,
} from '../types';

interface UserDashboardViewProps {
  firebaseUser: FirebaseUser;
  profile: UserProfile;
  isAdmin: boolean;
  prizes: PrizeItem[];
  participations: ParticipationRecord[];
  notifications: NotificationItem[];
  winners: WinnerRecord[];
  onProfileUpdated: (updated: UserProfile) => void;
  onRefreshUserData: () => void;
  onSelectPrize: (prize: PrizeItem) => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

type ProfileTab = 'all' | 'reels' | 'photos' | 'events' | 'account';
type AccountSubTab =
  | 'overview'
  | 'monetization'
  | 'identity'
  | 'profile'
  | 'history'
  | 'complaints'
  | 'notifications'
  | 'winners';

function safeHandle(name: string, uid: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  return `${base || 'member'}_${uid.slice(0, 5).toLowerCase()}`;
}

export function UserDashboardView({
  firebaseUser,
  profile,
  isAdmin,
  prizes,
  participations,
  notifications,
  winners,
  onProfileUpdated,
  onRefreshUserData,
  onSelectPrize,
  onNavigate,
}: UserDashboardViewProps) {
  const [profileTab, setProfileTab] = useState<ProfileTab>('all');
  const [accountTab, setAccountTab] = useState<AccountSubTab>('overview');
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [myPosts, setMyPosts] = useState<SocialPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [friendsCount, setFriendsCount] = useState(0);

  // Photo uploads (cover + avatar)
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<'avatar' | 'cover' | null>(null);

  // Quick Edit Bio/DisplayName modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState(profile.fullName);
  const [editBio, setEditBio] = useState('');
  const [editCity, setEditCity] = useState(profile.city || 'Swabi');
  const [editVis, setEditVis] = useState<'public' | 'followers' | 'private'>('public');
  const [savingQuickEdit, setSavingQuickEdit] = useState(false);

  // Account & verification settings state (preserved from original dashboard)
  const [fullName, setFullName] = useState(profile.fullName);
  const [dob, setDob] = useState(profile.dob);
  const [city, setCity] = useState(profile.city || 'Swabi');
  const [phoneInput, setPhoneInput] = useState(profile.phone);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [otpNote, setOtpNote] = useState('');
  const [emailActionBusy, setEmailActionBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; dob?: string; phone?: string }>({});
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setMsg({ type, text });
    window.setTimeout(() => setMsg((c) => (c?.text === text ? null : c)), 4000);
  };

  // Ensure & listen to public_profiles/{uid}
  useEffect(() => {
    const uid = profile.uid;
    const ref = doc(db, 'public_profiles', uid);
    void (async () => {
      const snap = await getDoc(ref).catch(() => null);
      if (snap && !snap.exists()) {
        const displayName = (profile.fullName || firebaseUser.displayName || 'Cashbook Member').slice(0, 80);
        await setDoc(ref, {
          uid,
          displayName: displayName.length >= 2 ? displayName : 'Cashbook Member',
          handle: profile.username || safeHandle(displayName, uid),
          bio: 'Connected on Cashbook.',
          city: (profile.city || 'Swabi').slice(0, 60),
          avatarUrl: profile.avatarUrl || firebaseUser.photoURL || '',
          isVerifiedMember: Boolean(firebaseUser.emailVerified || profile.phoneVerified),
          followersCount: 0,
          followingCount: 0,
          postsCount: 0,
          profileVisibility: 'public',
          messagePrivacy: 'everyone',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    })();

    return onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) return;
        const data = { ...(snap.data() as PublicProfile), uid: snap.id };
        setPublicProfile(data);
        setEditDisplayName(data.displayName);
        setEditBio(data.bio || '');
        setEditCity(data.city || profile.city || 'Swabi');
        setEditVis(data.profileVisibility || 'public');
      },
      () => {}
    );
  }, [profile.uid, profile.fullName, profile.city, profile.username, profile.avatarUrl, profile.phoneVerified, firebaseUser]);

  // Listen to current user's own posts (single-field query avoids composite index)
  useEffect(() => {
    const q = query(
      collection(db, 'social_posts'),
      where('authorId', '==', profile.uid),
      limit(60)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }))
          .sort((a, b) => {
            const ta =
              a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
                ? (a.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            const tb =
              b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
                ? (b.createdAt as { toMillis: () => number }).toMillis()
                : 0;
            return tb - ta;
          });
        setMyPosts(list);
        setLoadingPosts(false);
      },
      () => setLoadingPosts(false)
    );
  }, [profile.uid]);

  // Accepted friends count
  useEffect(() => {
    const q = query(
      collection(db, 'friend_requests'),
      where('participants', 'array-contains', profile.uid),
      limit(100)
    );
    return onSnapshot(
      q,
      (snap) => {
        const count = snap.docs.filter((d) => (d.data() as { status?: string }).status === 'accepted').length;
        setFriendsCount(count);
      },
      () => {}
    );
  }, [profile.uid]);

  // Support tickets
  useEffect(() => {
    const q = query(
      collection(db, 'support_tickets'),
      where('userId', '==', profile.uid),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => {
        setMyTickets(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }))
            .sort((a, b) => {
              const ta =
                a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
                  ? (a.createdAt as { toMillis: () => number }).toMillis()
                  : 0;
              const tb =
                b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
                  ? (b.createdAt as { toMillis: () => number }).toMillis()
                  : 0;
              return tb - ta;
            })
        );
      },
      () => {}
    );
  }, [profile.uid]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const gmailVerified = Boolean(profile.emailVerified || firebaseUser.emailVerified);
  const mobileVerified = Boolean(profile.phoneVerified);
  const isDualVerified = (gmailVerified || mobileVerified) && profile.accountStatus === 'verified';

  const displayName = publicProfile?.displayName || profile.fullName;
  const avatarUrl = publicProfile?.avatarUrl || profile.avatarUrl || firebaseUser.photoURL || '';
  const coverUrl = publicProfile?.coverUrl || '';

  const myReels = useMemo(
    () => myPosts.filter((p) => p.mediaType === 'video' && p.mediaUrl && p.status !== 'removed'),
    [myPosts]
  );

  const myPhotos = useMemo(() => {
    const urls: string[] = [];
    myPosts.forEach((p) => {
      if (p.mediaType === 'image' && p.status !== 'removed') {
        if (p.mediaUrls && p.mediaUrls.length > 0) {
          p.mediaUrls.forEach((u) => urls.push(u));
        } else if (p.mediaUrl) {
          urls.push(p.mediaUrl);
        }
      }
    });
    return urls;
  }, [myPosts]);

  const handleUploadCover = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const dataUrl = await compressImageFile(file, 1280, 720, 410000);
      await updateDoc(doc(db, 'public_profiles', profile.uid), {
        coverUrl: dataUrl,
        updatedAt: serverTimestamp(),
      });
      showNotice('success', 'Cover photo updated!');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not update cover photo.');
    } finally {
      setUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleUploadAvatar = async (file: File | null) => {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const dataUrl = await compressImageFile(file, 512, 512, 320000);
      await updateDoc(doc(db, 'public_profiles', profile.uid), {
        avatarUrl: dataUrl,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated({ ...profile, avatarUrl: dataUrl });
      showNotice('success', 'Profile picture updated!');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not update profile picture.');
    } finally {
      setUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleSaveQuickProfile = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = editDisplayName.trim().slice(0, 80);
    if (cleanName.length < 2) {
      showNotice('error', 'Display name must be at least 2 characters.');
      return;
    }
    setSavingQuickEdit(true);
    try {
      await updateDoc(doc(db, 'public_profiles', profile.uid), {
        displayName: cleanName,
        bio: editBio.trim().slice(0, 280),
        city: editCity.trim().slice(0, 60) || 'Swabi',
        profileVisibility: editVis,
        updatedAt: serverTimestamp(),
      });
      setEditModalOpen(false);
      showNotice('success', 'Profile details saved.');
    } catch {
      showNotice('error', 'Could not save profile changes.');
    } finally {
      setSavingQuickEdit(false);
    }
  };

  const handleResendGmail = async () => {
    setEmailActionBusy(true);
    setMsg(null);
    try {
      await sendEmailVerification(firebaseUser);
      setMsg({ type: 'success', text: `Verification email sent to ${profile.email}.` });
    } catch {
      setMsg({ type: 'error', text: 'Could not send email right now. Wait one minute and retry.' });
    } finally {
      setEmailActionBusy(false);
    }
  };

  const handleRefreshGmail = async () => {
    setEmailActionBusy(true);
    setMsg(null);
    try {
      await reload(firebaseUser);
      await firebaseUser.getIdToken(true);
      if (auth.currentUser?.emailVerified && (!profile.emailVerified || profile.accountStatus !== 'verified')) {
        await updateDoc(doc(db, 'users', profile.uid), {
          emailVerified: true,
          accountStatus: 'verified',
          updatedAt: serverTimestamp(),
        });
        onProfileUpdated({ ...profile, emailVerified: true, accountStatus: 'verified' });
        setMsg({ type: 'success', text: 'Email verified — your Cashbook account is now verified.' });
      } else if (auth.currentUser?.emailVerified) {
        setMsg({ type: 'success', text: 'Your email is already verified.' });
      } else {
        setMsg({ type: 'error', text: 'Email is still unverified. Click the link in your inbox first.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not refresh verification status.' });
    } finally {
      setEmailActionBusy(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const errors: { fullName?: string; dob?: string; phone?: string } = {};

    const cleanName = fullName.trim();
    if (!isValidFullName(cleanName)) {
      errors.fullName = 'Full name must be 2–100 letters without digits or symbols.';
    }
    if (!isAtLeast18(dob)) {
      errors.dob = 'Date of birth must confirm age 18+.';
    }
    const normalizedPhone = normalizePakistaniPhone(phoneInput);
    if (!normalizedPhone) {
      errors.phone = 'Enter a valid Pakistani mobile number (e.g. 0300-1234567).';
    }

    if (Object.keys(errors).length > 0 || !normalizedPhone) {
      setFieldErrors(errors);
      setMsg({ type: 'error', text: 'Please fix the highlighted fields.' });
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const userRef = doc(db, 'users', profile.uid);
      const phoneChanged = normalizedPhone !== profile.phone;

      if (phoneChanged) {
        const oldPhoneRef = doc(db, 'unique_phones', phoneToDocKey(profile.phone));
        const newPhoneRef = doc(db, 'unique_phones', phoneToDocKey(normalizedPhone));
        await runTransaction(db, async (tx) => {
          const check = await tx.get(newPhoneRef);
          if (check.exists() && check.data()?.uid !== profile.uid) {
            throw new Error('PHONE_TAKEN');
          }
          tx.delete(oldPhoneRef);
          tx.set(newPhoneRef, {
            uid: profile.uid,
            createdAt: serverTimestamp(),
          });
          tx.update(userRef, {
            fullName: cleanName,
            dob,
            city,
            phone: normalizedPhone,
            phoneVerified: false,
            accountStatus: 'pending_verification',
            updatedAt: serverTimestamp(),
          });
        });

        onProfileUpdated({
          ...profile,
          fullName: cleanName,
          dob,
          city,
          phone: normalizedPhone,
          phoneVerified: false,
          accountStatus: 'pending_verification',
        });
        setMsg({
          type: 'success',
          text: 'Profile updated. Mobile verification has been reset to pending.',
        });
      } else {
        await updateDoc(userRef, {
          fullName: cleanName,
          dob,
          city,
          updatedAt: serverTimestamp(),
        });

        onProfileUpdated({
          ...profile,
          fullName: cleanName,
          dob,
          city,
        });
        setMsg({ type: 'success', text: 'Profile updated successfully.' });
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'PHONE_TAKEN') {
        setFieldErrors({ phone: 'This mobile number is already linked to another account.' });
        setMsg({ type: 'error', text: 'Duplicate mobile numbers are not permitted.' });
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRequestOtpStatus = async () => {
    setOtpNote('');
    const normalized = normalizePakistaniPhone(phoneInput);
    if (!normalized) {
      setOtpNote('Please enter a valid Pakistani mobile number first.');
      return;
    }
    try {
      const res = await fetch('/api/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await res.json();
      setOtpNote(data.message || data.error || 'Checked OTP gateway status.');
    } catch {
      setOtpNote('Unable to reach OTP service right now.');
    }
  };

  const handleMarkRead = async (notif: NotificationItem) => {
    if (notif.read) return;
    try {
      await updateDoc(doc(db, 'notifications', notif.id), { read: true });
      onRefreshUserData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
  };

  const handleWithdraw = async (item: ParticipationRecord) => {
    try {
      await updateDoc(doc(db, 'participations', item.id), {
        status: 'withdrawn',
        updatedAt: serverTimestamp(),
      });
      onRefreshUserData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `participations/${item.id}`);
    }
  };

  const accountNavItems: { id: AccountSubTab; label: string; icon: typeof UserIcon; badge?: number }[] = [
    { id: 'overview', label: 'Verification', icon: ShieldCheck },
    { id: 'monetization', label: 'Wallet & Points', icon: Wallet },
    { id: 'identity', label: 'Face Verification', icon: Shield },
    { id: 'profile', label: 'Account Info', icon: UserIcon },
    { id: 'history', label: 'Prize History', icon: History },
    { id: 'complaints', label: 'Complaints', icon: LifeBuoy, badge: myTickets.length },
    { id: 'notifications', label: 'Alerts', icon: Bell, badge: unreadCount },
    { id: 'winners', label: 'Winners', icon: Trophy },
  ];

  return (
    <div className="max-w-4xl mx-auto pb-8 cb-fade-in">
      {/* Hidden File Inputs */}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handleUploadCover(e.target.files?.[0] || null)}
      />
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handleUploadAvatar(e.target.files?.[0] || null)}
      />

      {/* Profile Hero Card (Facebook Mobile Style) */}
      <section className="bg-white dark:bg-[#242526] sm:rounded-b-2xl border-b sm:border-x border-[#E4E6EB] dark:border-[#3E4042] shadow-xs overflow-hidden">
        {/* Cover Photo */}
        <div className="relative h-44 sm:h-64 w-full bg-[radial-gradient(36rem_20rem_at_12%_20%,rgba(220,242,248,0.82),transparent_64%),radial-gradient(32rem_20rem_at_88%_30%,rgba(215,244,236,0.74),transparent_64%),linear-gradient(135deg,#F7F9FB_0%,#EAEFF4_100%)] dark:bg-[linear-gradient(135deg,#181C26_0%,#212838_55%,#1A2430_100%)] overflow-hidden">
          {coverUrl && (
            <img
              src={coverUrl}
              alt="Cover"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
            <button
              type="button"
              disabled={uploadingCover}
              onClick={() => setCameraTarget('cover')}
              aria-label="Take cover photo with camera"
              title="Take cover photo"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-full bg-white/90 hover:bg-white text-[#181B26] shadow-md text-xs font-semibold cursor-pointer transition-all active:scale-95 backdrop-blur-md border border-white/60"
            >
              <Camera className="w-4 h-4 text-[#0E95B8]" />
              <span className="hidden sm:inline">Camera</span>
            </button>
            <button
              type="button"
              disabled={uploadingCover}
              onClick={() => coverInputRef.current?.click()}
              aria-label="Upload cover photo"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/90 hover:bg-white text-[#181B26] shadow-md text-xs font-semibold cursor-pointer transition-all active:scale-95 backdrop-blur-md border border-white/60"
            >
              {uploadingCover ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0E8FA8]" />
              ) : (
                <Upload className="w-4 h-4 text-[#0E8FA8]" />
              )}
              <span className="hidden sm:inline">Edit cover</span>
            </button>
          </div>
        </div>

        {/* Overlapping Profile Picture & Info */}
        <div className="px-4 sm:px-6 pb-4">
          <div className="relative -mt-16 sm:-mt-20 flex items-end justify-between gap-4">
            <div className="relative shrink-0">
              <div className="w-32 h-32 sm:w-36 sm:h-36 rounded-full ring-4 ring-white dark:ring-[#242526] overflow-hidden bg-gradient-to-br from-[#EAF2F7] via-[#F4F6F9] to-[#E6F4F0] shadow-md">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    onClick={() => setLightboxUrl(avatarUrl)}
                    className="w-full h-full object-cover cursor-pointer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-4xl font-extrabold text-[#243242]">
                    {displayName.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Upload profile picture"
                title="Upload profile picture"
                className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-white/92 hover:bg-white dark:bg-[#3A3B3C] dark:hover:bg-[#4E4F50] ring-2 ring-white dark:ring-[#242526] flex items-center justify-center cursor-pointer transition-transform active:scale-90 shadow-md backdrop-blur-md"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0E8FA8]" />
                ) : (
                  <Upload className="w-4 h-4 text-[#0E8FA8] dark:text-[#E4E6EB]" />
                )}
              </button>
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => setCameraTarget('avatar')}
                aria-label="Take profile picture with camera"
                title="Take selfie"
                className="absolute bottom-1 left-1 w-8 h-8 rounded-full bg-white/92 hover:bg-white dark:bg-[#3A3B3C] dark:hover:bg-[#4E4F50] ring-2 ring-white dark:ring-[#242526] flex items-center justify-center cursor-pointer transition-transform active:scale-90 shadow-md backdrop-blur-md"
              >
                <Camera className="w-3.5 h-3.5 text-[#0E95B8] dark:text-[#7DD3FC]" />
              </button>
            </div>

            {/* Admin quick button on desktop */}
            <div className="hidden sm:flex items-center gap-2 pb-1">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] text-xs font-semibold cursor-pointer hover:bg-[#DCEEF4]"
                >
                  <Shield className="w-4 h-4" />
                  Admin Dashboard
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  signOut(auth);
                  onNavigate('home', 'top');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-[#1C1E21] dark:text-[#E4E6EB] hover:text-rose-600 text-xs font-semibold cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Log Out
              </button>
            </div>
          </div>

          {/* Name, Verification, Stats, Bio */}
          <div className="mt-3 space-y-2">
            <div className="flex items-center flex-wrap gap-1.5">
              <h1 className="font-display text-2xl sm:text-[28px] font-extrabold text-[#1C1E21] dark:text-[#E4E6EB] tracking-tight leading-tight">
                {displayName}
              </h1>
              {(isDualVerified || publicProfile?.isVerifiedMember || publicProfile?.isOfficial) && (
                <VerifiedBadge
                  variant={publicProfile?.isOfficial ? 'official' : 'verified'}
                  size="md"
                />
              )}
            </div>

            <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-sm text-[#65676B] dark:text-[#B0B3B8]">
              <span>
                <strong className="text-[#1C1E21] dark:text-[#E4E6EB] tabular-nums">
                  {formatCompactNumber(publicProfile?.followersCount || 0)}
                </strong>{' '}
                followers
              </span>
              <span>
                <strong className="text-[#1C1E21] dark:text-[#E4E6EB] tabular-nums">
                  {formatCompactNumber(publicProfile?.followingCount || 0)}
                </strong>{' '}
                following
              </span>
              <button
                type="button"
                onClick={() => onNavigate('social', 'members')}
                className="hover:underline cursor-pointer"
              >
                <strong className="text-[#1C1E21] dark:text-[#E4E6EB] tabular-nums">
                  {formatCompactNumber(friendsCount)}
                </strong>{' '}
                friends
              </button>
            </div>

            {publicProfile?.bio && (
              <p className="text-sm text-[#1C1E21] dark:text-[#E4E6EB] leading-relaxed max-w-2xl">
                {publicProfile.bio}
              </p>
            )}
          </div>

          {/* Action Buttons: + Add to story | Edit profile | Settings */}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('home', 'top')}
              className="cb-btn-primary flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-sm cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} />
              <span>Add to story</span>
            </button>
            <button
              type="button"
              onClick={() => setEditModalOpen(true)}
              className="cb-btn-secondary flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-sm cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-4 h-4" />
              <span>Edit profile</span>
            </button>
            <button
              type="button"
              onClick={() => setProfileTab('account')}
              aria-label="Account settings"
              title="Account settings"
              className="cb-btn-secondary w-11 h-10 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>

          {msg && (
            <div
              className={`mt-3 px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 ${
                msg.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                  : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30'
              }`}
            >
              {msg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{msg.text}</span>
            </div>
          )}
        </div>

        {/* Profile Content Tabs: All | Reels | Photos | Events | Account */}
        <div className="flex items-center gap-1 px-2 sm:px-6 border-t border-[#E4E6EB] dark:border-[#3E4042] overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: 'All' },
            { id: 'reels', label: 'Reels' },
            { id: 'photos', label: 'Photos' },
            { id: 'events', label: 'Events' },
            { id: 'account', label: 'Account' },
          ].map((t) => {
            const active = profileTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setProfileTab(t.id as ProfileTab)}
                className={`relative px-4 py-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'text-[#0E8FA8] dark:text-[#7DD3FC]'
                    : 'text-[#65676B] dark:text-[#B0B3B8] hover:text-[#1C1E21] dark:hover:text-[#E4E6EB]'
                }`}
              >
                {t.label}
                {active && (
                  <span className="cb-glacier-indicator absolute bottom-0 inset-x-2 h-[3px] rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* TAB CONTENT */}
      <div className="mt-4 px-2.5 sm:px-0 space-y-4">
        {/* ALL TAB: Personal Details + Posts */}
        {profileTab === 'all' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Personal Details Card */}
            <aside className="lg:col-span-5 cb-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  Personal details
                </h2>
                <button
                  type="button"
                  onClick={() => setEditModalOpen(true)}
                  className="text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <ul className="space-y-2.5 text-sm text-[#1C1E21] dark:text-[#E4E6EB]">
                <li className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] shrink-0" />
                  <span>
                    Lives in <strong>{publicProfile?.city || profile.city || 'Swabi'}</strong>
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <ShieldCheck
                    className={`w-4 h-4 shrink-0 ${
                      isDualVerified ? 'text-emerald-600' : 'text-amber-500'
                    }`}
                  />
                  <span>
                    {isDualVerified ? 'Verified account' : 'Verification pending'}
                    {' · '}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTab('account');
                        setAccountTab('overview');
                      }}
                      className="text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                    >
                      Manage
                    </button>
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Users className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] shrink-0" />
                  <span>@{publicProfile?.handle || profile.username || profile.uid.slice(0, 8)}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] shrink-0" />
                  <span>Joined {formatFirestoreDate(profile.createdAt)}</span>
                </li>
              </ul>

              <div className="pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042] flex items-center justify-between">
                <span className="text-xs font-medium text-[#65676B] dark:text-[#B0B3B8]">
                  Appearance
                </span>
                <ThemeToggle uid={profile.uid} compact />
              </div>

              <div className="sm:hidden pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042] flex items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="flex-1 py-2 rounded-xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC] text-xs font-semibold cursor-pointer"
                  >
                    Admin Panel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    signOut(auth);
                    onNavigate('home', 'top');
                  }}
                  className="flex-1 py-2 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                >
                  Log Out
                </button>
              </div>
            </aside>

            {/* User's Posts Feed */}
            <section className="lg:col-span-7 space-y-4">
              {loadingPosts ? (
                <div className="cb-card p-6 space-y-3">
                  <div className="h-4 w-32 rounded cb-skeleton" />
                  <div className="h-24 w-full rounded-xl cb-skeleton" />
                </div>
              ) : myPosts.length === 0 ? (
                <div className="cb-card p-8 text-center space-y-3">
                  <ImageIcon className="w-8 h-8 mx-auto text-[#0E8FA8]" />
                  <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    No posts yet
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    Share updates, photos, reels, or voice notes from your Home feed.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('home', 'top')}
                    className="cb-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
                  >
                    Create First Post
                  </button>
                </div>
              ) : (
                myPosts.map((post) => (
                  <article key={post.id} className="cb-card overflow-hidden">
                    <div className="p-4 pb-2 flex items-center gap-2.5">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={displayName}
                          className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] dark:border-[#3E4042]"
                        />
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#EAF2F7] to-[#E6F4F0] text-[#243242] text-xs font-bold flex items-center justify-center">
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                          {displayName}
                        </p>
                        <div className="flex items-center gap-1 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                          <span>{formatRelativeTime(post.createdAt)}</span>
                          <span>·</span>
                          {post.visibility === 'followers' ? (
                            <Lock className="w-3 h-3" />
                          ) : (
                            <Globe className="w-3 h-3" />
                          )}
                        </div>
                      </div>
                    </div>
                    {post.content && (
                      <p className="px-4 pb-3 text-sm text-[#1C1E21] dark:text-[#E4E6EB] whitespace-pre-wrap">
                        {post.content}
                      </p>
                    )}
                    {post.mediaType === 'image' && post.mediaUrl && (
                      <img
                        src={post.mediaUrl}
                        alt=""
                        onClick={() => setLightboxUrl(post.mediaUrl)}
                        className="w-full max-h-80 object-cover cursor-pointer"
                      />
                    )}
                    {post.mediaType === 'video' && post.mediaUrl && (
                      <video src={post.mediaUrl} controls preload="metadata" className="w-full max-h-80 bg-black" />
                    )}
                    <div className="px-4 py-2.5 border-t border-[#E4E6EB] dark:border-[#3E4042] flex items-center gap-5 text-xs text-[#65676B] dark:text-[#B0B3B8] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <ThumbsUp className="w-3.5 h-3.5" />
                        {post.likesCount || 0}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5" />
                        {post.commentsCount || 0}
                      </span>
                    </div>
                  </article>
                ))
              )}
            </section>
          </div>
        )}

        {/* REELS TAB */}
        {profileTab === 'reels' && (
          <div className="cb-card p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Your Reels ({myReels.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reels')}
                className="text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
              >
                Open Reels
              </button>
            </div>
            {myReels.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <Clapperboard className="w-9 h-9 mx-auto text-[#F3425F]" />
                <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                  No reels uploaded yet
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('reels')}
                  className="cb-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
                >
                  Upload a Reel
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {myReels.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onNavigate('reels')}
                    className="relative aspect-[9/14] rounded-xl overflow-hidden bg-black group cursor-pointer"
                  >
                    <video
                      src={r.mediaUrl}
                      preload="metadata"
                      muted
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                    <span className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/45 flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 text-white force-white fill-white ml-0.5" />
                    </span>
                    <span className="absolute bottom-2 left-2 text-[11px] font-semibold text-white force-white tabular-nums">
                      {r.likesCount || 0} likes
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PHOTOS TAB */}
        {profileTab === 'photos' && (
          <div className="cb-card p-4 space-y-4">
            <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              Photos ({myPhotos.length})
            </h2>
            {myPhotos.length === 0 ? (
              <div className="py-12 text-center space-y-2 text-[#65676B] dark:text-[#B0B3B8]">
                <ImageIcon className="w-9 h-9 mx-auto opacity-50" />
                <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                  No photos shared yet
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                {myPhotos.map((url, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setLightboxUrl(url)}
                    className="aspect-square rounded-lg overflow-hidden bg-[#F0F2F5] dark:bg-[#3A3B3C] cursor-pointer"
                  >
                    <img
                      src={url}
                      alt={`Photo ${idx + 1}`}
                      loading="lazy"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* EVENTS TAB (Prize Interests + Upcoming Prizes) */}
        {profileTab === 'events' && (
          <div className="cb-card p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                Prize Events &amp; Draws
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('prizes')}
                className="text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC] hover:underline cursor-pointer"
              >
                Browse all prizes
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {prizes.slice(0, 6).map((prize) => (
                <button
                  key={prize.id}
                  type="button"
                  onClick={() => onSelectPrize(prize)}
                  className="flex items-center gap-3 p-3 rounded-xl bg-[#F4F6F9] dark:bg-white/5 hover:bg-[#E8F4F8] dark:hover:bg-white/10 text-left cursor-pointer transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-[#FDF4E5] dark:bg-amber-500/20 text-[#C98622] dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Gift className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1C1E21] dark:text-[#E4E6EB] truncate">
                      {prize.title}
                    </p>
                    <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] tabular-nums">
                      Value: {formatPkr(prize.marketValuePkr)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ACCOUNT TAB — Preserves 100% of existing Verification, Identity, Monetization, History, Complaints, Winners */}
        {profileTab === 'account' && (
          <div className="space-y-4">
            <div className="cb-card p-2 flex items-center gap-1 overflow-x-auto no-scrollbar">
              {accountNavItems.map((item) => {
                const Icon = item.icon;
                const active = accountTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAccountTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#7DD3FC]'
                        : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                    {item.badge && item.badge > 0 ? (
                      <span className="font-mono text-[10px] font-bold">({item.badge})</span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {accountTab === 'overview' && (
              <div className="space-y-4">
                <div className="cb-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                        Verification Checklist
                      </h2>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                        Verify either your email address OR your Pakistani mobile number (SMS OTP) to verify your account.
                      </p>
                    </div>
                    <span className={`text-xs font-bold ${isDualVerified ? 'text-[#129E86]' : 'text-[#0E8FA8]'}`}>
                      {isDualVerified ? 'Verified' : 'Pending'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042]">
                    <div className="flex items-start gap-2.5">
                      {gmailVerified ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div className="text-xs">
                        <p className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Email Address</p>
                        <p className="text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                          {gmailVerified ? 'Verified via Firebase' : 'Pending verification'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      {mobileVerified ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div className="text-xs">
                        <p className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Pakistani Mobile</p>
                        <p className="text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                          {mobileVerified ? 'Verified unique number' : 'Awaiting SMS OTP / review'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="text-xs">
                        <p className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">Profile Details</p>
                        <p className="text-[#65676B] dark:text-[#B0B3B8] mt-0.5">Name &amp; DOB (18+) recorded</p>
                      </div>
                    </div>
                  </div>

                  {!gmailVerified && (
                    <div className="pt-3 border-t border-[#E4E6EB] dark:border-[#3E4042] flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={emailActionBusy}
                        onClick={() => void handleResendGmail()}
                        className="cb-btn-secondary px-4 py-2 rounded-xl text-xs cursor-pointer"
                      >
                        Send Verification Email
                      </button>
                      <button
                        type="button"
                        disabled={emailActionBusy}
                        onClick={() => void handleRefreshGmail()}
                        className="cb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh Email Status
                      </button>
                    </div>
                  )}
                </div>

                <div className="cb-card p-4 flex items-start gap-3 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  <Info className="w-4 h-4 text-[#0E8FA8] shrink-0 mt-0.5" />
                  <p>
                    <strong className="text-[#1C1E21] dark:text-[#E4E6EB]">Pre-Launch Compliance:</strong>{' '}
                    Paid prize entries and winner selection remain disabled until required legal and payment-provider approvals are completed.
                  </p>
                </div>
              </div>
            )}

            {accountTab === 'monetization' && <CreatorMonetizationPanel profile={profile} />}

            {accountTab === 'identity' && (
              <IdentityVerificationPanel
                profile={profile}
                onStatusChanged={(status) =>
                  onProfileUpdated({ ...profile, identityVerificationStatus: status })
                }
              />
            )}

            {accountTab === 'profile' && (
              <div className="space-y-4">
                <div className="cb-card p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center">
                      <Palette className="w-5 h-5 text-[#0E8FA8] dark:text-[#7DD3FC]" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">Theme</h3>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                        Switch between Light Mode and Dark Mode.
                      </p>
                    </div>
                  </div>
                  <ThemeToggle uid={profile.uid} />
                </div>

                <form onSubmit={handleSaveProfile} className="cb-card p-5 space-y-4" noValidate>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                      Account &amp; Phone Settings
                    </h2>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                      Changing your mobile number resets phone verification to pending.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="dash-name" className="block text-xs font-semibold mb-1.5">
                        Full Legal Name
                      </label>
                      <input
                        id="dash-name"
                        type="text"
                        maxLength={VALIDATION_LIMITS.fullNameMax}
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setFieldErrors((p) => ({ ...p, fullName: undefined }));
                        }}
                        className="cb-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                      />
                      {fieldErrors.fullName && (
                        <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.fullName}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="dash-dob" className="block text-xs font-semibold mb-1.5">
                        Date of Birth (18+)
                      </label>
                      <input
                        id="dash-dob"
                        type="date"
                        value={dob}
                        onChange={(e) => {
                          setDob(e.target.value);
                          setFieldErrors((p) => ({ ...p, dob: undefined }));
                        }}
                        className="cb-input w-full px-3.5 py-2.5 rounded-xl text-sm font-mono"
                      />
                      {fieldErrors.dob && (
                        <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.dob}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="dash-city" className="block text-xs font-semibold mb-1.5">
                        City
                      </label>
                      <select
                        id="dash-city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="cb-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                      >
                        {PAKISTAN_CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="dash-phone" className="block text-xs font-semibold mb-1.5">
                        Pakistani Mobile ({formatPakistaniPhoneDisplay(profile.phone)})
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="dash-phone"
                          type="tel"
                          value={phoneInput}
                          onChange={(e) => {
                            setPhoneInput(e.target.value);
                            setFieldErrors((p) => ({ ...p, phone: undefined }));
                          }}
                          className="cb-input flex-1 px-3.5 py-2.5 rounded-xl text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRequestOtpStatus()}
                          className="cb-btn-secondary px-3 py-2 rounded-xl text-xs whitespace-nowrap cursor-pointer"
                        >
                          OTP Check
                        </button>
                      </div>
                      {fieldErrors.phone && (
                        <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.phone}</p>
                      )}
                    </div>
                  </div>

                  {otpNote && (
                    <p className="text-xs bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 text-[#0E8FA8] dark:text-[#7DD3FC] rounded-xl p-3">
                      {otpNote}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="cb-btn-primary px-6 py-2.5 rounded-xl text-sm cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              </div>
            )}

            {accountTab === 'history' && (
              <div className="cb-card overflow-hidden">
                <div className="p-4 border-b border-[#E4E6EB] dark:border-[#3E4042]">
                  <h2 className="font-display text-base font-bold">Prize Participation History</h2>
                </div>
                {participations.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                    No prize interest registered yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[540px] text-sm">
                      <thead>
                        <tr className="border-b border-[#E4E6EB] dark:border-[#3E4042] text-xs text-[#65676B] dark:text-[#B0B3B8]">
                          <th className="py-3 px-4">Prize</th>
                          <th className="py-3 px-4">Payment</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E6EB]/70 dark:divide-[#3E4042]">
                        {participations.map((item) => (
                          <tr key={item.id}>
                            <td className="py-3 px-4 font-medium">{item.prizeTitle}</td>
                            <td className="py-3 px-4 text-xs font-mono text-[#65676B] dark:text-[#B0B3B8]">
                              PKR 0 (Inactive)
                            </td>
                            <td className="py-3 px-4 text-xs capitalize">
                              {item.status.replace('_', ' ')}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {item.status === 'interest_registered' && (
                                <button
                                  type="button"
                                  onClick={() => void handleWithdraw(item)}
                                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                                >
                                  Withdraw
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {accountTab === 'complaints' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold">My Complaints</h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('prizes', 'support')}
                    className="cb-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer"
                  >
                    New Ticket
                  </button>
                </div>
                {myTickets.length === 0 ? (
                  <div className="cb-card p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                    No complaints or support tickets submitted.
                  </div>
                ) : (
                  myTickets.map((ticket) => (
                    <div key={ticket.id} className="cb-card p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[#0E8FA8] font-semibold">
                          {ticket.trackingCode || ticket.id.slice(0, 10).toUpperCase()}
                        </span>
                        <span className="capitalize font-semibold">{ticket.status.replace('_', ' ')}</span>
                      </div>
                      <p className="text-sm font-bold">{ticket.subject}</p>
                      <p className="text-[#65676B] dark:text-[#B0B3B8] whitespace-pre-wrap">{ticket.message}</p>
                      {ticket.adminReply && (
                        <div className="rounded-xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 p-3">
                          <p className="font-semibold text-[#0E8FA8] dark:text-[#7DD3FC]">Admin Reply</p>
                          <p className="mt-1 whitespace-pre-wrap">{ticket.adminReply}</p>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {accountTab === 'notifications' && (
              <div className="cb-card divide-y divide-[#E4E6EB]/70 dark:divide-[#3E4042] overflow-hidden">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                    No notifications yet.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 flex items-start justify-between gap-3 ${
                        n.read ? '' : 'bg-[#E8F4F8]/60 dark:bg-[#0E8FA8]/12'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold">{n.title}</p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">{n.message}</p>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void handleMarkRead(n)}
                          className="text-xs font-semibold text-[#0E8FA8] cursor-pointer whitespace-nowrap"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {accountTab === 'winners' && (
              <div className="cb-card overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[500px] text-sm">
                  <thead>
                    <tr className="border-b border-[#E4E6EB] dark:border-[#3E4042] text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      <th className="py-3 px-4">Entry</th>
                      <th className="py-3 px-4">City</th>
                      <th className="py-3 px-4">Prize</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E6EB]/70 dark:divide-[#3E4042]">
                    {winners.map((w) => (
                      <tr key={w.id}>
                        <td className="py-3 px-4 font-medium">{w.displayName}</td>
                        <td className="py-3 px-4 text-[#65676B] dark:text-[#B0B3B8]">{w.city}</td>
                        <td className="py-3 px-4">{w.prizeTitle}</td>
                        <td className="py-3 px-4 text-xs font-semibold text-[#0E8FA8]">
                          {w.recordType === 'official_verified' ? 'Official Verified' : 'Sample Preview'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Edit Public Profile Modal */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !savingQuickEdit && setEditModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveQuickProfile(e)}
            onClick={(e) => e.stopPropagation()}
            className="cb-modal-in w-full max-w-md rounded-2xl bg-white dark:bg-[#242526] text-[#1C1E21] dark:text-[#E4E6EB] shadow-2xl border border-[#E4E6EB] dark:border-[#3E4042] overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#E4E6EB] dark:border-[#3E4042] flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Edit Profile</h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Display Name</label>
                <input
                  type="text"
                  maxLength={80}
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="cb-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold">Bio</label>
                  <EmojiPickerButton
                    size="sm"
                    onSelect={(emoji) => setEditBio((prev) => `${prev}${emoji}`.slice(0, 280))}
                  />
                </div>
                <textarea
                  rows={3}
                  maxLength={280}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Tell people about yourself..."
                  className="cb-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">City</label>
                  <select
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="cb-input w-full px-3 py-2.5 rounded-xl text-sm"
                  >
                    {PAKISTAN_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Visibility</label>
                  <select
                    value={editVis}
                    onChange={(e) => setEditVis(e.target.value as 'public' | 'followers' | 'private')}
                    className="cb-input w-full px-3 py-2.5 rounded-xl text-sm"
                  >
                    <option value="public">Public</option>
                    <option value="followers">Followers</option>
                    <option value="private">Private</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={savingQuickEdit}
                className="cb-btn-primary w-full py-2.5 rounded-xl text-sm cursor-pointer disabled:opacity-50"
              >
                {savingQuickEdit ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close image"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white force-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full view"
            className="max-w-full max-h-[88vh] object-contain rounded-lg"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
      {/* Camera Capture Modal for Avatar / Cover */}
      <CameraModal
        open={cameraTarget !== null}
        onClose={() => setCameraTarget(null)}
        mode="photo"
        title={cameraTarget === 'avatar' ? 'Take Profile Picture' : 'Take Cover Photo'}
        initialFacing={cameraTarget === 'avatar' ? 'user' : 'environment'}
        onCapturePhoto={async (dataUrl) => {
          const target = cameraTarget;
          setCameraTarget(null);
          if (!target) return;
          if (target === 'cover') {
            setUploadingCover(true);
            try {
              await updateDoc(doc(db, 'public_profiles', profile.uid), {
                coverUrl: dataUrl,
                updatedAt: serverTimestamp(),
              });
              showNotice('success', 'Cover photo updated!');
            } catch {
              showNotice('error', 'Could not update cover photo.');
            } finally {
              setUploadingCover(false);
            }
          } else {
            setUploadingAvatar(true);
            try {
              await updateDoc(doc(db, 'public_profiles', profile.uid), {
                avatarUrl: dataUrl,
                updatedAt: serverTimestamp(),
              });
              onProfileUpdated({ ...profile, avatarUrl: dataUrl });
              showNotice('success', 'Profile picture updated!');
            } catch {
              showNotice('error', 'Could not update profile picture.');
            } finally {
              setUploadingAvatar(false);
            }
          }
        }}
      />
    </div>
  );
}
