import { useEffect, useState } from 'react';
import { currentTheme, toggleTheme, type Theme } from '../lib/theme';

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  return (
    <button
      type="button"
      onClick={() => setTheme(toggleTheme())}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
      className="rounded-xl border border-slate-200 bg-white p-1.5 text-lg leading-none transition hover:bg-slate-50"
    >
      {theme === 'dark' ? '☀️' : '🌙'}
    </button>
  );
}
