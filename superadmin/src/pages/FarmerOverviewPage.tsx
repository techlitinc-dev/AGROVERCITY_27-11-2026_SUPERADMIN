import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { farmerApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'ai-crop-plan', label: 'AI Crop Plan' },
  { to: 'ai-doctor', label: 'AI Doctor' },
  { to: 'book-vehicle', label: 'Book Vehicle' },
  { to: 'mandi-prices', label: 'Mandi Prices' },
  { to: 'connections', label: 'My Connections' },
  { to: 'crops', label: 'My Crops' },
  { to: 'produce', label: 'My Produce' },
  { to: 'rent-land', label: 'Rent Land' },
  { to: 'rent-machinery', label: 'Rent Machinery' },
  { to: 'vyapari-requirements', label: 'Vyapari Requirements' },
];

export default function FarmerOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof farmerApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void farmerApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Farmer</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Farmer</h1>
        <p className="text-sm text-slate-500">
          The largest persona module — KPI wall, recent records, and ten persona-specific feature views with
          operational permissions where the platform supports them.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiStat label="Total farmers" value={k ? fmtNum(k.totalFarmers) : '—'} />
        <KpiStat label="KYC-verified" value={k ? `${fmtNum(k.kycVerifiedPct)}%` : '—'} />
        <KpiStat label="Active this week" value={k ? fmtNum(k.activeThisWeek) : '—'} />
        <KpiStat label="Crops registered" value={k ? fmtNum(k.cropsRegistered) : '—'} />
        <KpiStat label="Produce listed (30d)" value={k ? fmtNum(k.produceListed30d) : '—'} />
        <KpiStat label="Vehicle bookings (30d)" value={k ? fmtNum(k.vehicleBookings30d) : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-5">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/farmer/${f.to}`}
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
            <h2 className="text-sm font-bold text-slate-900">Newest produce listings</h2>
            <Link to="/personas/farmer/produce" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentLots.length ? (
            <ul className="space-y-2">
              {data.recentLots.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.crop ?? '—')} · {String(r.quantityQuintals ?? '—')} q</span>
                  <span className="text-slate-400">{String(r.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No produce listed yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest vehicle bookings</h2>
            <Link to="/personas/farmer/book-vehicle" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentTrips.length ? (
            <ul className="space-y-2">
              {data.recentTrips.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.pickup ?? '—')} → {String(r.drop ?? '—')}</span>
                  <span className="text-slate-400">{String(r.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No vehicle bookings yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
