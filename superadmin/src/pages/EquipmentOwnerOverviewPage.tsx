import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { equipmentOwnerApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'booking-requests', label: 'Booking Request' },
  { to: 'schedule', label: 'Equipment Schedule' },
  { to: 'equipment', label: 'My Equipment' },
  { to: 'progress', label: 'Progress Status' },
];

const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`);

export default function EquipmentOwnerOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof equipmentOwnerApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void equipmentOwnerApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Equipment Owner</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Equipment Owner</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the four persona-specific feature views with full
          operational permissions (list, add, edit, approve/reject, force-cancel).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiStat label="Total owners" value={k ? fmtNum(k.totalOwners) : '—'} />
        <KpiStat label="Equipment listed" value={k ? fmtNum(k.equipmentListed) : '—'} />
        <KpiStat label="Bookings (30d)" value={k ? fmtNum(k.bookings30d) : '—'} />
        <KpiStat label="Booking value (30d)" value={k ? money(k.bookingValue30d) : '—'} />
        <KpiStat label="Utilization" value={k ? `${fmtNum(k.utilizationPct)}%` : '—'} />
        <KpiStat label="Pending requests" value={k ? fmtNum(k.pendingRequests) : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/equipment-owner/${f.to}`}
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
            <h2 className="text-sm font-bold text-slate-900">Newest booking requests</h2>
            <Link to="/personas/equipment-owner/booking-requests" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentBookings.length ? (
            <ul className="space-y-2">
              {data.recentBookings.map((b) => (
                <li key={String(b.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(b.equipmentName ?? b.equipmentId ?? '—')} · {String(b.slotName ?? b.date ?? '')}</span>
                  <span className="text-slate-400">{String(b.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No booking requests yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest listings</h2>
            <Link to="/personas/equipment-owner/equipment" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentEquipment.length ? (
            <ul className="space-y-2">
              {data.recentEquipment.map((e) => (
                <li key={String(e.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(e.name ?? '—')} · {String(e.type ?? '')}</span>
                  <span className="text-slate-400">{String(e.docStatus ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No equipment listed yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
