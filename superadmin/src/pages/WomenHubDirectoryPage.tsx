import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import KpiStat from '../components/KpiStat';
import Modal from '../components/Modal';
import RecordDetailsDrawer from '../components/RecordDetailsDrawer';
import PersonaToolbar from '../components/PersonaToolbar';
import { ApiClientError, womenHubApi } from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { compareValues, rowSortValue, type FilterDef } from '../lib/tableCells';

type Row = Record<string, unknown>;

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const fmtDate = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-IN');
};

const badge = (text: string) => {
  const t = text.toLowerCase();
  const tone = t === 'active' || t === 'responded'
    ? 'bg-emerald-100 text-emerald-800'
    : t === 'pending' || t === 'paused'
      ? 'bg-harvest-100 text-harvest-800'
      : 'bg-slate-100 text-slate-500';
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{text || '—'}</span>;
};

const PAGE_SIZE = 50;

interface DirectoryConfig {
  title: string;
  description: string;
  searchPlaceholder: string;
  filters: FilterDef[];
  kpiDefs: { key: string; label: string }[];
}

const CONFIGS: Record<'businesses' | 'enquiries', DirectoryConfig> = {
  businesses: {
    title: 'Businesses Directory',
    description: 'Every women-hub business with owner, category, location, status and enquiry counts. Read-only.',
    searchPlaceholder: 'Search name, owner, category, area…',
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
    kpiDefs: [
      { key: 'businesses', label: 'Businesses' },
      { key: 'active', label: 'Active' },
      { key: 'paused', label: 'Paused' },
      { key: 'enquiries', label: 'Enquiries received' },
    ],
  },
  enquiries: {
    title: 'Enquiries Directory',
    description: 'Every requirement/enquiry sent to women-hub businesses, joined with the business. Read-only.',
    searchPlaceholder: 'Search enquirer, business, product, message…',
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'responded', label: 'Responded' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
    kpiDefs: [
      { key: 'enquiries', label: 'Enquiries' },
      { key: 'pending', label: 'Pending' },
      { key: 'responded', label: 'Responded' },
      { key: 'responded30d', label: 'Responded (30d)' },
    ],
  },
};

