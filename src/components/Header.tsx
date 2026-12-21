import { useEffect, useState } from 'react';
import {
  Menu,
  Plus,
  MessageCircle,
  Shield,
  LogIn,
  User as UserIcon,
  FileText,
  HelpCircle,
  LogOut,
  Users,
  Store,
  Clapperboard,
  Bookmark,
  Bell,
  X,
  Home,
} from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { BrandLogo } from './BrandLogo';
import { GlobalSearch } from './GlobalSearch';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggle } from './ThemeToggle';
import type { AppView, PublicProfile } from '../types';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenCreatePost: () => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
  userDisplayName?: string;
  userAvatarUrl?: string;
  userUid?: string;
  unreadMessages?: number;
  unreadNotifications?: number;
  onStartMessage?: (peer: PublicProfile) => void;
  onOpenProfile?: (uid: string) => void;
}

export function Header({
  activeView,
  onNavigate,
  onOpenCreatePost,
  isAuthenticated,
  isAdmin,
  userDisplayName,
  userAvatarUrl,
  userUid,
  unreadMessages = 0,
  unreadNotifications = 0,
  onStartMessage,
  onOpenProfile,
}: HeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const handleNav = (view: AppView, sectionId?: string) => {
    setDrawerOpen(false);
    onNavigate(view, sectionId);
  };

  const handleSignOut = async () => {
    setDrawerOpen(false);
    await signOut(auth);
    onNavigate('home', 'top');
  };

  const initials = (userDisplayName || 'CB')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();

  return (
    <>
      <header className="sticky top-0 z-40 cb-header">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left Zone: Hamburger Menu + Cashbook C Logo */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="w-10 h-10 -ml-1 rounded-full hover:bg-white/75 dark:hover:bg-white/10 text-[#181B26] dark:text-[#F2F4FA] flex items-center justify-center cursor-pointer transition-all active:scale-95 shrink-0"
            >
              <Menu className="w-[22px] h-[22px]" strokeWidth={2.1} />
            </button>

            <button
              type="button"
              onClick={() => handleNav('home', 'top')}
              className="cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E8FA8] shrink-0"
              aria-label="Cashbook Home"
            >
              <BrandLogo size="sm" />
            </button>
          </div>

          {/* Right Zone: Create Post (+), Search, Messenger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!isAuthenticated) {
                  handleNav('auth', 'login');
                } else {
                  onOpenCreatePost();
                }
              }}
              aria-label="Create post"
              title="Create post"
              className="w-10 h-10 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer shrink-0"
            >
              <Plus className="w-[19px] h-[19px] text-[#0E8FA8] dark:text-[#63C8DC]" strokeWidth={2.4} />
            </button>

            <GlobalSearch
              isAuthenticated={isAuthenticated}
              currentUid={userUid}
              onNavigate={onNavigate}
              onStartMessage={onStartMessage}
              onOpenProfile={onOpenProfile}
            />

            <button
              type="button"
              onClick={() => handleNav('messages')}
              aria-label="Messages"
              title="Messenger"
              className={`relative w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-all active:scale-95 shrink-0 ${
                activeView === 'messages'
                  ? 'bg-[#E6F6FC] text-[#0E95B8] border border-white/95 shadow-sm dark:bg-[#0E95B8]/20 dark:text-[#66D1EA]'
                  : 'cb-chrome-btn text-[#0E95B8] dark:text-[#66D1EA]'
              }`}
            >
              <MessageCircle className="w-[19px] h-[19px]" strokeWidth={2.1} />
              {unreadMessages > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white force-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#1C202E]">
                  {unreadMessages > 9 ? '9+' : unreadMessages}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Slide-Over Menu Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Cashbook menu"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="cb-drawer-in cb-popover w-[82vw] max-w-[320px] h-full flex flex-col overflow-hidden"
          >
            {/* Drawer Header */}
            <div className="px-4 py-3.5 border-b border-white/70 dark:border-white/10 flex items-center justify-between shrink-0">
              <BrandLogo size="sm" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="w-9 h-9 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {/* Profile Card */}
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => {
                    if (userUid && onOpenProfile) {
                      setDrawerOpen(false);
                      onOpenProfile(userUid);
                    } else {
                      handleNav('dashboard');
                    }
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/70 dark:bg-white/5 border border-white/85 dark:border-white/10 hover:bg-white/95 text-left cursor-pointer transition-all"
                >
                  {userAvatarUrl ? (
                    <img
                      src={userAvatarUrl}
                      alt={userDisplayName || 'Account'}
                      className="w-11 h-11 rounded-full object-cover border border-white shadow-sm shrink-0"
                    />
                  ) : (
                    <span className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0E8FA8] to-[#129E86] text-white force-white text-sm font-bold flex items-center justify-center shrink-0">
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">
                      {userDisplayName || 'My Profile'}
                    </p>
                    <p className="text-xs text-[#5C6478] dark:text-[#A6AEC4]">
                      See your profile
                    </p>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleNav('auth', 'login')}
                  className="cb-btn-primary w-full py-2.5 px-4 rounded-2xl text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Log In or Sign Up</span>
                </button>
              )}

              {/* Shortcuts Grid */}
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'Home', icon: Home, view: 'home' as AppView, color: '#0E8FA8' },
                  { label: 'Reels', icon: Clapperboard, view: 'reels' as AppView, color: '#D94E6A' },
                  { label: 'Friends', icon: Users, view: 'social' as AppView, sec: 'members', color: '#129E86' },
                  { label: 'Market', icon: Store, view: 'market' as AppView, color: '#C98622' },
                  { label: 'Prizes', icon: Bookmark, view: 'prizes' as AppView, color: '#D4922A' },
                  { label: 'Messages', icon: MessageCircle, view: 'messages' as AppView, color: '#0E8FA8', badge: unreadMessages },
                  { label: 'Alerts', icon: Bell, view: 'notifications' as AppView, color: '#4F6B88', badge: unreadNotifications },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => handleNav(item.view, item.sec)}
                      className="relative flex flex-col items-start gap-2 p-3 rounded-2xl bg-white/65 dark:bg-white/5 border border-white/85 dark:border-white/10 hover:bg-white/95 dark:hover:bg-white/10 text-left cursor-pointer transition-all"
                    >
                      <Icon className="w-5 h-5" style={{ color: item.color }} />
                      <span className="text-xs font-semibold">{item.label}</span>
                      {item.badge && item.badge > 0 ? (
                        <span className="absolute top-2.5 right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white force-white text-[10px] font-bold flex items-center justify-center">
                          {item.badge > 9 ? '9+' : item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Saved Posts & Admin */}
              <div className="pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042] space-y-1">
                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => handleNav('home', 'saved')}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium cursor-pointer"
                  >
                    <Bookmark className="w-4 h-4 text-[#0E8FA8]" />
                    Saved Posts
                  </button>
                )}

                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => handleNav('dashboard')}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[#F2F4F8] dark:hover:bg-white/10 text-sm font-medium cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 text-[#5E6673] dark:text-[#A6B0BE]" />
                    Account &amp; Verification
                  </button>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleNav('admin')}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/15 text-sm font-semibold text-[#0E8FA8] dark:text-[#63C8DC] cursor-pointer"
                  >
                    <Shield className="w-4 h-4" />
                    Admin Dashboard
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleNav('prizes', 'support')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8]" />
                  Support &amp; Help
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('policies', 'regulatory')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-medium cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8]" />
                  Policies &amp; Terms
                </button>
              </div>

              {/* Appearance & Install */}
              <div className="pt-2 border-t border-[#E4E6EB] dark:border-[#3E4042] flex items-center justify-between px-3 py-2">
                <span className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  Appearance
                </span>
                <ThemeToggle uid={userUid} />
              </div>

              <div className="px-2">
                <PWAInstallButton compact />
              </div>
            </div>

            {isAuthenticated && (
              <div className="p-3 border-t border-[#E4E6EB] dark:border-[#3E4042] shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-rose-50 dark:hover:bg-rose-500/15 text-sm font-semibold text-rose-600 dark:text-rose-400 cursor-pointer transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Log Out
                </button>
              </div>
            )}
          </aside>
          <div className="flex-1" />
        </div>
      )}
    </>
  );
}
