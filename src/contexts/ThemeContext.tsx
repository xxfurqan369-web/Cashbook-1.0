import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

export type CashbookTheme = 'light' | 'dark';

interface ThemeContextValue {
  theme: CashbookTheme;
  setTheme: (next: CashbookTheme, uid?: string) => Promise<void>;
  toggleTheme: (uid?: string) => Promise<void>;
  syncFromProfile: (saved?: CashbookTheme) => void;
}

const STORAGE_KEY = 'cashbook_theme_preference_v2';

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: async () => {},
  toggleTheme: async () => {},
  syncFromProfile: () => {},
});

function readInitialTheme(): CashbookTheme {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'light';
}

function applyThemeToDom(theme: CashbookTheme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
    root.setAttribute('data-theme', 'dark');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
    root.setAttribute('data-theme', 'light');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#111317' : '#F6F7F9');
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<CashbookTheme>(readInitialTheme);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const setTheme = useCallback(async (next: CashbookTheme, uid?: string) => {
    setThemeState(next);
    applyThemeToDom(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid), {
          themePreference: next,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking: local preference still applied immediately
      }
    }
  }, []);

  const toggleTheme = useCallback(
    async (uid?: string) => {
      const next: CashbookTheme = theme === 'dark' ? 'light' : 'dark';
      await setTheme(next, uid);
    },
    [theme, setTheme]
  );

  const syncFromProfile = useCallback((saved?: CashbookTheme) => {
    if (saved === 'light' || saved === 'dark') {
      setThemeState(saved);
      applyThemeToDom(saved);
      try {
        window.localStorage.setItem(STORAGE_KEY, saved);
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, syncFromProfile }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
