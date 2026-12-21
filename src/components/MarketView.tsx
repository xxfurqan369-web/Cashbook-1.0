import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  Store,
  Search,
  Plus,
  Heart,
  MapPin,
  MessageCircle,
  Camera,
  Image as ImageIcon,
  X,
  Trash2,
  Edit3,
  CheckCircle2,
  SlidersHorizontal,
  Smartphone,
  Tv,
  Laptop,
  Car,
  Home,
  Shirt,
  Sofa,
  Package,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { compressImageFile, formatRelativeTime } from '../lib/media';
import { CameraModal } from './CameraModal';
import { VerifiedBadge } from './VerifiedBadge';
import type {
  MarketCategory,
  MarketCondition,
  MarketListing,
  UserProfile,
} from '../types';

interface MarketViewProps {
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  onRequireAuth: () => void;
  onOpenProfile: (uid: string) => void;
  onMessageSeller: (sellerUid: string, sellerName: string) => void;
}

const CATEGORIES: { value: 'All' | MarketCategory; label: string; icon: typeof Store; color: string }[] = [
  { value: 'All', label: 'All', icon: Store, color: '#0E8FA8' },
  { value: 'Mobile Phones', label: 'Mobile Phones', icon: Smartphone, color: '#0E8FA8' },
  { value: 'Electronics', label: 'Electronics', icon: Tv, color: '#4F6B88' },
  { value: 'Computers', label: 'Computers', icon: Laptop, color: '#395572' },
  { value: 'Vehicles', label: 'Vehicles', icon: Car, color: '#C98622' },
  { value: 'Property', label: 'Property', icon: Home, color: '#129E86' },
  { value: 'Fashion', label: 'Fashion', icon: Shirt, color: '#D94E6A' },
  { value: 'Home and Furniture', label: 'Home & Furniture', icon: Sofa, color: '#5E6673' },
  { value: 'Other Products', label: 'Other Products', icon: Package, color: '#6B7280' },
];

const CONDITION_LABELS: Record<MarketCondition, string> = {
  new: 'Brand New',
  like_new: 'Like New',
  used: 'Used',
};

