interface BrandLogoProps {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

export function BrandLogo({
  compact = false,
  size = 'md',
  showWordmark,
  className = '',
}: BrandLogoProps) {
  const displayWordmark = showWordmark ?? !compact;
  const iconDim = size === 'lg' ? 44 : size === 'sm' ? 34 : compact ? 34 : 38;
  const textClass =
    size === 'lg'
      ? 'text-[28px] tracking-[-0.035em]'
      : size === 'sm'
        ? 'text-[17px] tracking-[-0.025em]'
        : 'text-[20px] tracking-[-0.03em]';

  const gradPrefix = `cbLogo_${size}_${compact ? 'c' : 'f'}`;

  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 select-none ${className}`}>
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 rounded-[28%] shadow-[0_8px_22px_rgba(34,42,72,0.14),0_0_0_1px_rgba(255,255,255,0.92)]"
        aria-hidden="true"
      >
        <defs>
          {/* Frosted crystal silver + whisper lavender + soft cyan base */}
          <linearGradient id={`${gradPrefix}_base`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="32%" stopColor="#ECEFF8" />
            <stop offset="68%" stopColor="#E4E9F7" />
            <stop offset="100%" stopColor="#DCEEF3" />
          </linearGradient>
          {/* Subtle iridescent corner blooms */}
          <radialGradient id={`${gradPrefix}_lav`} cx="0.18" cy="0.18" r="0.72">
            <stop offset="0%" stopColor="#DFD4FF" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#DFD4FF" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${gradPrefix}_mint`} cx="0.88" cy="0.86" r="0.68">
            <stop offset="0%" stopColor="#C4F1E8" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#C4F1E8" stopOpacity="0" />
          </radialGradient>
          {/* Liquid chrome specular plane */}
          <linearGradient id={`${gradPrefix}_facet`} x1="4" y1="2" x2="54" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          {/* Metallic chrome C letter gradient */}
          <linearGradient id={`${gradPrefix}_letter`} x1="16" y1="15" x2="48" y2="49" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1D2430" />
            <stop offset="38%" stopColor="#46566E" />
            <stop offset="72%" stopColor="#0E8FA8" />
            <stop offset="100%" stopColor="#129E86" />
          </linearGradient>
          <linearGradient id={`${gradPrefix}_rim`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="50%" stopColor="#D8DDF2" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.9" />
          </linearGradient>
        </defs>

        {/* Glacier Pearl Cube */}
        <rect width="64" height="64" rx="18" fill={`url(#${gradPrefix}_base)`} />
        <rect width="64" height="64" rx="18" fill={`url(#${gradPrefix}_lav)`} />
        <rect width="64" height="64" rx="18" fill={`url(#${gradPrefix}_mint)`} />

        {/* Faceted Frosted Specular Planes */}
        <path
          d="M0 18C0 8.05887 8.05887 0 18 0H46C55.9411 0 64 8.05887 64 18V20L0 42V18Z"
          fill={`url(#${gradPrefix}_facet)`}
        />
        <path d="M38 0L64 0V26L26 0H38Z" fill="#FFFFFF" fillOpacity="0.45" />

        {/* Liquid Chrome Shadow behind C */}
        <path
          d="M44.5 24.4C41.8 20.5 37.3 18.2 32.1 18.2C23.3 18.2 17 24.4 17 33.2C17 42 23.3 48.2 32.1 48.2C37.4 48.2 41.9 45.8 44.6 41.8"
          stroke="#FFFFFF"
          strokeOpacity="0.88"
          strokeWidth="9.2"
          strokeLinecap="round"
        />

        {/* Iridescent Liquid Chrome C */}
        <path
          d="M44.5 23.2C41.8 19.3 37.3 17 32.1 17C23.3 17 17 23.2 17 32C17 40.8 23.3 47 32.1 47C37.4 47 41.9 44.6 44.6 40.6"
          stroke={`url(#${gradPrefix}_letter)`}
          strokeWidth="8.6"
          strokeLinecap="round"
        />

        {/* Crisp top highlight inside the C stroke */}
        <path
          d="M40.5 20.2C38.1 18.2 35.2 17.2 32.1 17.2C25.5 17.2 20.4 20.6 18.2 26.2"
          stroke="#FFFFFF"
          strokeOpacity="0.62"
          strokeWidth="2.1"
          strokeLinecap="round"
        />

        {/* Inner Crystal Bevel Rim */}
        <rect x="1" y="1" width="62" height="62" rx="17" stroke={`url(#${gradPrefix}_rim)`} strokeWidth="1.6" />
      </svg>

      {displayWordmark && (
        <span className={`font-display font-extrabold leading-none cb-chrome-wordmark ${textClass}`}>
          Cashbook
        </span>
      )}
    </span>
  );
}
