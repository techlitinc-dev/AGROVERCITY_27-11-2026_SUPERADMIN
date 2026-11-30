import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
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
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPref);

  // Auto-reload when the continuous builder deploys a new bundle: the shell is
  // served no-store, so its asset hash is always the live one — a changed hash
  // means this tab is stale and should refresh itself.
  useEffect(() => {
    const currentSrc = document.querySelector('script[type="module"]')?.getAttribute('src') ?? '';
    const timer = setInterval(() => {
      if (window.location.pathname === '/login') return; // never interrupt sign-in
      const focused = document.activeElement;
      if (focused && ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName)) return; // don't mid-edit
      void fetch('/', { cache: 'no-store' })
        .then((r) => r.text())
        .then((html) => {
          const match = /src="\/assets\/(index-[^"]+\.js)"/.exec(html);
          if (match && currentSrc && !currentSrc.includes(match[1])) {
            window.location.reload();
          }
        })
        .catch(() => {
          /* offline or transient error — check again next tick */
        });
    }, 45_000);
    return () => clearInterval(timer);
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
              Agrovercity <span className="font-bold text-emerald-700">Superadmin</span>
            </span>
          </NavLink>

          <div className="ml-auto flex items-center gap-3">
            <span className="hidden rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900 ring-1 ring-emerald-200/80 md:inline">
              {user?.name ?? user?.phone ?? ''}
            </span>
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
    </div>
  );
}
