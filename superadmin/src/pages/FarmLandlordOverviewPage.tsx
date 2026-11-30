import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { farmLandlordApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'connections', label: 'My Connections' },
  { to: 'land-requests', label: 'Post Land Request' },
  { to: 'requirement-requests', label: 'Requirement Requests' },
];

export default function FarmLandlordOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof farmLandlordApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void farmLandlordApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Farm Landlord</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Farm Landlord</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the three persona-specific feature views with full
          operational permissions (list, add, edit, approve/reject, delete).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Total landlords" value={k ? fmtNum(k.totalLandlords) : '—'} />
        <KpiStat label="Land requests (30d)" value={k ? fmtNum(k.landRequests30d) : '—'} />
        <KpiStat label="Requests received (30d)" value={k ? fmtNum(k.requestsReceived30d) : '—'} />
        <KpiStat label="Connections (30d)" value={k ? fmtNum(k.connections30d) : '—'} />
        <KpiStat label="Fulfilment rate" value={k ? `${fmtNum(k.fulfilmentRate)}%` : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/farm-landlord/${f.to}`}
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
            <h2 className="text-sm font-bold text-slate-900">Newest land listings</h2>
            <Link to="/personas/farm-landlord/land-requests" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentListings.length ? (
            <ul className="space-y-2">
              {data.recentListings.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.village ?? '—')} · {String(r.areaAcres ?? '—')} ac</span>
                  <span className="text-slate-400">{String(r.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No land listings yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest requirement requests</h2>
            <Link to="/personas/farm-landlord/requirement-requests" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentRequests.length ? (
            <ul className="space-y-2">
              {data.recentRequests.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.farmerName ?? '—')} · {String(r.durationMonths ?? '—')} mo</span>
                  <span className="text-slate-400">{String(r.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No requests yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
