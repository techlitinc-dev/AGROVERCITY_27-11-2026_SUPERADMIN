import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload, type PdfPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import PersonaToolbar from '../components/PersonaToolbar';
import { ApiClientError, type OpsFeature, type VyapariViewData } from '../lib/api';
import { OpsActionModal, rowId, RowActionsMenu, useOpsCatalog } from './OpsFeaturePage';
import { PERSONAS, personaKeyFromRoute } from '../lib/personas';
import { useAuth } from '../context/AuthContext';

export interface ModuleViewColumn {
  key: string;
  label: ReactNode;
  kind: string; // text | date | money | num | badge | diag | route
  /** Optional secondary values rendered small beneath the primary value. */
  subKeys?: string[];
}

export interface ModuleViewConfig {
  title: string;
  description: string;
  opsFeature?: string; // mutations (audited) via the operations engine
  /** Course rows open the structured course drill-down drawer instead of the generic record drawer. */
  courseDetail?: boolean;
  /** Diary rows open the structured diary entry drawer (user, entry, notes, photos). */
  diaryDetail?: boolean;
  /** Show an "Add scheme" button + audited create form (government schemes). */
  addSchemeForm?: boolean;
  /** Show an "Add news" button + audited publish form (agriculture news). */
  addNewsForm?: boolean;
  kpis: { key: string; label: string }[];
  /** Optional custom KPI formatter (e.g. 7d mover with % change). */
  kpiFormat?: (kpis: KpiMap, key: string) => string | number;
  columns: ModuleViewColumn[];
  filters: FilterDef[];
  /** Render the all-fields search box above the table. */
  searchable?: boolean;
  /** Map a filter param to a response field holding dynamic {value,label} options (e.g. analysisTypes). */
  dynamicFilterOptions?: Record<string, string>;
  /** Optional second table fed from `tabsData` in the response (e.g. Batches & Questions). */
  tabs?: { key: string; label: string; columns: ModuleViewColumn[]; actions?: boolean; opsFeature?: string; courseDetail?: boolean; certificateDetail?: boolean; emptyHint?: string }[];
  /** Auto-refresh interval (ms) — used by live views like Today's Schedule. */
  liveMs?: number;
  /** Minimum table width in px for wide detail tables. */
  minWidth?: number;
  /** Optional PDF report builder — adds "Export PDF" to the export menu (audited). */
  pdfReport?: (ctx: {
    data: VyapariViewData;
    filters: Record<string, string>;
    generatedBy: string;
  }) => PdfPayload | null;
  /** Show a "User report" button opening a per-user PDF export modal (05.04 AI
   * analysis, 05.11 my diary). Defaults to the AI report modal. */
  userReport?: boolean;
  userReportKind?: 'ai' | 'diary';
}

interface ModuleViewPageProps {
  personaLabel: string;
  basePath: string; // e.g. /personas/farmer
  views: Record<string, ModuleViewConfig>;
  fetcher: (view: string, params: Record<string, string | number | undefined>) => Promise<VyapariViewData>;
}

import RecordDetailsDrawer from '../components/RecordDetailsDrawer';
import CourseDetailDrawer from '../components/CourseDetailDrawer';
import CertificateDetailDrawer from '../components/CertificateDetailDrawer';
import DiaryDetailDrawer from '../components/DiaryDetailDrawer';
import SchemeFormModal from '../components/SchemeFormModal';
import NewsFormModal from '../components/NewsFormModal';
import AiUserReportModal from '../components/AiUserReportModal';
import DiaryUserReportModal from '../components/DiaryUserReportModal';
import { cell, compareValues, formatKpi, isBreakdown, matchesFilterInputs, rowMatchesSearch, rowSortValue, s, type FilterDef, type Row } from '../lib/tableCells';
import { fmtNum } from '../lib/exporters';

type KpiMap = Record<string, unknown>;

