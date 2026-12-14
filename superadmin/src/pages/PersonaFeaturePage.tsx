import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import PersonaToolbar from '../components/PersonaToolbar';
import { api, ApiClientError, type AmsProductsResponse } from '../lib/api';
import { fmtNum } from '../lib/exporters';

type Row = Record<string, unknown>;

interface FetchResult {
  data: Row[];
  total: number;
  kpis?: AmsProductsResponse['kpis'];
  categories?: string[];
}

interface FeatureConfig {
  title: string;
  description: string;
  kpiDefs?: { key: keyof AmsProductsResponse['kpis']; label: string; money?: boolean }[];
  fetcher?: (params: Record<string, string | undefined>) => Promise<FetchResult>;
  params?: (filters: Record<string, string>) => Record<string, string | undefined>;
  columns: Column<Row>[];
  filters?: { key: string; label: string; options: { value: string; label: string }[] }[];
  dynamicFilterOptions?: Record<string, (categories: string[]) => { value: string; label: string }[]>;
  searchable?: boolean;
  paginated?: boolean;
  pageSize?: number;
  exportName: string;
}

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const first = (row: Row, keys: string[]): string => {
  for (const k of keys) if (row[k] !== undefined && row[k] !== null && row[k] !== '') return s(row[k]);
  return '—';
};
const fmtDate = (v: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-IN');
};
const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`);
const badge = (text: string, tone: 'emerald' | 'harvest' | 'red' | 'slate' = 'slate') => {
  const tones = {
    emerald: 'bg-emerald-100 text-emerald-800',
    harvest: 'bg-harvest-100 text-harvest-800',
    red: 'bg-red-100 text-red-700',
    slate: 'bg-slate-100 text-slate-500',
  };
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tones[tone]}`}>{text || '—'}</span>;
};
const statusBadge = (status: string) =>
  badge(status, status === 'live' || status === 'active' || status === 'delivered' ? 'emerald' : status === 'pending' ? 'harvest' : status === 'rejected' || status === 'suspended' ? 'red' : 'slate');

