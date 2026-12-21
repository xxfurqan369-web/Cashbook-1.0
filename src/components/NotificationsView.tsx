import {
  AlertCircle,
  Award,
  Bell,
  CheckCheck,
  Heart,
  LogIn,
  MessageCircle,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { formatRelativeTime } from '../lib/media';
import type { AppView, NotificationItem } from '../types';

interface NotificationsViewProps {
  isAuthenticated: boolean;
  notifications: NotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

function getNotifBadge(type: NotificationItem['type']) {
  if (type === 'social') {
    return {
      icon: UserPlus,
      bg: 'bg-[#0E8FA8]',
      target: { view: 'social' as AppView, sectionId: 'members' },
    };
  }
  if (type === 'message') {
    return {
      icon: MessageCircle,
      bg: 'bg-[#129E86]',
      target: { view: 'messages' as AppView },
    };
  }
  if (type === 'prize' || type === 'winner') {
    return {
      icon: Award,
      bg: 'bg-[#C98622]',
      target: { view: 'prizes' as AppView },
    };
  }
  if (type === 'compliance') {
    return {
      icon: AlertCircle,
      bg: 'bg-[#D94E6A]',
      target: { view: 'policies' as AppView, sectionId: 'regulatory' },
    };
  }
  if (type === 'account' || type === 'monetization' || type === 'payment') {
    return {
      icon: ShieldCheck,
      bg: 'bg-[#4F6B88]',
      target: { view: 'dashboard' as AppView },
    };
  }
  return {
    icon: Heart,
    bg: 'bg-[#D94E6A]',
    target: { view: 'home' as AppView, sectionId: 'top' },
  };
}

export function NotificationsView({
  isAuthenticated,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: NotificationsViewProps) {
  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 cb-fade-in">
        <div className="cb-card p-8 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center">
            <Bell className="w-8 h-8 text-[#0E8FA8] dark:text-[#7DD3FC]" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              Notifications
            </h1>
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
              Log in to see friend requests, post reactions, comments, messages, and prize updates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('auth', 'login')}
            className="cb-btn-primary inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-sm cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Log In</span>
          </button>
        </div>
      </div>
    );
  }

  const renderRow = (n: NotificationItem) => {
    const meta = getNotifBadge(n.type);
    const Icon = meta.icon;
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => {
          if (!n.read) onMarkRead(n.id);
          onNavigate(meta.target.view, meta.target.sectionId);
        }}
        className={`w-full px-4 py-3.5 flex items-start gap-3.5 text-left transition-colors cursor-pointer ${
          n.read
            ? 'hover:bg-[#F4F6F9] dark:hover:bg-[#3A3B3C]'
            : 'bg-[#E8F4F8]/65 dark:bg-[#0E8FA8]/14 hover:bg-[#E8F4F8] dark:hover:bg-[#0E8FA8]/20'
        }`}
      >
        <div className="relative shrink-0">
          <span className="w-12 h-12 rounded-full bg-[#F4F6F9] dark:bg-[#3A3B3C] border border-black/[0.06] dark:border-[#4E4F50] flex items-center justify-center">
            <Bell className="w-5 h-5 text-[#5E6673] dark:text-[#B0B3B8]" />
          </span>
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full ${meta.bg} text-white force-white ring-2 ring-white dark:ring-[#242526] flex items-center justify-center`}
          >
            <Icon className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-semibold text-[#111318] dark:text-[#E4E6EB] leading-snug">
            {n.title}
          </p>
          <p className="text-xs text-[#5E6673] dark:text-[#B0B3B8] leading-relaxed">
            {n.message}
          </p>
          <p
            className={`text-[11px] font-medium pt-0.5 ${
              n.read ? 'text-[#5E6673] dark:text-[#B0B3B8]' : 'text-[#0E8FA8] dark:text-[#7DD3FC]'
            }`}
          >
            {formatRelativeTime(n.createdAt)}
          </p>
        </div>

        {!n.read && (
          <span className="w-2.5 h-2.5 rounded-full bg-[#0E8FA8] dark:bg-[#7DD3FC] shrink-0 mt-3" />
        )}
      </button>
    );
  };

  return (
    <div className="max-w-2xl mx-auto px-0 sm:px-4 py-0 sm:py-5 cb-fade-in">
      <div className="cb-chrome-card sm:rounded-[24px] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-extrabold text-[#111318] dark:text-[#E4E6EB]">
            Notifications
          </h1>
          {unread.length > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC] hover:bg-[#DCEEF4] cursor-pointer transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#F4F6F9] dark:bg-[#3A3B3C] flex items-center justify-center">
              <Bell className="w-7 h-7 text-[#5E6673] dark:text-[#B0B3B8]" />
            </div>
            <p className="text-base font-bold text-[#111318] dark:text-[#E4E6EB]">
              You&apos;re all caught up
            </p>
            <p className="text-xs text-[#5E6673] dark:text-[#B0B3B8]">
              New likes, comments, friend requests, and prize alerts will appear here.
            </p>
          </div>
        ) : (
          <div>
            {unread.length > 0 && (
              <div>
                <p className="px-4 pt-3 pb-1.5 text-sm font-bold text-[#111318] dark:text-[#E4E6EB]">
                  New
                </p>
                <div className="divide-y divide-black/[0.05] dark:divide-white/10">
                  {unread.map(renderRow)}
                </div>
              </div>
            )}

            {read.length > 0 && (
              <div>
                <p className="px-4 pt-4 pb-1.5 text-sm font-bold text-[#111318] dark:text-[#E4E6EB]">
                  Earlier
                </p>
                <div className="divide-y divide-black/[0.05] dark:divide-white/10">
                  {read.map(renderRow)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