export default function WomenHubDirectoryPage({ view }: { view: 'businesses' | 'enquiries' }) {
  const config = CONFIGS[view];
  const [searchParams, setSearchParams] = useSearchParams();
  const businessIdFilter = view === 'enquiries' ? searchParams.get('businessId') ?? '' : '';

  const [q, setQ] = useState('');
  const [qInput, setQInput] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ kpis: Record<string, number>; rows: Row[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [enquiryDetail, setEnquiryDetail] = useState<Row | null>(null);
  const [sortKey, setSortKey] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [detail, setDetail] = useState<{ business: Row; recentEnquiries: Row[] } | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { q: q || undefined, ...filters, page, pageSize: PAGE_SIZE, businessId: businessIdFilter || undefined };
      const res = view === 'businesses' ? await womenHubApi.businesses(params) : await womenHubApi.enquiries(params);
      setData({ kpis: (res.kpis ?? {}) as Record<string, number>, rows: (res.rows ?? []) as Row[], total: res.total ?? 0 });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load the directory.');
    } finally {
      setLoading(false);
    }
  }, [view, q, filters, page, businessIdFilter]);

  useEffect(() => {
    setQ('');
    setQInput('');
    setFilters({});
    setPage(1);
    setDetailId(null);
    setEnquiryDetail(null);
    setSortKey('');
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!detailId) return;
    setDetail(null);
    setDetailError(null);
    womenHubApi
      .businessDetail(detailId)
      .then(setDetail)
      .catch((err) => setDetailError(err instanceof ApiClientError ? err.message : 'Could not load the business.'));
  }, [detailId]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE)), [data]);

  const rawRows = data?.rows ?? [];
  const tableRows = sortKey
    ? [...rawRows].sort((a, b) => compareValues(rowSortValue(a, sortKey), rowSortValue(b, sortKey)) * (sortOrder === 'asc' ? 1 : -1))
    : rawRows;

  const onSort = (key: string) => {
    if (sortKey === key) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortOrder('asc');
    }
  };

  const viewButton = (onClick: () => void) => (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-emerald-100 hover:text-emerald-800">View</button>
  );

  const businessColumns: Column<Row>[] = [
    { key: 'name', label: 'Business', render: (r) => (
      <div>
        <button
          type="button"
          onClick={() => setDetailId(s(r.id))}
          className="text-left font-semibold text-emerald-700 hover:underline"
        >
          {s(r.name) || '—'}
        </button>
        <p className="text-[11px] text-slate-400">{s(r.id)}</p>
      </div>
    ) },
    { key: 'ownerName', label: 'Owner', render: (r) => s(r.ownerName) || '—' },
    { key: 'category', label: 'Category', render: (r) => badge(s(r.category)) },
    { key: 'location', label: 'Location', render: (r) => s(r.location) || s(r.district) || '—' },
    { key: 'status', label: 'Status', render: (r) => badge(s(r.status)) },
    { key: 'productCount', label: 'Products', render: (r) => fmtNum(Number(r.productCount ?? 0)) },
    { key: 'enquiryCount', label: 'Enquiries', render: (r) => fmtNum(Number(r.enquiryCount ?? 0)) },
    { key: 'createdAt', label: 'Created', sortable: true, render: (r) => <span className="text-slate-500">{fmtDate(r.createdAt)}</span> },
    { key: '__details', label: 'Details', render: (r) => viewButton(() => setDetailId(s(r.id))) },
  ];

  const enquiryColumns: Column<Row>[] = [
    { key: 'businessName', label: 'Business', render: (r) => (
      <button
        type="button"
        onClick={() => setDetailId(s(r.businessId))}
        className="font-semibold text-emerald-700 hover:underline"
      >
        {s(r.businessName) || s(r.businessId)}
      </button>
    ) },
    { key: 'fromName', label: 'Enquirer', render: (r) => s(r.fromName) || '—' },
    { key: 'productName', label: 'Product', render: (r) => s(r.productName) || '—' },
    { key: 'message', label: 'Message', render: (r) => {
      const text = s(r.message);
      return <span title={text} className="break-words">{text.length > 60 ? `${text.slice(0, 60)}…` : text || '—'}</span>;
    } },
    { key: 'status', label: 'Status', render: (r) => badge(s(r.status) || 'pending') },
    { key: 'response', label: 'Response', render: (r) => {
      const text = s(r.response);
      return <span title={text} className="break-words">{text.length > 60 ? `${text.slice(0, 60)}…` : text || '—'}</span>;
    } },
    { key: 'createdAt', label: 'Received', render: (r) => <span className="text-slate-500">{fmtDate(r.createdAt)}</span> },
    { key: 'respondedAt', label: 'Responded', sortable: true, render: (r) => <span className="text-slate-500">{fmtDate(r.respondedAt)}</span> },
    { key: '__details', label: 'Details', render: (r) => viewButton(() => setEnquiryDetail(r)) },
  ];

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQ(qInput.trim());
  };

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          <Link to="/personas/women-hub" className="hover:underline">Persona / Women Hub</Link> / Directory
        </p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{config.title}</h1>
        <p className="mt-1 text-sm text-slate-500">{config.description}</p>
      </div>

      <PersonaToolbar personaKey="womenHub" activeView={view} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {config.kpiDefs.map((k) => (
          <KpiStat key={k.key} label={k.label} value={data ? fmtNum(data.kpis[k.key] ?? 0) : '—'} />
        ))}
      </div>

      {businessIdFilter && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span>Filtered to business <strong>{businessIdFilter}</strong></span>
          <button
            type="button"
            onClick={() => setSearchParams({}, { replace: true })}
            className="rounded bg-white px-2 py-0.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            Clear
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={submitSearch} className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-none">
          <input
            type="search"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder={config.searchPlaceholder}
            aria-label={`Search ${config.title}`}
            className="input-field w-64 min-w-0 max-w-full flex-1 sm:flex-none"
          />
          <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">
            Search
          </button>
        </form>
        {config.filters.map((f) => (
          <label key={f.param} className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            {f.label}
            {f.type === 'date' ? (
              <input
                type="date"
                value={filters[f.param] ?? ''}
                onChange={(e) => {
                  setPage(1);
                  setFilters((prev) => ({ ...prev, [f.param]: e.target.value }));
                }}
                className="input-field !w-40"
                aria-label={`${f.label} filter`}
              />
            ) : (
              <select
                value={filters[f.param] ?? ''}
                onChange={(e) => {
                  setPage(1);
                  setFilters((prev) => ({ ...prev, [f.param]: e.target.value }));
                }}
                className="input-field"
                aria-label={`${f.label} filter`}
              >
                <option value="">All</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            )}
          </label>
        ))}
      </div>

      <section className="card p-4">
        <DataTable
          columns={(view === 'businesses' ? businessColumns : enquiryColumns).map((c) => ({ ...c, sortable: c.key === '__details' ? false : (c.sortable ?? true) }))}
          rows={tableRows}
          rowKey={(r) => s(r.id)}
          loading={loading}
          error={error}
          empty={q || Object.values(filters).some(Boolean) ? 'No records match the current search/filters.' : 'No records yet.'}
          onRowClick={view === 'businesses' ? (r) => setDetailId(s(r.id)) : (r) => setEnquiryDetail(r)}
          sortKey={sortKey}
          sortOrder={sortOrder}
          onSort={onSort}
          minWidth={860}
        />
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>
            {data ? `${fmtNum(data.total)} record${data.total === 1 ? '' : 's'} · page ${page} of ${totalPages}` : ''}
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      <RecordDetailsDrawer
        row={enquiryDetail}
        title={enquiryDetail ? `Enquiry · ${s(enquiryDetail.fromName) || 'Customer'}` : undefined}
        subtitle="Women Hub enquiry"
        fields={enquiryColumns.filter((c) => c.key !== '__details')}
        onClose={() => setEnquiryDetail(null)}
      />

      {detailId && (
        <Modal title={detail ? s(detail.business.name) || 'Business' : 'Business'} onClose={() => setDetailId(null)} wide>
          {detailError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{detailError}</div>
          )}
          {!detail && !detailError && <p className="text-sm text-slate-500">Loading…</p>}
          {detail && (
            <div className="space-y-3 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                <dt className="text-slate-400">Business ID</dt><dd className="font-semibold">{s(detail.business.id)}</dd>
                <dt className="text-slate-400">Owner</dt><dd className="font-semibold">{s(detail.business.ownerName) || '—'}</dd>
                <dt className="text-slate-400">Category</dt><dd>{s(detail.business.category) || '—'}</dd>
                <dt className="text-slate-400">Status</dt><dd>{badge(s(detail.business.status))}</dd>
                <dt className="text-slate-400">Location</dt><dd>{s(detail.business.location) || s(detail.business.district) || '—'}</dd>
                <dt className="text-slate-400">Service area</dt><dd>{s(detail.business.serviceArea) || '—'}</dd>
                <dt className="text-slate-400">Working</dt><dd>{[s(detail.business.workingDays), s(detail.business.workingTime)].filter(Boolean).join(' · ') || '—'}</dd>
                <dt className="text-slate-400">Created</dt><dd>{fmtDate(detail.business.createdAt)}</dd>
                <dt className="text-slate-400">Products</dt><dd>{fmtNum(Number(detail.business.productCount ?? 0))}</dd>
                <dt className="text-slate-400">Enquiries</dt>
                <dd>
                  {fmtNum(Number(detail.business.enquiryCount ?? 0))}
                  {' '}({fmtNum(Number(detail.business.pendingEnquiries ?? 0))} pending · {fmtNum(Number(detail.business.respondedEnquiries ?? 0))} responded)
                </dd>
              </dl>
              {s(detail.business.description) && (
                <p className="rounded-lg bg-slate-50 p-3 text-slate-600 break-words">{s(detail.business.description)}</p>
              )}
              <div>
                <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">Recent enquiries</h3>
                {detail.recentEnquiries.length === 0 && <p className="text-slate-400">No enquiries yet.</p>}
                <ul className="space-y-1.5">
                  {detail.recentEnquiries.map((e) => (
                    <li key={s(e.id)} className="rounded-lg border border-slate-100 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{s(e.fromName) || '—'}</span>
                        {badge(s(e.status) || 'pending')}
                      </div>
                      <p className="mt-0.5 text-slate-600 break-words">{s(e.message) || '—'}</p>
                      {s(e.response) && (
                        <p className="mt-0.5 text-emerald-700 break-words">↳ {s(e.response)}</p>
                      )}
                      <p className="mt-0.5 text-[11px] text-slate-400">{fmtDate(e.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="pt-1">
                <Link
                  to={`/personas/women-hub/enquiries?businessId=${encodeURIComponent(s(detail.business.id))}`}
                  className="font-bold text-emerald-700 hover:underline"
                >
                  View all enquiries for this business →
                </Link>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
