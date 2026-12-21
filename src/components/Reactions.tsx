import { useState } from 'react';
import type { ReactionType } from '../types';

export interface ReactionMeta {
  id: ReactionType;
  label: string;
  textClass: string;
  ringBg: string;
}

export const REACTION_LIST: ReactionMeta[] = [
  {
    id: 'like',
    label: 'Like',
    textClass: 'text-[#0E8FA8] dark:text-[#5AC8DD]',
    ringBg: '#0E8FA8',
  },
  {
    id: 'love',
    label: 'Love',
    textClass: 'text-[#E13B5C] dark:text-[#FF6B8A]',
    ringBg: '#E13B5C',
  },
  {
    id: 'haha',
    label: 'Haha',
    textClass: 'text-[#C98622] dark:text-[#F4B951]',
    ringBg: '#F7B733',
  },
  {
    id: 'wow',
    label: 'Wow',
    textClass: 'text-[#C98622] dark:text-[#F4B951]',
    ringBg: '#F7B733',
  },
  {
    id: 'sad',
    label: 'Sad',
    textClass: 'text-[#4C7AA8] dark:text-[#7BB0E0]',
    ringBg: '#5B9BD5',
  },
  {
    id: 'angry',
    label: 'Angry',
    textClass: 'text-[#D85A26] dark:text-[#F58052]',
    ringBg: '#E85D2A',
  },
];

export function getReactionMeta(type: ReactionType): ReactionMeta {
  return REACTION_LIST.find((r) => r.id === type) || REACTION_LIST[0];
}

interface ReactionIconProps {
  type: ReactionType;
  size?: number;
  className?: string;
}

/**
 * High-resolution layered-gradient SVG artwork for all 6 Cashbook reactions.
 * Crisp at every screen density with zero OS emoji rendering inconsistency.
 */
