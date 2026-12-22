import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { notificationsApi, type ActivityEvent } from '../lib/api';

const POLL_MS = 20_000;
const READ_KEY = 'sa.notif.read.v1';
const POPUPS_KEY = 'sa.notif.popups.v1';
const MAX_TOASTS = 3;
const TOAST_MS = 9_000;

const readStoredIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(READ_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
};

const persistIds = (ids: Set<string>) => {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(Array.from(ids).slice(-400)));
  } catch {
    /* storage unavailable — keep in-memory state */
  }
};

const readPopupsPref = (): boolean => {
  try {
    return localStorage.getItem(POPUPS_KEY) !== 'off';
  } catch {
    return true;
  }
};

const relTime = (iso: string): string => {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const personaTone = (persona: string): string => {
  switch (persona) {
    case 'farmer':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
    case 'agriVyapari':
      return 'bg-sky-50 text-sky-700 ring-sky-200';
    case 'gurukulInstructor':
      return 'bg-violet-50 text-violet-700 ring-violet-200';
    case 'transporter':
      return 'bg-amber-50 text-amber-700 ring-amber-200';
    case 'equipmentOwner':
      return 'bg-orange-50 text-orange-700 ring-orange-200';
    case 'farmLandlord':
      return 'bg-teal-50 text-teal-700 ring-teal-200';
    default:
      return 'bg-slate-100 text-slate-600 ring-slate-200';
  }
};

export default function NotificationBell() {
  const navigate = useNavigate();
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(readStoredIds);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'action'>('all');
  const [popupsEnabled, setPopupsEnabled] = useState(readPopupsPref);
  const [toasts, setToasts] = useState<ActivityEvent[]>([]);
  const [offline, setOffline] = useState(false);

  const knownIdsRef = useRef<Set<string> | null>(null);
  const popupsRef = useRef(popupsEnabled);
  const rootRef = useRef<HTMLDivElement>(null);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const pushToasts = useCallback((fresh: ActivityEvent[]) => {
    if (!popupsRef.current || fresh.length === 0) return;
    const batch = fresh.slice(0, MAX_TOASTS);
    setToasts((prev) => {
      const merged = [...batch, ...prev.filter((t) => !batch.some((b) => b.id === t.id))];
      return merged.slice(0, MAX_TOASTS);
    });
    batch.forEach((ev) => {
      const prevTimer = toastTimersRef.current.get(ev.id);
      if (prevTimer) clearTimeout(prevTimer);
      toastTimersRef.current.set(ev.id, setTimeout(() => dismissToast(ev.id), TOAST_MS));
    });
  }, [dismissToast]);

  const poll = useCallback(async () => {
    try {
      const res = await notificationsApi.activity(80);
      const rows = res.data ?? [];
      setEvents(rows);
      setOffline(false);

      if (knownIdsRef.current === null) {
        knownIdsRef.current = new Set(rows.map((r) => r.id));
        return;
      }
      const fresh = rows.filter((r) => !knownIdsRef.current!.has(r.id));
      rows.forEach((r) => knownIdsRef.current!.add(r.id));
      if (fresh.length > 0) pushToasts(fresh);
    } catch {
      setOffline(true);
    }
  }, [pushToasts]);

  useEffect(() => {
    void poll();
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void poll(), POLL_MS);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void poll();
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    const timers = toastTimersRef.current;
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, [poll]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markRead = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persistIds(next);
      return next;
    });
  };

  const markAllRead = () => {
    setReadIds((prev) => {
      const next = new Set(prev);
      events.forEach((e) => next.add(e.id));
      persistIds(next);
      return next;
    });
  };

  const togglePopups = () => {
    const next = !popupsEnabled;
    setPopupsEnabled(next);
    popupsRef.current = next;
    try {
      localStorage.setItem(POPUPS_KEY, next ? 'on' : 'off');
    } catch {
      /* ignore */
    }
    if (!next) {
      toastTimersRef.current.forEach((t) => clearTimeout(t));
      toastTimersRef.current.clear();
      setToasts([]);
    }
  };

  const openEvent = (ev: ActivityEvent) => {
    markRead(ev.id);
    dismissToast(ev.id);
    setOpen(false);
    navigate(ev.link);
  };

  const unreadCount = events.filter((e) => !readIds.has(e.id)).length;
  const actionCount = events.filter((e) => e.needsAction && !readIds.has(e.id)).length;
  const visible = tab === 'action' ? events.filter((e) => e.needsAction) : events;

  return (
    <>
      <div ref={rootRef} className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={`Persona notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
          aria-expanded={open}
          className={`relative rounded-xl border p-2 transition ${
            open
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-emerald-700'
          }`}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M15 8a5 5 0 0 0-10 0c0 5-2 6-2 6h14s-2-1-2-6" />
            <path d="M11.7 17a2 2 0 0 1-3.4 0" />
          </svg>
          {unreadCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {open && (
          <div className="absolute right-0 top-full z-40 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl animate-fade-in">
            <div className="border-b border-slate-100 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Persona activity</h3>
                  <p className="text-[11px] text-slate-500">
                    {offline ? 'Reconnecting…' : actionCount > 0 ? `${actionCount} action${actionCount > 1 ? 's' : ''} need review` : 'All caught up'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={togglePopups}
                    title={popupsEnabled ? 'Popup alerts on — click to mute' : 'Popup alerts muted — click to enable'}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                      popupsEnabled ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                  >
                    {popupsEnabled ? 'Popups on' : 'Muted'}
                  </button>
                  <button
                    type="button"
                    onClick={markAllRead}
                    disabled={unreadCount === 0}
                    className="rounded-lg px-2 py-1 text-[10px] font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
                  >
                    Mark all read
                  </button>
                </div>
              </div>
              <div className="mt-2.5 flex gap-1 rounded-lg bg-slate-100 p-0.5">
                {(['all', 'action'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={`flex-1 rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {k === 'all' ? `All (${events.length})` : `Needs action (${events.filter((e) => e.needsAction).length})`}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto">
              {visible.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <p className="text-xs font-semibold text-slate-500">
                    {tab === 'action' ? 'No actions waiting for review.' : 'No persona activity yet.'}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">New signups, KYC, produce, courses, orders and disputes appear here.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {visible.map((ev) => {
                    const unread = !readIds.has(ev.id);
                    return (
                      <li key={ev.id}>
                        <button
                          type="button"
                          onClick={() => openEvent(ev)}
                          className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-slate-50 ${
                            unread ? 'bg-emerald-50/40' : ''
                          }`}
                        >
                          <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${unread ? 'bg-emerald-600' : 'bg-transparent'}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ring-1 ${personaTone(ev.persona)}`}>
                                {ev.personaLabel}
                              </span>
                              {ev.needsAction && (
                                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                  Action needed
                                </span>
                              )}
                              <span className="ml-auto text-[10px] text-slate-400">{relTime(ev.ts)}</span>
                            </div>
                            <p className={`mt-1 truncate text-xs ${unread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>
                              {ev.title}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {ev.actorName}{ev.detail && ev.detail !== ev.actorName ? ` · ${ev.detail}` : ''}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
              <span className="text-[10px] text-slate-400">Checks every 20s</span>
              <Link to="/audit" onClick={() => setOpen(false)} className="text-[11px] font-bold text-emerald-700 hover:underline">
                Open Audit Log →
              </Link>
            </div>
          </div>
        )}
      </div>

      {toasts.length > 0 && (
        <div className="pointer-events-none fixed right-4 top-16 z-50 flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2" role="region" aria-label="New persona alerts">
          {toasts.map((ev) => (
            <div
              key={ev.id}
              className={`pointer-events-auto overflow-hidden rounded-2xl border bg-white shadow-xl animate-slide-in-right ${
                ev.needsAction ? 'border-amber-300' : 'border-emerald-200'
              }`}
            >
              <div className={`h-1 w-full ${ev.needsAction ? 'bg-amber-400' : 'bg-emerald-500'}`} />
              <div className="flex items-start gap-2.5 p-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ring-1 ${personaTone(ev.persona)}`}>
                      {ev.personaLabel}
                    </span>
                    {ev.needsAction && (
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                        Action needed
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs font-bold text-slate-900">{ev.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                    {ev.actorName}{ev.detail && ev.detail !== ev.actorName ? ` · ${ev.detail}` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => openEvent(ev)}
                    className="mt-2 text-[11px] font-extrabold text-emerald-700 hover:underline"
                  >
                    Review now →
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(ev.id)}
                  aria-label="Dismiss alert"
                  className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5">
                    <path d="M5 5l10 10M15 5L5 15" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
