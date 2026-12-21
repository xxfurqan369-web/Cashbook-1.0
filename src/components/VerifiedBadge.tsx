import React from 'react';

interface VerifiedBadgeProps {
  /** 'official' is reserved strictly for admin-controlled official Cashbook owner accounts */
  variant?: 'verified' | 'official';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}

const SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

/**
 * Recognizable scalloped verification badge for genuinely verified accounts.
 * - `verified`: crisp glacier-sky seal for approved/verified members.
 * - `official`: refined platinum-gold seal strictly for admin-controlled official owner accounts.
 */
export function VerifiedBadge({
  variant = 'verified',
  size = 'sm',
  className = '',
  label,
}: VerifiedBadgeProps) {
  const title =
    label || (variant === 'official' ? 'Verified Official Cashbook Account' : 'Verified Member');
  const gradId = variant === 'official' ? 'cbSealOfficial' : 'cbSealVerified';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 align-middle ${className}`}
      title={title}
      aria-label={title}
      role="img"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`${SIZE_MAP[size]} drop-shadow-[0_1px_2px_rgba(15,23,42,0.16)]`}
        aria-hidden="true"
      >
        <defs>
          {variant === 'official' ? (
            <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F5C542" />
              <stop offset="52%" stopColor="#E3A422" />
              <stop offset="100%" stopColor="#C98212" />
            </linearGradient>
          ) : (
            <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#35B6D4" />
              <stop offset="55%" stopColor="#0E95B8" />
              <stop offset="100%" stopColor="#0B7D9A" />
            </linearGradient>
          )}
        </defs>
        {/* 8-point scalloped seal */}
        <path
          d="M12 1.8l2.2 2.02 2.98-.14 1.24 2.72 2.72 1.24-.14 2.98L23 12.82l-2.02 2.2.14 2.98-2.72 1.24-1.24 2.72-2.98-.14L12 23.84l-2.2-2.02-2.98.14-1.24-2.72-2.72-1.24.14-2.98L1 12.82l2.02-2.2-.14-2.98 2.72-1.24 1.24-2.72 2.98.14L12 1.8z"
          fill={`url(#${gradId})`}
        />
        {/* Crisp white checkmark */}
        <path
          d="M8.5 12.7l2.3 2.35 4.9-5.15"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
