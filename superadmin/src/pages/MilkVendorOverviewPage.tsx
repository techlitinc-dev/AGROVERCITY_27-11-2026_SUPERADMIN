import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { milkVendorApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'bills-payments', label: 'Bills & Payments' },
  { to: 'clients', label: 'Clients' },
  { to: 'customer-passbook', label: 'Customer Passbook' },
  { to: 'delivery-analytics', label: 'Delivery Analytics' },
  { to: 'milk-rates', label: 'Milk and Rates' },
  { to: 'monthly-billing', label: 'Monthly Billing and Pay' },
  { to: 'punch-sheet', label: 'Punch Sheet' },
  { to: 'todays-schedule', label: "Todays Schedule" },
];

export default function MilkVendorOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof milkVendorApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void milkVendorApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Milk Vendor</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Milk Vendor (Doodhwala)</h1>
        <p className="text-sm text-slate-500">
          Billing-centric module — read surfaces for all billing data, with audited corrections only
          (billing amounts are never fabricated from superadmin).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiStat label="Total vendors" value={k ? fmtNum(k.totalVendors) : '—'} />
        <KpiStat label="Active clients" value={k ? fmtNum(k.activeClients) : '—'} />
        <KpiStat label="Volume today (L)" value={k ? fmtNum(k.dailyVolumeToday) : '—'} />
        <KpiStat label="Monthly billing" value={k ? `₹${fmtNum(k.monthlyBilling)}` : '—'} />
        <KpiStat label="Collection rate" value={k ? `${fmtNum(k.collectionRate)}%` : '—'} />
        <KpiStat label="Active routes" value={k ? fmtNum(k.activeRoutes) : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/milk-vendor/${f.to}`}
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
            <h2 className="text-sm font-bold text-slate-900">Newest bills</h2>
            <Link to="/personas/milk-vendor/bills-payments" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentBills.length ? (
            <ul className="space-y-2">
              {data.recentBills.map((b) => (
                <li key={String(b.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(b.billNumber ?? b.id ?? '—')}</span>
                  <span className="text-slate-400">{String(b.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No bills yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest clients</h2>
            <Link to="/personas/milk-vendor/clients" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentClients.length ? (
            <ul className="space-y-2">
              {data.recentClients.map((c) => (
                <li key={String(c.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(c.name ?? '—')}</span>
                  <span className="text-slate-400">{String(c.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No clients yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
