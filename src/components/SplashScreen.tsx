import { useEffect, useState } from 'react';

const SPLASH_KEY = 'cashbook_splash_chrome_v2';

/**
 * Apple-inspired launch sequence featuring an animated frosted crystal &
 * liquid chrome Cashbook "C" with a passing light reflection that smoothly
 * reveals the Cashbook wordmark before transitioning into the Home Feed.
 */
export function SplashScreen() {
  const [visible, setVisible] = useState(() => {
    try {
      return !sessionStorage.getItem(SPLASH_KEY);
    } catch {
      return false;
    }
  });
  const [phase, setPhase] = useState<'mark' | 'wordmark' | 'fade'>('mark');

  useEffect(() => {
    if (!visible) return;
    try {
      sessionStorage.setItem(SPLASH_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    const wordTimer = window.setTimeout(() => setPhase('wordmark'), 260);
    const fadeTimer = window.setTimeout(() => setPhase('fade'), 1050);
    const hideTimer = window.setTimeout(() => setVisible(false), 1420);
    return () => {
      window.clearTimeout(wordTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[radial-gradient(48rem_32rem_at_18%_18%,rgba(220,240,250,0.68),transparent_62%),radial-gradient(42rem_30rem_at_84%_22%,rgba(232,246,242,0.62),transparent_60%),radial-gradient(44rem_30rem_at_54%_86%,rgba(238,236,248,0.48),transparent_64%),linear-gradient(155deg,#FFFFFF_0%,#F3F6FA_100%)] dark:bg-[radial-gradient(48rem_32rem_at_18%_18%,rgba(56,181,206,0.12),transparent_62%),linear-gradient(155deg,#111317_0%,#171A20_100%)] transition-all duration-400 ease-out ${
        phase === 'fade' ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div className="cb-chrome-card cb-chrome-sheen flex flex-col items-center gap-4 px-11 py-10 rounded-[34px]">
        <div className="cb-splash-mark relative">
          {/* Soft glacier ambient halo */}
          <div
            className="absolute -inset-3 rounded-[30px] blur-xl opacity-65 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 30% 25%, rgba(14,143,168,0.28), transparent 60%), radial-gradient(circle at 75% 80%, rgba(18,158,134,0.24), transparent 60%)',
            }}
          />
          <svg
            width="92"
            height="92"
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="relative rounded-[26px] shadow-[0_18px_40px_rgba(15,23,42,0.12),0_0_0_1px_rgba(255,255,255,0.95)]"
          >
            <defs>
              <linearGradient id="cbSpBase" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="40%" stopColor="#F2F5F9" />
                <stop offset="75%" stopColor="#EBF1F6" />
                <stop offset="100%" stopColor="#E2F1F5" />
              </linearGradient>
              <radialGradient id="cbSpLav" cx="0.16" cy="0.16" r="0.72">
                <stop offset="0%" stopColor="#DCEEF8" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#DCEEF8" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="cbSpMint" cx="0.88" cy="0.86" r="0.68">
                <stop offset="0%" stopColor="#CCF0E8" stopOpacity="0.78" />
                <stop offset="100%" stopColor="#CCF0E8" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="cbSpFacet" x1="4" y1="0" x2="54" y2="38" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="cbSpChromeC" x1="16" y1="15" x2="48" y2="49" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1D2430" />
                <stop offset="38%" stopColor="#46566E" />
                <stop offset="72%" stopColor="#0E8FA8" />
                <stop offset="100%" stopColor="#129E86" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" rx="18" fill="url(#cbSpBase)" />
            <rect width="64" height="64" rx="18" fill="url(#cbSpLav)" />
            <rect width="64" height="64" rx="18" fill="url(#cbSpMint)" />
            <path d="M0 18C0 8.05887 8.05887 0 18 0H46C55.9411 0 64 8.05887 64 18V20L0 42V18Z" fill="url(#cbSpFacet)" />
            <path d="M38 0L64 0V26L26 0H38Z" fill="#FFFFFF" fillOpacity="0.48" />
            <path
              d="M44.5 24.4C41.8 20.5 37.3 18.2 32.1 18.2C23.3 18.2 17 24.4 17 33.2C17 42 23.3 48.2 32.1 48.2C37.4 48.2 41.9 45.8 44.6 41.8"
              stroke="#FFFFFF"
              strokeOpacity="0.9"
              strokeWidth="9.2"
              strokeLinecap="round"
            />
            <path
              d="M44.5 23.2C41.8 19.3 37.3 17 32.1 17C23.3 17 17 23.2 17 32C17 40.8 23.3 47 32.1 47C37.4 47 41.9 44.6 44.6 40.6"
              stroke="url(#cbSpChromeC)"
              strokeWidth="8.6"
              strokeLinecap="round"
            />
            <path
              d="M40.5 20.2C38.1 18.2 35.2 17.2 32.1 17.2C25.5 17.2 20.4 20.6 18.2 26.2"
              stroke="#FFFFFF"
              strokeOpacity="0.72"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <rect x="1" y="1" width="62" height="62" rx="17" stroke="rgba(255,255,255,0.92)" strokeWidth="1.6" />
          </svg>
        </div>

        <div
          className={`flex flex-col items-center gap-1 transition-all duration-400 ease-out ${
            phase === 'mark' ? 'opacity-0 translate-y-2 scale-95' : 'opacity-100 translate-y-0 scale-100'
          }`}
        >
          <span className="font-display text-[29px] font-extrabold tracking-[-0.035em] cb-chrome-wordmark leading-none">
            Cashbook
          </span>
        </div>
      </div>
    </div>
  );
}
