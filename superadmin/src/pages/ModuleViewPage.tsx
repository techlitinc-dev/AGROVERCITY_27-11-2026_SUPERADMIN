import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import PersonaToolbar from '../components/PersonaToolbar';
import { ApiClientError, type OpsFeature, type VyapariViewData } from '../lib/api';
import { OpsActionModal, rowId, useOpsCatalog } from './OpsFeaturePage';
import { PERSONAS, personaKeyFromRoute } from '../lib/personas';
import { fmtNum } from '../lib/exporters';

type Row = Record<string, unknown>;

export interface ModuleViewColumn {
  key: string;
  label: string;
  kind: string; // text | date | money | num | badge | diag | route
}

export interface ModuleViewConfig {
  title: string;
  description: string;
  opsFeature?: string; // mutations (audited) via the operations engine
  kpis: { key: string; label: string }[];
  columns: ModuleViewColumn[];
  filters: { param: string; label: string; options: { value: string; label: string }[] }[];
  /** Map a filter param to a response field holding dynamic {value,label} options (e.g. analysisTypes). */
  dynamicFilterOptions?: Record<string, 'analysisTypes'>;
  /** Optional second table fed from `tabsData` in the response (e.g. Batches & Questions). */
  tabs?: { key: string; label: string; columns: ModuleViewColumn[] }[];
  /** Auto-refresh interval (ms) — used by live views like Today's Schedule. */
  liveMs?: number;
}

interface ModuleViewPageProps {
  personaLabel: string;
  basePath: string; // e.g. /personas/farmer
  views: Record<string, ModuleViewConfig>;
  fetcher: (view: string, params: Record<string, string | number | undefined>) => Promise<VyapariViewData>;
}

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const fmtDate = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN');
};

const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`);

const badge = (text: string) => {
  const t = text.toLowerCase();
  const tone = ['open', 'active', 'approved', 'accepted', 'completed', 'delivered', 'leased', 'verified', 'live', 'growing', 'true', 'matched'].includes(t)
    ? 'bg-emerald-100 text-emerald-800'
    : ['pending', 'paused', 'requested', 'contacted', 'draft', 'suspended'].includes(t)
      ? 'bg-harvest-100 text-harvest-800'
      : ['rejected', 'declined', 'cancelled', 'expired', 'false', 'harvested'].includes(t)
        ? 'bg-red-100 text-red-700'
        : 'bg-slate-100 text-slate-500';
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{text || '—'}</span>;
};

function cell(row: Row, key: string, kind: string) {
  const v = row[key];
  if (kind === 'date') return <span className="text-slate-500">{fmtDate(v)}</span>;
  if (kind === 'money') return money(v);
  if (kind === 'paise') return v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v) / 100))}`;
  if (kind === 'num') return <span className="text-right">{v === null || v === undefined ? '—' : fmtNum(Number(v))}</span>;
  if (kind === 'pct') return <span>{v === null || v === undefined ? '—' : `${Math.round(Number(v) * 100)}%`}</span>;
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
  if (kind === 'badge') return badge(s(v));
  if (kind === 'diag') {
    const d = v as Record<string, unknown> | null;
    const label = d && typeof d === 'object' ? s(d.label ?? d.disease ?? d.issue) : s(v);
    return <span className="font-semibold text-slate-800">{label || '—'}</span>;
  }
  if (kind === 'route') return <span>{s(row.pickup)} → {s(row.drop)}</span>;
  if (kind === 'photos') {
    const n = Array.isArray(v) ? v.length : v ? 1 : 0;
    return n ? (
      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
        {n} photo{n === 1 ? '' : 's'}
      </span>
    ) : (
      <span className="text-xs text-slate-400">—</span>
    );
  }
  if (kind === 'farmer') {
    const u = (row._user ?? {}) as Record<string, unknown>;
    const label = s(u.name) || s(row.farmerName) || s(row.userId) || s(row.farmerId);
    const sub = [s(u.persona), s(u.phone) || s(row.farmerPhone)].filter(Boolean).join(' · ');
    return (
      <div>
        <p className="font-semibold text-slate-900">{label || '—'}</p>
        {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
      </div>
    );
  }
  const text = s(v);
  if (text.length > 40) return <span title={text}>{text.slice(0, 40)}…</span>;
  return text || '—';
}

const isBreakdown = (v: unknown): boolean =>
  (typeof v === 'object' && v !== null) || Array.isArray(v);

