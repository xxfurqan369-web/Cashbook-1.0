import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-24 left-4 z-50 cb-chrome-card border border-[#0E8FA8]/30 px-3.5 py-2.5 rounded-2xl flex items-center gap-2 text-xs font-semibold text-[#111318] dark:text-[#F4F6F9] shadow-lg"
    >
      <WifiOff className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0" />
      <span>Offline Mode — Showing cached view</span>
    </div>
  );
}
