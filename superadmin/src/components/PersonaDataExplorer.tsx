import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DataTable, { type Column } from './DataTable';
import ExportMenu, { type ExportPayload } from './ExportMenu';
import KpiStat from './KpiStat';
import RecordDetailsDrawer from './RecordDetailsDrawer';
import type { VyapariViewData } from '../lib/api';
import { PERSONA_TABLES, PERSONA_USER_COLUMNS, fetchPersonaUsers, type ExplorerTable } from '../lib/personaTables';
import {
  cell,
  compareValues,
  formatKpi,
  isBreakdown,
  matchesFilterInputs,
  rowMatchesSearch,
  rowSortValue,
  s,
  type FilterDef,
  type Row,
} from '../lib/tableCells';
import { fmtNum } from '../lib/exporters';

interface PersonaDataExplorerProps {
  personaKey: string;
}

const USER_FILTERS: FilterDef[] = [
  { param: 'kyc_status', label: 'KYC', options: [{ value: 'verified', label: 'Verified' }, { value: 'pending', label: 'Pending' }, { value: 'rejected', label: 'Rejected' }] },
  { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }] },
];

export default function PersonaDataExplorer({ personaKey }: PersonaDataExplorerProps) {
  const set = PERSONA_TABLES[personaKey];
  const [activeKey, setActiveKey] = useState('users');
  const [activeTabKey, setActiveTabKey] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<VyapariViewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailRow, setDetailRow] = useState<Row | null>(null);

  const isUsers = activeKey === 'users';
  const table: ExplorerTable | undefined = useMemo(
    () => (isUsers ? undefined : set?.tables.find((t) => t.key === activeKey)),
    [isUsers, set, activeKey],
  );

  useEffect(() => {
    setActiveKey('users');
    setActiveTabKey('');
    setFilters({});
    setSearch('');
    setSortKey('');
    setPage(1);
    setDetailRow(null);
  }, [personaKey]);

  useEffect(() => {
    setActiveTabKey(table?.tabs?.[0]?.key ?? '');
    setFilters({});
    setSearch('');
    setSortKey('');
    setPage(1);
    setDetailRow(null);
  }, [activeKey, table]);

  const serverPaginated = isUsers || Boolean(table?.serverPaginated);
  const fetcher = useMemo(
    () => (isUsers ? fetchPersonaUsers(personaKey) : table?.fetcher),
    [isUsers, personaKey, table],
  );

  const load = useCallback(async () => {
    if (!fetcher) return;
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number | undefined> = { ...filters };
      if (serverPaginated) {
        params.page = page;
        params.pageSize = pageSize;
        if (search.trim()) params[isUsers ? 'q' : 'search'] = search.trim();
      } else {
        params.page = 1;
        params.pageSize = 100;
      }
      setData(await fetcher(params));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load table data.');
    } finally {
      setLoading(false);
    }
  }, [fetcher, filters, serverPaginated, page, pageSize, search, isUsers]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!set) return null;

  const activeTab = table?.tabs?.find((t) => t.key === activeTabKey);
  const tabData = activeTab ? data?.tabsData?.[activeTab.key] : undefined;
  const rawRows = isUsers
    ? (data?.rows ?? [])
    : activeTab
      ? (tabData?.rows ?? [])
      : (data?.rows ?? []);

  const needle = search.trim().toLowerCase();
  const inputFiltered = !serverPaginated && Object.keys(filters).length ? rawRows.filter((r) => matchesFilterInputs(r, filters)) : rawRows;
  const filteredRows = !serverPaginated && needle ? inputFiltered.filter((r) => rowMatchesSearch(r, needle)) : inputFiltered;

  const defaultSort = isUsers ? 'createdAt' : '';
  const effectiveSort = sortKey || defaultSort;
  const sortedRows = effectiveSort
    ? [...filteredRows].sort((a, b) => compareValues(rowSortValue(a, effectiveSort), rowSortValue(b, effectiveSort)) * (sortOrder === 'asc' ? 1 : -1))
    : filteredRows;

  const totalFiltered = serverPaginated ? (data?.total ?? 0) : sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = serverPaginated ? sortedRows : sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const activeFields = isUsers ? PERSONA_USER_COLUMNS : (activeTab?.columns ?? table?.columns ?? []);
  const activeFilters = isUsers ? USER_FILTERS : (table?.filters ?? []);

  const customCols = !activeTab ? table?.customColumns : undefined;
  const columns: Column<Row>[] = [
    ...activeFields.map((c, idx) => ({
      key: c.key,
      label: c.label,
      sortable: true,
      render: customCols?.[idx]?.render ?? ((r: Row) => cell(r, c.key, c.kind)),
    })),
    {
      key: '__details',
      label: 'Details',
      render: (r: Row) => (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setDetailRow(r); }}
          className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-emerald-100 hover:text-emerald-800"
        >
          View
        </button>
      ),
    },
  ];

  const onSort = (key: string) => {
    if (effectiveSort === key) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const exportRows = (): ExportPayload => ({
    name: isUsers ? `persona_${personaKey}_users` : (table?.exportName ?? `${personaKey}_${activeKey}`),
    rows: sortedRows.map((r) => Object.fromEntries(activeFields.map((c) => [c.key, s(r[c.key])]))),
  });

  const kpis = !isUsers && table?.kpis?.length ? table.kpis : [];

  return (
    <section className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Detailed data tables</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Browse users and every feature table for this persona. Click any row to see full details.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="btn-ghost !py-1.5 text-xs">
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <ExportMenu getPayload={exportRows} disabled={loading || rows.length === 0} />
          <Link
            to={isUsers ? `/users?role=${personaKey}` : (table?.fullPath ?? set.basePath)}
            className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            {isUsers ? 'Open in Users & KYC →' : 'Open full view →'}
          </Link>
        </div>
      </div>

      <div className="mb-3 flex gap-1.5 overflow-x-auto border-b border-slate-200 pb-2" role="tablist" aria-label="Persona tables">
        <button
          type="button"
          role="tab"
          aria-selected={isUsers}
          onClick={() => setActiveKey('users')}
          className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            isUsers ? 'bg-emerald-600 text-white' : 'bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
          }`}
        >
          Users
        </button>
        {set.tables.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeKey === t.key}
            onClick={() => setActiveKey(t.key)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeKey === t.key ? 'bg-emerald-600 text-white' : 'bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {kpis.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const raw = data?.kpis[kpi.key];
            const breakdown = isBreakdown(raw);
            return (
              <div key={kpi.key} className={breakdown ? 'col-span-2' : ''}>
                <KpiStat label={kpi.label} value={formatKpi(raw)} compact={breakdown} />
              </div>
            );
          })}
        </div>
      )}

      {table?.tabs && table.tabs.length > 1 && (
        <div className="mb-3 flex gap-1 border-b border-slate-200">
          {table.tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => { setActiveTabKey(t.key); setPage(1); }}
              className={`rounded-t-xl px-4 py-2 text-xs font-bold transition ${
                activeTabKey === t.key ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder={isUsers ? 'Search name, mobile, ID…' : 'Search rows…'}
          className="input-field !w-52"
          aria-label="Search table rows"
        />
        {activeFilters.map((f) => {
          const dynKey = table?.dynamicFilterOptions?.[f.param];
          const dynamic = dynKey ? (data?.[dynKey] as { value: string; label: string }[] | undefined) ?? [] : [];
          const options = dynamic.length ? dynamic : f.options;
          const current = filters[f.param] ?? '';
          const onChange = (value: string) => { setFilters((prev) => ({ ...prev, [f.param]: value })); setPage(1); };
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
              className="input-field !w-44"
              aria-label={`${f.label} filter`}
            >
              <option value="">{f.label}: all</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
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
        </span>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => s(r.id ?? r.docId ?? r.orderId ?? r.phone ?? JSON.stringify(r)).slice(0, 60)}
        loading={loading}
        error={error}
        empty={isUsers ? 'No users added for this persona yet.' : 'No records found for this table.'}
        sortKey={effectiveSort}
        sortOrder={sortOrder}
        onSort={onSort}
        onRowClick={(r) => setDetailRow(r)}
        minWidth={900}
      />

      {totalPages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={loading || safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ← Prev
          </button>
          <span>Page {safePage} / {totalPages}</span>
          <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={loading || safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            Next →
          </button>
        </div>
      )}

      <RecordDetailsDrawer
        row={detailRow}
        fields={activeFields}
        subtitle={isUsers ? 'Persona user' : table?.label}
        onClose={() => setDetailRow(null)}
        footer={
          detailRow ? (
            <Link
              to={isUsers && detailRow.id ? `/users/${encodeURIComponent(s(detailRow.id))}` : (table?.fullPath ?? set.basePath)}
              className="text-xs font-bold text-emerald-700 hover:underline"
            >
              {isUsers ? 'Open full user profile (activity, KYC, sessions) →' : 'Open full view to edit or take actions →'}
            </Link>
          ) : undefined
        }
      />
    </section>
  );
}