function formatKpi(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'number') return fmtNum(raw);
  if (Array.isArray(raw)) return raw.length ? raw.map(formatKpi).join(' · ') : '—';
  if (typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>);
    if (!entries.length) return '—';
    return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${formatKpi(v)}`).join(' · ');
  }
  return String(raw);
}

function compareValues(a: unknown, b: unknown): number {
  const an = typeof a === 'number' ? a : (typeof a === 'string' && a.trim() !== '' && !Number.isNaN(Number(a)) ? Number(a) : null);
  const bn = typeof b === 'number' ? b : (typeof b === 'string' && b.trim() !== '' && !Number.isNaN(Number(b)) ? Number(b) : null);
  if (an !== null && bn !== null) return an - bn;
  if (an !== null) return 1;
  if (bn !== null) return -1;
  const as = s(a);
  const bs = s(b);
  const ad = /^\d{4}-\d{2}-\d{2}/.test(as) ? Date.parse(as) : NaN;
  const bd = /^\d{4}-\d{2}-\d{2}/.test(bs) ? Date.parse(bs) : NaN;
  if (!Number.isNaN(ad) && !Number.isNaN(bd)) return ad - bd;
  return as.localeCompare(bs);
}

export default function ModuleViewPage({ personaLabel, basePath, views, fetcher }: ModuleViewPageProps) {
  const { view = '' } = useParams();
  const config = views[view];
  const personaKey = personaKeyFromRoute(basePath.split('/').pop() ?? '');
  const { features } = useOpsCatalog();
  const opsFeature: OpsFeature | undefined = useMemo(
    () => features?.find((f) => f.key === config?.opsFeature),
    [features, config],
  );

  const [filters, setFilters] = useState<Record<string, string>>({});
  // Multi-select persona filter: all 9 selected (or none) = no filtering.
  const [personaSel, setPersonaSel] = useState<Set<string>>(new Set(PERSONAS.map((p) => p.key)));
  const [personaOpen, setPersonaOpen] = useState(false);
  const personaBoxRef = useRef<HTMLDivElement>(null);
  const [, setSearchParams] = useSearchParams();
  const [data, setData] = useState<VyapariViewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<{ actionKey: string; target: Row | null } | null>(null);
  const [activeTab, setActiveTab] = useState('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const load = useCallback(async () => {
    if (!config) return;
    setLoading(true);
    setError(null);
    try {
      const personaCsv = personaSel.size === PERSONAS.length ? '' : [...personaSel].join(',');
      setData(await fetcher(view, { page: 1, pageSize: 100, ...filters, personas: personaCsv }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load data.');
    } finally {
      setLoading(false);
    }
  }, [config, view, filters, fetcher, personaSel]);

  useEffect(() => {
    setFilters({});
    setSearch('');
    setSortKey('');
    setPage(1);
    setActiveTab(config?.tabs?.[0]?.key ?? '');
    // Honour deep links: ?personas=a,b pre-selects those personas.
    const qp = new URLSearchParams(window.location.search).get('personas');
    setPersonaSel(qp ? new Set(qp.split(',').filter(Boolean)) : new Set(PERSONAS.map((p) => p.key)));
  }, [view, config]);

  useEffect(() => {
    void load();
    if (!config?.liveMs) return;
    const timer = setInterval(() => void load(), config.liveMs);
    return () => clearInterval(timer);
  }, [load, config]);

  // Close the persona dropdown on any click outside of it.
  useEffect(() => {
    if (!personaOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (personaBoxRef.current && !personaBoxRef.current.contains(e.target as Node)) {
        setPersonaOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [personaOpen]);

  // Multi-select dropdown: keep the choice in the URL so views stay shareable.
  const togglePersona = (key: string) => {
    const next = new Set(personaSel);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPersonaSel(next);
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next.size === 0 || next.size === PERSONAS.length) p.delete('personas');
        else p.set('personas', [...next].join(','));
        return p;
      },
      { replace: true },
    );
  };

  if (!config) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Unknown view</h1>
        <p className="mt-2 text-sm text-slate-500">
          No feature view named “{view}” exists for {personaLabel}.{' '}
          <Link to={basePath} className="font-bold text-emerald-700 hover:underline">Back to overview</Link>
        </p>
      </div>
    );
  }

  const tab = config.tabs?.find((t) => t.key === activeTab);
  const tabData = tab ? (data as unknown as { tabsData?: Record<string, { rows: Row[]; total: number }> } | null)?.tabsData?.[tab.key] : undefined;
  const rawRows = tab ? (tabData?.rows ?? []) : (data?.rows ?? []);

  const needle = search.trim().toLowerCase();
  const filteredRows = needle
    ? rawRows.filter((r) =>
        Object.entries(r).some(([k, v]) => {
          if (k === '_user' && v && typeof v === 'object') {
            const u = v as Record<string, unknown>;
            return [u.name, u.phone, u.persona].some((x) => s(x).toLowerCase().includes(needle));
          }
          if (v && typeof v === 'object') return false;
          return s(v).toLowerCase().includes(needle);
        }),
      )
    : rawRows;

  const sortValue = (r: Row, key: string): unknown => {
    if (key === '_user') return (r._user as Record<string, unknown> | undefined)?.name ?? r.userId ?? r.farmerId;
    return r[key];
  };

  const sortedRows = sortKey
    ? [...filteredRows].sort((a, b) => compareValues(sortValue(a, sortKey), sortValue(b, sortKey)) * (sortOrder === 'asc' ? 1 : -1))
    : filteredRows;

  const totalFiltered = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const onSort = (key: string) => {
    if (sortKey === key) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortOrder('asc');
    }
  };

  const columns: Column<Row>[] = [
    ...(tab?.columns ?? config.columns).map((c) => ({ key: c.key, label: c.label, sortable: true, render: (r: Row) => cell(r, c.key, c.kind) })),
    ...(!tab && opsFeature?.actions.some((a) => !a.creates)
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
    name: `${basePath.replace(/\//g, '_')}_${view}`,
    rows: sortedRows.map((r) => Object.fromEntries((tab?.columns ?? config.columns).map((c) => [c.key, s(r[c.key])]))),
  });

  const pendingAction = pending ? opsFeature?.actions.find((a) => a.key === pending.actionKey) : undefined;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to={basePath} className="hover:underline">{personaLabel}</Link> / feature view
          </p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{config.title}</h1>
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

      {PERSONAS.some((p) => p.key === personaKey) && <PersonaToolbar personaKey={personaKey} activeView={view} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {config.kpis.map((kpi) => {
          const raw = data?.kpis[kpi.key];
          const breakdown = isBreakdown(raw);
          return (
            <div key={kpi.key} className={breakdown ? 'col-span-2' : ''}>
              <KpiStat label={kpi.label} value={formatKpi(raw)} compact={breakdown} />
            </div>
          );
        })}
      </div>

      {notice && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">{notice}</p>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <input
          type="search"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search rows…"
          className="input-field !w-52"
          aria-label="Search rows"
        />
        {config.filters.some((f) => f.param === 'personas') && (
          <div className="relative" ref={personaBoxRef}>
            <button
              type="button"
              onClick={() => setPersonaOpen((o) => !o)}
              className="input-field flex !w-52 items-center justify-between gap-2 text-left"
              aria-haspopup="listbox"
              aria-expanded={personaOpen}
            >
              <span className="truncate">
                {personaSel.size === 0 || personaSel.size === PERSONAS.length
                  ? 'Personas: all'
                  : `Personas: ${personaSel.size} selected`}
              </span>
              <span className={`text-slate-400 transition-transform ${personaOpen ? 'rotate-180' : ''}`}>▾</span>
            </button>
            {personaOpen && (
              <div
                className="absolute left-0 z-30 mt-1 max-h-72 w-60 overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                role="listbox"
                aria-multiselectable="true"
              >
                {PERSONAS.map((p) => (
                  <label
                    key={p.key}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-emerald-50"
                  >
                    <input
                      type="checkbox"
                      checked={personaSel.has(p.key)}
                      onChange={() => togglePersona(p.key)}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        {config.filters.filter((f) => f.param !== 'personas').map((f) => {
          const dynKey = config.dynamicFilterOptions?.[f.param];
          const dynamic = dynKey ? data?.[dynKey] ?? [] : [];
          const options = dynamic.length ? dynamic : f.options;
          const current = filters[f.param] ?? '';
          return (
            <select
              key={f.param}
              value={current}
              onChange={(e) => { setFilters((prev) => ({ ...prev, [f.param]: e.target.value })); setPage(1); }}
              className="input-field !w-48"
            >
              <option value="">{f.label}: all</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
              {current && !options.some((o) => o.value === current) && (
                <option value={current}>{current.replace(/_/g, ' ')}</option>
              )}
            </select>
          );
        })}
        <label className="flex items-center gap-1 text-xs text-slate-500">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
            className="input-field !w-20 !py-1.5 text-xs"
            aria-label="Rows per page"
          >
            {[10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <span className="ml-auto text-xs text-slate-400">
          {totalFiltered === 0 ? '0 rows' : `${fmtNum((safePage - 1) * pageSize + 1)}–${fmtNum(Math.min(totalFiltered, safePage * pageSize))} of ${fmtNum(totalFiltered)}`}
          {data?.total != null && data.total > rawRows.length ? ` (${fmtNum(data.total)} upstream)` : ''}
        </span>
      </div>

      {config.tabs && config.tabs.length > 1 && (
        <div className="flex gap-1 border-b border-slate-200">
          {config.tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => { setActiveTab(t.key); setPage(1); }}
              className={`rounded-t-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => (opsFeature && rowId(r, opsFeature)) || JSON.stringify(r).slice(0, 48)}
          loading={loading}
          error={error}
          sortKey={sortKey}
          sortOrder={sortOrder}
          onSort={onSort}
        />
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              ← Prev
            </button>
            <span>Page {safePage} / {totalPages}</span>
            <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
              Next →
            </button>
          </div>
        )}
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
