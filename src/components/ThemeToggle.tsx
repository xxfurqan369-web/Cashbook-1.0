import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

interface ThemeToggleProps {
  uid?: string;
  compact?: boolean;
}

export function ThemeToggle({ uid, compact = false }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={() => void toggleTheme(uid)}
      aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold cursor-pointer transition-all duration-150 active:scale-95 ${
        compact
          ? 'w-9 h-9 rounded-full cb-chrome-btn text-[#111318] dark:text-[#F4F6F9]'
          : 'px-3 py-2 rounded-xl text-xs cb-chrome-btn text-[#111318] dark:text-[#F4F6F9]'
      }`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-[#FBBF24]" />
      ) : (
        <Moon className="w-4 h-4 text-[#0E8FA8]" />
      )}
      {!compact && <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>}
    </button>
  );
}