function formatPkr(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Free';
  return `PKR ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function MarketView({
  firebaseUser,
  profile,
  isAdmin,
  onRequireAuth,
  onOpenProfile,
  onMessageSeller,
}: MarketViewProps) {
  const [listings, setListings] = useState<MarketListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());

  // Tabs & filters
  const [tab, setTab] = useState<'all' | 'saved' | 'mine'>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | MarketCategory>('All');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  // Modals
  const [detailListing, setDetailListing] = useState<MarketListing | null>(null);
  const [detailImageIdx, setDetailImageIdx] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<MarketListing | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MarketListing | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [category, setCategory] = useState<MarketCategory>('Mobile Phones');
  const [condition, setCondition] = useState<MarketCondition>('like_new');
  const [location, setLocation] = useState(profile?.city || '');
  const [description, setDescription] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((prev) => (prev?.text === text ? null : prev)), 3200);
  };

  // Load Marketplace listings live from Firestore
  useEffect(() => {
    const q = query(collection(db, 'market_listings'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MarketListing, 'id'>) }))
          .filter((item) => item.status !== 'removed');
        setListings(items);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Load signed-in user's favorites
  useEffect(() => {
    if (!firebaseUser) {
      setFavoriteIds(new Set());
      return;
    }
    const q = query(collection(db, 'market_favorites'), where('userId', '==', firebaseUser.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => {
          const listingId = String(d.data().listingId || '');
          if (listingId) next.add(listingId);
        });
        setFavoriteIds(next);
      },
      () => {}
    );
    return () => unsub();
  }, [firebaseUser]);

  const filteredListings = useMemo(() => {
    const needle = searchText.trim().toLowerCase();
    const minVal = minPrice ? Number(minPrice) : null;
    const maxVal = maxPrice ? Number(maxPrice) : null;

    return listings.filter((item) => {
      if (tab === 'saved' && !favoriteIds.has(item.id)) return false;
      if (tab === 'mine' && item.sellerId !== firebaseUser?.uid) return false;
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (minVal !== null && Number.isFinite(minVal) && item.pricePkr < minVal) return false;
      if (maxVal !== null && Number.isFinite(maxVal) && item.pricePkr > maxVal) return false;
      if (needle) {
        const hay = `${item.title} ${item.description} ${item.location} ${item.category} ${item.sellerName}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [listings, tab, favoriteIds, firebaseUser, selectedCategory, minPrice, maxPrice, searchText]);

  const openCreateComposer = () => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    setEditingListing(null);
    setTitle('');
    setPriceInput('');
    setCategory('Mobile Phones');
    setCondition('like_new');
    setLocation(profile?.city || 'Karachi');
    setDescription('');
    setImageUrls([]);
    setComposerOpen(true);
  };

  const openEditComposer = (item: MarketListing) => {
    setDetailListing(null);
    setEditingListing(item);
    setTitle(item.title);
    setPriceInput(String(item.pricePkr));
    setCategory(item.category);
    setCondition(item.condition);
    setLocation(item.location);
    setDescription(item.description);
    setImageUrls([...(item.imageUrls || [])]);
    setComposerOpen(true);
  };

  const handleToggleFavorite = async (listingId: string) => {
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    const favId = `${listingId}_${firebaseUser.uid}`;
    const ref = doc(db, 'market_favorites', favId);
    const exists = favoriteIds.has(listingId);
    try {
      if (exists) {
        await deleteDoc(ref);
      } else {
        await setDoc(ref, {
          listingId,
          userId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      showToast('err', 'Could not update saved item. Please try again.');
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = 4 - imageUrls.length;
    if (remaining <= 0) {
      showToast('err', 'You can add up to 4 photos per listing.');
      return;
    }

    setUploadingImg(true);
    try {
      const next: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const compressed = await compressImageFile(file, 960, 960, 320000);
        next.push(compressed);
      }
      setImageUrls((prev) => [...prev, ...next].slice(0, 4));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to compress image.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleCameraPhoto = (dataUrl: string) => {
    if (imageUrls.length >= 4) {
      showToast('err', 'Maximum 4 photos per listing.');
      return;
    }
    setImageUrls((prev) => [...prev, dataUrl].slice(0, 4));
  };

  const handleSubmitListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onRequireAuth();
      return;
    }
    const trimmedTitle = title.trim();
    const trimmedLoc = location.trim();
    const trimmedDesc = description.trim();
    const parsedPrice = Number(priceInput);

    if (trimmedTitle.length < 3 || trimmedTitle.length > 100) {
      showToast('err', 'Product name must be between 3 and 100 characters.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 1000000000) {
      showToast('err', 'Enter a valid price in PKR.');
      return;
    }
    if (trimmedLoc.length < 2) {
      showToast('err', 'Please add your city or location.');
      return;
    }
    if (trimmedDesc.length < 5) {
      showToast('err', 'Please add a short product description.');
      return;
    }

    setSaving(true);
    try {
      const sellerName = (
        profile?.fullName ||
        firebaseUser.displayName ||
        'Cashbook Member'
      ).slice(0, 80);
      const sellerAvatar = profile?.avatarUrl || '';
      const sellerVerified = Boolean(
        firebaseUser.emailVerified || profile?.emailVerified || profile?.phoneVerified
      );

      if (editingListing) {
        await updateDoc(doc(db, 'market_listings', editingListing.id), {
          title: trimmedTitle,
          pricePkr: Math.round(parsedPrice),
          category,
          condition,
          location: trimmedLoc,
          description: trimmedDesc,
          imageUrls: imageUrls.slice(0, 4),
          updatedAt: serverTimestamp(),
        });
        showToast('ok', 'Listing updated.');
      } else {
        const listingId = doc(collection(db, 'market_listings')).id;
        await setDoc(doc(db, 'market_listings', listingId), {
          sellerId: firebaseUser.uid,
          sellerName,
          sellerAvatar,
          sellerVerified,
          title: trimmedTitle,
          pricePkr: Math.round(parsedPrice),
          category,
          condition,
          location: trimmedLoc,
          description: trimmedDesc,
          imageUrls: imageUrls.slice(0, 4),
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('ok', 'Your product is now live on Cashbook Market.');
      }
      setComposerOpen(false);
      setEditingListing(null);
    } catch {
      showToast('err', 'Could not save listing. Check your fields and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSold = async (item: MarketListing) => {
    try {
      const nextStatus = item.status === 'sold' ? 'active' : 'sold';
      await updateDoc(doc(db, 'market_listings', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (detailListing?.id === item.id) {
        setDetailListing({ ...item, status: nextStatus });
      }
      showToast('ok', nextStatus === 'sold' ? 'Marked as sold.' : 'Marked as available.');
    } catch {
      showToast('err', 'Could not update listing status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'market_listings', deleteTarget.id));
      if (detailListing?.id === deleteTarget.id) setDetailListing(null);
      setDeleteTarget(null);
      showToast('ok', 'Listing deleted.');
    } catch {
      showToast('err', 'Could not delete listing.');
    }
  };

  return (
    <section className="max-w-6xl mx-auto px-3 sm:px-5 pt-4 pb-28 cb-fade-in">
      {/* Header Bar */}
      <div className="cb-chrome-card rounded-[24px] p-4 sm:p-5 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FFF3E0] via-[#FCEBD2] to-[#FFFFFF] dark:from-amber-500/20 dark:to-amber-600/10 border border-white/90 dark:border-amber-400/25 shadow-sm flex items-center justify-center text-[#D98A1C]">
              <Store className="w-5 h-5" strokeWidth={2.2} />
            </span>
            <div>
              <h1 className="font-display text-[20px] sm:text-[22px] font-extrabold tracking-[-0.025em] text-[#181B26] dark:text-[#F2F4FA] leading-tight">
                Marketplace
              </h1>
              <p className="text-[12.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                Buy and sell locally with verified Cashbook members
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateComposer}
            className="px-4 py-2.5 rounded-2xl cb-btn-primary text-[13px] inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            Sell Item
          </button>
        </div>

        {/* Search + Filter row */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5C6478] dark:text-[#A6AEC4]" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search phones, laptops, bikes, fashion, city..."
              className="cb-input w-full pl-10 pr-4 py-2.5 text-[13.5px]"
            />
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-2xl bg-[#EAEFF8]/80 dark:bg-white/10 border border-white/80 dark:border-white/10">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'saved', label: 'Saved' },
                  { id: 'mine', label: 'Selling' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if ((t.id === 'saved' || t.id === 'mine') && !firebaseUser) {
                      onRequireAuth();
                      return;
                    }
                    setTab(t.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer transition-all ${
                    tab === t.id
                      ? 'bg-white dark:bg-white/20 text-[#181B26] dark:text-white shadow-sm'
                      : 'text-[#5C6478] dark:text-[#A6AEC4]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((p) => !p)}
              aria-label="Toggle price filter"
              className={`px-3 py-2.5 rounded-2xl cb-chrome-btn text-[12px] inline-flex items-center gap-1.5 cursor-pointer ${
                minPrice || maxPrice ? 'ring-2 ring-[#D98A1C]/40' : ''
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 text-[#D98A1C]" />
              <span className="hidden sm:inline">Price</span>
            </button>
          </div>
        </div>

        {/* Optional Price Range Filter */}
        {showFilters && (
          <div className="mt-3 pt-3 border-t border-[#E2E6F0]/70 dark:border-white/10 flex flex-wrap items-center gap-2.5 cb-fade-in">
            <span className="text-[12px] font-semibold text-[#5C6478] dark:text-[#A6AEC4]">
              PKR Range:
            </span>
            <input
              type="number"
              min="0"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="Min PKR"
              className="cb-input w-28 sm:w-32 px-3 py-1.5 text-[12.5px]"
            />
            <span className="text-[#5C6478]">–</span>
            <input
              type="number"
              min="0"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max PKR"
              className="cb-input w-28 sm:w-32 px-3 py-1.5 text-[12.5px]"
            />
            {(minPrice || maxPrice) && (
              <button
                type="button"
                onClick={() => {
                  setMinPrice('');
                  setMaxPrice('');
                }}
                className="text-[12px] font-semibold text-[#0E8FA8] hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Category Scroller */}
        <div className="mt-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = selectedCategory === cat.value;
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => setSelectedCategory(cat.value)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold border transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-white/20 text-[#181B26] dark:text-white border-white shadow-[0_4px_14px_rgba(34,42,72,0.10)]'
                    : 'bg-white/45 dark:bg-white/5 text-[#5C6478] dark:text-[#A6AEC4] border-white/60 dark:border-white/10 hover:bg-white/75'
                }`}
              >
                <Icon className="w-3.5 h-3.5" style={{ color: active ? cat.color : undefined }} />
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[90] cb-toast-in px-4 py-2.5 rounded-2xl text-[13px] font-semibold shadow-xl border ${
            feedback.type === 'ok'
              ? 'bg-emerald-600 text-white force-white border-emerald-400/50'
              : 'bg-rose-600 text-white force-white border-rose-400/50'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Listings Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="cb-card overflow-hidden">
              <div className="aspect-square cb-skeleton" />
              <div className="p-3 space-y-2">
                <div className="h-4 w-24 rounded cb-skeleton" />
                <div className="h-3.5 w-full rounded cb-skeleton" />
                <div className="h-3 w-20 rounded cb-skeleton" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="cb-chrome-card rounded-[24px] p-10 text-center flex flex-col items-center gap-3">
          <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#F2F5F8] to-[#EAF5F9] dark:from-white/10 dark:to-white/5 border border-white/80 dark:border-white/15 flex items-center justify-center text-[#C98622]">
            <Store className="w-7 h-7" />
          </span>
          <h2 className="font-display text-[17px] font-bold text-[#181B26] dark:text-[#F2F4FA]">
            {tab === 'saved'
              ? 'No saved products yet'
              : tab === 'mine'
                ? 'You have not listed any products yet'
                : 'No products match right now'}
          </h2>
          <p className="text-[13px] text-[#5C6478] dark:text-[#A6AEC4] max-w-sm">
            {tab === 'saved'
              ? 'Tap the heart icon on any Marketplace listing to bookmark it here.'
              : 'Post a real item for sale and connect with buyers across Cashbook.'}
          </p>
          <button
            type="button"
            onClick={openCreateComposer}
            className="mt-1 px-5 py-2.5 rounded-2xl cb-btn-primary text-[13px] inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create First Listing
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {filteredListings.map((item) => {
            const isSaved = favoriteIds.has(item.id);
            const cover = item.imageUrls?.[0];
            return (
              <article
                key={item.id}
                onClick={() => {
                  setDetailListing(item);
                  setDetailImageIdx(0);
                }}
                className="cb-card cb-card-hover overflow-hidden flex flex-col cursor-pointer group"
              >
                <div className="relative aspect-square bg-[#EBEEF6] dark:bg-[#1E2230] overflow-hidden">
                  {cover ? (
                    <img
                      src={cover}
                      alt={item.title}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[#8B93A8]">
                      <Package className="w-10 h-10" />
                    </div>
                  )}

                  {item.status === 'sold' && (
                    <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md text-white force-white text-[10.5px] font-bold">
                      Sold
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label={isSaved ? 'Remove from saved' : 'Save listing'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleToggleFavorite(item.id);
                    }}
                    className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-transform active:scale-90 cursor-pointer ${
                      isSaved
                        ? 'bg-rose-500/90 border-rose-300 text-white force-white'
                        : 'bg-white/80 dark:bg-black/45 border-white/80 dark:border-white/20 text-[#3E4559] dark:text-white'
                    }`}
                  >
                    <Heart className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <div className="p-3 flex flex-col gap-1 flex-1">
                  <div className="font-display text-[15px] font-extrabold text-[#181B26] dark:text-[#F2F4FA] tabular-nums leading-tight">
                    {formatPkr(item.pricePkr)}
                  </div>
                  <h3 className="text-[13px] font-semibold text-[#2A3042] dark:text-[#E2E6F2] line-clamp-2 leading-snug">
                    {item.title}
                  </h3>
                  <div className="mt-auto pt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#5C6478] dark:text-[#A6AEC4]">
                    <span className="inline-flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.location}</span>
                    </span>
                    <span className="shrink-0">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Product Detail Modal */}
      {detailListing && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-5 bg-black/50 backdrop-blur-md"
          onClick={() => setDetailListing(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cb-chrome-card cb-modal-in w-full max-w-3xl max-h-[92dvh] rounded-[28px] overflow-hidden grid grid-cols-1 md:grid-cols-2"
          >
            {/* Gallery side */}
            <div className="relative bg-[#ECEFF6] dark:bg-[#141722] flex flex-col min-h-[260px]">
              <button
                type="button"
                onClick={() => setDetailListing(null)}
                aria-label="Close details"
                className="md:hidden absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/85 dark:bg-black/55 backdrop-blur-md flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex-1 relative flex items-center justify-center overflow-hidden min-h-[260px] md:min-h-[380px]">
                {detailListing.imageUrls?.[detailImageIdx] ? (
                  <img
                    src={detailListing.imageUrls[detailImageIdx]}
                    alt={detailListing.title}
                    className="w-full h-full object-contain max-h-[420px]"
                  />
                ) : (
                  <Package className="w-16 h-16 text-[#8B93A8]" />
                )}
                {detailListing.status === 'sold' && (
                  <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-black/65 text-white force-white text-[11px] font-bold">
                    Sold
                  </span>
                )}
              </div>
              {detailListing.imageUrls?.length > 1 && (
                <div className="flex items-center gap-2 p-2.5 overflow-x-auto bg-white/60 dark:bg-black/25">
                  {detailListing.imageUrls.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setDetailImageIdx(idx)}
                      className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 cursor-pointer transition-all ${
                        idx === detailImageIdx ? 'border-[#0E8FA8]' : 'border-transparent opacity-70'
                      }`}
                    >
                      <img src={url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Info side */}
            <div className="p-5 flex flex-col overflow-y-auto max-h-[60dvh] md:max-h-[92dvh]">
              <div className="hidden md:flex justify-end -mt-1 -mr-1 mb-1">
                <button
                  type="button"
                  onClick={() => setDetailListing(null)}
                  aria-label="Close details"
                  className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[#5C6478] dark:text-[#A6AEC4] mb-1">
                <span>{detailListing.category}</span>
                <span>•</span>
                <span>{CONDITION_LABELS[detailListing.condition]}</span>
              </div>

              <h2 className="font-display text-[20px] font-extrabold text-[#181B26] dark:text-[#F2F4FA] leading-snug">
                {detailListing.title}
              </h2>

              <div className="mt-1.5 font-display text-[22px] font-extrabold text-[#D98A1C] tabular-nums">
                {formatPkr(detailListing.pricePkr)}
              </div>

              <div className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                <MapPin className="w-4 h-4 text-[#0E95B8]" />
                <span>{detailListing.location}</span>
                <span>•</span>
                <span>{formatRelativeTime(detailListing.createdAt)}</span>
              </div>

              <div className="mt-4 pt-4 border-t border-[#E2E6F0]/75 dark:border-white/10">
                <h3 className="text-[12px] font-bold uppercase tracking-wider text-[#5C6478] dark:text-[#A6AEC4] mb-1.5">
                  Description
                </h3>
                <p className="text-[13.5px] leading-relaxed text-[#252A3A] dark:text-[#E2E6F2] whitespace-pre-wrap">
                  {detailListing.description}
                </p>
              </div>

              {/* Seller Card — clickable to Seller's REAL Profile */}
              <div className="mt-4 p-3 rounded-2xl bg-white/65 dark:bg-white/5 border border-white/85 dark:border-white/10 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const uid = detailListing.sellerId;
                    setDetailListing(null);
                    onOpenProfile(uid);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                >
                  {detailListing.sellerAvatar ? (
                    <img
                      src={detailListing.sellerAvatar}
                      alt={detailListing.sellerName}
                      className="w-10 h-10 rounded-full object-cover ring-2 ring-white dark:ring-white/15"
                    />
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#EAF2F7] to-[#E6F4F0] text-[#243242] font-bold text-sm flex items-center justify-center shrink-0">
                      {detailListing.sellerName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-[13.5px] font-bold text-[#181B26] dark:text-white truncate group-hover:text-[#0E8FA8]">
                        {detailListing.sellerName}
                      </span>
                      {detailListing.sellerVerified && (
                        <VerifiedBadge variant="verified" size="xs" />
                      )}
                    </div>
                    <span className="text-[11.5px] text-[#5C6478] dark:text-[#A6AEC4]">
                      View seller profile
                    </span>
                  </div>
                </button>
              </div>

              {/* Actions */}
              <div className="mt-auto pt-4 flex flex-col gap-2">
                {firebaseUser?.uid === detailListing.sellerId || isAdmin ? (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => openEditComposer(detailListing)}
                      className="py-2.5 rounded-xl cb-chrome-btn text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSold(detailListing)}
                      className="py-2.5 rounded-xl cb-chrome-btn text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {detailListing.status === 'sold' ? 'Relist' : 'Sold'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(detailListing)}
                      className="py-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-rose-500/20"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!firebaseUser) {
                          onRequireAuth();
                          return;
                        }
                        const sellerId = detailListing.sellerId;
                        const sellerName = detailListing.sellerName;
                        setDetailListing(null);
                        onMessageSeller(sellerId, sellerName);
                      }}
                      className="flex-1 py-2.5 rounded-2xl cb-btn-primary text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Contact Seller
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(detailListing.id)}
                      className={`px-4 py-2.5 rounded-2xl cb-chrome-btn text-[13px] inline-flex items-center gap-1.5 cursor-pointer ${
                        favoriteIds.has(detailListing.id) ? 'text-rose-600 dark:text-rose-400' : ''
                      }`}
                    >
                      <Heart
                        className="w-4 h-4"
                        fill={favoriteIds.has(detailListing.id) ? 'currentColor' : 'none'}
                      />
                      {favoriteIds.has(detailListing.id) ? 'Saved' : 'Save'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Listing Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-2 sm:p-5 bg-black/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitListing}
            className="cb-chrome-card cb-modal-in w-full max-w-xl max-h-[92dvh] rounded-[28px] overflow-hidden flex flex-col"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/70 dark:border-white/10">
              <h2 className="font-display text-[17px] font-extrabold text-[#181B26] dark:text-[#F2F4FA]">
                {editingListing ? 'Edit Listing' : 'Create Marketplace Listing'}
              </h2>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Images */}
              <div>
                <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-2">
                  Product Photos ({imageUrls.length}/4)
                </label>
                <div className="flex flex-wrap gap-2.5">
                  {imageUrls.map((url, idx) => (
                    <div key={idx} className="relative w-20 h-20 rounded-2xl overflow-hidden border border-white/85 shadow-sm">
                      <img src={url} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 text-white force-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {imageUrls.length < 4 && (
                    <>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadingImg}
                        className="w-20 h-20 rounded-2xl cb-chrome-btn flex flex-col items-center justify-center gap-1 text-[10.5px] cursor-pointer"
                      >
                        <ImageIcon className="w-5 h-5 text-[#0E95B8]" />
                        {uploadingImg ? '...' : 'Upload'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCameraOpen(true)}
                        className="w-20 h-20 rounded-2xl cb-chrome-btn flex flex-col items-center justify-center gap-1 text-[10.5px] cursor-pointer"
                      >
                        <Camera className="w-5 h-5 text-[#129E86]" />
                        Camera
                      </button>
                    </>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={handleImagePick}
                />
              </div>

              <div>
                <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                  Product Name
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. iPhone 14 Pro 256GB PTA Approved"
                  className="cb-input w-full px-3.5 py-2.5 text-[13.5px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                    Price (PKR)
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="e.g. 245000"
                    className="cb-input w-full px-3.5 py-2.5 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MarketCategory)}
                    className="cb-input w-full px-3.5 py-2.5 text-[13.5px]"
                  >
                    {CATEGORIES.filter((c) => c.value !== 'All').map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                    Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as MarketCondition)}
                    className="cb-input w-full px-3.5 py-2.5 text-[13.5px]"
                  >
                    <option value="new">Brand New</option>
                    <option value="like_new">Like New</option>
                    <option value="used">Used</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                    Location / City
                  </label>
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    maxLength={80}
                    placeholder="e.g. Lahore, Gulberg"
                    className="cb-input w-full px-3.5 py-2.5 text-[13.5px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-bold text-[#3E4559] dark:text-[#C5CCE0] mb-1">
                  Description
                </label>
                <textarea
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={1500}
                  placeholder="Share condition, specs, warranty, or delivery details..."
                  className="cb-input w-full px-3.5 py-2.5 text-[13.5px] resize-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-white/70 dark:border-white/10 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-4 py-2.5 rounded-2xl cb-chrome-btn text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-2xl cb-btn-primary text-[13px] cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Publishing...' : editingListing ? 'Save Changes' : 'Publish Listing'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <div className="cb-chrome-card cb-modal-in w-full max-w-sm rounded-[24px] p-5 space-y-4">
            <h3 className="font-display text-[17px] font-extrabold text-[#181B26] dark:text-white">
              Delete this listing?
            </h3>
            <p className="text-[13px] text-[#5C6478] dark:text-[#A6AEC4]">
              "{deleteTarget.title}" will be permanently removed from Cashbook Market.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl cb-chrome-btn text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white force-white text-[13px] font-semibold cursor-pointer hover:bg-rose-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Camera Modal for Product Photos */}
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        mode="photo"
        title="Snap Product Photo"
        initialFacing="environment"
        onCapturePhoto={handleCameraPhoto}
      />
    </section>
  );
}
