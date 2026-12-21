import { useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, reload, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_SITE_SETTINGS,
  INITIAL_PRIZES,
  PAKISTANI_PAYMENT_RAILS,
  SAMPLE_PREVIEW_WINNERS,
} from './lib/seedData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { Footer } from './components/Footer';
import { FacebookHomeView } from './components/FacebookHomeView';
import { PrizesView } from './components/PrizesView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthView } from './components/AuthView';
import { UserDashboardView } from './components/UserDashboardView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { PoliciesView } from './components/PoliciesView';
import { PrizeDetailModal } from './components/PrizeDetailModal';
import { SocialView } from './components/SocialView';
import { MessagesView } from './components/MessagesView';
import { ReelsView } from './components/ReelsView';
import { NotificationsView } from './components/NotificationsView';
import { MarketView } from './components/MarketView';
import { PublicProfileView } from './components/PublicProfileView';
import { SplashScreen } from './components/SplashScreen';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import type {
  AppView,
  CustomPaymentMethod,
  NotificationItem,
  ParticipationRecord,
  PaymentProviderInfo,
  PaymentSettings,
  PrizeItem,
  PublicProfile,
  SiteSettings,
  UserProfile,
  WinnerRecord,
} from './types';

function parseHashRoute(hash: string): { view: AppView; section?: string } {
  const clean = hash.replace(/^#/, '').trim();
  if (!clean || clean === 'home' || clean === 'top' || clean === 'feed') {
    return { view: 'home', section: 'top' };
  }
  if (clean === 'saved') return { view: 'home', section: 'saved' };
  if (clean === 'prizes') return { view: 'prizes' };
  if (clean === 'market') return { view: 'market' };
  if (clean === 'reels') return { view: 'reels' };
  if (clean.startsWith('profile/')) {
    const uid = clean.slice('profile/'.length).trim();
    if (uid) return { view: 'profile', section: uid };
  }
  if (clean === 'winners' || clean === 'how-it-works' || clean === 'support') {
    return { view: 'prizes', section: clean };
  }
  if (clean === 'login') return { view: 'auth', section: 'login' };
  if (clean === 'register') return { view: 'auth', section: 'register' };
  if (clean === 'auth') return { view: 'auth', section: 'login' };
  if (clean === 'social') return { view: 'social', section: 'members' };
  if (clean === 'friends') return { view: 'social', section: 'members' };
  if (clean === 'messages') return { view: 'messages' };
  if (clean === 'notifications') return { view: 'notifications' };
  if (clean === 'dashboard') return { view: 'dashboard' };
  if (clean === 'admin') return { view: 'admin' };
  if (clean === 'policies') return { view: 'policies' };
  if (clean.startsWith('policies/')) {
    return { view: 'policies', section: clean.split('/')[1] };
  }
  return { view: 'home', section: 'top' };
}

function buildHashRoute(view: AppView, sectionId?: string): string {
  if (view === 'home') return sectionId && sectionId !== 'top' ? `#${sectionId}` : '#home';
  if (view === 'prizes') return sectionId ? `#${sectionId}` : '#prizes';
  if (view === 'profile' && sectionId) return `#profile/${sectionId}`;
  if (view === 'auth') return sectionId === 'register' ? '#register' : '#login';
  if (view === 'policies') return sectionId ? `#policies/${sectionId}` : '#policies';
  return `#${view}`;
}

function CashbookShell() {
  const { syncFromProfile } = useTheme();
  const initialRoute = parseHashRoute(window.location.hash);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [routeSection, setRouteSection] = useState<string | undefined>(initialRoute.section);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [serverAdminVerified, setServerAdminVerified] = useState(false);
  const [serverAdminError, setServerAdminError] = useState('');

  const [prizes, setPrizes] = useState<PrizeItem[]>(INITIAL_PRIZES);
  const [winners, setWinners] = useState<WinnerRecord[]>(SAMPLE_PREVIEW_WINNERS);
  const [paymentProviders, setPaymentProviders] = useState<PaymentProviderInfo[]>(PAKISTANI_PAYMENT_RAILS);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const [paymentMethods, setPaymentMethods] = useState<CustomPaymentMethod[]>(
    DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m }))
  );
  const [paymentMethodsFromFirestore, setPaymentMethodsFromFirestore] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [, setLoadingPublic] = useState(true);

  const [participations, setParticipations] = useState<ParticipationRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [incomingRequests, setIncomingRequests] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [createPostNonce, setCreatePostNonce] = useState(0);

  const [selectedPrize, setSelectedPrize] = useState<PrizeItem | null>(null);
  const [chatPeer, setChatPeer] = useState<PublicProfile | null>(null);
  const [submittingInterest, setSubmittingInterest] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Admin authority strictly derives from server-verified ID token allowlist or /admins/{uid} doc — never from user profile role
  const isAdmin = Boolean(
    firebaseUser?.emailVerified &&
      !serverAdminError &&
      (serverAdminVerified || isAdminDoc)
  );

  // Account is considered verified when EITHER genuine Email verification OR genuine Phone verification succeeds
  const isFullyVerified = Boolean(
    userProfile &&
      (firebaseUser?.emailVerified || userProfile.emailVerified || userProfile.phoneVerified) &&
      userProfile.accountStatus === 'verified'
  );

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((prev) => (prev === message ? null : prev)), 4500);
  };

  // Validate Firestore connectivity once on boot
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Sync browser hash navigation (Back / Forward / Direct URL)
  useEffect(() => {
    const applyHash = () => {
      const next = parseHashRoute(window.location.hash);
      setActiveView(next.view);
      setRouteSection(next.section);
      if ((next.view === 'home' || next.view === 'prizes') && next.section) {
        window.setTimeout(() => {
          if (next.section === 'top') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            document.getElementById(next.section!)?.scrollIntoView({ behavior: 'smooth' });
          }
        }, 80);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  // Load backend payment provider directory
  useEffect(() => {
    let active = true;
    fetch('/api/payments/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.providers)) {
          setPaymentProviders(data.providers);
        }
      })
      .catch(() => {
        // Fallback to static descriptors if endpoint unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  // Load public catalog (prizes & winners)
  const loadPublicData = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const [prizeSnap, winnerSnap] = await Promise.all([
        getDocs(query(collection(db, 'prizes'), limit(40))),
        getDocs(query(collection(db, 'winners'), orderBy('announcedAt', 'desc'), limit(30))),
      ]);

      if (!prizeSnap.empty) {
        setPrizes(
          prizeSnap.docs.map((d) => ({
            ...(d.data() as Omit<PrizeItem, 'id'>),
            id: d.id,
            isPreviewFallback: false,
          }))
        );
      } else {
        setPrizes(INITIAL_PRIZES);
      }

      if (!winnerSnap.empty) {
        setWinners(
          winnerSnap.docs.map((d) => ({
            ...(d.data() as Omit<WinnerRecord, 'id'>),
            id: d.id,
            isPreviewFallback: false,
          }))
        );
      } else {
        setWinners(SAMPLE_PREVIEW_WINNERS);
      }
    } catch {
      setPrizes(INITIAL_PRIZES);
      setWinners(SAMPLE_PREVIEW_WINNERS);
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  // Real-time sync for prizes and global payment settings so admin edits update the public site immediately
  useEffect(() => {
    const prizesQuery = query(collection(db, 'prizes'), limit(60));
    const unsubPrizes = onSnapshot(
      prizesQuery,
      (snap) => {
        if (!snap.empty) {
          setPrizes(
            snap.docs.map((d) => ({
              ...(d.data() as Omit<PrizeItem, 'id'>),
              id: d.id,
              isPreviewFallback: false,
            }))
          );
        } else {
          setPrizes(INITIAL_PRIZES);
        }
        setLoadingPublic(false);
      },
      (err) => {
        console.error('Live prize sync error:', err);
      }
    );

    const settingsRef = doc(db, 'payment_settings', 'global');
    const unsubSettings = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PaymentSettings>;
          setPaymentSettings({
            globalFreeze:
              typeof data.globalFreeze === 'boolean'
                ? data.globalFreeze
                : DEFAULT_PAYMENT_SETTINGS.globalFreeze,
            maintenanceMessage:
              typeof data.maintenanceMessage === 'string'
                ? data.maintenanceMessage
                : DEFAULT_PAYMENT_SETTINGS.maintenanceMessage,
            providers: {
              ...DEFAULT_PAYMENT_SETTINGS.providers,
              ...(data.providers || {}),
            },
            updatedBy: data.updatedBy || DEFAULT_PAYMENT_SETTINGS.updatedBy,
            updatedAt: data.updatedAt,
          });
        } else {
          setPaymentSettings(DEFAULT_PAYMENT_SETTINGS);
        }
      },
      (err) => {
        console.error('Live payment settings sync error:', err);
      }
    );

    const siteSettingsRef = doc(db, 'site_settings', 'global');
    const unsubSiteSettings = onSnapshot(
      siteSettingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<SiteSettings>;
          setSiteSettings({
            businessLocation:
              typeof data.businessLocation === 'string' && data.businessLocation.trim()
                ? data.businessLocation
                : DEFAULT_SITE_SETTINGS.businessLocation,
            supportHours:
              typeof data.supportHours === 'string' && data.supportHours.trim()
                ? data.supportHours
                : DEFAULT_SITE_SETTINGS.supportHours,
            ownerNote:
              typeof data.ownerNote === 'string'
                ? data.ownerNote
                : DEFAULT_SITE_SETTINGS.ownerNote,
            updatedBy: data.updatedBy || DEFAULT_SITE_SETTINGS.updatedBy,
            updatedAt: data.updatedAt,
          });
        } else {
          setSiteSettings(DEFAULT_SITE_SETTINGS);
        }
      },
      (err) => {
        console.error('Live site settings sync error:', err);
      }
    );

    const paymentMethodsQuery = query(collection(db, 'payment_methods'), limit(60));
    const unsubPaymentMethods = onSnapshot(
      paymentMethodsQuery,
      (snap) => {
        if (!snap.empty) {
          const rows = snap.docs
            .map((d) => ({
              ...(d.data() as Omit<CustomPaymentMethod, 'id'>),
              id: d.id,
            }))
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setPaymentMethods(rows);
          setPaymentMethodsFromFirestore(true);
        } else {
          setPaymentMethods(DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m })));
          setPaymentMethodsFromFirestore(false);
        }
      },
      (err) => {
        console.error('Live payment methods sync error:', err);
      }
    );

    return () => {
      unsubPrizes();
      unsubSettings();
      unsubSiteSettings();
      unsubPaymentMethods();
    };
  }, []);

  // Auth listener & profile hydration
  const loadUserScopedData = useCallback(async (uid: string) => {
    try {
      const [partSnap, notifSnap] = await Promise.all([
        getDocs(query(collection(db, 'participations'), where('userId', '==', uid), limit(50))),
        getDocs(query(collection(db, 'notifications'), where('userId', '==', uid), limit(50))),
      ]);
      setParticipations(
        partSnap.docs.map((d) => ({
          ...(d.data() as Omit<ParticipationRecord, 'id'>),
          id: d.id,
        }))
      );
      setNotifications(
        notifSnap.docs.map((d) => ({
          ...(d.data() as Omit<NotificationItem, 'id'>),
          id: d.id,
        }))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'user_scoped_data');
    }
  }, []);

  const hydrateUser = useCallback(
    async (user: FirebaseUser | null) => {
      setFirebaseUser(user);
      setServerAdminError('');
      if (!user) {
        setUserProfile(null);
        setIsAdminDoc(false);
        setServerAdminVerified(false);
        setParticipations([]);
        setNotifications([]);
        setAuthReady(true);
        return;
      }

      try {
        const idToken = await user.getIdToken();
        const [profileSnap, adminSnap, serverCheckRes] = await Promise.all([
          getDoc(doc(db, 'users', user.uid)),
          getDoc(doc(db, 'admins', user.uid)),
          fetch('/api/admin/verify', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          }).catch(() => null),
        ]);

        let verifiedByServer = false;
        if (serverCheckRes) {
          const data = (await serverCheckRes.json().catch(() => null)) as {
            authorized?: boolean;
            error?: string;
          } | null;
          if (serverCheckRes.ok && data?.authorized) {
            verifiedByServer = true;
          } else if (serverCheckRes.status === 403 && data?.error) {
            setServerAdminError(data.error);
          }
        }

        const hasAdminDoc = adminSnap.exists();
        setIsAdminDoc(hasAdminDoc);
        setServerAdminVerified(verifiedByServer);

        const serverRejected = Boolean(serverCheckRes && serverCheckRes.status === 403);
        const resolvedAdmin = Boolean(
          user.emailVerified &&
            !serverRejected &&
            (verifiedByServer || hasAdminDoc)
        );

        if (profileSnap.exists()) {
          const loadedProfile = profileSnap.data() as UserProfile;
          setUserProfile(loadedProfile);
          if (loadedProfile.themePreference) {
            syncFromProfile(loadedProfile.themePreference);
          }
          await loadUserScopedData(user.uid);
        } else {
          setUserProfile(null);
        }

        // Direct authorized website owner straight to Admin Dashboard; regular members go straight to News Feed
        const currentHash = parseHashRoute(window.location.hash);
        if (resolvedAdmin) {
          if (currentHash.view === 'auth' || currentHash.view === 'admin') {
            window.location.hash = '#admin';
            setActiveView('admin');
            setRouteSection(undefined);
          }
        } else if (profileSnap.exists() && currentHash.view === 'auth') {
          window.location.hash = '#home';
          setActiveView('home');
          setRouteSection('top');
        }
      } catch (err) {
        console.error('Failed loading user profile:', err);
      } finally {
        setAuthReady(true);
      }
    },
    [loadUserScopedData, syncFromProfile]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      hydrateUser(user);
    });
    return unsubscribe;
  }, [hydrateUser]);

  // Live incoming friend request & unread message badge counters for Header and BottomNav
  useEffect(() => {
    if (!firebaseUser) {
      setIncomingRequests(0);
      setUnreadMessages(0);
      return;
    }
    const uid = firebaseUser.uid;
    const reqQ = query(
      collection(db, 'friend_requests'),
      where('participants', 'array-contains', uid),
      limit(60)
    );
    const unsubReq = onSnapshot(
      reqQ,
      (snap) => {
        const count = snap.docs.filter((d) => {
          const data = d.data() as { status?: string; toUid?: string };
          return data.status === 'pending' && data.toUid === uid;
        }).length;
        setIncomingRequests(count);
      },
      () => {}
    );

    const convQ = query(
      collection(db, 'conversations'),
      where('participants', 'array-contains', uid),
      limit(40)
    );
    const unsubConv = onSnapshot(
      convQ,
      (snap) => {
        let total = 0;
        snap.docs.forEach((d) => {
          const data = d.data() as { unreadBy?: Record<string, number> };
          total += Number(data.unreadBy?.[uid] || 0);
        });
        setUnreadMessages(total);
      },
      () => {}
    );

    return () => {
      unsubReq();
      unsubConv();
    };
  }, [firebaseUser]);

  const handleAuthRefreshed = useCallback(async () => {
    if (auth.currentUser) {
      await reload(auth.currentUser);
      await hydrateUser(auth.currentUser);
    }
  }, [hydrateUser]);

  const handleNavigate = (view: AppView, sectionId?: string) => {
    const nextHash = buildHashRoute(view, sectionId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setActiveView(view);
    setRouteSection(sectionId);
    if ((view === 'home' || view === 'prizes') && sectionId) {
      window.setTimeout(() => {
        if (sectionId === 'top') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
        }
      }, 80);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleStartMessage = (peer: PublicProfile) => {
    setChatPeer(peer);
    handleNavigate('messages');
  };

  const handleOpenProfile = (uid: string) => {
    if (!uid) return;
    handleNavigate('profile', uid);
  };

  const handleMessageByUid = async (uid: string, fallbackName: string) => {
    if (!uid) return;
    try {
      const snap = await getDoc(doc(db, 'public_profiles', uid));
      if (snap.exists()) {
        handleStartMessage({ ...(snap.data() as PublicProfile), uid: snap.id });
        return;
      }
    } catch {
      // Use fallback peer descriptor below
    }
    const safeName = (fallbackName || 'Cashbook Member').trim();
    handleStartMessage({
      uid,
      displayName: safeName,
      handle: uid.slice(0, 8).toLowerCase(),
      bio: '',
      city: 'Pakistan',
      avatarUrl: '',
      isVerifiedMember: false,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      profileVisibility: 'public',
      messagePrivacy: 'everyone',
    });
  };

  const handleOpenCreatePost = () => {
    if (!firebaseUser) {
      handleNavigate('auth', 'login');
      return;
    }
    handleNavigate('home', 'top');
    setCreatePostNonce((n) => n + 1);
  };

  const registeredPrizeIds = new Set(
    participations
      .filter((p) => p.status === 'interest_registered')
      .map((p) => p.prizeId)
  );

  const handleRegisterInterest = async (prize: PrizeItem) => {
    if (!firebaseUser) {
      setSelectedPrize(null);
      handleNavigate('auth', 'register');
      showToast('Please sign in or register with Gmail to reserve pre-launch interest.');
      return;
    }
    if (!userProfile) {
      setSelectedPrize(null);
      handleNavigate('auth', 'register');
      showToast('Please complete your full name, date of birth, and Pakistani mobile number.');
      return;
    }
    if (!isFullyVerified) {
      setSelectedPrize(null);
      handleNavigate('dashboard');
      showToast('Please verify either your email address or Pakistani mobile number before participating.');
      return;
    }
    if (prize.isPreviewFallback) {
      showToast('Catalog is not initialized in the database yet. An admin can initialize it from the Admin Console.');
      return;
    }
    if (prize.isActive === false) {
      showToast('This prize is currently hidden or deactivated.');
      return;
    }
    if (prize.status !== 'pre_launch' && prize.status !== 'active') {
      showToast(`Registration is not currently open for this prize (${prize.status.replace('_', ' ')}).`);
      return;
    }
    if (registeredPrizeIds.has(prize.id)) {
      showToast('Your interest is already registered for this prize.');
      return;
    }

    setSubmittingInterest(true);
    const participationId = `${prize.id}_${firebaseUser.uid}`;
    const prizeRef = doc(db, 'prizes', prize.id);
    const partRef = doc(db, 'participations', participationId);
    const notifRef = doc(collection(db, 'notifications'));

    try {
      await runTransaction(db, async (tx) => {
        const livePrizeSnap = await tx.get(prizeRef);
        if (!livePrizeSnap.exists()) {
          throw new Error('PRIZE_NOT_FOUND');
        }
        const livePrize = livePrizeSnap.data() as PrizeItem;
        if (livePrize.isActive === false || (livePrize.status !== 'pre_launch' && livePrize.status !== 'active')) {
          throw new Error('PRIZE_UNAVAILABLE');
        }
        if (livePrize.participantCount >= livePrize.maxParticipants) {
          throw new Error('PRIZE_FULL');
        }
        const existingPart = await tx.get(partRef);
        if (existingPart.exists()) {
          throw new Error('ALREADY_REGISTERED');
        }

        tx.set(partRef, {
          userId: firebaseUser.uid,
          userName: userProfile.fullName,
          prizeId: prize.id,
          prizeTitle: livePrize.title,
          category: livePrize.category,
          status: 'interest_registered',
          paymentStatus: 'not_charged_inactive',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(prizeRef, {
          participantCount: livePrize.participantCount + 1,
          updatedAt: serverTimestamp(),
        });

        tx.set(notifRef, {
          userId: firebaseUser.uid,
          title: 'Interest Reserved (PKR 0)',
          message: `You registered pre-launch interest for ${livePrize.title}. Paid entries remain inactive until approvals.`,
          type: 'account',
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      await Promise.all([loadPublicData(), loadUserScopedData(firebaseUser.uid)]);
      setSelectedPrize(null);
      showToast(`Registered free pre-launch interest for ${prize.title}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'ALREADY_REGISTERED') {
        showToast('You have already registered interest for this prize.');
      } else if (msg === 'PRIZE_FULL') {
        showToast('This prize has reached its participant cap.');
      } else if (msg === 'PRIZE_UNAVAILABLE') {
        showToast('This prize is no longer open for registration.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, `participations/${participationId}`);
      }
    } finally {
      setSubmittingInterest(false);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch {
      // Non-blocking UI update
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), { read: true }));
      await batch.commit();
    } catch {
      // Non-blocking UI update
    }
  };

  const unreadNotifications = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#181B26] dark:text-[#F2F4FA] relative overflow-x-clip">
      <SplashScreen />
      <OfflineIndicator />
      <Header
        activeView={activeView}
        onNavigate={handleNavigate}
        onOpenCreatePost={handleOpenCreatePost}
        isAuthenticated={Boolean(firebaseUser)}
        isAdmin={isAdmin}
        userDisplayName={userProfile?.fullName || firebaseUser?.displayName || undefined}
        userAvatarUrl={userProfile?.avatarUrl || firebaseUser?.photoURL || undefined}
        userUid={firebaseUser?.uid}
        unreadMessages={unreadMessages}
        unreadNotifications={unreadNotifications}
        onStartMessage={handleStartMessage}
        onOpenProfile={handleOpenProfile}
      />

      <main className={`flex-1 relative z-10 ${activeView === 'reels' ? '' : 'pb-28'}`}>
        {!authReady && (activeView === 'dashboard' || activeView === 'admin' || activeView === 'messages') ? (
          <div className="max-w-7xl mx-auto px-6 py-20 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
            Verifying session...
          </div>
        ) : activeView === 'reels' ? (
          <ReelsView
            firebaseUser={firebaseUser}
            userProfile={userProfile}
            isAdmin={isAdmin}
            onNavigate={handleNavigate}
            onStartMessage={handleStartMessage}
            onOpenProfile={handleOpenProfile}
          />
        ) : activeView === 'market' ? (
          <MarketView
            firebaseUser={firebaseUser}
            profile={userProfile}
            isAdmin={isAdmin}
            onRequireAuth={() => handleNavigate('auth', 'login')}
            onOpenProfile={handleOpenProfile}
            onMessageSeller={(uid, name) => void handleMessageByUid(uid, name)}
          />
        ) : activeView === 'profile' && routeSection ? (
          <PublicProfileView
            profileUid={routeSection}
            firebaseUser={firebaseUser}
            currentUserProfile={userProfile}
            onBack={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                handleNavigate('home', 'top');
              }
            }}
            onRequireAuth={() => handleNavigate('auth', 'login')}
            onEditOwnProfile={() => handleNavigate('dashboard')}
            onMessageUser={(uid, name) => void handleMessageByUid(uid, name)}
            onOpenProfile={handleOpenProfile}
          />
        ) : activeView === 'notifications' ? (
          <NotificationsView
            isAuthenticated={Boolean(firebaseUser)}
            notifications={notifications}
            onMarkRead={handleMarkNotificationRead}
            onMarkAllRead={handleMarkAllNotificationsRead}
            onNavigate={handleNavigate}
          />
        ) : activeView === 'social' ? (
          <SocialView
            firebaseUser={firebaseUser}
            userProfile={userProfile}
            isAdmin={isAdmin}
            initialSection={routeSection}
            onNavigate={handleNavigate}
            onStartMessage={handleStartMessage}
            onOpenProfile={handleOpenProfile}
          />
        ) : activeView === 'messages' ? (
          <MessagesView
            firebaseUser={firebaseUser}
            userProfile={userProfile}
            initialPeer={chatPeer}
            onClearInitialPeer={() => setChatPeer(null)}
            onNavigate={handleNavigate}
          />
        ) : activeView === 'auth' ? (
          <AuthView
            firebaseUser={firebaseUser}
            userProfile={userProfile}
            isAdmin={isAdmin}
            initialMode={routeSection === 'register' ? 'register' : 'login'}
            onProfileCreated={async (p) => {
              setUserProfile(p);
              await loadUserScopedData(p.uid);
            }}
            onAuthRefreshed={handleAuthRefreshed}
            onNavigate={handleNavigate}
          />
        ) : activeView === 'dashboard' ? (
          firebaseUser && userProfile ? (
            <UserDashboardView
              firebaseUser={firebaseUser}
              profile={userProfile}
              isAdmin={isAdmin}
              prizes={prizes}
              participations={participations}
              notifications={notifications}
              winners={winners}
              onProfileUpdated={(updated) => setUserProfile(updated)}
              onRefreshUserData={() => loadUserScopedData(firebaseUser.uid)}
              onSelectPrize={(prize) => setSelectedPrize(prize)}
              onNavigate={handleNavigate}
            />
          ) : isAdmin ? (
            <AdminDashboardView
              isAdmin={isAdmin}
              serverAdminVerified={serverAdminVerified}
              serverAdminError={serverAdminError}
              currentUserEmail={firebaseUser?.email || undefined}
              isAuthenticated={Boolean(firebaseUser)}
              adminUid={firebaseUser?.uid || ''}
              adminEmail={firebaseUser?.email || ''}
              prizes={prizes}
              winners={winners}
              paymentProviders={paymentProviders}
              paymentSettings={paymentSettings}
              paymentMethods={paymentMethods}
              paymentMethodsFromFirestore={paymentMethodsFromFirestore}
              siteSettings={siteSettings}
              onPaymentSettingsUpdated={setPaymentSettings}
              onSiteSettingsUpdated={setSiteSettings}
              onRefreshPublicData={loadPublicData}
              onNavigate={handleNavigate}
            />
          ) : (
            <AuthView
              firebaseUser={firebaseUser}
              userProfile={userProfile}
              isAdmin={isAdmin}
              initialMode="login"
              onProfileCreated={async (p) => {
                setUserProfile(p);
                await loadUserScopedData(p.uid);
              }}
              onAuthRefreshed={handleAuthRefreshed}
              onNavigate={handleNavigate}
            />
          )
        ) : activeView === 'admin' ? (
          <AdminDashboardView
            isAdmin={isAdmin}
            serverAdminVerified={serverAdminVerified}
            serverAdminError={serverAdminError}
            currentUserEmail={firebaseUser?.email || undefined}
            isAuthenticated={Boolean(firebaseUser)}
            adminUid={firebaseUser?.uid || ''}
            adminEmail={firebaseUser?.email || ''}
            prizes={prizes}
            winners={winners}
            paymentProviders={paymentProviders}
            paymentSettings={paymentSettings}
            paymentMethods={paymentMethods}
            paymentMethodsFromFirestore={paymentMethodsFromFirestore}
            siteSettings={siteSettings}
            onPaymentSettingsUpdated={setPaymentSettings}
            onSiteSettingsUpdated={setSiteSettings}
            onRefreshPublicData={loadPublicData}
            onNavigate={handleNavigate}
          />
        ) : activeView === 'prizes' ? (
          <PrizesView
            prizes={prizes}
            winners={winners}
            paymentSettings={paymentSettings}
            paymentMethods={paymentMethods}
            siteSettings={siteSettings}
            registeredPrizeIds={registeredPrizeIds}
            onSelectPrize={(prize) => setSelectedPrize(prize)}
            onNavigate={handleNavigate}
            isAuthenticated={Boolean(firebaseUser)}
            currentUserId={firebaseUser?.uid}
            currentUserName={userProfile?.fullName}
            currentUserEmail={userProfile?.email || firebaseUser?.email || undefined}
          />
        ) : activeView === 'policies' ? (
          <PoliciesView
            activeSection={routeSection}
            siteSettings={siteSettings}
            onNavigate={handleNavigate}
          />
        ) : (
          <FacebookHomeView
            firebaseUser={firebaseUser}
            userProfile={userProfile}
            isAdmin={isAdmin}
            prizes={prizes}
            paymentSettings={paymentSettings}
            paymentMethods={paymentMethods}
            siteSettings={siteSettings}
            initialSection={routeSection}
            createPostNonce={createPostNonce}
            onSelectPrize={(prize) => setSelectedPrize(prize)}
            onNavigate={handleNavigate}
            onStartMessage={handleStartMessage}
            onOpenProfile={handleOpenProfile}
          />
        )}
      </main>

      {activeView !== 'reels' && (
        <Footer siteSettings={siteSettings} onNavigate={handleNavigate} />
      )}

      <PrizeDetailModal
        prize={selectedPrize}
        paymentSettings={paymentSettings}
        paymentMethods={paymentMethods}
        onClose={() => setSelectedPrize(null)}
        onRegisterInterest={handleRegisterInterest}
        onGoVerify={() => {
          setSelectedPrize(null);
          handleNavigate('dashboard');
        }}
        alreadyRegistered={selectedPrize ? registeredPrizeIds.has(selectedPrize.id) : false}
        isSubmitting={submittingInterest}
        isAuthenticated={Boolean(firebaseUser)}
        isFullyVerified={isFullyVerified}
      />

      <BottomNav
        activeView={activeView}
        onNavigate={handleNavigate}
        unreadNotifications={unreadNotifications}
        unreadMessages={unreadMessages}
        incomingRequests={incomingRequests}
        isAuthenticated={Boolean(firebaseUser)}
        userAvatarUrl={userProfile?.avatarUrl || firebaseUser?.photoURL || undefined}
      />

      {toast && (
        <div
          role="status"
          className="cb-toast-in fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[calc(100%-2rem)] rounded-2xl bg-[#181B26]/92 dark:bg-[#F2F4FA]/95 backdrop-blur-md text-white dark:text-[#181B26] px-4 py-3 text-xs font-medium shadow-2xl text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <CashbookShell />
      </ThemeProvider>
    </ErrorBoundary>
  );
}
