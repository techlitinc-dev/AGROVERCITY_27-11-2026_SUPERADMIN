import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import { equipmentOwnerApi, ApiClientError, type OpsFeature, type VyapariViewData } from '../lib/api';
import { OpsActionModal, rowId, useOpsCatalog } from './OpsFeaturePage';
import { fmtNum } from '../lib/exporters';

type Row = Record<string, unknown>;

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const fmtDate = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN');
};

const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`);

const badge = (text: string) => {
  const t = text.toLowerCase();
  const tone = ['verified', 'active', 'approved', 'accepted', 'completed', 'live', 'open', 'true'].includes(t)
    ? 'bg-emerald-100 text-emerald-800'
    : ['pending', 'paused', 'requested', 'inprogress', 'in_progress', 'workstarted'].includes(t)
      ? 'bg-harvest-100 text-harvest-800'
      : ['rejected', 'suspended', 'declined', 'cancelled', 'false'].includes(t)
        ? 'bg-red-100 text-red-700'
        : 'bg-slate-100 text-slate-500';
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{text || '—'}</span>;
};

function cell(row: Row, key: string, kind: string) {
  const v = row[key];
  if (kind === 'date') return <span className="text-slate-500">{fmtDate(v)}</span>;
  if (kind === 'money') return money(v);
  if (kind === 'num') return <span className="text-right">{v === null || v === undefined ? '—' : fmtNum(Number(v))}</span>;
  if (kind === 'badge') return badge(s(v));
  if (kind === 'pctbar') {
    const pct = Math.max(0, Math.min(100, Number(v ?? 0)));
    return (
      <div className="flex items-center gap-2">
        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs text-slate-500">{pct}%</span>
      </div>
    );
  }
  if (kind === 'farmer') {
    const u = (row._user ?? {}) as Record<string, unknown>;
    const label = s(u.name) || s(row.userId);
    const phone = s(u.phone);
    return (
      <div>
        <p className="font-semibold text-slate-900">{label || '—'}</p>
        {phone && <p className="text-[11px] text-slate-400">{phone}</p>}
      </div>
    );
  }
  if (kind === 'booking') {
    const b = (row[key] ?? null) as Record<string, unknown> | null;
    if (!b) return <span className="text-slate-400">—</span>;
    return (
      <div>
        <p className="font-semibold text-slate-700">{String(b.slotName ?? b.date ?? '')}</p>
        <p className="text-[11px] text-slate-400">{String(b.userId ?? '')}</p>
      </div>
    );
  }
  const text = s(v);
  if (text.length > 40) return <span title={text}>{text.slice(0, 40)}…</span>;
  return text || '—';
}

/* Doc-defined view configurations (doc/04-personas/04-03-equipment-owner.md). */
interface ViewConfig {
  title: string;
  description: string;
  opsFeature?: string; // mutations (audited) via the operations engine
  kpis: { key: string; label: string }[];
  columns: { key: string; label: string; kind: string }[];
  filters: { param: string; label: string; options: { value: string; label: string }[] }[];
}

const VIEWS: Record<string, ViewConfig> = {
  'booking-requests': {
    title: 'Booking Request',
    description: 'Booking requests from farmers — approve/decline, correct details, or force-cancel (fraud/dispute cases).',
    opsFeature: 'equipment_owner_bookings',
    kpis: [
      { key: 'pending', label: 'Pending' },
      { key: 'accepted', label: 'Accepted' },
      { key: 'declined', label: 'Declined' },
      { key: 'expired', label: 'Expired' },
    ],
    columns: [
      { key: 'id', label: 'Request ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'equipmentName', label: 'Equipment', kind: 'text' },
      { key: 'date', label: 'Slot date', kind: 'date' },
      { key: 'slotName', label: 'Slot', kind: 'text' },
      { key: 'rentRupees', label: 'Rent', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'accepted', label: 'Accepted' }, { value: 'rejected', label: 'Declined' }, { value: 'cancelled', label: 'Cancelled' }] },
    ],
  },
  schedule: {
    title: 'Equipment Schedule',
    description: 'Per-unit schedule board — current booking, next booking, and 30-day utilization. Read-only.',
    kpis: [
      { key: 'unitsBookedToday', label: 'Units booked today' },
      { key: 'utilizationPct', label: 'Utilization %' },
      { key: 'idleUnits', label: 'Idle units' },
      { key: 'upcomingReturns', label: 'Upcoming bookings' },
    ],
    columns: [
      { key: 'name', label: 'Equipment', kind: 'text' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: 'ownerId', label: 'Owner', kind: 'text' },
      { key: 'currentBooking', label: 'Current booking', kind: 'booking' },
      { key: 'nextBooking', label: 'Next booking', kind: 'booking' },
      { key: 'utilizationPct', label: 'Utilization (30d)', kind: 'pctbar' },
    ],
    filters: [],
  },
  equipment: {
    title: 'My Equipment',
    description: 'Equipment listings — add, edit, approve/verify, or suspend/reject listings (reasons mandatory).',
    opsFeature: 'equipment_owner_equipment',
    kpis: [
      { key: 'listed', label: 'Listed' },
      { key: 'live', label: 'Live' },
      { key: 'pendingApproval', label: 'Pending approval' },
      { key: 'suspended', label: 'Suspended' },
    ],
    columns: [
      { key: 'name', label: 'Equipment', kind: 'text' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: '_user', label: 'Owner', kind: 'farmer' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'hourlyRate', label: 'Rate/hr', kind: 'money' },
      { key: 'docStatus', label: 'Status', kind: 'badge' },
      { key: 'active', label: 'Active', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'verified', label: 'Live/verified' }, { value: 'pending', label: 'Pending approval' }, { value: 'suspended', label: 'Suspended' }, { value: 'rejected', label: 'Rejected' }] },
    ],
  },
  progress: {
    title: 'Progress Status',
    description: 'Work progress on bookings — in-progress, delayed, and completed with average completion time.',
    opsFeature: 'equipment_owner_bookings',
    kpis: [
      { key: 'inProgress', label: 'In progress' },
      { key: 'delayed', label: 'Delayed' },
      { key: 'completed30d', label: 'Completed (30d)' },
      { key: 'avgCompletionHours', label: 'Avg completion (hrs)' },
    ],
    columns: [
      { key: 'id', label: 'Booking ID', kind: 'text' },
      { key: 'equipmentName', label: 'Equipment', kind: 'text' },
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'date', label: 'Start date', kind: 'date' },
      { key: 'slotName', label: 'Expected end', kind: 'text' },
      { key: 'progressPct', label: 'Progress', kind: 'pctbar' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'accepted', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'delayed', label: 'Delayed' }] },
    ],
  },
};

export default function EquipmentOwnerViewPage() {
  const { view = '' } = useParams();
  const config = VIEWS[view];
  const { features } = useOpsCatalog();
  const opsFeature: OpsFeature | undefined = useMemo(
    () => features?.find((f) => f.key === config?.opsFeature),
    [features, config],
  );

  const [filters, setFilters] = useState<Record<string, string>>({});
  const [data, setData] = useState<VyapariViewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<{ actionKey: string; target: Row | null } | null>(null);

  const load = useCallback(async () => {
    if (!config) return;
    setLoading(true);
    setError(null);
    try {
      setData(await equipmentOwnerApi.view(view, { page: 1, pageSize: 100, ...filters }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load data.');
    } finally {
      setLoading(false);
    }
  }, [config, view, filters]);

  useEffect(() => {
    setFilters({});
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!config) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Unknown view</h1>
        <p className="mt-2 text-sm text-slate-500">
          No feature view named “{view}” exists for Equipment Owner.{' '}
          <Link to="/personas/equipment-owner" className="font-bold text-emerald-700 hover:underline">Back to overview</Link>
        </p>
      </div>
    );
  }

  const rows = data?.rows ?? [];

  const columns: Column<Row>[] = [
    ...config.columns.map((c) => ({ key: c.key, label: c.label, render: (r: Row) => cell(r, c.key, c.kind) })),
    ...(opsFeature?.actions.some((a) => !a.creates)
      ? [{
          key: '__actions',
          label: 'Actions',
          render: (r: Row) => (
            <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
              {opsFeature.actions
                .filter((a) => !a.creates)
                .map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={() => setPending({ actionKey: a.key, target: r })}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      a.tone === 'danger' ? 'bg-red-50 text-red-700 hover:bg-red-100' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
            </div>
          ),
        } as Column<Row>]
      : []),
  ];

  const createActions = opsFeature?.actions.filter((a) => a.creates) ?? [];
  const exportRows = (): ExportPayload => ({
    name: `equipment_owner_${view}`,
    rows: rows.map((r) => Object.fromEntries(config.columns.map((c) => [c.key, s(r[c.key])]))),
  });

  const pendingAction = pending ? opsFeature?.actions.find((a) => a.key === pending.actionKey) : undefined;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to="/personas/equipment-owner" className="hover:underline">Equipment Owner</Link> / feature view
          </p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{config.title}</h1>
          <p className="text-sm text-slate-500">{config.description}</p>
        </div>
        <div className="flex gap-2">
          {createActions.map((a) => (
            <button key={a.key} type="button" onClick={() => setPending({ actionKey: a.key, target: null })} className="btn-primary">
              {a.label}
            </button>
          ))}
          <ExportMenu getPayload={exportRows} disabled={loading} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {config.kpis.map((kpi) => {
          const raw = data?.kpis[kpi.key];
          const value = raw === null || raw === undefined ? '—' : typeof raw === 'number' ? fmtNum(raw) : s(raw);
          return <KpiStat key={kpi.key} label={kpi.label} value={value} />;
        })}
      </div>

      {notice && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">{notice}</p>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-4">
        {config.filters.map((f) => (
          <select
            key={f.param}
            value={filters[f.param] ?? ''}
            onChange={(e) => setFilters((prev) => ({ ...prev, [f.param]: e.target.value }))}
            className="input-field !w-44"
          >
            <option value="">{f.label}: all</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        ))}
        <span className="ml-auto text-xs text-slate-400">
          {fmtNum(rows.length)} row(s){data?.total != null ? ` · ${fmtNum(data.total)} total` : ''}
        </span>
      </div>

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => (opsFeature && rowId(r, opsFeature)) || JSON.stringify(r).slice(0, 48)}
          loading={loading}
          error={error}
        />
      </div>

      {pending && pendingAction && opsFeature && (
        <OpsActionModal
          feature={opsFeature}
          action={pendingAction}
          target={pending.target}
          onClose={() => setPending(null)}
          onDone={() => {
            setNotice(`${pendingAction.label} completed.`);
            void load();
          }}
        />
      )}
    </div>
  );
}
