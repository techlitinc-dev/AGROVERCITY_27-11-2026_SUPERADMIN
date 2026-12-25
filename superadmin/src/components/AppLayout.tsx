import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import NotificationBell from './NotificationBell';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../context/AuthContext';
import { personaKeyFromRoute, personaRoute } from '../lib/personas';

const SIDEBAR_KEY = 'sa.sidebar';

const readSidebarPref = (): boolean => {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    if (saved === 'open' || saved === 'closed') return saved === 'open';
  } catch {
    /* ignore */
  }
  return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
};

function Hamburger({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Toggle sidebar"
      className="rounded-xl border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-emerald-700"
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
        <path d="M4 6h12M4 10h12M4 14h12" />
      </svg>
    </button>
  );
}

export default function AppLayout() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPref);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  // New-build detection: poll the gateway's build identity. When a fresh
  // deployment lands, offer a reload instead of silently running stale code
  // and stale data (a banner, so an admin mid-edit is never interrupted).
  useEffect(() => {
    let current: string | null = null;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch(`/api/version?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return; // rebuilding window — try again next tick
        const data = (await res.json()) as { version?: string };
        if (!data.version) return;
        if (current === null) {
          current = data.version;
          return;
        }
        if (data.version !== current && !cancelled) setUpdateAvailable(true);
      } catch {
        /* offline or transient — check again next tick */
      }
    };
    void check();
    const timer = setInterval(() => void check(), 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const toggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? 'open' : 'closed');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const activePersona = location.pathname.startsWith('/personas/')
    ? personaKeyFromRoute(location.pathname.split('/')[2] ?? '')
    : null;

  const selectPersona = (key: string | null) => {
    // Custom-built modules live on kebab-case URLs; the rest use the generic
    // persona home.
    navigate(key ? `/personas/${personaRoute(key)}` : '/');
  };

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Hamburger onClick={toggleSidebar} />

          <NavLink to="/" className="flex min-w-0 items-center gap-2.5">
            <img src="/app_logo.png" alt="Agrovercity" className="h-9 w-9 rounded-lg ring-1 ring-emerald-600/20" />
            <span className="truncate text-base font-extrabold tracking-tight text-slate-900">
              Agrovercity
            </span>
          </NavLink>

          <div className="ml-auto flex items-center gap-3">
            <NotificationBell />
            <ThemeToggle />
            <button type="button" onClick={() => void onLogout()} className="btn-ghost !py-1.5">
              Logout
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl items-start">
        <Sidebar
          open={sidebarOpen}
          activePersona={activePersona}
          onSelectPersona={selectPersona}
          onClose={() => {
            if (typeof window !== 'undefined' && window.innerWidth < 1024) setSidebarOpen(false);
          }}
        />
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      {updateAvailable && (
        <div className="fixed inset-x-0 bottom-0 z-50 border-t border-emerald-300 bg-emerald-50 px-4 py-2.5 shadow-2xl animate-fade-in" role="status">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-emerald-900">
              A new version of the admin panel is available — refresh to see the latest data and features.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setUpdateAvailable(false)} className="btn-ghost !py-1 text-xs">
                Later
              </button>
              <button type="button" onClick={() => window.location.reload()} className="btn-primary !py-1 text-xs">
                Refresh now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