export default function ModuleViewPage({ personaLabel, basePath, views, fetcher }: ModuleViewPageProps) {
  const { view = '' } = useParams();
  const config = views[view];
  const personaKey = personaKeyFromRoute(basePath.split('/').pop() ?? '');
  const { features } = useOpsCatalog();
  const { user } = useAuth();
  const generatedBy = user?.name || user?.phone || 'Super admin';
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
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<{ actionKey: string; target: Row | null } | null>(null);
  const [schemeFormOpen, setSchemeFormOpen] = useState(false);
  const [newsFormOpen, setNewsFormOpen] = useState(false);
  const [userReportOpen, setUserReportOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [detailRow, setDetailRow] = useState<Row | null>(null);
  const [courseRow, setCourseRow] = useState<Row | null>(null);
  const [certRow, setCertRow] = useState<Row | null>(null);
  const [diaryRow, setDiaryRow] = useState<Row | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!config) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const personaCsv = personaSel.size === PERSONAS.length ? '' : [...personaSel].join(',');
      setData(await fetcher(view, { page: 1, pageSize: 100, ...filters, personas: personaCsv }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [config, view, filters, fetcher, personaSel]);

  useEffect(() => {
    setFilters({});
    setSearch('');
    setSortKey('');
    setPage(1);
    setActiveTab(config?.tabs?.[0]?.key ?? '');
    setDetailRow(null);
    setCourseRow(null);
    setCertRow(null);
    setDiaryRow(null);
    // Honour deep links: ?personas=a,b pre-selects those personas.
    const qp = new URLSearchParams(window.location.search).get('personas');
    setPersonaSel(qp ? new Set(qp.split(',').filter(Boolean)) : new Set(PERSONAS.map((p) => p.key)));
  }, [view, config]);

  useEffect(() => {
    void load();
    if (!config?.liveMs) return;
    const timer = setInterval(() => void load(true), config.liveMs);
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
  const inputFiltered = Object.keys(filters).length ? rawRows.filter((r) => matchesFilterInputs(r, filters)) : rawRows;
  const amountFilters = (config?.filters ?? []).filter((f) => f.type === 'amount');
  const amountFiltered = amountFilters.length
    ? inputFiltered.filter((r) =>
        amountFilters.every((f) => {
          const from = Number(filters[`${f.param}_from`]);
          const to = Number(filters[`${f.param}_to`]);
          if (Number.isNaN(from) && Number.isNaN(to)) return true;
          const raw = r[f.field ?? f.param];
          let val = typeof raw === 'number' ? raw : raw !== null && raw !== undefined && raw !== '' ? Number(raw) : NaN;
          if (!Number.isNaN(val)) val = val / (f.divideBy ?? 1);
          if (Number.isNaN(val)) return false;
          if (!Number.isNaN(from) && val < from) return false;
          if (!Number.isNaN(to) && val > to) return false;
          return true;
        }),
      )
    : inputFiltered;
  // Date-range filters bound to a specific row field (e.g. campaign start date)
  // match client-side; the legacy date_from/date_to inputs stay with matchesFilterInputs.
  const dateFieldFilters = (config?.filters ?? []).filter((f) => f.type === 'date' && f.field);
  const dateFieldFiltered = dateFieldFilters.length
    ? amountFiltered.filter((r) =>
        dateFieldFilters.every((f) => {
          const from = filters[`${f.param}_from`] ?? '';
          const to = filters[`${f.param}_to`] ?? '';
          if (!from && !to) return true;
          const day = String(r[f.field ?? f.param] ?? '').slice(0, 10);
          if (!day) return false;
          if (from && day < from) return false;
          if (to && day > to) return false;
          return true;
        }),
      )
    : amountFiltered;
  const filteredRows = needle ? dateFieldFiltered.filter((r) => rowMatchesSearch(r, needle)) : dateFieldFiltered;

  const sortedRows = sortKey
    ? [...filteredRows].sort((a, b) => compareValues(rowSortValue(a, sortKey), rowSortValue(b, sortKey)) * (sortOrder === 'asc' ? 1 : -1))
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

  const activeOpsFeature = (tab?.opsFeature ? features?.find((f) => f.key === tab.opsFeature) : undefined) ?? opsFeature;
  const showRowActions = Boolean(activeOpsFeature?.actions.some((a) => !a.creates) && (!tab || tab.actions === true || Boolean(tab.opsFeature)));
  const activeFields = tab?.columns ?? config.columns;
  // Course rows drill down to their enrolled users + certificate state;
  // certificate rows drill down to the recipient's details + certificate state;
  // diary rows drill down to the entry detail (user, notes, photos).
  const openDetail = (r: Row) => {
    if (tab?.certificateDetail) setCertRow(r);
    else if (tab?.courseDetail || (!tab && config.courseDetail)) setCourseRow(r);
    else if (!tab && config.diaryDetail) setDiaryRow(r);
    else setDetailRow(r);
  };
  const columns: Column<Row>[] = [
    ...activeFields.map((c) => ({
      key: c.key,
      label: c.label,
      sortable: true,
      render: (r: Row) => {
        const base = cell(r, c.key, c.kind);
        if (!c.subKeys?.length) return base;
        const sub = c.subKeys.map((k) => s(r[k])).filter(Boolean).join(' · ');
        return (
          <div className="min-w-0">
            <div>{base}</div>
            {sub && <p className="mt-0.5 truncate text-[11px] text-slate-500">{sub}</p>}
          </div>
        );
      },
    })),
    ...(showRowActions && activeOpsFeature
      ? [{
          key: '__actions',
          label: 'Actions',
          render: (r: Row) => {
            if (r.isDeleted === true || r.editable === false || s(r.status).toLowerCase() === 'deleted') {
              return <span className="text-[11px] text-slate-400" title={r.editable === false ? 'Edit from the Vehicles tab' : undefined}>—</span>;
            }
            return (
              <RowActionsMenu
                actions={activeOpsFeature.actions.filter((a) => !a.creates)}
                onSelect={(a) => setPending({ actionKey: a.key, target: r })}
              />
            );
          },
        } as Column<Row>]
      : []),
    {
      key: '__details',
      label: 'Details',
      render: (r: Row) => (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); openDetail(r); }}
          className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-emerald-100 hover:text-emerald-800"
        >
          View
        </button>
      ),
    },
  ];

  const createActions = activeOpsFeature?.actions.filter((a) => a.creates) ?? [];
  const exportRows = (): ExportPayload => ({
    name: `${basePath.replace(/\//g, '_')}_${view}`,
    rows: sortedRows.map((r) => Object.fromEntries((tab?.columns ?? config.columns).map((c) => [c.key, s(r[c.key])]))),
  });

  const pendingAction = pending ? activeOpsFeature?.actions.find((a) => a.key === pending.actionKey) : undefined;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to={basePath} className="hover:underline">{personaLabel}</Link> / feature view
          </p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{config.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {config.liveMs ? (
            <span className="text-xs text-slate-400">Auto-refresh {Math.round(config.liveMs / 1000)}s</span>
          ) : null}
          {createActions.map((a) => (
            <button key={a.key} type="button" onClick={() => setPending({ actionKey: a.key, target: null })} className="btn-primary">
              {a.label}
            </button>
          ))}
          {config.addSchemeForm && (
            <button type="button" onClick={() => setSchemeFormOpen(true)} className="btn-primary">
              Add scheme
            </button>
          )}
          {config.addNewsForm && (
            <button type="button" onClick={() => setNewsFormOpen(true)} className="btn-primary">
              Add news
            </button>
          )}
          {config.userReport && (
            <button type="button" onClick={() => setUserReportOpen(true)} className="btn-ghost !py-2 text-xs">
              User report
            </button>
          )}
          <button type="button" onClick={() => void load(true)} disabled={loading || refreshing} className="btn-ghost !py-2 text-xs">
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          <ExportMenu
            getPayload={exportRows}
            getPdf={config.pdfReport && data ? () => config.pdfReport!({ data, filters, generatedBy }) : undefined}
            disabled={loading}
          />
        </div>
      </div>

      {PERSONAS.some((p) => p.key === personaKey) && <PersonaToolbar personaKey={personaKey} activeView={view} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {config.kpis.map((kpi) => {
          const raw = data?.kpis[kpi.key];
          const breakdown = !config.kpiFormat && isBreakdown(raw);
          const value = config.kpiFormat && data ? config.kpiFormat(data.kpis, kpi.key) : formatKpi(raw);
          return (
            <div key={kpi.key} className={breakdown ? 'col-span-2' : ''}>
              <KpiStat label={kpi.label} value={value} compact={breakdown} />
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
        {config.searchable && (
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search all fields…"
            className="input-field !w-60"
            aria-label="Search rows"
          />
        )}
        {config.filters.filter((f) => f.param !== 'personas').map((f) => {
          const dynKey = config.dynamicFilterOptions?.[f.param];
          const dynamic = (dynKey ? data?.[dynKey] ?? [] : []) as { value: string; label: string }[];
          const options = dynamic.length ? dynamic : f.options;
          const current = filters[f.param] ?? '';
          const onChange = (value: string) => { setFilters((prev) => ({ ...prev, [f.param]: value })); setPage(1); };
          if (f.type === 'amount' || (f.type === 'date' && f.field)) {
            return (
              <span key={f.param} className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                {f.label}
                <input
                  type={f.type}
                  value={filters[`${f.param}_from`] ?? ''}
                  onChange={(e) => { setFilters((prev) => ({ ...prev, [`${f.param}_from`]: e.target.value })); setPage(1); }}
                  className="input-field !w-24 !py-1.5 text-xs"
                  aria-label={`${f.label} from`}
                />
                <span className="text-slate-400">to</span>
                <input
                  type={f.type}
                  value={filters[`${f.param}_to`] ?? ''}
                  onChange={(e) => { setFilters((prev) => ({ ...prev, [`${f.param}_to`]: e.target.value })); setPage(1); }}
                  className="input-field !w-24 !py-1.5 text-xs"
                  aria-label={`${f.label} to`}
                />
              </span>
            );
          }
          if (f.type === 'date' || f.type === 'month' || f.type === 'text') {
            return (
              <label key={f.param} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                {f.label}
                <input
                  type={f.type}
                  value={current}
                  placeholder={f.placeholder ?? f.label}
                  onChange={(e) => onChange(e.target.value)}
                  className="input-field !w-40 !py-1.5 text-xs"
                  aria-label={`${f.label} filter`}
                />
              </label>
            );
          }
          return (
            <select
              key={f.param}
              value={current}
              onChange={(e) => onChange(e.target.value)}
              className="input-field !w-48"
              aria-label={`${f.label} filter`}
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
              onClick={() => { setActiveTab(t.key); setPage(1); setSearch(''); }}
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
          empty={tab?.emptyHint}
          sortKey={sortKey}
          sortOrder={sortOrder}
          onSort={onSort}
          onRowClick={openDetail}
          minWidth={config.minWidth}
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

      <RecordDetailsDrawer
        row={detailRow}
        fields={activeFields}
        subtitle={config.title}
        onClose={() => setDetailRow(null)}
      />

      <CourseDetailDrawer
        course={courseRow}
        onClose={() => setCourseRow(null)}
      />

      <CertificateDetailDrawer
        cert={certRow}
        onClose={() => setCertRow(null)}
      />

      <DiaryDetailDrawer
        entry={diaryRow}
        onClose={() => setDiaryRow(null)}
      />

      {pending && pendingAction && activeOpsFeature && (
        <OpsActionModal
          feature={activeOpsFeature}
          action={pendingAction}
          target={pending.target}
          onClose={() => setPending(null)}
          onDone={() => {
            setNotice(`${pendingAction.label} completed.`);
            void load();
          }}
        />
      )}

      {schemeFormOpen && (
        <SchemeFormModal
          onClose={() => setSchemeFormOpen(false)}
          onDone={(schemeName) => {
            setSchemeFormOpen(false);
            setNotice(`Scheme “${schemeName}” added — visible to all personas in the app.`);
            void load();
          }}
        />
      )}

      {newsFormOpen && (
        <NewsFormModal
          onClose={() => setNewsFormOpen(false)}
          onDone={(newsTitle) => {
            setNewsFormOpen(false);
            setNotice(`News “${newsTitle}” published — visible in the News hub of every persona.`);
            void load();
          }}
        />
      )}

      {userReportOpen && (config.userReportKind === 'diary' ? (
        <DiaryUserReportModal generatedBy={generatedBy} onClose={() => setUserReportOpen(false)} />
      ) : (
        <AiUserReportModal generatedBy={generatedBy} onClose={() => setUserReportOpen(false)} />
      ))}
    </div>
  );
}
