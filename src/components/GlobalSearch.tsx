import { useEffect, useRef, useState } from 'react';
import {
  Search,
  X,
  UserPlus,
  MessageCircle,
  FileText,
  Users,
  Loader2,
  LogIn,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { VerifiedBadge } from './VerifiedBadge';
import type { AppView, PublicProfile, SocialPost } from '../types';

interface GlobalSearchProps {
  isAuthenticated: boolean;
  currentUid?: string;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onStartMessage?: (peer: PublicProfile) => void;
  onOpenProfile?: (uid: string) => void;
}

export function GlobalSearch({
  isAuthenticated,
  currentUid,
  onNavigate,
  onStartMessage,
  onOpenProfile,
}: GlobalSearchProps) {
  const [queryText, setQueryText] = useState('');
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'people' | 'posts'>('all');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const ensureSearchData = async () => {
    if (loadedOnce) return;
    setLoading(true);
    try {
      const promises: Promise<void>[] = [];
      if (isAuthenticated) {
        promises.push(
          getDocs(query(collection(db, 'public_profiles'), limit(60)))
            .then((snap) => {
              setProfiles(
                snap.docs
                  .map((d) => ({ ...(d.data() as PublicProfile), uid: d.id }))
                  .filter((p) => p.profileVisibility !== 'private' || p.uid === currentUid)
              );
            })
            .catch(() => {})
        );
      }
      promises.push(
        getDocs(query(collection(db, 'social_posts'), orderBy('createdAt', 'desc'), limit(40)))
          .then((snap) => {
            setPosts(
              snap.docs
                .map((d) => ({ ...(d.data() as Omit<SocialPost, 'id'>), id: d.id }))
                .filter((p) => p.status === 'active' && p.visibility === 'public')
            );
          })
          .catch(() => {})
      );
      await Promise.all(promises);
      setLoadedOnce(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoadedOnce(false);
  }, [isAuthenticated, currentUid]);

  const term = queryText.trim().toLowerCase();
  const matchedProfiles = term
    ? profiles.filter(
        (p) =>
          p.uid !== currentUid &&
          (p.displayName.toLowerCase().includes(term) ||
            (p.handle || '').toLowerCase().includes(term) ||
            (p.city || '').toLowerCase().includes(term))
      )
    : profiles.filter((p) => p.uid !== currentUid).slice(0, 4);

  const matchedPosts = term
    ? posts.filter(
        (p) =>
          p.content.toLowerCase().includes(term) ||
          p.authorName.toLowerCase().includes(term)
      )
    : [];

  const showPeople = filterTab === 'all' || filterTab === 'people';
  const showPosts = filterTab === 'all' || filterTab === 'posts';

  const renderResults = (closeAfter: () => void) => (
    <div className="p-2 max-h-[68vh] overflow-y-auto space-y-2">
      <div className="flex items-center gap-1.5 px-1 pt-0.5 pb-1 border-b border-[#E4E6EB] dark:border-[#3E4042]">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'people', label: 'People' },
            { id: 'posts', label: 'Posts' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterTab(t.id)}
            className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
              filterTab === t.id
                ? 'bg-[#EEF6F9] text-[#0E8FA8] dark:bg-[#0E8FA8]/20 dark:text-[#63C8DC]'
                : 'text-[#5E6673] dark:text-[#A6B0BE] hover:bg-[#F2F4F8] dark:hover:bg-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#5E6673] dark:text-[#A6B0BE]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0E8FA8]" />
          Searching Cashbook...
        </div>
      )}

      {!loading && showPeople && isAuthenticated && matchedProfiles.length > 0 && (
        <div>
          <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8]">
            {term ? 'People' : 'Suggested People'}
          </p>
          <div className="space-y-0.5">
            {matchedProfiles.slice(0, 5).map((person) => (
              <div
                key={person.uid}
                className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    closeAfter();
                    if (onOpenProfile) {
                      onOpenProfile(person.uid);
                    } else {
                      onNavigate('profile', person.uid);
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  {person.avatarUrl ? (
                    <img
                      src={person.avatarUrl}
                      alt={person.displayName}
                      className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/80 dark:border-white/15"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#EEF6F9] dark:bg-white/10 text-[#0E8FA8] dark:text-[#63C8DC] font-bold text-xs flex items-center justify-center shrink-0">
                      {person.displayName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-sm font-semibold text-[#111318] dark:text-[#F4F6F9] truncate">
                      <span className="truncate">{person.displayName}</span>
                      {(person.isVerifiedMember || person.isOfficial) && (
                        <VerifiedBadge variant={person.isOfficial ? 'official' : 'verified'} size="xs" />
                      )}
                    </div>
                    <p className="text-[11px] text-[#5C6478] dark:text-[#A6AEC4] truncate">
                      @{person.handle}
                      {person.city ? ` · ${person.city}` : ''}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {onStartMessage && person.messagePrivacy !== 'nobody' && (
                    <button
                      type="button"
                      onClick={() => {
                        closeAfter();
                        onStartMessage(person);
                      }}
                      title="Send message"
                      className="w-8 h-8 rounded-full bg-[#E6F6FC] hover:bg-[#D5EEF8] dark:bg-[#0E95B8]/20 text-[#0E95B8] dark:text-[#66D1EA] flex items-center justify-center cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeAfter();
                      if (onOpenProfile) {
                        onOpenProfile(person.uid);
                      } else {
                        onNavigate('profile', person.uid);
                      }
                    }}
                    title="View profile"
                    className="w-8 h-8 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-[#14A38B]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && showPosts && matchedPosts.length > 0 && (
        <div className={`${showPeople && matchedProfiles.length > 0 ? 'pt-1 border-t border-[#E4E6EB] dark:border-[#3E4042]' : ''}`}>
          <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8]">
            Public Posts
          </p>
          <div className="space-y-0.5">
            {matchedPosts.slice(0, 4).map((post) => (
              <button
                key={post.id}
                type="button"
                onClick={() => {
                  closeAfter();
                  if (onOpenProfile) {
                    onOpenProfile(post.authorId);
                  } else {
                    onNavigate('home', 'top');
                  }
                }}
                className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/60 dark:hover:bg-white/10 text-left cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-[#F2F4F9] dark:bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
                  <FileText className="w-4 h-4 text-[#5C6478] dark:text-[#A6AEC4]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#181B26] dark:text-[#F2F4FA] truncate">
                    {post.authorName}
                  </p>
                  <p className="text-xs text-[#5C6478] dark:text-[#A6AEC4] line-clamp-2">
                    {post.content || 'Shared media post'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && !isAuthenticated && (
        <button
          type="button"
          onClick={() => {
            closeAfter();
            onNavigate('auth', 'login');
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 text-[#0E8FA8] dark:text-[#63C8DC] text-xs font-semibold hover:bg-[#E2F0F6] cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          Sign in to search members, usernames &amp; friends
        </button>
      )}

      {!loading &&
        ((filterTab === 'all' && term && matchedProfiles.length === 0 && matchedPosts.length === 0) ||
          (filterTab === 'people' && matchedProfiles.length === 0 && isAuthenticated) ||
          (filterTab === 'posts' && matchedPosts.length === 0)) && (
        <div className="py-5 text-center space-y-1">
          <Users className="w-6 h-6 mx-auto text-[#65676B] dark:text-[#B0B3B8]" />
          <p className="text-xs font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
            {term ? `No results for “${queryText.trim()}”` : 'Type to search Cashbook'}
          </p>
          <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
            Try searching by full name, @username, city, or post keyword.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div ref={containerRef} className="relative flex items-center">
      {/* Desktop Pill Search */}
      <div className="hidden lg:flex items-center relative w-60 xl:w-72">
        <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={queryText}
          onFocus={() => {
            setOpen(true);
            void ensureSearchData();
          }}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder="Search Cashbook"
          aria-label="Search people, usernames, and posts"
          className="cb-input w-full h-10 pl-10 pr-8 rounded-full text-[13px]"
        />
        {queryText && (
          <button
            type="button"
            onClick={() => setQueryText('')}
            aria-label="Clear search"
            className="absolute right-2.5 w-5 h-5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5C6478] dark:text-[#A6AEC4] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {open && (
          <div className="cb-popover cb-modal-in absolute left-0 top-12 w-[340px] rounded-2xl overflow-hidden z-50">
            {renderResults(() => setOpen(false))}
          </div>
        )}
      </div>

      {/* Tablet/Mobile Search Button */}
      <button
        type="button"
        onClick={() => {
          setMobileOpen(true);
          void ensureSearchData();
        }}
        aria-label="Search Cashbook"
        className="lg:hidden w-9 h-9 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
      >
        <Search className="w-[18px] h-[18px] text-[#5C6478] dark:text-[#E2E6F2]" />
      </button>

      {/* Mobile Full-Width Search Modal */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/40 backdrop-blur-xs flex flex-col">
          <div className="bg-white dark:bg-[#242526] border-b border-[#E4E6EB] dark:border-[#3E4042] px-3 py-2.5 flex items-center gap-2 cb-fade-in">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                autoFocus
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search people, @username, or posts"
                className="w-full h-10 pl-10 pr-8 rounded-full bg-[#F2F4F8] dark:bg-white/10 text-sm text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#788291] dark:placeholder:text-[#9CA7B8] focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/25"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => setQueryText('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5E6673] dark:text-[#A6B0BE]"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="px-2.5 py-2 text-xs font-semibold text-[#0E8FA8] dark:text-[#63C8DC] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="bg-white dark:bg-[#242526] shadow-xl">
            {renderResults(() => setMobileOpen(false))}
          </div>
          <div className="flex-1" onClick={() => setMobileOpen(false)} />
        </div>
      )}
    </div>
  );
}
