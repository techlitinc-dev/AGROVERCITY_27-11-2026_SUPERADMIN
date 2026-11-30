import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { vyapariApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'find-produce', label: 'Find Produce' },
  { to: 'mandi-prices', label: 'Mandi Prices' },
  { to: 'connections', label: 'My Connections' },
  { to: 'requirements', label: 'Post Requirement' },
];

const fmtDate = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN');
};

export default function VyapariOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof vyapariApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void vyapariApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Agri Vyapari</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Agri Vyapari</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the four persona-specific feature views with full
          operational permissions (list, add, edit, approve/reject, delete).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Total vyaparis" value={k ? fmtNum(k.totalVyaparis) : '—'} />
        <KpiStat label="Active this week" value={k ? fmtNum(k.activeThisWeek) : '—'} />
        <KpiStat label="Requirements (30d)" value={k ? fmtNum(k.requirements30d) : '—'} />
        <KpiStat label="Connections (30d)" value={k ? fmtNum(k.connections30d) : '—'} />
        <KpiStat label="Searches (30d)" value={k ? fmtNum(k.searches30d) : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/agri-vyapari/${f.to}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
            >
              {f.label}
            </Link>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest requirements</h2>
            <Link to="/personas/agri-vyapari/requirements" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentRequirements.length ? (
            <ul className="space-y-2">
              {data.recentRequirements.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.crop ?? '—')} · {String(r.quantity ?? '—')} {String(r.unit ?? '')}</span>
                  <span className="text-slate-400">{fmtDate(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No requirements posted yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest produce searches</h2>
            <Link to="/personas/agri-vyapari/find-produce" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentSearches.length ? (
            <ul className="space-y-2">
              {data.recentSearches.map((s) => (
                <li key={String(s.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(s.searcherName || s.crop || '—')} · {String(s.crop || 'any crop')}</span>
                  <span className="text-slate-400">{fmtNum(Number(s.resultCount ?? 0))} results</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No searches yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest connections</h2>
            <Link to="/personas/agri-vyapari/connections" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentConnections.length ? (
            <ul className="space-y-2">
              {data.recentConnections.map((c) => (
                <li key={`${String(c.followerId)}-${String(c.id)}`} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(c.followerName || '—')} → {String(c.targetName || '—')}</span>
                  <span className="text-slate-400">{fmtDate(c.connectedAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No connections yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
