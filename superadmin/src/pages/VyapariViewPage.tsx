import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import { vyapariApi, ApiClientError, type OpsFeature, type VyapariViewData } from '../lib/api';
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
  const tone = ['open', 'active', 'approved', 'verified', 'fulfilled', 'matched', 'live'].includes(t)
    ? 'bg-emerald-100 text-emerald-800'
    : ['pending', 'applicationsreceived', 'paused', 'draft'].includes(t)
      ? 'bg-harvest-100 text-harvest-800'
      : ['rejected', 'expired', 'cancelled', 'closed'].includes(t)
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
  const text = s(v);
  if (text.length > 40) return <span title={text}>{text.slice(0, 40)}…</span>;
  return text || '—';
}

/* Doc-defined view configurations (doc/04-personas/04-02-agri-vyapari.md). */
interface ViewConfig {
  title: string;
  description: string;
  opsFeature: string; // mutations (audited) via the operations engine
  kpis: { key: string; label: string }[];
  kpiFormat?: (kpis: VyapariViewData['kpis'], key: string) => string | number;
  columns: { key: string; label: string; kind: string }[];
  filters: { param: string; label: string; options: { value: string; label: string }[] }[];
}

const VIEWS: Record<string, ViewConfig> = {
  'find-produce': {
    title: 'Find Produce',
    description: 'Produce searches run by vyaparis — review the search log, add corrections, remove junk entries.',
    opsFeature: 'vyapari_searches',
    kpis: [
      { key: 'searches30d', label: 'Searches (30d)' },
      { key: 'uniqueSearchers', label: 'Unique searchers' },
      { key: 'topCrop', label: 'Top searched crop' },
      { key: 'zeroResult', label: 'Zero-result searches' },
    ],
    columns: [
      { key: 'at', label: 'Timestamp', kind: 'date' },
      { key: 'searcherName', label: 'Vyapari', kind: 'text' },
      { key: 'crop', label: 'Crop/commodity', kind: 'text' },
      { key: 'state', label: 'Region', kind: 'text' },
      { key: 'minQty', label: 'Qty', kind: 'num' },
      { key: 'resultCount', label: 'Results', kind: 'num' },
    ],
    filters: [
      { param: 'zeroResult', label: 'Results', options: [{ value: 'false', label: 'Has results' }, { value: 'true', label: 'Zero results' }] },
      { param: 'days', label: 'Window', options: [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }] },
    ],
  },
  'mandi-prices': {
    title: 'Mandi Prices',
    description: 'Mandi price rates — publish overrides and approve or reject submitted rates.',
    opsFeature: 'mandi_rates',
    kpis: [
      { key: 'cropsTracked', label: 'Crops tracked' },
      { key: 'mandisCovered', label: 'Mandis covered' },
      { key: 'updates7d', label: 'Updates (7d)' },
      { key: 'mover', label: '7d mover' },
    ],
    kpiFormat: (kpis, key) => {
      if (key === 'mover') {
        const mover = kpis.mover;
        if (!mover || typeof mover !== 'string') return '—';
        const pct = typeof kpis.moverPct === 'number' ? kpis.moverPct : 0;
        return `${mover} ${pct >= 0 ? '↑' : '↓'}${Math.abs(pct)}%`;
      }
      const v = kpis[key];
      return typeof v === 'number' ? fmtNum(v) : s(v) || '—';
    },
    columns: [
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'mandi', label: 'Mandi', kind: 'text' },
      { key: 'modalPrice', label: 'Modal (₹/q)', kind: 'money' },
      { key: 'minPrice', label: 'Min', kind: 'money' },
      { key: 'maxPrice', label: 'Max', kind: 'money' },
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }] },
    ],
  },
  connections: {
    title: 'My Connections',
    description: 'Follow relationships between vyaparis and counterpart personas — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: [
      { key: 'total', label: 'Total connections' },
      { key: 'new30d', label: 'New (30d)' },
      { key: 'mostConnected', label: 'Most connected vyapari' },
    ],
    columns: [
      { key: 'followerName', label: 'Vyapari', kind: 'text' },
      { key: 'followerPersona', label: 'Persona', kind: 'badge' },
      { key: 'targetName', label: 'Counterpart', kind: 'text' },
      { key: 'targetPersona', label: 'CP persona', kind: 'badge' },
      { key: 'connectedAt', label: 'Connected', kind: 'date' },
    ],
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'farmer', label: 'Farmer' }, { value: 'transporter', label: 'Transporter' }, { value: 'seller', label: 'Seller' }, { value: 'broker', label: 'Vyapari' }] },
    ],
  },
  requirements: {
    title: 'Post Requirement',
    description: 'Requirements posted by vyaparis/buyers — add, edit, approve/reject and delete.',
    opsFeature: 'vyapari_requirements',
    kpis: [
      { key: 'open', label: 'Open' },
      { key: 'matched', label: 'Matched' },
      { key: 'fulfilled', label: 'Fulfilled' },
      { key: 'expired', label: 'Expired/rejected' },
    ],
    columns: [
      { key: 'id', label: 'Req ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'buyerId', label: 'Vyapari', kind: 'text' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'quantity', label: 'Qty', kind: 'num' },
      { key: 'unit', label: 'Unit', kind: 'text' },
      { key: 'maxPrice', label: 'Budget', kind: 'money' },
      { key: 'district', label: 'Region', kind: 'text' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'responses', label: 'Responses', kind: 'num' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'applicationsReceived', label: 'Applications received' }, { value: 'fulfilled', label: 'Fulfilled' }, { value: 'rejected', label: 'Rejected' }] },
    ],
  },
};

export default function VyapariViewPage() {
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
      setData(await vyapariApi.view(view, { page: 1, pageSize: 100, ...filters }));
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
          No feature view named “{view}” exists for Agri Vyapari.{' '}
          <Link to="/personas/agri-vyapari" className="font-bold text-emerald-700 hover:underline">Back to overview</Link>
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
    name: `agri_vyapari_${view}`,
    rows: rows.map((r) => Object.fromEntries(config.columns.map((c) => [c.key, s(r[c.key])]))),
  });

  const pendingAction = pending ? opsFeature?.actions.find((a) => a.key === pending.actionKey) : undefined;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to="/personas/agri-vyapari" className="hover:underline">Agri Vyapari</Link> / feature view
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
        {config.kpis.map((kpi) => (
          <KpiStat
            key={kpi.key}
            label={kpi.label}
            value={data ? (config.kpiFormat ? config.kpiFormat(data.kpis, kpi.key) : (typeof data.kpis[kpi.key] === 'number' ? fmtNum(data.kpis[kpi.key] as number) : s(data.kpis[kpi.key]) || '—')) : '—'}
          />
        ))}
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