export function ReactionIcon({ type, size = 24, className = '' }: ReactionIconProps) {
  const uid = `rx-${type}`;

  if (type === 'like') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        className={`shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}-bg`} cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor="#3CC8E0" />
            <stop offset="60%" stopColor="#0E8FA8" />
            <stop offset="100%" stopColor="#096B7F" />
          </radialGradient>
          <linearGradient id={`${uid}-hand`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E1F4F8" />
          </linearGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${uid}-bg)`} />
        <path
          d="M14 22.5h4.2V34H14a2 2 0 0 1-2-2v-7.5a2 2 0 0 1 2-2Z"
          fill={`url(#${uid}-hand)`}
        />
        <path
          d="M20.4 33.8V21.7l4.3-8.1c.6-1.1 2-1.4 3-.8.9.5 1.3 1.5 1 2.6l-1.2 4.7h6.6c1.8 0 3.1 1.7 2.6 3.5l-2 7.5c-.4 1.6-1.8 2.7-3.4 2.7H20.4Z"
          fill={`url(#${uid}-hand)`}
        />
        <ellipse cx="18" cy="12" rx="9" ry="4.5" fill="white" fillOpacity="0.18" />
      </svg>
    );
  }

  if (type === 'love') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        className={`shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}-bg`} cx="35%" cy="22%" r="78%">
            <stop offset="0%" stopColor="#FF7291" />
            <stop offset="55%" stopColor="#E8365D" />
            <stop offset="100%" stopColor="#B81D40" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${uid}-bg)`} />
        <path
          d="M24 35.6c-.5 0-1-.2-1.4-.5C16.2 30.1 12 26.2 12 20.9c0-4 3-7 6.8-7 2.2 0 4.2 1 5.2 2.7 1-1.7 3-2.7 5.2-2.7 3.8 0 6.8 3 6.8 7 0 5.3-4.2 9.2-10.6 14.2-.4.3-.9.5-1.4.5Z"
          fill="#FFFFFF"
        />
        <ellipse cx="18" cy="11.5" rx="9" ry="4.2" fill="white" fillOpacity="0.2" />
      </svg>
    );
  }

  if (type === 'haha') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        className={`shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}-face`} cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFE97D" />
            <stop offset="55%" stopColor="#FFC93C" />
            <stop offset="100%" stopColor="#E59819" />
          </radialGradient>
          <linearGradient id={`${uid}-mouth`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#5C2D0C" />
            <stop offset="100%" stopColor="#3B1A06" />
          </linearGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${uid}-face)`} />
        <ellipse cx="18" cy="12" rx="10" ry="4.5" fill="white" fillOpacity="0.28" />
        {/* Happy squeezed eyes */}
        <path
          d="M12.5 18.5c2.2-1.8 4.4-1.8 6.4 0M29.1 18.5c2.2-1.8 4.4-1.8 6.4 0"
          stroke="#4A250A"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Joyful laughing mouth */}
        <path
          d="M12.5 24.5h23c-.8 7.6-5.5 12.2-11.5 12.2S13.3 32.1 12.5 24.5Z"
          fill={`url(#${uid}-mouth)`}
        />
        <path
          d="M15.8 32.5c2-2.2 4.8-3.4 8.2-3.4s6.2 1.2 8.2 3.4c-2.1 2.7-4.9 4.2-8.2 4.2s-6.1-1.5-8.2-4.2Z"
          fill="#FF5C75"
        />
        <path d="M13.8 24.5h20.4l-.6 2.8H14.4l-.6-2.8Z" fill="#FFFFFF" />
        {/* Side laugh teardrops */}
        <path d="M9.5 22c-2.6 1.8-4.1 4.2-3.2 5.6.9 1.4 3.4.5 5.4-1.6l-2.2-4Z" fill="#4FC3F7" />
        <path d="M38.5 22c2.6 1.8 4.1 4.2 3.2 5.6-.9 1.4-3.4.5-5.4-1.6l2.2-4Z" fill="#4FC3F7" />
      </svg>
    );
  }

  if (type === 'wow') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        className={`shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}-face`} cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFE97D" />
            <stop offset="55%" stopColor="#FFC93C" />
            <stop offset="100%" stopColor="#E59819" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${uid}-face)`} />
        <ellipse cx="18" cy="12" rx="10" ry="4.5" fill="white" fillOpacity="0.28" />
        {/* Raised eyebrows */}
        <path
          d="M12.5 14.5c2-2.2 4.8-2.2 6.8-.4M28.7 14.1c2-1.8 4.8-1.8 6.8.4"
          stroke="#5C320E"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Surprised eyes */}
        <ellipse cx="16.5" cy="21" rx="3" ry="3.8" fill="#3B1E08" />
        <circle cx="15.6" cy="19.6" r="1.1" fill="#FFFFFF" fillOpacity="0.7" />
        <ellipse cx="31.5" cy="21" rx="3" ry="3.8" fill="#3B1E08" />
        <circle cx="30.6" cy="19.6" r="1.1" fill="#FFFFFF" fillOpacity="0.7" />
        {/* Open O mouth */}
        <ellipse cx="24" cy="32.5" rx="5.5" ry="7.2" fill="#4A2109" />
        <ellipse cx="24" cy="35.8" rx="3.4" ry="2.2" fill="#FF6B84" fillOpacity="0.55" />
      </svg>
    );
  }

  if (type === 'sad') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        className={`shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}-face`} cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFE67D" />
            <stop offset="58%" stopColor="#F8C246" />
            <stop offset="100%" stopColor="#D69422" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${uid}-face)`} />
        <ellipse cx="18" cy="12" rx="10" ry="4.5" fill="white" fillOpacity="0.25" />
        {/* Sad drooping eyebrows */}
        <path
          d="M12.5 18.8c1.9-2.2 4.3-2.6 6.2-1.8M29.3 17c1.9-.8 4.3-.4 6.2 1.8"
          stroke="#5C320E"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        {/* Eyes */}
        <circle cx="16.5" cy="23.5" r="2.8" fill="#3B1E08" />
        <circle cx="15.7" cy="22.5" r="0.9" fill="#FFFFFF" fillOpacity="0.7" />
        <circle cx="31.5" cy="23.5" r="2.8" fill="#3B1E08" />
        <circle cx="30.7" cy="22.5" r="0.9" fill="#FFFFFF" fillOpacity="0.7" />
        {/* Frown */}
        <path
          d="M16.5 34.5c2.2-3.4 4.7-4.8 7.5-4.8s5.3 1.4 7.5 4.8"
          stroke="#4A250A"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Teardrop */}
        <path
          d="M34.5 27c0 2.6-2.5 5.4-2.5 5.4s-2.5-2.8-2.5-5.4a2.5 2.5 0 0 1 5 0Z"
          fill="#38BDF8"
        />
        <circle cx="31.2" cy="26.4" r="0.8" fill="#FFFFFF" fillOpacity="0.8" />
      </svg>
    );
  }

  // angry
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={`shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-face`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#FF5232" />
          <stop offset="52%" stopColor="#FF8533" />
          <stop offset="100%" stopColor="#F5B23E" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill={`url(#${uid}-face)`} />
      <ellipse cx="18" cy="11.5" rx="10" ry="4" fill="white" fillOpacity="0.18" />
      {/* Furrowed angry brows */}
      <path
        d="M11.5 18.5 20.5 23M36.5 18.5 27.5 23"
        stroke="#3D1405"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Intense eyes */}
      <ellipse cx="16.5" cy="25.5" rx="2.8" ry="3" fill="#3D1405" />
      <ellipse cx="31.5" cy="25.5" rx="2.8" ry="3" fill="#3D1405" />
      {/* Firm grimace */}
      <path
        d="M16 35c2.2-2.2 5-3.2 8-3.2s5.8 1 8 3.2"
        stroke="#3D1405"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface ReactionStackProps {
  types?: ReactionType[];
  size?: number;
}

