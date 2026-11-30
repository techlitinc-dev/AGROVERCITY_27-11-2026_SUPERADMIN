import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { womenHubApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'home-enterprise-income', label: 'Home Enterprise Income' },
  { to: 'kitchen-garden-planner', label: 'Kitchen Garden Planner' },
  { to: 'business-management', label: 'My Business & Management' },
];

export default function WomenHubOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof womenHubApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void womenHubApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Women Hub</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Women Hub</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the three persona-specific feature views with full
          management permissions (list, add, edit, delete — all audited).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Women-hub users" value={k ? fmtNum(k.totalWomen) : '—'} />
        <KpiStat label="Active enterprises" value={k ? fmtNum(k.activeEnterprises) : '—'} />
        <KpiStat label="Income recorded (30d)" value={k ? `₹${fmtNum(k.income30d)}` : '—'} />
        <KpiStat label="Gardens active" value={k ? fmtNum(k.gardensActive) : '—'} />
        <KpiStat label="Ledger entries (30d)" value={k ? fmtNum(k.ledgerEntries30d) : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/women-hub/${f.to}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
            >
              {f.label}
            </Link>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest income entries</h2>
            <Link to="/personas/women-hub/home-enterprise-income" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentIncome.length ? (
            <ul className="space-y-2">
              {data.recentIncome.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.enterpriseName ?? '—')} · {String(r.month ?? '')}</span>
                  <span className="text-slate-400">₹{fmtNum(Number(r.revenuePaisa ?? 0) / 100)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No income entries yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest garden crops</h2>
            <Link to="/personas/women-hub/kitchen-garden-planner" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentGardens.length ? (
            <ul className="space-y-2">
              {data.recentGardens.map((g) => (
                <li key={String(g.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(g.name ?? '—')} · {String(g.planCategory ?? '')}</span>
                  <span className="text-slate-400">{String(g.stage ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No gardens yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
