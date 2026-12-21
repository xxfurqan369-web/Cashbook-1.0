import { useState, useEffect, useCallback, useMemo, useRef, type ChangeEvent, type FormEvent } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  getDocs,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  limit,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  BarChart3,
  Gift,
  Users,
  ClipboardList,
  Trophy,
  CreditCard,
  MessageSquare,
  History,
  Plus,
  Trash2,
  Edit3,
  ArrowLeft,
  Database,
  CheckCircle2,
  AlertCircle,
  Lock,
  ShieldCheck,
  Upload,
  Eye,
  EyeOff,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  MapPin,
  Flag,
  Download,
  Sparkles,
  Wallet,
  Search,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CATEGORY_IMAGES,
  DEFAULT_CATEGORY_SUGGESTIONS,
  INITIAL_PRIZES,
  PAKISTAN_CITIES,
  SAMPLE_PREVIEW_WINNERS,
} from '../lib/seedData';
import {
  compressPrizeImage,
  formatCompactNumber,
  formatFirestoreDate,
  formatPakistaniPhoneDisplay,
  formatPkr,
  formatPrizeStatus,
  PATTERNS,
  prizeStatusColorClass,
  sanitizeImageUrl,
} from '../lib/validation';
import { PrizeImage } from './PrizeImage';
import { PaymentMethodsAdminPanel } from './PaymentMethodsAdminPanel';
import { MonetizationAdminPanel } from './MonetizationAdminPanel';
import { OwnerPaymentsPanel } from './OwnerPaymentsPanel';
import { OwnerUserAnalyticsModal } from './OwnerUserAnalyticsModal';
import { VerifiedBadge } from './VerifiedBadge';
import { formatWatchTime, toMillis } from '../lib/monetization';
import type {
  AccountStatus,
  AdminLogRecord,
  AppView,
  CustomPaymentMethod,
  ManualPaymentRecord,
  NotificationItem,
  ParticipationRecord,
  PaymentProviderConfig,
  PaymentProviderId,
  PaymentProviderInfo,
  PaymentSettings,
  PointsLedgerEntry,
  PrizeCategory,
  PrizeItem,
  PrizeStatus,
  PublicProfile,
  RefundStatus,
  SiteSettings,
  SocialPost,
  SocialReport,
  SupportTicket,
  TransactionRecord,
  UserPointsSummary,
  UserProfile,
  WinnerRecord,
} from '../types';