/**
 * Overlapping crisp SVG reaction badges used beside post/comment counts.
 */
export function ReactionStack({ types = ['like', 'love'], size = 20 }: ReactionStackProps) {
  const unique = Array.from(new Set(types)).slice(0, 3);
  return (
    <span className="inline-flex items-center -space-x-1.5 shrink-0">
      {unique.map((t, idx) => (
        <span
          key={t}
          className="inline-flex items-center justify-center rounded-full ring-[2px] ring-white dark:ring-[#1E222A] shadow-xs"
          style={{ zIndex: unique.length - idx }}
        >
          <ReactionIcon type={t} size={size} />
        </span>
      ))}
    </span>
  );
}

interface ReactionPickerBarProps {
  selected?: ReactionType | null;
  onSelect: (type: ReactionType) => void;
  className?: string;
}

/**
 * Floating Apple Liquid Glass reaction dock with animated magnification & hover labels.
 */
export function ReactionPickerBar({
  selected,
  onSelect,
  className = '',
}: ReactionPickerBarProps) {
  const [hovered, setHovered] = useState<ReactionType | null>(null);

  return (
    <div
      role="toolbar"
      aria-label="Choose a reaction"
      onClick={(e) => e.stopPropagation()}
      className={`cb-reaction-bar cb-popover flex items-center gap-1 sm:gap-1.5 px-2.5 py-2 rounded-full ${className}`}
    >
      {REACTION_LIST.map((rx) => {
        const isActive = selected === rx.id;
        const isHover = hovered === rx.id;
        return (
          <button
            key={rx.id}
            type="button"
            onClick={() => onSelect(rx.id)}
            onMouseEnter={() => setHovered(rx.id)}
            onMouseLeave={() => setHovered((curr) => (curr === rx.id ? null : curr))}
            aria-label={rx.label}
            title={rx.label}
            className={`relative flex items-center justify-center w-11 h-11 sm:w-10 sm:h-10 rounded-full cursor-pointer transition-transform duration-150 active:scale-90 ${
              isHover ? 'scale-[1.32] -translate-y-2 z-10' : isActive ? 'scale-110' : 'hover:scale-110'
            }`}
          >
            {isHover && (
              <span className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#111318]/90 text-white text-[10px] font-semibold whitespace-nowrap shadow-md pointer-events-none">
                {rx.label}
              </span>
            )}
            <ReactionIcon
              type={rx.id}
              size={34}
              className={isActive ? 'ring-2 ring-[#0E8FA8]/55 rounded-full' : ''}
            />
          </button>
        );
      })}
    </div>
  );
}
