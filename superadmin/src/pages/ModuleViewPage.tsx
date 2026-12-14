import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import { ApiClientError, type OpsFeature, type VyapariViewData } from '../lib/api';
import { OpsActionModal, rowId, useOpsCatalog } from './OpsFeaturePage';
import { PERSONAS } from '../lib/personas';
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

export default function ModuleViewPage({ personaLabel, basePath, views, fetcher }: ModuleViewPageProps) {
  const { view = '' } = useParams();
  const config = views[view];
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
    name: `${basePath.replace(/\//g, '_')}_${view}`,
    rows: rows.map((r) => Object.fromEntries(config.columns.map((c) => [c.key, s(r[c.key])]))),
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
        {config.filters.filter((f) => f.param !== 'personas').map((f) => (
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

      {config.tabs && config.tabs.length > 1 && (
        <div className="flex gap-1 border-b border-slate-200">
          {config.tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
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
        {(() => {
          const tab = config.tabs?.find((t) => t.key === activeTab);
          const tabData = tab ? (data as unknown as { tabsData?: Record<string, { rows: Row[]; total: number }> } | null)?.tabsData?.[tab.key] : undefined;
          const tabColumns: Column<Row>[] = (tab?.columns ?? config.columns).map((c) => ({
            key: c.key,
            label: c.label,
            render: (r: Row) => cell(r, c.key, c.kind),
          }));
          return (
            <DataTable
              columns={tab ? tabColumns : columns}
              rows={tab ? (tabData?.rows ?? []) : rows}
              rowKey={(r) => (opsFeature && rowId(r, opsFeature)) || JSON.stringify(r).slice(0, 48)}
              loading={loading}
              error={error}
            />
          );
        })()}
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