const CONFIGS: Record<string, FeatureConfig> = {
  products: {
    title: 'My Products',
    description: 'Products listed by Agri Market Sellers across shops (newest first).',
    fetcher: (p) => api.amsProducts(p),
    searchable: true,
    paginated: true,
    pageSize: 20,
    kpiDefs: [
      { key: 'live', label: 'Live (in stock)' },
      { key: 'outOfStock', label: 'Out of stock' },
      { key: 'lowStock', label: 'Low stock' },
      { key: 'avgPrice', label: 'Avg selling price', money: true },
    ],
    filters: [
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'live', label: 'Live (in stock)' },
          { value: 'low_stock', label: 'Low stock' },
          { value: 'out_of_stock', label: 'Out of stock' },
          { value: 'discontinued', label: 'Discontinued' },
        ],
      },
      { key: 'category', label: 'Category', options: [] },
    ],
    dynamicFilterOptions: {
      category: (cats) => cats.map((c) => ({ value: c, label: c })),
    },
    columns: [
      {
        key: 'name',
        label: 'Product',
        render: (r) => (
          <div>
            <p className="font-semibold text-slate-900">{first(r, ['name', 'title'])}</p>
            {s(r.unit) && <p className="text-[11px] text-slate-400">per {s(r.unit)}</p>}
          </div>
        ),
      },
      { key: 'category', label: 'Category', render: (r) => s(r.category) || '—' },
      {
        key: 'shop',
        label: 'Shop / Seller',
        render: (r) => (
          <div>
            <p className="font-medium text-slate-800">{first(r, ['shopName', 'sellerName'])}</p>
            {(s(r.sellerName) || s(r.sellerPhone)) && (
              <p className="text-[11px] text-slate-400">
                {[s(r.sellerName), s(r.sellerPhone)].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'price',
        label: 'Selling price',
        render: (r) => (
          <div>
            <p className="font-semibold text-slate-900">{money(r.price)}</p>
            {typeof r.mrp === 'number' && typeof r.price === 'number' && r.mrp > r.price && (
              <p className="text-[11px] text-slate-400 line-through">MRP {money(r.mrp)}</p>
            )}
          </div>
        ),
      },
      { key: 'stockQty', label: 'Stock', render: (r) => fmtNum(Number(r.stockQty ?? r.stock ?? 0)) },
      {
        key: 'status',
        label: 'Status',
        render: (r) => (
          <div className="flex flex-wrap gap-1">
            {statusBadge(s(r.status) === 'active' ? 'live' : s(r.status))}
            {r.stockState === 'out_of_stock' && badge('out of stock', 'red')}
            {r.stockState === 'low_stock' && badge('low stock', 'harvest')}
          </div>
        ),
      },
      { key: 'createdAt', label: 'Listed', render: (r) => fmtDate(first(r, ['createdAt', 'listedAt'])) },
    ],
    exportName: 'ams_products',
  },
  orders: {
    title: 'Orders Received',
    description: 'Marketplace orders placed with Agri Market Seller shops.',
    fetcher: (p) => api.marketOrders(p),
    searchable: true,
    filters: [
      { key: 'status', label: 'Status', options: [{ value: 'placed', label: 'Placed' }, { value: 'shipped', label: 'Shipped' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'returned', label: 'Returned' }] },
      { key: 'paymentStatus', label: 'Payment', options: [{ value: 'paid', label: 'Paid' }, { value: 'pending', label: 'Pending' }, { value: 'refunded', label: 'Refunded' }] },
    ],
    columns: [
      { key: 'id', label: 'Order', render: (r) => <span className="font-semibold text-slate-900">{first(r, ['id', 'orderId'])}</span> },
      { key: 'date', label: 'Date', render: (r) => fmtDate(first(r, ['createdAt', 'placedAt', 'date'])) },
      { key: 'buyer', label: 'Buyer', render: (r) => first(r, ['buyerName', 'buyer', 'customerName']) },
      { key: 'shop', label: 'Shop', render: (r) => first(r, ['shopName', 'shop', 'sellerName']) },
      { key: 'items', label: 'Items', render: (r) => fmtNum(Number(r.itemsCount ?? r.items ?? 0)) },
      { key: 'amount', label: 'Amount', render: (r) => money(r.amount ?? r.total) },
      { key: 'paymentStatus', label: 'Payment', render: (r) => statusBadge(s(r.paymentStatus)) },
      { key: 'status', label: 'Fulfilment', render: (r) => statusBadge(s(r.status)) },
    ],
    exportName: 'ams_orders',
  },
  shops: {
    title: 'Shop Profile',
    description: 'Seller shop profiles with moderation status — approve/suspend via the Shops (Moderate) operations page.',
    fetcher: (p) => api.amsShops(p.search).then((r) => ({ data: r.data as Row[], total: r.total })),
    searchable: true,
    columns: [
      { key: 'shopName', label: 'Shop', render: (u: Row) => <span className="font-semibold text-slate-900">{s(u.shopName)}</span> },
      { key: 'ownerName', label: 'Owner', render: (u) => s(u.ownerName) },
      { key: 'ownerPhone', label: 'Mobile', render: (u) => s(u.ownerPhone) },
      { key: 'deliveryArea', label: 'Delivery area', render: (u) => s(u.deliveryArea) || '—' },
      { key: 'status', label: 'Status', render: (u) => statusBadge(s(u.status)) },
      { key: 'createdAt', label: 'Created', render: (u) => fmtDate(s(u.createdAt)) },
    ],
    exportName: 'ams_shops',
  },
  enquiries: {
    title: 'Enquiry Management',
    description: 'Product enquiries from buyers across all AMS shops.',
    fetcher: (p) => api.amsList('enquiries', p.search).then((r) => ({ data: r.data as Row[], total: r.total })),
    searchable: true,
    columns: [
      { key: 'id', label: 'Enquiry', render: (r: Row) => <span className="font-semibold text-slate-900">{s(r.id)}</span> },
      { key: 'createdAt', label: 'Date', render: (r) => fmtDate(s(r.createdAt)) },
      { key: 'buyerName', label: 'Buyer', render: (r) => s(r.buyerName) || '—' },
      { key: 'sellerName', label: 'Seller', render: (r) => s(r.sellerName) || '—' },
      { key: 'productTitle', label: 'Product', render: (r) => s(r.productTitle) },
      { key: 'message', label: 'Message', render: (r) => s(r.message) },
      { key: 'status', label: 'Status', render: (r) => statusBadge(s(r.status)) },
    ],
    exportName: 'ams_enquiries',
  },
  quotations: {
    title: 'Quotation Management',
    description: 'Quotations issued by AMS shops to buyers.',
    fetcher: (p) => api.amsList('quotations', p.search).then((r) => ({ data: r.data as Row[], total: r.total })),
    searchable: true,
    columns: [
      { key: 'id', label: 'Quote', render: (r: Row) => <span className="font-semibold text-slate-900">{s(r.id)}</span> },
      { key: 'createdAt', label: 'Date', render: (r) => fmtDate(s(r.createdAt)) },
      { key: 'sellerName', label: 'Seller', render: (r) => s(r.sellerName) || '—' },
      { key: 'buyerName', label: 'Buyer', render: (r) => s(r.buyerName) || '—' },
      { key: 'itemsCount', label: 'Items', render: (r) => fmtNum(Number(r.itemsCount ?? 0)) },
      { key: 'totalPaisa', label: 'Amount', render: (r) => money(Number(r.totalPaisa ?? 0) / 100) },
      { key: 'validUntil', label: 'Valid until', render: (r) => fmtDate(s(r.validUntil)) },
      { key: 'status', label: 'Status', render: (r) => statusBadge(s(r.status)) },
    ],
    exportName: 'ams_quotations',
  },
  stock: {
    title: 'Stock Management',
    description: 'Stock movement ledger (in / out / adjust) across AMS shops.',
    fetcher: (p) => api.amsList('stock', p.search).then((r) => ({ data: r.data as Row[], total: r.total })),
    searchable: true,
    columns: [
      { key: 'id', label: 'Entry', render: (r: Row) => <span className="font-semibold text-slate-900">{s(r.id)}</span> },
      { key: 'createdAt', label: 'Date', render: (r) => fmtDate(s(r.createdAt)) },
      { key: 'productTitle', label: 'Product', render: (r) => s(r.productTitle) },
      { key: 'sellerName', label: 'Seller', render: (r) => s(r.sellerName) || '—' },
      { key: 'kind', label: 'Kind', render: (r) => statusBadge(s(r.kind)) },
      { key: 'quantity', label: 'Qty', render: (r) => fmtNum(Number(r.quantity ?? 0)) },
      { key: 'before', label: 'Before', render: (r) => fmtNum(Number(r.before ?? 0)) },
      { key: 'after', label: 'After', render: (r) => fmtNum(Number(r.after ?? 0)) },
    ],
    exportName: 'ams_stock',
  },
  offers: {
    title: 'Offers & Discounts',
    description: 'Coupons and discount codes issued by AMS shops.',
    fetcher: (p) => api.amsList('offers', p.search).then((r) => ({ data: r.data as Row[], total: r.total })),
    searchable: true,
    columns: [
      { key: 'code', label: 'Code', render: (r: Row) => <span className="font-semibold text-slate-900">{s(r.code)}</span> },
      { key: 'sellerName', label: 'Shop', render: (r) => s(r.sellerName) || '—' },
      { key: 'percentOff', label: '% off', render: (r) => (Number(r.percentOff ?? 0) ? `${r.percentOff}%` : '—') },
      { key: 'discountPaisa', label: 'Flat off', render: (r) => (Number(r.discountPaisa ?? 0) ? money(Number(r.discountPaisa) / 100) : '—') },
      { key: 'validUntil', label: 'Valid until', render: (r) => fmtDate(s(r.validUntil)) },
      { key: 'uses', label: 'Uses', render: (r) => fmtNum(Number(r.uses ?? 0)) },
    ],
    exportName: 'ams_offers',
  },
};

export default function PersonaFeaturePage() {
  const { feature = '' } = useParams();
  const [searchParams] = useSearchParams();
  const initialSearch = searchParams.get('search') ?? '';
  const config = CONFIGS[feature];

  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(config?.pageSize ?? 20);
  const [sortKey, setSortKey] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [kpis, setKpis] = useState<AmsProductsResponse['kpis'] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!config?.fetcher) return;
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | undefined> = { ...filters };
      if (config.paginated) {
        params.page = String(page);
        params.pageSize = String(pageSize);
      }
      if (config.searchable && search.trim()) params.search = search.trim();
      const res = await config.fetcher(params);
      setRows(res.data ?? []);
      setTotal(res.total ?? 0);
      setKpis(res.kpis ?? null);
      setCategories(res.categories ?? []);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load data.');
    } finally {
      setLoading(false);
    }
  }, [config, filters, search, page, pageSize]);

  useEffect(() => {
    setFilters({});
    setSearch(initialSearch);
    setPage(1);
    setPageSize(config?.pageSize ?? 20);
    setSortKey('');
  }, [feature, initialSearch, config]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!config) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Unknown view</h1>
        <p className="mt-2 text-sm text-slate-500">No feature view named “{feature}” exists for this persona.</p>
      </div>
    );
  }

  const exportRows = (): ExportPayload => ({
    name: config.exportName,
    rows: rows.map((r) =>
      Object.fromEntries(config.columns.map((c) => [c.key, first(r, [c.key])])),
    ),
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  const sortVal = (r: Row, key: string): unknown => {
    if (key === 'shop') return r.shopName || r.sellerName || '';
    if (key === 'status') return r.stockState === 'out_of_stock' ? 'out_of_stock' : r.status;
    return r[key];
  };
  const displayRows = sortKey
    ? [...rows].sort((a, b) => {
        const av = sortVal(a, sortKey);
        const bv = sortVal(b, sortKey);
        const an = typeof av === 'number' ? av : Number(av);
        const bn = typeof bv === 'number' ? bv : Number(bv);
        const cmp = av !== '' && bv !== '' && !Number.isNaN(an) && !Number.isNaN(bn)
          ? an - bn
          : s(av).localeCompare(s(bv));
        return cmp * (sortOrder === 'asc' ? 1 : -1);
      })
    : rows;

  const tableColumns = config.columns.map((c) => ({ ...c, sortable: true }));
  const onSort = (key: string) => {
    if (sortKey === key) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortOrder('asc');
    }
  };

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to="/personas/agri-market-seller" className="hover:underline">Agri Market Seller</Link> / feature view
          </p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{config.title}</h1>
          {config.description && <p className="mt-1 text-xs text-slate-500">{config.description}</p>}
        </div>
        <ExportMenu getPayload={exportRows} disabled={loading} />
      </div>

      <PersonaToolbar personaKey="agriMarketSeller" activeView={feature} />

      {config.kpiDefs && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {config.kpiDefs.map((k) => {
            const raw = kpis?.[k.key];
            const value = raw === null || raw === undefined
              ? '—'
              : k.money
                ? money(raw)
                : fmtNum(Number(raw));
            return <KpiStat key={k.key} label={k.label} value={value} />;
          })}
        </div>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-4">
        {config.searchable && (
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search product, shop, seller…"
            className="input-field !w-64"
          />
        )}
        {config.filters?.map((f) => {
          const options = config.dynamicFilterOptions?.[f.key]?.(categories) ?? f.options;
          return (
            <select
              key={f.key}
              value={filters[f.key] ?? ''}
              onChange={(e) => {
                setFilters((prev) => ({ ...prev, [f.key]: e.target.value }));
                setPage(1);
              }}
              className="input-field !w-44"
            >
              <option value="">{f.label}: all</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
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
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <span className="ml-auto text-xs text-slate-400">
          {total === 0 ? '0 rows' : `${fmtNum(rangeStart)}–${fmtNum(rangeEnd)} of ${fmtNum(total)}`}
        </span>
      </div>

      <div className="card p-5">
        <DataTable
          columns={tableColumns}
          rows={displayRows}
          rowKey={(r) => s(r.id ?? r.orderId ?? r.phone ?? JSON.stringify(r)).slice(0, 40)}
          loading={loading}
          error={error}
          sortKey={sortKey}
          sortOrder={sortOrder}
          onSort={onSort}
        />
        {config.paginated && totalPages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              className="btn-ghost !px-3 !py-1 disabled:opacity-40"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ← Prev
            </button>
            <span className="text-xs font-semibold text-slate-600">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className="btn-ghost !px-3 !py-1 disabled:opacity-40"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
