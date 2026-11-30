import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { transporterApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'bilty', label: 'Bilty' },
  { to: 'booking-requests', label: 'Booking Requests' },
  { to: 'load-board', label: 'Load Board' },
  { to: 'live-trips', label: 'Live Trips' },
  { to: 'connections', label: 'My Connections' },
  { to: 'trip-pnl', label: 'Trip P&L' },
  { to: 'vehicles-drivers', label: 'Vehicles and Drivers' },
];

export default function TransporterOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof transporterApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void transporterApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Transporter</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Transporter</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the seven persona-specific feature views with full
          fleet-management permissions (list, add, edit, approve/suspend, delete).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiStat label="Total transporters" value={k ? fmtNum(k.totalTransporters) : '—'} />
        <KpiStat label="Vehicles & drivers" value={k ? fmtNum(k.vehiclesDrivers) : '—'} />
        <KpiStat label="Trips (30d)" value={k ? fmtNum(k.trips30d) : '—'} />
        <KpiStat label="Live trips now" value={k ? fmtNum(k.liveTripsNow) : '—'} />
        <KpiStat label="Pending requests" value={k ? fmtNum(k.pendingRequests) : '—'} />
        <KpiStat label="Trip revenue (30d)" value={k ? `₹${fmtNum(k.tripRevenue30d)}` : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/transporter/${f.to}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
            >
              {f.label}
            </Link>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Newest booking requests</h2>
          <Link to="/personas/transporter/booking-requests" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
        </div>
        {data?.recentBookings.length ? (
          <ul className="space-y-2">
            {data.recentBookings.map((b) => (
              <li key={String(b.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-700">{String(b.pickup ?? '—')} → {String(b.drop ?? '—')}</span>
                <span className="text-slate-400">{String(b.status ?? '—')}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">No booking requests yet.</p>
        )}
      </section>
    </div>
  );
}
