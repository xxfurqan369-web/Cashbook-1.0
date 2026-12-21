import { useState } from 'react';
import {
  Home,
  Clapperboard,
  Users,
  Store,
  Trophy,
  Bell,
  User,
  LayoutGrid,
  MessageCircle,
  X,
} from 'lucide-react';
import type { AppView } from '../types';

interface BottomNavProps {
  activeView: AppView;
  onNavigate: (view: AppView, sectionId?: string) => void;
  unreadNotifications?: number;
  incomingRequests?: number;
  unreadMessages?: number;
  isAuthenticated: boolean;
  userAvatarUrl?: string;
}

interface NavTabItem {
  id: string;
  label: string;
  view: AppView;
  sectionId?: string;
  icon: typeof Home;
  active: boolean;
  color: string;
  softBg: string;
  badge?: number;
  avatar?: string;
}

export function BottomNav({
  activeView,
  onNavigate,
  unreadNotifications = 0,
  incomingRequests = 0,
  unreadMessages = 0,
  isAuthenticated,
  userAvatarUrl,
}: BottomNavProps) {
  const [bouncingId, setBouncingId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const tabs: NavTabItem[] = [
    {
      id: 'home',
      label: 'Home',
      view: 'home',
      sectionId: 'top',
      icon: Home,
      active: activeView === 'home',
      color: '#0E8FA8',
      softBg: 'rgba(14, 143, 168, 0.11)',
    },
    {
      id: 'reels',
      label: 'Reels',
      view: 'reels',
      icon: Clapperboard,
      active: activeView === 'reels',
      color: '#D94E6A',
      softBg: 'rgba(217, 78, 106, 0.11)',
    },
    {
      id: 'friends',
      label: 'Friends',
      view: 'social',
      sectionId: 'members',
      icon: Users,
      active: activeView === 'social',
      color: '#129E86',
      softBg: 'rgba(18, 158, 134, 0.11)',
      badge: incomingRequests,
    },
    {
      id: 'market',
      label: 'Market',
      view: 'market',
      icon: Store,
      active: activeView === 'market',
      color: '#C98622',
      softBg: 'rgba(201, 134, 34, 0.12)',
    },
    {
      id: 'prizes',
      label: 'Prizes',
      view: 'prizes',
      icon: Trophy,
      active: activeView === 'prizes',
      color: '#D4922A',
      softBg: 'rgba(212, 146, 42, 0.12)',
    },
    {
      id: 'notifications',
      label: 'Alerts',
      view: 'notifications',
      icon: Bell,
      active: activeView === 'notifications',
      color: '#4F6B88',
      softBg: 'rgba(79, 107, 136, 0.11)',
      badge: unreadNotifications,
    },
    {
      id: 'profile',
      label: 'Profile',
      view: isAuthenticated ? 'dashboard' : 'auth',
      icon: User,
      active:
        activeView === 'dashboard' ||
        activeView === 'auth' ||
        activeView === 'admin' ||
        activeView === 'profile',
      color: '#394150',
      softBg: 'rgba(57, 65, 80, 0.10)',
      avatar: isAuthenticated ? userAvatarUrl : undefined,
    },
  ];

  // Compact mobile set keeps ≥48px crisp touch targets while More reveals Prizes, Alerts, Profile & Messages
  const mobilePrimaryIds = new Set(['home', 'reels', 'friends', 'market', 'notifications']);
  const mobilePrimary = tabs.filter((t) => mobilePrimaryIds.has(t.id));
  const moreActive =
    activeView === 'prizes' ||
    activeView === 'dashboard' ||
    activeView === 'auth' ||
    activeView === 'admin' ||
    activeView === 'profile' ||
    activeView === 'messages';

  const handlePress = (tab: NavTabItem) => {
    setBouncingId(tab.id);
    window.setTimeout(() => setBouncingId((prev) => (prev === tab.id ? null : prev)), 280);
    setMoreOpen(false);
    onNavigate(tab.view, tab.sectionId);
  };

  return (
    <>
      {/* Mobile "More" Frosted Glass Sheet */}
      {moreOpen && (
        <div
          className="sm:hidden fixed inset-0 z-40 bg-black/25 backdrop-blur-sm"
          onClick={() => setMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cb-popover cb-sheet-up fixed bottom-[5.4rem] inset-x-3 rounded-[26px] p-3"
          >
            <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-[#E2E6F0]/70 dark:border-white/10">
              <span className="text-[12px] font-bold uppercase tracking-wider text-[#5C6478] dark:text-[#A6AEC4]">
                More
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  label: 'Prizes',
                  icon: Trophy,
                  color: '#D4922A',
                  softBg: 'rgba(212, 146, 42, 0.12)',
                  onClick: () => {
                    setMoreOpen(false);
                    onNavigate('prizes');
                  },
                },
                {
                  label: 'Messages',
                  icon: MessageCircle,
                  color: '#0E8FA8',
                  softBg: 'rgba(14, 143, 168, 0.12)',
                  badge: unreadMessages,
                  onClick: () => {
                    setMoreOpen(false);
                    onNavigate('messages');
                  },
                },
                {
                  label: 'Profile',
                  icon: User,
                  color: '#394150',
                  softBg: 'rgba(57, 65, 80, 0.10)',
                  avatar: isAuthenticated ? userAvatarUrl : undefined,
                  onClick: () => {
                    setMoreOpen(false);
                    onNavigate(isAuthenticated ? 'dashboard' : 'auth');
                  },
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl bg-white/55 dark:bg-white/5 border border-white/80 dark:border-white/10 cursor-pointer active:scale-95 transition-transform"
                  >
                    <span
                      className="relative w-10 h-10 rounded-2xl flex items-center justify-center"
                      style={{ background: item.softBg, color: item.color }}
                    >
                      {item.avatar ? (
                        <img
                          src={item.avatar}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover ring-2 ring-white"
                        />
                      ) : (
                        <Icon className="w-5 h-5" strokeWidth={2.1} />
                      )}
                      {item.badge && item.badge > 0 ? (
                        <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white force-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white">
                          {item.badge > 9 ? '9+' : item.badge}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[11.5px] font-semibold text-[#181B26] dark:text-[#F2F4FA]">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Glacier Glass Dock */}
      <nav
        aria-label="Primary bottom navigation"
        className="fixed bottom-safe-dock inset-x-2.5 sm:inset-x-4 z-40 pointer-events-none"
      >
        {/* Desktop & Tablet: All 7 colorful sections cleanly spaced */}
        <div className="hidden sm:grid grid-cols-7 max-w-2xl mx-auto cb-float-dock rounded-[28px] p-1.5 gap-1 pointer-events-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isBouncing = bouncingId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handlePress(tab)}
                aria-label={tab.label === 'Alerts' ? 'Notifications' : tab.label}
                aria-current={tab.active ? 'page' : undefined}
                className="relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-[20px] cursor-pointer transition-all duration-200 min-h-[52px] active:scale-95"
                style={{
                  background: tab.active ? tab.softBg : 'transparent',
                }}
              >
                <span className={`relative ${isBouncing ? 'cb-nav-bounce' : ''}`}>
                  {tab.avatar ? (
                    <img
                      src={tab.avatar}
                      alt=""
                      className="w-[24px] h-[24px] rounded-full object-cover transition-all"
                      style={{
                        boxShadow: tab.active
                          ? `0 0 0 2px ${tab.color}`
                          : '0 0 0 1px rgba(164,174,200,0.6)',
                      }}
                    />
                  ) : (
                    <Icon
                      className="w-[21px] h-[21px] transition-colors"
                      style={{ color: tab.active ? tab.color : undefined }}
                      strokeWidth={tab.active ? 2.4 : 1.9}
                    />
                  )}
                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white force-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#1C202E]">
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`text-[10.5px] leading-tight whitespace-nowrap ${
                    tab.active ? 'font-bold' : 'font-medium text-[#5C6478] dark:text-[#A6AEC4]'
                  }`}
                  style={{ color: tab.active ? tab.color : undefined }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mobile: 5 crisp icons + More drawer button (zero crowding) */}
        <div className="sm:hidden grid grid-cols-6 max-w-md mx-auto cb-float-dock rounded-[26px] p-1 gap-0.5 pointer-events-auto">
          {mobilePrimary.map((tab) => {
            const Icon = tab.icon;
            const isBouncing = bouncingId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handlePress(tab)}
                aria-label={tab.label === 'Alerts' ? 'Notifications' : tab.label}
                aria-current={tab.active ? 'page' : undefined}
                className="relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-[19px] cursor-pointer transition-all min-h-[50px] active:scale-95"
                style={{
                  background: tab.active ? tab.softBg : 'transparent',
                }}
              >
                <span className={`relative ${isBouncing ? 'cb-nav-bounce' : ''}`}>
                  <Icon
                    className="w-[20px] h-[20px]"
                    style={{ color: tab.active ? tab.color : undefined }}
                    strokeWidth={tab.active ? 2.4 : 1.9}
                  />
                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-600 text-white force-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#1C202E]">
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`text-[9.5px] leading-tight whitespace-nowrap ${
                    tab.active ? 'font-bold' : 'font-medium text-[#5C6478] dark:text-[#A6AEC4]'
                  }`}
                  style={{ color: tab.active ? tab.color : undefined }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((p) => !p)}
            aria-label="More destinations"
            className="relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-[19px] cursor-pointer transition-all min-h-[50px] active:scale-95"
            style={{
              background: moreActive || moreOpen ? 'rgba(14, 143, 168, 0.11)' : 'transparent',
            }}
          >
            <span className="relative">
              {isAuthenticated && userAvatarUrl && !moreOpen ? (
                <img
                  src={userAvatarUrl}
                  alt=""
                  className="w-[20px] h-[20px] rounded-full object-cover ring-1 ring-[#C2CBE0]"
                />
              ) : (
                <LayoutGrid
                  className="w-[20px] h-[20px]"
                  style={{ color: moreActive || moreOpen ? '#0E8FA8' : undefined }}
                  strokeWidth={moreActive || moreOpen ? 2.4 : 1.9}
                />
              )}
              {unreadMessages > 0 && (
                <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-600 text-white force-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#1C202E]">
                  {unreadMessages > 9 ? '9+' : unreadMessages}
                </span>
              )}
            </span>
            <span
              className={`text-[9.5px] leading-tight whitespace-nowrap ${
                moreActive || moreOpen
                  ? 'font-bold text-[#0E8FA8]'
                  : 'font-medium text-[#5E6673] dark:text-[#A6B0BE]'
              }`}
            >
              More
            </span>
          </button>
        </div>
      </nav>
    </>
  );
}