interface AdminDashboardViewProps {
  isAdmin: boolean;
  serverAdminVerified: boolean;
  serverAdminError?: string;
  currentUserEmail?: string;
  isAuthenticated: boolean;
  adminUid: string;
  adminEmail: string;
  prizes: PrizeItem[];
  winners: WinnerRecord[];
  paymentProviders: PaymentProviderInfo[];
  paymentSettings: PaymentSettings;
  paymentMethods?: CustomPaymentMethod[];
  paymentMethodsFromFirestore?: boolean;
  siteSettings: SiteSettings;
  onPaymentSettingsUpdated?: (settings: PaymentSettings) => void;
  onSiteSettingsUpdated?: (settings: SiteSettings) => void;
  onRefreshPublicData: () => Promise<void>;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

type AdminTab =
  | 'analytics'
  | 'owner_payments'
  | 'monetization'
  | 'prizes'
  | 'users'
  | 'participants'
  | 'winners'
  | 'moderation'
  | 'transactions'
  | 'tickets'
  | 'location'
  | 'logs';

const PROVIDER_IDS: PaymentProviderId[] = [
  'JazzCash',
  'Easypaisa',
  'SadaPay',
  'NayaPay',
  'Raast',
  'BankTransfer',
];

function slugifyIdPart(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || 'custom';
}

function formatFirestoreDateTime(value: unknown): string {
  if (!value) return '—';
  let dateObj: Date | null = null;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    dateObj = (value as { toDate: () => Date }).toDate();
  } else if (value instanceof Date) {
    dateObj = value;
  }
  if (!dateObj) return formatFirestoreDate(value);
  return dateObj.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminDashboardView({
  isAdmin,
  serverAdminVerified,
  serverAdminError,
  currentUserEmail,
  isAuthenticated,
  adminUid,
  adminEmail,
  prizes,
  winners,
  paymentProviders,
  paymentSettings,
  paymentMethods = [],
  paymentMethodsFromFirestore = false,
  siteSettings,
  onPaymentSettingsUpdated,
  onSiteSettingsUpdated,
  onRefreshPublicData,
  onNavigate,
}: AdminDashboardViewProps) {
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [participations, setParticipations] = useState<ParticipationRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminLogRecord[]>([]);
  const [socialPosts, setSocialPosts] = useState<SocialPost[]>([]);
  const [socialReports, setSocialReports] = useState<SocialReport[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfile[]>([]);
  const [userPointsList, setUserPointsList] = useState<UserPointsSummary[]>([]);
  const [pointsLedger, setPointsLedger] = useState<PointsLedgerEntry[]>([]);
  const [manualPayments, setManualPayments] = useState<ManualPaymentRecord[]>([]);
  const [inspectedUser, setInspectedUser] = useState<UserProfile | null>(null);
  const [payTargetUser, setPayTargetUser] = useState<UserProfile | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'new' | 'verified' | 'monetized' | 'non_monetized' | 'restricted' | 'pending'>('all');
  const [officialBusy, setOfficialBusy] = useState(false);
  const isOwnerAccount = adminEmail.trim().toLowerCase() === 'xxfurqan369@gmail.com';
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMetaText, setBackupMetaText] = useState('');
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [adminLoginErr, setAdminLoginErr] = useState('');

  // Prize form state
  const [editingPrizeId, setEditingPrizeId] = useState<string | null>(null);
  const [pTitle, setPTitle] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pModel, setPModel] = useState('');
  const [pCategory, setPCategory] = useState<PrizeCategory>('Smartphone');
  const [pDesc, setPDesc] = useState('');
  const [pMarketValue, setPMarketValue] = useState('450000');
  const [pEntryFee, setPEntryFee] = useState('500');
  const [pMaxParticipants, setPMaxParticipants] = useState('2500');
  const [pCycleLabel, setPCycleLabel] = useState('Cycle 01 · Pre-Launch');
  const [pSpecs, setPSpecs] = useState('');
  const [pStatus, setPStatus] = useState<PrizeStatus>('active');
  const [pIsActive, setPIsActive] = useState(true);
  const [pImageUrl, setPImageUrl] = useState(CATEGORY_IMAGES.Smartphone);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingPrize, setSavingPrize] = useState(false);
  const [confirmDeletePrizeId, setConfirmDeletePrizeId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Winner form state
  const [wName, setWName] = useState('');
  const [wCity, setWCity] = useState('Swabi');
  const [wPrizeTitle, setWPrizeTitle] = useState('');
  const [wCategory, setWCategory] = useState<PrizeCategory>('Smartphone');
  const [wCycle, setWCycle] = useState('Cycle 01 · Preview');
  const [wNote, setWNote] = useState('Pre-launch preview format record.');
  const [wRecordType, setWRecordType] = useState<'sample_preview' | 'official_verified'>('sample_preview');
  const [confirmDeleteWinnerId, setConfirmDeleteWinnerId] = useState<string | null>(null);
  const [savingWinner, setSavingWinner] = useState(false);

  // Payment settings form state
  const [draftFreeze, setDraftFreeze] = useState(paymentSettings.globalFreeze);
  const [draftMaintenanceMsg, setDraftMaintenanceMsg] = useState(paymentSettings.maintenanceMessage);
  const [draftProviders, setDraftProviders] = useState<Record<PaymentProviderId, PaymentProviderConfig>>(
    paymentSettings.providers
  );
  const [savingPayments, setSavingPayments] = useState(false);

  // Audit transaction form state (strictly inactive_pending_approval / cancelled)
  const [txRefCode, setTxRefCode] = useState('');
  const [txProvider, setTxProvider] = useState<PaymentProviderId>('JazzCash');
  const [txPrizeId, setTxPrizeId] = useState('');
  const [txAmount, setTxAmount] = useState('0');
  const [txNote, setTxNote] = useState('');
  const [txStatus, setTxStatus] = useState<'inactive_pending_approval' | 'cancelled'>('inactive_pending_approval');
  const [savingTx, setSavingTx] = useState(false);

  // Site / business location form state
  const [draftLocation, setDraftLocation] = useState(siteSettings.businessLocation);
  const [draftSupportHours, setDraftSupportHours] = useState(siteSettings.supportHours);
  const [draftOwnerNote, setDraftOwnerNote] = useState(siteSettings.ownerNote || '');
  const [savingSite, setSavingSite] = useState(false);

  // Sync draft payment settings whenever live Firestore doc updates
  useEffect(() => {
    setDraftFreeze(paymentSettings.globalFreeze);
    setDraftMaintenanceMsg(paymentSettings.maintenanceMessage);
    setDraftProviders(paymentSettings.providers);
  }, [paymentSettings]);

  // Sync draft site settings whenever live Firestore doc updates
  useEffect(() => {
    setDraftLocation(siteSettings.businessLocation);
    setDraftSupportHours(siteSettings.supportHours);
    setDraftOwnerNote(siteSettings.ownerNote || '');
  }, [siteSettings]);

  const categoryOptions = useMemo(() => {
    const unique = new Set<string>([...DEFAULT_CATEGORY_SUGGESTIONS]);
    for (const p of prizes) {
      if (p.category && p.category.trim()) unique.add(p.category.trim());
    }
    return Array.from(unique);
  }, [prizes]);

  const logAdminAction = useCallback(
    async (action: string, targetType: string, targetId: string, summary: string) => {
      if (!adminUid || !adminEmail) return;
      try {
        await addDoc(collection(db, 'admin_logs'), {
          adminUid,
          adminEmail: adminEmail.toLowerCase(),
          action: action.slice(0, 80),
          targetType: targetType.slice(0, 40),
          targetId: (targetId || 'global').slice(0, 128),
          summary: summary.trim().slice(0, 300) || action,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('Admin audit log write failed:', err);
      }
    },
    [adminUid, adminEmail]
  );

  const fetchAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAdmin(true);
    try {
      const [uSnap, pSnap, tSnap, sSnap, lSnap, postSnap, repSnap, pubSnap, ptsSnap, ledSnap, mpSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(150))),
        getDocs(query(collection(db, 'participations'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'support_tickets'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'admin_logs'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'social_posts'), orderBy('createdAt', 'desc'), limit(120))),
        getDocs(query(collection(db, 'social_reports'), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'public_profiles'), limit(150))),
        getDocs(query(collection(db, 'user_points'), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'points_ledger'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'manual_payments'), limit(150))).catch(() => null),
      ]);

      setUsers(uSnap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
      setParticipations(
        pSnap.docs.map((d) => ({ ...(d.data() as Omit<ParticipationRecord, 'id'>), id: d.id }))
      );
      setTransactions(
        tSnap.docs.map((d) => ({ ...(d.data() as Omit<TransactionRecord, 'id'>), id: d.id }))
      );
      setTickets(
        sSnap.docs.map((d) => ({ ...(d.data() as Omit<SupportTicket, 'id'>), id: d.id }))
      );
      setAdminLogs(
        lSnap.docs.map((d) => ({ ...(d.data() as Omit<AdminLogRecord, 'id'>), id: d.id }))
      );
      setSocialPosts(
        postSnap.docs.map((d) => ({ ...(d.data() as Omit<SocialPost, 'id'>), id: d.id }))
      );
      setSocialReports(
        repSnap.docs.map((d) => ({ ...(d.data() as Omit<SocialReport, 'id'>), id: d.id }))
      );
      setPublicProfiles(
        pubSnap.docs.map((d) => ({ ...(d.data() as PublicProfile), uid: d.id }))
      );
      if (ptsSnap) setUserPointsList(ptsSnap.docs.map((d) => ({ ...(d.data() as UserPointsSummary), uid: d.id })));
      if (ledSnap) setPointsLedger(ledSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PointsLedgerEntry, 'id'>) })));
      if (mpSnap) setManualPayments(mpSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ManualPaymentRecord, 'id'>) })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin_collections');
    } finally {
      setLoadingAdmin(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchAdminData();
  }, [fetchAdminData]);

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center">
        <div className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-8 space-y-5">
          <div className="w-12 h-12 rounded-lg bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 text-[#0E8FA8] dark:text-[#63C8DC] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#0E8FA8] dark:text-[#63C8DC]">Protected Route · Server Verified</p>
            <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-white mt-1">
              Administrator Access Only
            </h1>
            <p className="text-sm text-[#5E6673] dark:text-[#94A3B8] mt-2 leading-relaxed">
              {isAuthenticated
                ? serverAdminError ||
                  `The signed-in account (${currentUserEmail || 'current user'}) is not authorized to access administrator functions. Only the verified website owner may open the Admin Dashboard.`
                : 'Sign in with the authorized website owner Google account to access Cashbook operations.'}
            </p>
          </div>
          {adminLoginErr && (
            <p className="text-xs text-[#F87171]" role="alert">
              {adminLoginErr}
            </p>
          )}
          <div className="flex flex-col gap-2.5 pt-2">
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={async () => {
                  setAdminLoginErr('');
                  try {
                    await signInWithPopup(auth, googleProvider);
                  } catch {
                    setAdminLoginErr('Administrator sign-in was cancelled or blocked. Please allow popups and try again.');
                  }
                }}
                className="w-full py-2.5 px-5 rounded-lg cb-glacier-btn text-[#111318] dark:text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Sign In with Owner Google Account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full py-2.5 px-5 rounded-lg border border-[#7DD3FC]/50 text-[#0E8FA8] dark:text-[#63C8DC] hover:bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 font-semibold text-sm cursor-pointer"
              >
                Switch Account
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('home', 'top')}
              className="w-full py-2.5 px-5 rounded-lg border border-black/[0.08] dark:border-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white text-sm font-medium cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSeedCatalog = async () => {
    setFeedback(null);
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      for (const p of INITIAL_PRIZES) {
        const ref = doc(db, 'prizes', p.id);
        const { id: _unusedId, isPreviewFallback: _unusedFlag, ...rest } = p;
        batch.set(ref, {
          ...rest,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const w of SAMPLE_PREVIEW_WINNERS) {
        const ref = doc(db, 'winners', w.id);
        const { id: _unusedId, isPreviewFallback: _unusedFlag, ...rest } = w;
        batch.set(ref, {
          ...rest,
          announcedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await logAdminAction(
        'catalog_initialized',
        'prizes',
        'initial_seed',
        'Initialized default 4 prizes and 4 preview winner records.'
      );
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
      setFeedback({ type: 'success', text: 'Default catalog (4 prizes & 4 preview winner formats) saved to Firestore.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'prizes');
    } finally {
      setSeeding(false);
    }
  };

  const resetPrizeForm = () => {
    setEditingPrizeId(null);
    setPTitle('');
    setPBrand('');
    setPModel('');
    setPCategory('Smartphone');
    setPDesc('');
    setPMarketValue('450000');
    setPEntryFee('500');
    setPMaxParticipants('2500');
    setPCycleLabel('Cycle 01 · Pre-Launch');
    setPSpecs('');
    setPStatus('active');
    setPIsActive(true);
    setPImageUrl(CATEGORY_IMAGES.Smartphone);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const startEditPrize = (prize: PrizeItem) => {
    setEditingPrizeId(prize.id);
    setPTitle(prize.title);
    setPBrand(prize.brand || '');
    setPModel(prize.model || '');
    setPCategory(prize.category);
    setPDesc(prize.description);
    setPMarketValue(String(prize.marketValuePkr));
    setPEntryFee(String(prize.entryFeePkr));
    setPMaxParticipants(String(prize.maxParticipants));
    setPCycleLabel(prize.cycleLabel);
    setPSpecs(prize.specs || '');
    setPStatus(prize.status === 'pre_launch' ? 'active' : prize.status);
    setPIsActive(prize.isActive !== false);
    setPImageUrl(prize.imageUrl);
    setConfirmDeletePrizeId(null);
    setTab('prizes');
  };

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setUploadingImage(true);
    try {
      const compressed = await compressPrizeImage(file);
      setPImageUrl(compressed);
      setFeedback({ type: 'success', text: 'Image compressed and ready. Save the prize to apply.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not process image file.',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSavePrize = async (e: FormEvent) => {
    e.preventDefault();
    if (savingPrize) return;
    setFeedback(null);

    const title = pTitle.trim();
    const brand = pBrand.trim();
    const model = pModel.trim();
    const category = pCategory.trim();
    const desc = pDesc.trim();
    const cycleLabel = pCycleLabel.trim() || 'Cycle 01';
    const specs = pSpecs.trim();
    const marketValuePkr = Number(pMarketValue);
    const entryFeePkr = Number(pEntryFee);
    const maxParticipants = Number(pMaxParticipants);

    if (title.length < 3 || title.length > 120) {
      setFeedback({ type: 'error', text: 'Prize title must be between 3 and 120 characters.' });
      return;
    }
    if (category.length < 2 || category.length > 50) {
      setFeedback({ type: 'error', text: 'Category must be between 2 and 50 characters.' });
      return;
    }
    if (brand.length > 80 || model.length > 80) {
      setFeedback({ type: 'error', text: 'Brand and model must be 80 characters or fewer.' });
      return;
    }
    if (desc.length < 10 || desc.length > 1200) {
      setFeedback({ type: 'error', text: 'Description must be between 10 and 1,200 characters.' });
      return;
    }
    if (specs.length > 1000) {
      setFeedback({ type: 'error', text: 'Specifications must be 1,000 characters or fewer.' });
      return;
    }
    if (
      !Number.isFinite(marketValuePkr) ||
      marketValuePkr < 0 ||
      marketValuePkr > 250000000 ||
      !Number.isFinite(entryFeePkr) ||
      entryFeePkr < 0 ||
      entryFeePkr > 5000000 ||
      !Number.isInteger(maxParticipants) ||
      maxParticipants < 1 ||
      maxParticipants > 1000000
    ) {
      setFeedback({ type: 'error', text: 'Enter valid PKR amounts and a whole-number participant limit.' });
      return;
    }

    const existing = prizes.find((p) => p.id === editingPrizeId);
    if (existing && maxParticipants < existing.participantCount) {
      setFeedback({
        type: 'error',
        text: `Participant limit cannot be lower than current registered count (${existing.participantCount}).`,
      });
      return;
    }

    const cleanedUrl = sanitizeImageUrl(pImageUrl);
    const fallbackImg = CATEGORY_IMAGES[category] || CATEGORY_IMAGES.Smartphone;
    const finalImageUrl = cleanedUrl || fallbackImg;
    if (finalImageUrl.length > 450000) {
      setFeedback({ type: 'error', text: 'Prize image exceeds safe storage size. Choose a smaller image or HTTPS URL.' });
      return;
    }

    const safeId = editingPrizeId || `prize-${slugifyIdPart(category)}-${Date.now()}`;
    setSavingPrize(true);
    try {
      if (editingPrizeId && existing && !existing.isPreviewFallback) {
        await updateDoc(doc(db, 'prizes', safeId), {
          title,
          brand,
          model,
          category,
          description: desc,
          marketValuePkr,
          entryFeePkr,
          maxParticipants,
          cycleLabel,
          specs,
          status: pStatus,
          isActive: pIsActive,
          imageUrl: finalImageUrl,
          updatedAt: serverTimestamp(),
        });
        await logAdminAction(
          'prize_updated',
          'prize',
          safeId,
          `Updated "${title}" (${category}) · Value ${formatPkr(marketValuePkr)} · Entry ${formatPkr(entryFeePkr)} · Status ${formatPrizeStatus(pStatus)} · ${pIsActive ? 'Visible' : 'Hidden'}.`
        );
        setFeedback({ type: 'success', text: `Prize "${title}" updated and synced live.` });
      } else {
        await setDoc(doc(db, 'prizes', safeId), {
          title,
          brand,
          model,
          category,
          description: desc,
          marketValuePkr,
          entryFeePkr,
          maxParticipants,
          participantCount: existing?.participantCount || 0,
          imageUrl: finalImageUrl,
          cycleLabel,
          specs,
          status: pStatus,
          drawStatus: 'inactive_pending_approval',
          isActive: pIsActive,
          featured: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminAction(
          'prize_created',
          'prize',
          safeId,
          `Added "${title}" (${category}) · Value ${formatPkr(marketValuePkr)} · Cap ${maxParticipants}.`
        );
        setFeedback({ type: 'success', text: `Prize "${title}" published to Firestore catalog.` });
      }
      resetPrizeForm();
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `prizes/${safeId}`);
    } finally {
      setSavingPrize(false);
    }
  };

  const handleTogglePrizeActive = async (prize: PrizeItem) => {
    setFeedback(null);
    if (prize.isPreviewFallback) {
      setFeedback({ type: 'error', text: 'Initialize catalog first to toggle live prize visibility.' });
      return;
    }
    const nextActive = prize.isActive === false;
    try {
      await updateDoc(doc(db, 'prizes', prize.id), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(
        nextActive ? 'prize_activated' : 'prize_deactivated',
        'prize',
        prize.id,
        `${nextActive ? 'Activated' : 'Deactivated'} "${prize.title}" on public website.`
      );
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
      setFeedback({
        type: 'success',
        text: `"${prize.title}" is now ${nextActive ? 'active and visible' : 'hidden'} on the public website.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `prizes/${prize.id}`);
    }
  };

  const handleDeletePrize = async (prize: PrizeItem) => {
    if (prize.isPreviewFallback) {
      setFeedback({ type: 'error', text: 'Initialize catalog first to manage live Firestore records.' });
      setConfirmDeletePrizeId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'prizes', prize.id));
      await logAdminAction(
        'prize_deleted',
        'prize',
        prize.id,
        `Deleted prize "${prize.title}" (${prize.category}).`
      );
      setConfirmDeletePrizeId(null);
      if (editingPrizeId === prize.id) resetPrizeForm();
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
      setFeedback({ type: 'success', text: `Prize "${prize.title}" removed from catalog.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `prizes/${prize.id}`);
    }
  };

  const handleUpdateUserStatus = async (user: UserProfile, status: AccountStatus, phoneVerified: boolean) => {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        accountStatus: status,
        phoneVerified,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        userId: user.uid,
        title: 'Account Status Updated',
        message: `Your account status is now "${status.replace('_', ' ')}"${phoneVerified ? ' with verified mobile status.' : '.'}`,
        type: 'account' as NotificationItem['type'],
        read: false,
        createdAt: serverTimestamp(),
      });
      await logAdminAction(
        'user_status_updated',
        'user',
        user.uid,
        `Set ${user.email} status="${status}", phoneVerified=${phoneVerified}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: `Updated status for ${user.fullName}.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleAddWinner = async (e: FormEvent) => {
    e.preventDefault();
    if (savingWinner) return;
    setFeedback(null);
    const category = wCategory.trim() || 'Smartphone';
    if (wName.trim().length < 2 || wPrizeTitle.trim().length < 3 || category.length < 2 || category.length > 50) {
      setFeedback({ type: 'error', text: 'Enter display label, prize title, and valid category.' });
      return;
    }
    setSavingWinner(true);
    try {
      const ref = await addDoc(collection(db, 'winners'), {
        displayName: wName.trim().slice(0, 100),
        city: wCity,
        prizeTitle: wPrizeTitle.trim().slice(0, 120),
        category,
        cycleLabel: (wCycle.trim() || 'Cycle 01').slice(0, 60),
        verificationNote: (wNote.trim() || 'Verified announcement record.').slice(0, 240),
        recordType: wRecordType,
        announcedAt: serverTimestamp(),
      });
      await logAdminAction(
        'winner_created',
        'winner',
        ref.id,
        `Published ${wRecordType} winner record for "${wPrizeTitle.trim()}".`
      );
      setWName('');
      setWPrizeTitle('');
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
      setFeedback({ type: 'success', text: 'Winner announcement added.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'winners');
    } finally {
      setSavingWinner(false);
    }
  };

  const handleDeleteWinner = async (w: WinnerRecord) => {
    if (w.isPreviewFallback) {
      setFeedback({ type: 'error', text: 'Initialize catalog first to edit stored winner records.' });
      setConfirmDeleteWinnerId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'winners', w.id));
      await logAdminAction(
        'winner_deleted',
        'winner',
        w.id,
        `Removed winner record "${w.displayName}".`
      );
      setConfirmDeleteWinnerId(null);
      await Promise.all([onRefreshPublicData(), fetchAdminData()]);
      setFeedback({ type: 'success', text: 'Winner record removed.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `winners/${w.id}`);
    }
  };

  const handleTicketStatus = async (ticket: SupportTicket, nextStatus: SupportTicket['status']) => {
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), { status: nextStatus });
      await logAdminAction(
        'ticket_status_updated',
        'support_ticket',
        ticket.id,
        `Changed ticket "${ticket.subject}" (${ticket.ticketType || 'inquiry'}) to ${nextStatus}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: 'Ticket status updated.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `support_tickets/${ticket.id}`);
    }
  };

  const handleSaveTicketReply = async (ticket: SupportTicket) => {
    const reply = (replyDrafts[ticket.id] ?? ticket.adminReply ?? '').trim();
    if (!reply) {
      setFeedback({ type: 'error', text: 'Write a reply message before saving.' });
      return;
    }
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        adminReply: reply.slice(0, 1500),
        repliedBy: adminEmail,
        repliedAt: serverTimestamp(),
        status: ticket.status === 'open' ? 'in_review' : ticket.status,
      });
      await logAdminAction(
        'ticket_replied',
        'support_ticket',
        ticket.id,
        `Replied to complaint "${ticket.subject}".`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: 'Admin reply saved and visible to the member.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `support_tickets/${ticket.id}`);
    }
  };

  const handleUpdateRefund = async (tx: TransactionRecord, nextRefundStatus: RefundStatus) => {
    const note = (refundNotes[tx.id] ?? tx.refundNote ?? '').trim().slice(0, 300);
    try {
      await updateDoc(doc(db, 'transactions', tx.id), {
        refundStatus: nextRefundStatus,
        refundNote: note,
      });
      await logAdminAction(
        'refund_status_updated',
        'transaction',
        tx.id,
        `Updated refund status for ${tx.referenceCode} to ${nextRefundStatus}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: `Refund status updated for ${tx.referenceCode}.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const handleModeratePost = async (post: SocialPost, status: SocialPost['status']) => {
    try {
      await updateDoc(doc(db, 'social_posts', post.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(
        'social_post_moderated',
        'social_post',
        post.id,
        `Set social post by ${post.authorName} to ${status}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: `Post marked as ${status}.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `social_posts/${post.id}`);
    }
  };

  const handleDeletePostAdmin = async (post: SocialPost) => {
    try {
      await deleteDoc(doc(db, 'social_posts', post.id));
      await logAdminAction(
        'social_post_deleted',
        'social_post',
        post.id,
        `Deleted social post by ${post.authorName}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: 'Social post deleted permanently.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `social_posts/${post.id}`);
    }
  };

  const handleUpdateReport = async (report: SocialReport, nextStatus: SocialReport['status']) => {
    const note = (reportNotes[report.id] ?? report.adminNote ?? '').trim().slice(0, 300);
    try {
      await updateDoc(doc(db, 'social_reports', report.id), {
        status: nextStatus,
        adminNote: note,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(
        'social_report_updated',
        'social_report',
        report.id,
        `Marked report (${report.targetType}/${report.targetId}) as ${nextStatus}.`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: 'Moderation report updated.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `social_reports/${report.id}`);
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setBackupMetaText('');
    try {
      let serverMeta: unknown = null;
      const user = auth.currentUser;
      if (user) {
        const token = await user.getIdToken();
        const res = await fetch('/api/admin/backup-meta', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          serverMeta = await res.json();
        }
      }
      const snapshot = {
        exportedAt: new Date().toISOString(),
        platform: 'Cashbook',
        exportedBy: adminEmail,
        siteSettings,
        paymentSettings,
        serverMeta,
        counts: {
          prizes: prizes.length,
          winners: winners.length,
          users: users.length,
          participations: participations.length,
          transactions: transactions.length,
          supportTickets: tickets.length,
          socialPosts: socialPosts.length,
          socialReports: socialReports.length,
          adminLogs: adminLogs.length,
        },
        prizes,
        winners,
        transactions,
        supportTickets: tickets.map(({ attachmentUrl: _omit, ...rest }) => rest),
        socialReports,
        adminLogs,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `cashbook-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupMetaText('Non-secret backup snapshot exported successfully.');
      await logAdminAction('backup_exported', 'system', 'backup', 'Exported JSON backup metadata snapshot.');
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Backup export failed.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const savePaymentSettings = async (
    nextFreeze: boolean,
    nextMessage: string,
    nextProviders: Record<PaymentProviderId, PaymentProviderConfig>,
    summary: string
  ) => {
    if (savingPayments) return;
    const trimmedMsg = nextMessage.trim();
    if (trimmedMsg.length > 400) {
      setFeedback({ type: 'error', text: 'Maintenance message must be 400 characters or fewer.' });
      return;
    }
    setSavingPayments(true);
    setFeedback(null);
    const payload: PaymentSettings = {
      globalFreeze: nextFreeze,
      maintenanceMessage: trimmedMsg,
      providers: nextProviders,
      updatedBy: adminEmail.toLowerCase(),
    };
    try {
      await setDoc(doc(db, 'payment_settings', 'global'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      onPaymentSettingsUpdated?.(payload);
      await logAdminAction('payment_settings_updated', 'payment_settings', 'global', summary);
      await fetchAdminData();
      setFeedback({ type: 'success', text: summary });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'payment_settings/global');
    } finally {
      setSavingPayments(false);
    }
  };

  const handlePauseAllPaymentsNow = async () => {
    const pausedProviders = { ...draftProviders };
    for (const id of PROVIDER_IDS) {
      pausedProviders[id] = { ...pausedProviders[id], enabled: false };
    }
    setDraftFreeze(true);
    setDraftProviders(pausedProviders);
    await savePaymentSettings(
      true,
      draftMaintenanceMsg ||
        'All payment methods are temporarily paused pending verification and regulatory compliance.',
      pausedProviders,
      'Global payment freeze activated — all payment methods paused immediately.'
    );
  };

  const handleRecordAuditTransaction = async (e: FormEvent) => {
    e.preventDefault();
    if (savingTx) return;
    setFeedback(null);

    const refCode = txRefCode.trim().toUpperCase();
    const amountPkr = Number(txAmount);
    const note = txNote.trim();
    const prizeId = txPrizeId.trim() || prizes[0]?.id || 'catalog-audit';

    if (!PATTERNS.safeId.test(refCode) || refCode.length < 4 || refCode.length > 128) {
      setFeedback({
        type: 'error',
        text: 'Reference code must be 4–128 characters using letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    if (!Number.isFinite(amountPkr) || amountPkr < 0 || amountPkr > 250000000) {
      setFeedback({ type: 'error', text: 'Enter a valid PKR amount.' });
      return;
    }
    if (note.length < 2 || note.length > 300) {
      setFeedback({ type: 'error', text: 'Audit note must be between 2 and 300 characters.' });
      return;
    }

    setSavingTx(true);
    const txRef = doc(db, 'transactions', refCode);
    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(txRef);
        if (existing.exists()) {
          throw new Error('DUPLICATE_REFERENCE');
        }
        tx.set(txRef, {
          userId: adminUid,
          prizeId,
          provider: txProvider,
          amountPkr,
          status: txStatus,
          referenceCode: refCode,
          note,
          createdAt: serverTimestamp(),
        });
      });
      await logAdminAction(
        'transaction_audit_logged',
        'transaction',
        refCode,
        `Logged non-verified audit record (${txProvider}, ${formatPkr(amountPkr)}, status=${txStatus}).`
      );
      setTxRefCode('');
      setTxAmount('0');
      setTxNote('');
      await fetchAdminData();
      setFeedback({
        type: 'success',
        text: `Audit record ${refCode} saved (status: ${txStatus.replace(/_/g, ' ')}).`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_REFERENCE') {
        setFeedback({
          type: 'error',
          text: `Duplicate prevented: Reference code "${refCode}" already exists in the ledger.`,
        });
      } else {
        handleFirestoreError(err, OperationType.CREATE, `transactions/${refCode}`);
      }
    } finally {
      setSavingTx(false);
    }
  };

  const chartData = prizes.map((p) => ({
    name: p.category.length > 14 ? `${p.category.slice(0, 12)}…` : p.category,
    Interest: p.participantCount,
    Capacity: p.maxParticipants,
  }));

  const filteredParticipants = participations.filter((p) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      p.userName.toLowerCase().includes(q) ||
      p.prizeTitle.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  const handleSaveSiteSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (savingSite) return;
    setFeedback(null);

    const businessLocation = draftLocation.trim();
    const supportHours = draftSupportHours.trim();
    const ownerNote = draftOwnerNote.trim();

    if (businessLocation.length < 3 || businessLocation.length > 160) {
      setFeedback({ type: 'error', text: 'Business location must be between 3 and 160 characters.' });
      return;
    }
    if (supportHours.length < 3 || supportHours.length > 100) {
      setFeedback({ type: 'error', text: 'Support hours must be between 3 and 100 characters.' });
      return;
    }
    if (ownerNote.length > 240) {
      setFeedback({ type: 'error', text: 'Owner note must be 240 characters or fewer.' });
      return;
    }

    setSavingSite(true);
    const payload: SiteSettings = {
      businessLocation,
      supportHours,
      ownerNote,
      updatedBy: adminEmail.toLowerCase(),
    };
    try {
      await setDoc(doc(db, 'site_settings', 'global'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      onSiteSettingsUpdated?.(payload);
      await logAdminAction(
        'site_location_updated',
        'site_settings',
        'global',
        `Updated business location to "${businessLocation}" (${supportHours}).`
      );
      await fetchAdminData();
      setFeedback({ type: 'success', text: `Business location updated to "${businessLocation}".` });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'site_settings/global');
    } finally {
      setSavingSite(false);
    }
  };

  const publicProfilesMap = useMemo(() => {
    const m = new Map<string, PublicProfile>();
    for (const p of publicProfiles) m.set(p.uid, p);
    return m;
  }, [publicProfiles]);

  const pointsMap = useMemo(() => {
    const m = new Map<string, UserPointsSummary>();
    for (const p of userPointsList) m.set(p.uid, p);
    return m;
  }, [userPointsList]);

  const filteredManagedUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const sevenDaysAgo = Date.now() - 7 * 86400_000;
    return users.filter((u) => {
      const pub = publicProfilesMap.get(u.uid);
      if (userFilter === 'new' && toMillis(u.createdAt) < sevenDaysAgo) return false;
      if (userFilter === 'verified' && u.accountStatus !== 'verified') return false;
      if (userFilter === 'pending' && u.accountStatus !== 'pending_verification') return false;
      if (userFilter === 'restricted' && !['suspended', 'banned', 'disabled'].includes(u.accountStatus)) return false;
      if (userFilter === 'monetized' && u.monetizationStatus !== 'approved') return false;
      if (userFilter === 'non_monetized' && u.monetizationStatus === 'approved') return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (pub?.handle || '').toLowerCase().includes(q)
      );
    });
  }, [users, userQuery, userFilter, publicProfilesMap]);

  const handleSetOfficialOwner = async () => {
    if (!adminUid || !isOwnerAccount) return;
    setOfficialBusy(true);
    setFeedback(null);
    try {
      await setDoc(
        doc(db, 'public_profiles', adminUid),
        {
          uid: adminUid,
          displayName: 'Cashbook Official',
          handle: 'cashbook_official',
          bio: 'Official Cashbook owner account — platform updates, prizes, and community announcements.',
          city: 'Swabi',
          avatarUrl: '',
          isOfficial: true,
          isVerifiedMember: true,
          followersCount: publicProfilesMap.get(adminUid)?.followersCount || 0,
          followingCount: publicProfilesMap.get(adminUid)?.followingCount || 0,
          postsCount: publicProfilesMap.get(adminUid)?.postsCount || 0,
          profileVisibility: 'public',
          messagePrivacy: 'everyone',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const nextSite: SiteSettings = {
        ...siteSettings,
        officialOwnerUid: adminUid,
        officialOwnerHandle: 'cashbook_official',
        updatedBy: adminEmail,
      };
      await setDoc(
        doc(db, 'site_settings', 'global'),
        {
          businessLocation: nextSite.businessLocation,
          supportHours: nextSite.supportHours,
          ownerNote: nextSite.ownerNote || '',
          officialOwnerUid: adminUid,
          officialOwnerHandle: 'cashbook_official',
          updatedBy: adminEmail,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      onSiteSettingsUpdated?.(nextSite);
      await logAdminAction(
        'set_official_owner_account',
        'site_settings',
        'global',
        `Set ${adminEmail} (${adminUid}) as the official Cashbook auto-follow account.`
      );
      setFeedback({ type: 'success', text: 'Official Cashbook account configured. New users will automatically follow you (and can unfollow anytime).' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'site_settings/global');
    } finally {
      setOfficialBusy(false);
    }
  };

  const navItems: { id: AdminTab; label: string; icon: typeof BarChart3 }[] = [
    { id: 'analytics', label: 'Overview', icon: BarChart3 },
    ...(isOwnerAccount
      ? [
          { id: 'owner_payments' as AdminTab, label: 'Owner Payments', icon: Wallet },
          { id: 'monetization' as AdminTab, label: 'Monetization', icon: Sparkles },
        ]
      : []),
    { id: 'users', label: 'Users', icon: Users },
    { id: 'prizes', label: 'Prizes', icon: Gift },
    { id: 'participants', label: 'Participants', icon: ClipboardList },
    { id: 'winners', label: 'Winners', icon: Trophy },
    { id: 'moderation', label: 'Moderation', icon: Flag },
    { id: 'transactions', label: 'Banks & Ledger', icon: CreditCard },
    { id: 'tickets', label: 'Support', icon: MessageSquare },
    { id: 'location', label: 'Location', icon: MapPin },
    { id: 'logs', label: 'Logs & Backup', icon: History },
  ];

  const totalCatalogValue = prizes.reduce((s, p) => s + p.marketValuePkr, 0);
  const openTickets = tickets.filter((t) => t.status !== 'resolved').length;
  const usingFallbackPrizes = prizes.some((p) => p.isPreviewFallback);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-black/[0.08] dark:border-white/10 mb-8">
        <div>
          <p className="text-xs font-medium text-[#0E8FA8] dark:text-[#63C8DC]">
            Administrator Console · {serverAdminVerified ? 'Server Token Verified' : 'Authorized Owner'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111318] dark:text-white mt-0.5">
            Cashbook Operations
          </h1>
          <p className="text-xs text-[#5E6673] dark:text-[#94A3B8] mt-1 font-mono">
            Signed in: {adminEmail} · {siteSettings.businessLocation} · Payments: {paymentSettings.globalFreeze ? 'Frozen' : 'Pre-Launch Guarded'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {usingFallbackPrizes && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedCatalog}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Saving...' : 'Initialize Default Catalog'}
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchAdminData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/[0.08] dark:border-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingAdmin ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-black/[0.08] dark:border-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Member View
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`mb-6 p-3.5 rounded-lg border flex items-center gap-2 text-xs ${
            feedback.type === 'success'
              ? 'bg-[#14532D]/20 border-[#22C55E]/40 text-[#86EFAC]'
              : 'bg-[#7F1D1D]/20 border-[#EF4444]/40 text-[#FCA5A5]'
          }`}
          role="status"
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Shared datalist for standard + custom prize categories */}
      <datalist id="cashbook-category-options">
        {categoryOptions.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>

      {/* Segmented admin nav */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 overflow-x-auto mb-8">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'cb-glacier-btn text-[#111318] dark:text-white font-semibold'
                  : 'text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Owner-Only Manual Creator Payment Management Tab */}
      {tab === 'owner_payments' && isOwnerAccount && (
        <OwnerPaymentsPanel
          ownerEmail={adminEmail}
          users={users}
          publicProfilesMap={publicProfilesMap}
          posts={socialPosts}
          pointsMap={pointsMap}
          preselectedUser={payTargetUser}
          onClearPreselected={() => setPayTargetUser(null)}
          onLogAction={logAdminAction}
        />
      )}

      {/* Owner-Only Monetization Management Tab */}
      {tab === 'monetization' && isOwnerAccount && (
        <MonetizationAdminPanel
          ownerEmail={adminEmail}
          users={users}
          onLogAction={logAdminAction}
          onInspectUser={(u) => setInspectedUser(u)}
        />
      )}

      {/* Analytics Tab */}
      {tab === 'analytics' && (
        <div className="space-y-8">
          {/* Platform Social & Financial Snapshot (Real DB Records) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Users', val: users.length.toLocaleString() },
              { label: 'Monetized Creators', val: users.filter((u) => u.monetizationStatus === 'approved').length.toLocaleString() },
              { label: 'Active Posts', val: socialPosts.filter((p) => p.status === 'active').length.toLocaleString() },
              { label: 'Platform Followers', val: publicProfiles.reduce((s, p) => s + Number(p.followersCount || 0), 0).toLocaleString() },
              { label: 'Total Watch Time', val: formatWatchTime(socialPosts.reduce((s, p) => s + Number(p.watchTimeSec || 0), 0)) },
              { label: 'Manual Rewards Paid', val: manualPayments.filter((p) => p.status === 'paid').length.toLocaleString() },
            ].map((k) => (
              <div key={k.label} className="glass-card rounded-xl p-4">
                <span className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">{k.label}</span>
                <p className="font-mono text-xl font-bold text-[#111318] dark:text-white mt-1">{k.val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10">
              <span className="text-xs text-[#5E6673] dark:text-[#94A3B8]">Catalog Value</span>
              <p className="font-mono tabular-nums text-xl font-semibold text-[#111318] dark:text-white mt-1">
                {formatPkr(totalCatalogValue)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10">
              <span className="text-xs text-[#5E6673] dark:text-[#94A3B8]">Registered Accounts</span>
              <p className="font-mono tabular-nums text-xl font-semibold text-[#111318] dark:text-white mt-1">
                {formatCompactNumber(users.length)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10">
              <span className="text-xs text-[#5E6673] dark:text-[#94A3B8]">Interest Records</span>
              <p className="font-mono tabular-nums text-xl font-semibold text-[#0E8FA8] dark:text-[#63C8DC] mt-1">
                {formatCompactNumber(participations.length)}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10">
              <span className="text-xs text-[#5E6673] dark:text-[#94A3B8]">Open Tickets</span>
              <p className="font-mono tabular-nums text-xl font-semibold text-[#111318] dark:text-white mt-1">
                {openTickets}
              </p>
            </div>
          </div>

          <div className="p-6 rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10">
            <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white mb-1">
              Prize Capacity vs Registered Interest
            </h2>
            <p className="text-xs text-[#5E6673] dark:text-[#94A3B8] mb-6">
              Live overview across standard and custom prize categories (zero-charge interest records only).
            </p>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,0.08)" vertical={false} />
                  <XAxis dataKey="name" stroke="#5E6673" fontSize={12} tickLine={false} />
                  <YAxis stroke="#5E6673" fontSize={12} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(255,255,255,0.96)',
                      border: '1px solid rgba(15,23,42,0.10)',
                      borderRadius: '12px',
                      color: '#111318',
                      fontSize: '12px',
                      boxShadow: '0 8px 24px rgba(15,23,42,0.10)',
                    }}
                  />
                  <Bar dataKey="Capacity" fill="#CBD5E1" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Interest" fill="#0E8FA8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Prizes Management Tab */}
      {tab === 'prizes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5">
            <form
              onSubmit={handleSavePrize}
              className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
                  {editingPrizeId ? 'Edit Prize' : 'Add New Prize'}
                </h2>
                {editingPrizeId && (
                  <button
                    type="button"
                    onClick={resetPrizeForm}
                    className="text-xs text-[#5E6673] dark:text-[#94A3B8] hover:text-[#111318] dark:hover:text-white cursor-pointer"
                  >
                    Cancel edit
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Product Name / Prize Title</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
                  placeholder="e.g. Titanium Flagship Smartphone (512GB)"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Brand</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={pBrand}
                    onChange={(e) => setPBrand(e.target.value)}
                    placeholder="e.g. Honda, Toyota, Apple"
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Model / Package</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={pModel}
                    onChange={(e) => setPModel(e.target.value)}
                    placeholder="e.g. CG125 Special Edition"
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Category (or type custom)</label>
                  <input
                    type="text"
                    required
                    list="cashbook-category-options"
                    maxLength={50}
                    value={pCategory}
                    onChange={(e) => {
                      const cat = e.target.value;
                      setPCategory(cat);
                      if (!editingPrizeId && CATEGORY_IMAGES[cat] && !pImageUrl.startsWith('data:image/')) {
                        setPImageUrl(CATEGORY_IMAGES[cat]);
                      }
                    }}
                    placeholder="Smartphone, Gold, Travel..."
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Prize Status</label>
                  <select
                    value={pStatus}
                    onChange={(e) => setPStatus(e.target.value as PrizeStatus)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="active">Active</option>
                    <option value="full">Full</option>
                    <option value="completed">Completed</option>
                    <option value="paused">Paused</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Market Value (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    max={250000000}
                    required
                    value={pMarketValue}
                    onChange={(e) => setPMarketValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Planned Entry (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000000}
                    required
                    value={pEntryFee}
                    onChange={(e) => setPEntryFee(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Participant Limit</label>
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    required
                    value={pMaxParticipants}
                    onChange={(e) => setPMaxParticipants(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Prize Image (Upload or URL)</label>
                <div className="flex gap-3 items-start">
                  <div className="w-24 h-18 rounded-lg overflow-hidden border border-black/[0.08] dark:border-white/10 bg-[#F4F7FA] dark:bg-[#171A20] shrink-0">
                    <PrizeImage
                      src={pImageUrl}
                      alt="Prize preview"
                      category={pCategory}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageFileChange}
                      className="hidden"
                      id="prize-image-upload"
                    />
                    <div className="flex flex-wrap gap-2">
                      <label
                        htmlFor="prize-image-upload"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#7DD3FC]/50 text-[#0E8FA8] dark:text-[#63C8DC] hover:bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingImage ? 'Compressing...' : 'Upload Image'}
                      </label>
                      {Object.entries(CATEGORY_IMAGES).map(([label, url]) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setPImageUrl(url)}
                          className="px-2 py-1.5 rounded-lg border border-black/[0.08] dark:border-white/10 text-[11px] text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white cursor-pointer"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={pImageUrl.startsWith('data:image/') ? '' : pImageUrl}
                      onChange={(e) => setPImageUrl(e.target.value)}
                      placeholder={
                        pImageUrl.startsWith('data:image/')
                          ? 'Uploaded image attached (paste HTTPS URL to replace)'
                          : 'https://example.com/prize.jpg'
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Cycle Label</label>
                <input
                  type="text"
                  maxLength={60}
                  value={pCycleLabel}
                  onChange={(e) => setPCycleLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  maxLength={1200}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white resize-y"
                />
              </div>

              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Specifications (separated with ·)</label>
                <input
                  type="text"
                  maxLength={1000}
                  value={pSpecs}
                  onChange={(e) => setPSpecs(e.target.value)}
                  placeholder="PTA Approved · Official Warranty · Nationwide Delivery"
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                />
              </div>

              <label className="flex items-center justify-between p-3 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-[#111318] dark:text-white block">Show on Public Website</span>
                  <span className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
                    Turn off to deactivate/hide this prize without deleting it.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={pIsActive}
                  onChange={(e) => setPIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#7DD3FC]"
                />
              </label>

              <button
                type="submit"
                disabled={savingPrize || uploadingImage}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {savingPrize ? 'Saving...' : editingPrizeId ? 'Update Prize' : 'Add Prize'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 self-start">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                  <th className="py-3 px-4">Prize</th>
                  <th className="py-3 px-4">Value / Entry</th>
                  <th className="py-3 px-4">Participants</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-sm">
                {prizes.map((p) => {
                  const visible = p.isActive !== false;
                  const confirming = confirmDeletePrizeId === p.id;
                  return (
                    <tr key={p.id} className={visible ? '' : 'opacity-60'}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-9 rounded overflow-hidden bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 shrink-0">
                            <PrizeImage src={p.imageUrl} alt={p.title} category={p.category} className="w-full h-full" />
                          </div>
                          <div>
                            <p className="font-medium text-[#111318] dark:text-white text-xs sm:text-sm leading-snug">{p.title}</p>
                            <p className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
                              {p.category}
                              {p.brand ? ` · ${p.brand}` : ''}
                              {p.model ? ` ${p.model}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        <span className="text-[#111318] dark:text-white block">{formatPkr(p.marketValuePkr)}</span>
                        <span className="text-[#0E8FA8] dark:text-[#63C8DC]">Entry {formatPkr(p.entryFeePkr)}</span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#424B5A] dark:text-[#CBD5E1] whitespace-nowrap">
                        {p.participantCount} / {p.maxParticipants}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className={`font-medium block ${prizeStatusColorClass(p.status)}`}>
                          {formatPrizeStatus(p.status)}
                        </span>
                        <span className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
                          {visible ? 'Public' : 'Hidden'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirming ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeletePrize(p)}
                              className="px-2 py-1 rounded bg-[#DC2626] text-[#111318] dark:text-white text-[11px] font-medium cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePrizeId(null)}
                              className="px-2 py-1 rounded border border-black/[0.08] dark:border-white/10 text-[#424B5A] dark:text-[#CBD5E1] text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleTogglePrizeActive(p)}
                              title={visible ? 'Hide from public website' : 'Activate on public website'}
                              aria-label={visible ? `Deactivate ${p.title}` : `Activate ${p.title}`}
                              className="p-1.5 rounded hover:bg-[#EEF2F6] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#0E8FA8] dark:text-[#63C8DC] cursor-pointer"
                            >
                              {visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditPrize(p)}
                              aria-label={`Edit ${p.title}`}
                              className="p-1.5 rounded hover:bg-[#EEF2F6] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#111318] dark:hover:text-white cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePrizeId(p.id)}
                              aria-label={`Delete ${p.title}`}
                              className="p-1.5 rounded hover:bg-[#7F1D1D]/30 text-[#5E6673] dark:text-[#94A3B8] hover:text-[#F87171] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Users Management Tab */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#5E6673] dark:text-[#94A3B8] absolute left-3 top-2.5" />
              <input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search by full name, @username, email, or User ID..."
                className="glass-input w-full rounded-xl pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['new', 'New (7d)'],
                  ['verified', 'Active'],
                  ['pending', 'Pending'],
                  ['monetized', 'Monetized'],
                  ['non_monetized', 'Non-Monetized'],
                  ['restricted', 'Suspended/Banned'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setUserFilter(id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    userFilter === id ? 'glass-btn-primary' : 'glass-btn-secondary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                  <th className="py-3.5 px-4">User</th>
                  <th className="py-3.5 px-4">Followers / Posts</th>
                  <th className="py-3.5 px-4">Points / Watch Time</th>
                  <th className="py-3.5 px-4">Verification</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-sm">
                {loadingAdmin ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
                      Loading users...
                    </td>
                  </tr>
                ) : filteredManagedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
                      No registered user profiles match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredManagedUsers.map((u) => {
                    const pub = publicProfilesMap.get(u.uid);
                    const pts = pointsMap.get(u.uid);
                    const uPosts = socialPosts.filter((p) => p.authorId === u.uid);
                    const watchSec = uPosts.reduce((s, p) => s + Number(p.watchTimeSec || 0), 0);
                    return (
                      <tr key={u.uid} className="hover:bg-[#EEF2F6] dark:bg-white/10/35 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#111318] dark:text-white flex items-center gap-1.5">
                            {u.fullName}
                            {u.monetizationStatus === 'approved' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-bold">
                                MONETIZED
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#5E6673] dark:text-[#94A3B8] font-mono">
                            @{pub?.handle || u.uid.slice(0, 6)} · {u.email}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#424B5A] dark:text-[#CBD5E1] whitespace-nowrap">
                          {pub?.followersCount || 0} followers · {uPosts.length} posts
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#0E8FA8] dark:text-[#63C8DC] whitespace-nowrap">
                          {pts?.totalPoints || 0} pts · {formatWatchTime(watchSec)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#424B5A] dark:text-[#CBD5E1] whitespace-nowrap">
                          Gmail: {u.emailVerified ? 'Yes' : 'No'} · ID: {u.identityVerificationStatus || 'none'}
                        </td>
                        <td className="py-3.5 px-4 text-xs capitalize whitespace-nowrap">
                          <span
                            className={
                              u.accountStatus === 'verified'
                                ? 'text-emerald-300 font-semibold'
                                : ['suspended', 'banned', 'disabled'].includes(u.accountStatus)
                                ? 'text-rose-300 font-semibold'
                                : 'text-[#0E8FA8] dark:text-[#63C8DC] font-semibold'
                            }
                          >
                            {u.accountStatus.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setInspectedUser(u)}
                            className="px-2.5 py-1 rounded-lg bg-[#38BDF8]/15 border border-[#7DD3FC]/35 text-[#0E8FA8] dark:text-[#63C8DC] text-[11px] font-semibold cursor-pointer"
                          >
                            Inspect Analytics
                          </button>
                          {!u.phoneVerified && (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUserStatus(
                                  u,
                                  u.emailVerified ? 'verified' : 'pending_verification',
                                  true
                                )
                              }
                              className="text-xs text-[#0E8FA8] dark:text-[#63C8DC] hover:underline cursor-pointer"
                            >
                              Verify Mobile
                            </button>
                          )}
                          {u.accountStatus !== 'banned' ? (
                            <button
                              type="button"
                              onClick={() => handleUpdateUserStatus(u, 'banned', u.phoneVerified)}
                              className="text-xs text-rose-300 hover:underline cursor-pointer"
                            >
                              Ban
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpdateUserStatus(u, 'verified', u.phoneVerified)}
                              className="text-xs text-emerald-300 hover:underline cursor-pointer"
                            >
                              Unban
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Participants Tab */}
      {tab === 'participants' && (
        <div className="space-y-4">
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by member name, prize, or category..."
            className="w-full sm:max-w-sm px-3.5 py-2 rounded-lg bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white placeholder-[#64748B]"
          />
          <div className="overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90">
            <table className="w-full text-left border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                  <th className="py-3.5 px-5">Member</th>
                  <th className="py-3.5 px-5">Prize</th>
                  <th className="py-3.5 px-5">Category</th>
                  <th className="py-3.5 px-5">Payment</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-sm">
                {filteredParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
                      No participant records found.
                    </td>
                  </tr>
                ) : (
                  filteredParticipants.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3.5 px-5 font-medium text-[#111318] dark:text-white">{p.userName}</td>
                      <td className="py-3.5 px-5 text-[#111318] dark:text-[#E2E8F0]">{p.prizeTitle}</td>
                      <td className="py-3.5 px-5 text-xs text-[#5E6673] dark:text-[#94A3B8]">{p.category}</td>
                      <td className="py-3.5 px-5 text-xs font-mono text-[#5E6673] dark:text-[#94A3B8]">PKR 0 (Inactive)</td>
                      <td className="py-3.5 px-5 text-xs text-[#0E8FA8] dark:text-[#63C8DC] capitalize">
                        {p.status.replace('_', ' ')}
                      </td>
                      <td className="py-3.5 px-5 text-xs font-mono text-[#5E6673] dark:text-[#94A3B8]">
                        {formatFirestoreDate(p.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Winners Management Tab */}
      {tab === 'winners' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5">
            <form
              onSubmit={handleAddWinner}
              className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
                Publish Announcement
              </h2>
              <p className="text-xs text-[#5E6673] dark:text-[#94A3B8]">
                Official winner selection remains inactive until legal approvals. Mark demonstration entries as <span className="text-[#0E8FA8] dark:text-[#63C8DC]">Sample Preview</span>.
              </p>
              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Display Name / Format</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={wName}
                  onChange={(e) => setWName(e.target.value)}
                  placeholder="Preview Entry — Cycle 01"
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">City</label>
                  <select
                    value={wCity}
                    onChange={(e) => setWCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                  >
                    {PAKISTAN_CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Category (or custom)</label>
                  <input
                    type="text"
                    required
                    list="cashbook-category-options"
                    maxLength={50}
                    value={wCategory}
                    onChange={(e) => setWCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Prize Title</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={wPrizeTitle}
                  onChange={(e) => setWPrizeTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Cycle Label</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={wCycle}
                    onChange={(e) => setWCycle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Record Type</label>
                  <select
                    value={wRecordType}
                    onChange={(e) => setWRecordType(e.target.value as 'sample_preview' | 'official_verified')}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                  >
                    <option value="sample_preview">Sample Preview</option>
                    <option value="official_verified">Official Verified</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Verification Note</label>
                <input
                  type="text"
                  maxLength={240}
                  value={wNote}
                  onChange={(e) => setWNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-sm text-[#111318] dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={savingWinner}
                className="w-full py-2.5 px-4 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-sm cursor-pointer"
              >
                {savingWinner ? 'Saving...' : 'Save Announcement'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 self-start">
            <table className="w-full text-left border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                  <th className="py-3 px-4">Entry</th>
                  <th className="py-3 px-4">City</th>
                  <th className="py-3 px-4">Prize</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-sm">
                {winners.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 px-4 font-medium text-[#111318] dark:text-white">{w.displayName}</td>
                    <td className="py-3 px-4 text-xs text-[#424B5A] dark:text-[#CBD5E1]">{w.city}</td>
                    <td className="py-3 px-4 text-xs text-[#111318] dark:text-[#E2E8F0]">{w.prizeTitle}</td>
                    <td className="py-3 px-4 text-xs">
                      <span className={w.recordType === 'official_verified' ? 'text-[#22C55E]' : 'text-[#0E8FA8] dark:text-[#63C8DC]'}>
                        {w.recordType === 'official_verified' ? 'Official' : 'Preview'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {confirmDeleteWinnerId === w.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDeleteWinner(w)}
                            className="px-2 py-1 rounded bg-[#DC2626] text-[#111318] dark:text-white text-[11px] font-medium cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWinnerId(null)}
                            className="px-2 py-1 rounded border border-black/[0.08] dark:border-white/10 text-[#424B5A] dark:text-[#CBD5E1] text-[11px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWinnerId(w.id)}
                          aria-label={`Delete ${w.displayName}`}
                          className="p-1.5 rounded hover:bg-[#7F1D1D]/30 text-[#5E6673] dark:text-[#94A3B8] hover:text-[#F87171] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payment Settings & Duplicate-Proof Transaction Ledger Tab */}
      {tab === 'transactions' && (
        <div className="space-y-8">
          {/* Dynamic Bank Accounts & Digital Wallet Methods */}
          <PaymentMethodsAdminPanel
            paymentMethods={paymentMethods}
            globalFreeze={paymentSettings.globalFreeze}
            adminEmail={adminEmail}
            isFromFirestore={paymentMethodsFromFirestore}
            onLogAction={logAdminAction}
            onNotify={(kind, text) => setFeedback({ type: kind, text })}
          />

          {/* Global Payment Freeze Switch & Maintenance Message */}
          <div className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-black/[0.08] dark:border-white/10">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                    draftFreeze ? 'bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC]' : 'bg-[#22C55E]/15 text-[#22C55E]'
                  }`}
                >
                  {draftFreeze ? <PauseCircle className="w-5 h-5" /> : <PlayCircle className="w-5 h-5" />}
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
                    Global Payment Freeze Switch
                  </h2>
                  <p className="text-xs text-[#5E6673] dark:text-[#94A3B8] mt-0.5 max-w-2xl">
                    When frozen, no new payment method can be activated or accepted. Live payment charging also remains locked at the server layer until authorized merchant credentials and legal approvals are completed.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs font-medium text-[#111318] dark:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftFreeze}
                    onChange={(e) => setDraftFreeze(e.target.checked)}
                    className="w-4 h-4 accent-[#7DD3FC]"
                  />
                  <span>{draftFreeze ? 'Global Freeze ON' : 'Global Freeze OFF'}</span>
                </label>
                <button
                  type="button"
                  disabled={savingPayments}
                  onClick={handlePauseAllPaymentsNow}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#0E8FA8]/40 text-[#0E8FA8] dark:text-[#63C8DC] hover:bg-[#E8F4F8] dark:bg-[#0E8FA8]/15 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <PauseCircle className="w-4 h-4" />
                  Pause All Immediately
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1.5">
                Customer Maintenance / Compliance Message (max 400 characters)
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={draftMaintenanceMsg}
                onChange={(e) => setDraftMaintenanceMsg(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white resize-y"
                placeholder="Explain why payments are paused or awaiting approval..."
              />
            </div>

            {/* Individual Provider Controls */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {PROVIDER_IDS.map((pid) => {
                const cfg = draftProviders[pid] || {
                  enabled: false,
                  displayLabel: pid,
                  accountHint: '',
                  merchantNote: '',
                };
                const backendInfo = paymentProviders.find((p) => p.id === pid);
                return (
                  <div
                    key={pid}
                    className={`p-4 rounded-xl bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 space-y-3 ${
                      draftFreeze ? 'opacity-80' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-[#111318] dark:text-white">{pid}</span>
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#424B5A] dark:text-[#CBD5E1] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={draftFreeze}
                          checked={!draftFreeze && cfg.enabled}
                          onChange={(e) =>
                            setDraftProviders((prev) => ({
                              ...prev,
                              [pid]: { ...cfg, enabled: e.target.checked },
                            }))
                          }
                          className="w-3.5 h-3.5 accent-[#7DD3FC]"
                        />
                        <span>{!draftFreeze && cfg.enabled ? 'Ready (Inactive)' : 'Disabled'}</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      maxLength={60}
                      value={cfg.displayLabel}
                      onChange={(e) =>
                        setDraftProviders((prev) => ({
                          ...prev,
                          [pid]: { ...cfg, displayLabel: e.target.value },
                        }))
                      }
                      aria-label={`${pid} display label`}
                      className="w-full px-2.5 py-1.5 rounded bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                      placeholder="Display label"
                    />
                    <input
                      type="text"
                      maxLength={80}
                      value={cfg.accountHint}
                      onChange={(e) =>
                        setDraftProviders((prev) => ({
                          ...prev,
                          [pid]: { ...cfg, accountHint: e.target.value },
                        }))
                      }
                      aria-label={`${pid} rail hint`}
                      className="w-full px-2.5 py-1.5 rounded bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 text-xs text-[#424B5A] dark:text-[#CBD5E1]"
                      placeholder="Rail / Account hint"
                    />
                    <input
                      type="text"
                      maxLength={180}
                      value={cfg.merchantNote}
                      onChange={(e) =>
                        setDraftProviders((prev) => ({
                          ...prev,
                          [pid]: { ...cfg, merchantNote: e.target.value },
                        }))
                      }
                      aria-label={`${pid} merchant configuration note`}
                      className="w-full px-2.5 py-1.5 rounded bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]"
                      placeholder="Merchant configuration / approval note"
                    />
                    <p className="text-[11px] font-mono text-[#64748B] truncate">
                      {backendInfo?.credentialsPresent ? 'Server keys set' : 'Awaiting server keys'} ·{' '}
                      {backendInfo?.webhookEndpoint || `/api/payments/webhook/${pid.toLowerCase()}`}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <p className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
                Note: Live payments remain strictly disabled until authorized provider confirmation and legal approvals.
              </p>
              <button
                type="button"
                disabled={savingPayments}
                onClick={() =>
                  savePaymentSettings(
                    draftFreeze,
                    draftMaintenanceMsg,
                    draftProviders,
                    `Saved payment settings (globalFreeze=${draftFreeze}).`
                  )
                }
                className="px-5 py-2.5 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-xs cursor-pointer whitespace-nowrap"
              >
                {savingPayments ? 'Saving...' : 'Save Payment Settings'}
              </button>
            </div>
          </div>

          {/* Duplicate-Proof Audit Record Entry & Transaction Ledger */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-4">
              <form
                onSubmit={handleRecordAuditTransaction}
                className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-6 space-y-4"
              >
                <h3 className="font-display text-base font-semibold text-[#111318] dark:text-white">
                  Log Pending / Cancelled Record
                </h3>
                <p className="text-[11px] text-[#5E6673] dark:text-[#94A3B8] leading-relaxed">
                  Duplicate reference codes are strictly blocked at the database layer. No record can be marked <span className="text-[#111318] dark:text-white">authorized_verified</span> from this console without verified provider webhook confirmation.
                </p>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Unique Reference Code</label>
                  <input
                    type="text"
                    required
                    value={txRefCode}
                    onChange={(e) => setTxRefCode(e.target.value)}
                    placeholder="e.g. CB-AUDIT-2026-001"
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs font-mono text-[#111318] dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Provider</label>
                    <select
                      value={txProvider}
                      onChange={(e) => setTxProvider(e.target.value as PaymentProviderId)}
                      className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                    >
                      {PROVIDER_IDS.map((pid) => (
                        <option key={pid} value={pid}>{pid}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Amount (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      max={250000000}
                      required
                      value={txAmount}
                      onChange={(e) => setTxAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs font-mono text-[#111318] dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Prize Reference</label>
                  <select
                    value={txPrizeId}
                    onChange={(e) => setTxPrizeId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                  >
                    <option value="">General / Catalog Audit</option>
                    {prizes.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Record Status</label>
                  <select
                    value={txStatus}
                    onChange={(e) =>
                      setTxStatus(e.target.value as 'inactive_pending_approval' | 'cancelled')
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                  >
                    <option value="inactive_pending_approval">Inactive / Pending Approval</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1">Note</label>
                  <input
                    type="text"
                    required
                    maxLength={300}
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                    placeholder="Reason or compliance audit reference"
                    className="w-full px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingTx}
                  className="w-full py-2.5 px-4 rounded-lg cb-chrome-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-xs cursor-pointer"
                >
                  {savingTx ? 'Saving...' : 'Save Audit Record'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-8 overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 self-start">
              <table className="w-full text-left border-collapse min-w-[660px]">
                <thead>
                  <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                    <th className="py-3.5 px-5">Reference</th>
                    <th className="py-3.5 px-5">Provider</th>
                    <th className="py-3.5 px-5">Amount</th>
                    <th className="py-3.5 px-5">Status</th>
                    <th className="py-3.5 px-5">Note</th>
                    <th className="py-3.5 px-5">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-sm">
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
                        No transaction records exist. Live payment processing remains inactive pending merchant and regulatory approvals.
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3.5 px-5 font-mono text-xs text-[#111318] dark:text-white whitespace-nowrap">{tx.referenceCode}</td>
                        <td className="py-3.5 px-5 text-xs text-[#424B5A] dark:text-[#CBD5E1] whitespace-nowrap">{tx.provider}</td>
                        <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-[#111318] dark:text-white whitespace-nowrap">
                          {formatPkr(tx.amountPkr)}
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#0E8FA8] dark:text-[#63C8DC] whitespace-nowrap">
                          {tx.status.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#424B5A] dark:text-[#CBD5E1] max-w-xs space-y-1.5">
                          <p className="truncate">{tx.note}</p>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={tx.refundStatus || 'none'}
                              onChange={(e) => void handleUpdateRefund(tx, e.target.value as RefundStatus)}
                              className="px-2 py-1 rounded bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 text-[11px] text-[#111318] dark:text-white"
                              aria-label="Refund status"
                            >
                              <option value="none">No refund</option>
                              <option value="requested">Requested</option>
                              <option value="under_review">Under review</option>
                              <option value="approved_pending_provider">Approved (pending provider)</option>
                              <option value="rejected">Rejected</option>
                            </select>
                            <input
                              type="text"
                              value={refundNotes[tx.id] ?? tx.refundNote ?? ''}
                              onChange={(e) =>
                                setRefundNotes((prev) => ({ ...prev, [tx.id]: e.target.value }))
                              }
                              placeholder="Refund note..."
                              className="w-32 px-2 py-1 rounded bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 text-[11px] text-[#111318] dark:text-white"
                            />
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-xs font-mono text-[#5E6673] dark:text-[#94A3B8] whitespace-nowrap">
                          {formatFirestoreDate(tx.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Social & Moderation Tab */}
      {tab === 'moderation' && (
        <div className="space-y-8">
          <div className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#111318] dark:text-white">
                Moderation Reports ({socialReports.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                    <th className="py-3 px-5">Target</th>
                    <th className="py-3 px-5">Reason & Details</th>
                    <th className="py-3 px-5">Admin Note</th>
                    <th className="py-3 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/10 text-xs">
                  {socialReports.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[#5E6673] dark:text-[#94A3B8]">
                        No moderation reports submitted.
                      </td>
                    </tr>
                  ) : (
                    socialReports.map((rep) => (
                      <tr key={rep.id}>
                        <td className="py-3.5 px-5 font-mono text-[#0E8FA8] dark:text-[#63C8DC] whitespace-nowrap">
                          {rep.targetType} / {rep.targetId.slice(0, 14)}
                        </td>
                        <td className="py-3.5 px-5 max-w-sm">
                          <p className="text-[#111318] dark:text-white font-medium">{rep.reason}</p>
                          {rep.details && <p className="text-[#5E6673] dark:text-[#94A3B8] mt-0.5">{rep.details}</p>}
                        </td>
                        <td className="py-3.5 px-5">
                          <input
                            type="text"
                            value={reportNotes[rep.id] ?? rep.adminNote ?? ''}
                            onChange={(e) =>
                              setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                            }
                            placeholder="Review note..."
                            className="w-48 px-2.5 py-1.5 rounded bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <select
                            value={rep.status}
                            onChange={(e) =>
                              void handleUpdateReport(rep, e.target.value as SocialReport['status'])
                            }
                            className="px-2.5 py-1.5 rounded bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                          >
                            <option value="open">Open</option>
                            <option value="reviewed">Reviewed</option>
                            <option value="action_taken">Action Taken</option>
                            <option value="dismissed">Dismissed</option>
                          </select>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/10">
              <h2 className="text-sm font-semibold text-[#111318] dark:text-white">
                Social Posts ({socialPosts.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                    <th className="py-3 px-5">Author</th>
                    <th className="py-3 px-5">Content</th>
                    <th className="py-3 px-5">Media</th>
                    <th className="py-3 px-5">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/10 text-xs">
                  {socialPosts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#5E6673] dark:text-[#94A3B8]">
                        No social posts yet.
                      </td>
                    </tr>
                  ) : (
                    socialPosts.map((post) => (
                      <tr key={post.id}>
                        <td className="py-3.5 px-5 text-[#111318] dark:text-white whitespace-nowrap">{post.authorName}</td>
                        <td className="py-3.5 px-5 text-[#424B5A] dark:text-[#CBD5E1] max-w-md truncate">
                          {post.content || '(media only)'}
                        </td>
                        <td className="py-3.5 px-5 text-[#5E6673] dark:text-[#94A3B8] uppercase">{post.mediaType}</td>
                        <td className="py-3.5 px-5 text-[#0E8FA8] dark:text-[#63C8DC] capitalize">{post.status}</td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleModeratePost(
                                post,
                                post.status === 'active' ? 'hidden' : 'active'
                              )
                            }
                            className="px-2.5 py-1 rounded bg-[#EEF2F6] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] hover:text-[#0E8FA8] dark:text-[#63C8DC] cursor-pointer"
                          >
                            {post.status === 'active' ? 'Hide' : 'Restore'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePostAdmin(post)}
                            className="px-2.5 py-1 rounded bg-red-950/50 text-red-300 hover:bg-red-900/60 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Support Tickets & Complaints Tab */}
      {tab === 'tickets' && (
        <div className="space-y-4">
          {tickets.length === 0 ? (
            <div className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 p-10 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
              No support tickets or complaints submitted yet.
            </div>
          ) : (
            tickets.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0E8FA8] dark:text-[#63C8DC]">
                        {t.trackingCode || t.id.slice(0, 10).toUpperCase()}
                      </span>
                      <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-[#EEF2F6] dark:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1]">
                        {(t.ticketType || 'inquiry').replace('_', ' ')}
                      </span>
                      <span className="text-[11px] text-[#64748B]">
                        {formatFirestoreDate(t.createdAt)}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#111318] dark:text-white mt-1">{t.subject}</h3>
                    <p className="text-xs text-[#5E6673] dark:text-[#94A3B8]">
                      {t.name} · <span className="font-mono">{t.email}</span>
                      {t.phone ? ` · ${t.phone}` : ''}
                    </p>
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) =>
                      void handleTicketStatus(t, e.target.value as SupportTicket['status'])
                    }
                    className="px-2.5 py-1.5 rounded bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 text-xs text-[#111318] dark:text-white"
                  >
                    <option value="open">Open</option>
                    <option value="in_review">In Review</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>

                <p className="text-xs text-[#424B5A] dark:text-[#CBD5E1] whitespace-pre-wrap">{t.message}</p>

                {t.attachmentUrl && (
                  <img
                    src={t.attachmentUrl}
                    alt={t.attachmentName || 'Ticket attachment'}
                    className="max-h-52 rounded-lg border border-black/[0.08] dark:border-white/10 object-contain bg-black"
                  />
                )}

                <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    value={replyDrafts[t.id] ?? t.adminReply ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    placeholder="Write an official admin reply (visible in user dashboard)..."
                    className="flex-1 px-3 py-2 rounded-lg bg-[#F4F7FA] dark:bg-[#111317] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] text-xs text-[#111318] dark:text-white outline-none resize-y"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveTicketReply(t)}
                    className="px-4 py-2 rounded-lg cb-glacier-btn text-[#111318] dark:text-white text-xs font-semibold shrink-0 self-end cursor-pointer"
                  >
                    Save Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Business Location & Site Settings Tab */}
      {tab === 'location' && (
        <div className="max-w-2xl">
          <form
            onSubmit={handleSaveSiteSettings}
            className="rounded-xl bg-white/92 dark:bg-[#1B1E24]/90 border border-black/[0.08] dark:border-white/10 p-6 space-y-5"
          >
            <div className="flex items-start gap-3 pb-4 border-b border-black/[0.08] dark:border-white/10">
              <MapPin className="w-5 h-5 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
                  Business Location & Support Hours
                </h2>
                <p className="text-xs text-[#5E6673] dark:text-[#94A3B8] mt-0.5 leading-relaxed">
                  Changes sync live across the Cashbook footer, Contact &amp; Complaints section, and policy pages.
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="site-location" className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1.5">
                Business Location
              </label>
              <input
                id="site-location"
                type="text"
                required
                maxLength={160}
                value={draftLocation}
                onChange={(e) => setDraftLocation(e.target.value)}
                placeholder="Swabi, Khyber Pakhtunkhwa (KPK), Pakistan"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="site-hours" className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1.5">
                Support Hours
              </label>
              <input
                id="site-hours"
                type="text"
                required
                maxLength={100}
                value={draftSupportHours}
                onChange={(e) => setDraftSupportHours(e.target.value)}
                placeholder="Mon–Sat · 10:00–18:00 PKT"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="site-owner-note" className="block text-xs text-[#424B5A] dark:text-[#CBD5E1] mb-1.5">
                Owner Operations Note (optional)
              </label>
              <input
                id="site-owner-note"
                type="text"
                maxLength={240}
                value={draftOwnerNote}
                onChange={(e) => setDraftOwnerNote(e.target.value)}
                placeholder="Owned and operated from Swabi, Khyber Pakhtunkhwa (KPK), Pakistan."
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 focus:border-[#0E8FA8] focus:outline-none text-sm text-[#111318] dark:text-white"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-[#F4F7FA] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8] space-y-2">
              <p className="text-[#111318] dark:text-white font-medium">Fixed Support Contact Channels</p>
              <p className="font-mono">WhatsApp: +92 370 0938411 · Phone: +92 328 5769662</p>
              <p className="font-mono">Email: xxbaba666@gmail.com</p>
              {isOwnerAccount && (
                <div className="pt-2 border-t border-black/[0.08] dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Official Auto-Follow UID:{' '}
                    <span className="font-mono text-[#0E8FA8] dark:text-[#63C8DC]">
                      {siteSettings.officialOwnerUid || 'Not set yet'}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={officialBusy}
                    onClick={() => void handleSetOfficialOwner()}
                    className="glass-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <VerifiedBadge variant="official" size="xs" />
                    {officialBusy ? 'Saving...' : 'Set My Account as Official Cashbook'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSite}
                className="px-5 py-2.5 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white font-semibold text-xs cursor-pointer whitespace-nowrap"
              >
                {savingSite ? 'Saving...' : 'Save Business Location'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Immutable Activity Logs & Backup Tab */}
      {tab === 'logs' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#111318] dark:text-white">Backup & Recovery Snapshot</h2>
              <p className="text-xs text-[#5E6673] dark:text-[#94A3B8] mt-1">
                Export a non-secret JSON archive of prizes, winners, payment ledger, tickets, reports, and audit logs.
              </p>
              {backupMetaText && (
                <p className="text-xs text-emerald-400 mt-1">{backupMetaText}</p>
              )}
            </div>
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => void handleExportBackup()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg cb-glacier-btn disabled:opacity-50 text-[#111318] dark:text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {backupBusy ? 'Exporting...' : 'Export JSON Backup'}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-[#5E6673] dark:text-[#94A3B8]">
              Append-only audit trail of administrator actions (edits and deletions are blocked by Firestore security rules).
            </p>
            <button
              type="button"
              onClick={() => fetchAdminData()}
              className="text-xs text-[#0E8FA8] dark:text-[#63C8DC] hover:underline cursor-pointer whitespace-nowrap"
            >
              Reload logs
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-black/[0.08] dark:border-white/10 bg-white/92 dark:bg-[#1B1E24]/90">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 text-xs text-[#5E6673] dark:text-[#94A3B8]">
                  <th className="py-3.5 px-5">Timestamp</th>
                  <th className="py-3.5 px-5">Action</th>
                  <th className="py-3.5 px-5">Administrator</th>
                  <th className="py-3.5 px-5">Target</th>
                  <th className="py-3.5 px-5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/10 text-xs">
                {adminLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
                      No administrator activity logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  adminLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-5 font-mono text-[#5E6673] dark:text-[#94A3B8] whitespace-nowrap">
                        {formatFirestoreDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-5 font-mono text-[#0E8FA8] dark:text-[#63C8DC] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-3 px-5 font-mono text-[#424B5A] dark:text-[#CBD5E1] whitespace-nowrap">
                        {log.adminEmail}
                      </td>
                      <td className="py-3 px-5 text-[#5E6673] dark:text-[#94A3B8] whitespace-nowrap">
                        {log.targetType} / <span className="font-mono text-[#111318] dark:text-[#E2E8F0]">{log.targetId}</span>
                      </td>
                      <td className="py-3 px-5 text-[#424B5A] dark:text-[#CBD5E1] max-w-md">{log.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {inspectedUser && isOwnerAccount && (
        <OwnerUserAnalyticsModal
          user={inspectedUser}
          publicProfile={publicProfilesMap.get(inspectedUser.uid)}
          posts={socialPosts}
          pointsSummary={pointsMap.get(inspectedUser.uid)}
          pointsLedger={pointsLedger}
          payments={manualPayments}
          ownerUid={adminUid}
          ownerEmail={adminEmail}
          onClose={() => setInspectedUser(null)}
          onAccountStatusUpdated={async (uid, status) => {
            const target = users.find((u) => u.uid === uid);
            if (!target) return;
            await handleUpdateUserStatus(target, status, target.phoneVerified);
          }}
          onOpenManualPayment={(u) => {
            setPayTargetUser(u);
            setTab('owner_payments');
          }}
          onLogAction={logAdminAction}
        />
      )}
    </div>
  );
}
