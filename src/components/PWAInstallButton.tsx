import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`cb-chrome-btn inline-flex items-center gap-1.5 rounded-xl font-semibold text-[#111318] dark:text-[#F4F6F9] whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95 ${
          compact ? 'min-h-[38px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-3.5 py-2 text-[13px]'
        }`}
        title={isInstallable ? 'Install Cashbook App' : 'Get Cashbook App (PWA / Android)'}
      >
        {isInstallable ? (
          <Download className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC]" strokeWidth={2.2} />
        ) : (
          <Smartphone className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC]" strokeWidth={2.2} />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isInstallable ? 'Install App' : isIOS ? 'Add to Home' : 'Get App'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-md p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="cb-chrome-card cb-modal-in w-full max-w-md rounded-[28px] p-6 space-y-4 text-[#111318] dark:text-[#F4F6F9]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0E8FA8] dark:text-[#63C8DC]">
                  Install Cashbook
                </p>
                <h3 className="font-display text-lg font-bold text-[#111318] dark:text-white mt-0.5">
                  {isIOS ? 'Add Cashbook to iPhone / iPad' : 'Install Cashbook on Android or Desktop'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-8 h-8 rounded-full cb-chrome-btn text-[#4F5867] dark:text-[#A6B0BE] hover:text-[#111318] dark:hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-[13px] text-[#4F5867] dark:text-[#C5CCD9] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#111318] dark:text-white">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#111318] dark:text-white">Add to Home Screen</strong>.
                </li>
                <li>Launch Cashbook full-screen from your Home Screen.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-[13px] text-[#4F5867] dark:text-[#C5CCD9] leading-relaxed">
                <p>
                  <strong className="text-[#111318] dark:text-white">Instant Web App (Chrome):</strong> Open Chrome menu (<strong>⋮</strong>) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong> for a full-screen app experience.
                </p>
                <p>
                  <strong className="text-[#111318] dark:text-white">Android APK (Capacitor):</strong> This project ships with{' '}
                  <code className="font-mono text-[#0E8FA8] dark:text-[#7DD3FC]">capacitor.config.ts</code> and{' '}
                  <code className="font-mono text-[#0E8FA8] dark:text-[#7DD3FC]">ANDROID_BUILD_GUIDE.md</code> so you can export an Android APK connected to the exact same Firebase backend and user accounts.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[42px] py-2.5 rounded-2xl bg-gradient-to-r from-[#0E8FA8] to-[#129E86] hover:from-[#0A7A90] hover:to-[#0F8974] text-white force-white text-sm font-bold shadow-[0_6px_16px_rgba(14,143,168,0.24)] cursor-pointer transition-all active:scale-95"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
