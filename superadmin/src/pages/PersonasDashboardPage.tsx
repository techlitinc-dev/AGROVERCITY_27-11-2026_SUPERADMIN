import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import { api, ApiClientError, type PersonaSummaryRow, type PersonasSummary } from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { PERSONAS } from '../lib/personas';
import { PERSONA_FEATURES } from '../lib/personaFeatures';

type SortKey = 'totalUsers' | 'sharePct' | 'newInRange' | 'activeInRange' | 'kycVerifiedPct' | 'suspended' | 'agriCoins' | 'label';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'all', label: 'All time' },
];

const SORT_OPTIONS: { key: SortKey; dir: 'asc' | 'desc'; label: string }[] = [
  { key: 'totalUsers', dir: 'desc', label: 'Users: high → low' },
  { key: 'totalUsers', dir: 'asc', label: 'Users: low → high' },
  { key: 'newInRange', dir: 'desc', label: 'Newest growth (range)' },
  { key: 'activeInRange', dir: 'desc', label: 'Most active (range)' },
  { key: 'kycVerifiedPct', dir: 'desc', label: 'KYC %: high → low' },
  { key: 'label', dir: 'asc', label: 'Name: A → Z' },
];

const KYC_FILTERS = [
  { key: 'all', label: 'All personas' },
  { key: 'unverified', label: 'Has unverified users' },
  { key: 'verified', label: '100% KYC verified' },
  { key: 'empty', label: 'No users yet' },
];

export default function PersonasDashboardPage() {
  const [range, setRange] = useState('30d');
  const [personaFilter, setPersonaFilter] = useState('all');
  const [kycFilter, setKycFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('totalUsers');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [data, setData] = useState<PersonasSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.personasSummary({ dateRange: range }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load personas summary.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = (data?.personas ?? []).filter((p) => {
      if (personaFilter !== 'all' && p.key !== personaFilter) return false;
      if (kycFilter === 'unverified' && p.unverifiedKyc === 0) return false;
      if (kycFilter === 'verified' && (p.totalUsers === 0 || p.unverifiedKyc > 0)) return false;
      if (kycFilter === 'empty' && p.totalUsers > 0) return false;
      if (needle && !p.label.toLowerCase().includes(needle)) return false;
      return true;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === 'label') return a.label.localeCompare(b.label) * dir;
      const av = a[sortKey] ?? -1;
      const bv = b[sortKey] ?? -1;
      return (av - bv) * dir;
    });
  }, [data, personaFilter, kycFilter, search, sortKey, sortDir]);

  const applySort = (key: SortKey, dir?: 'asc' | 'desc') => {
    if (key === sortKey && !dir) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(dir ?? (key === 'label' ? 'asc' : 'desc'));
    }
  };

  const focusedPersona = useMemo(() => {
    const key = personaFilter !== 'all' ? personaFilter : (rows.length === 1 ? rows[0]?.key : null);
    if (!key) return null;
    return data?.personas.find((p) => p.key === key) ?? rows.find((p) => p.key === key) ?? null;
  }, [personaFilter, rows, data]);
  const emptyFocusedPersona = focusedPersona && focusedPersona.totalUsers === 0 ? focusedPersona : null;

  const t = data?.totals;

  const sortTh = (key: SortKey, label: string, align = 'text-right') => (
    <button
      type="button"
      onClick={() => applySort(key)}
      className={`inline-flex items-center gap-1 font-bold uppercase tracking-wider transition hover:text-emerald-700 ${align}`}
    >
      {label}
      <span className="text-[10px] text-emerald-600">
        {sortKey === key ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
      </span>
    </button>
  );

  const columns: Column<PersonaSummaryRow>[] = [
    {
      key: 'label',
      label: 'Persona',
      render: (p) => (
        <div className="min-w-40">
          <button type="button" onClick={() => setPersonaFilter(p.key)} className="font-bold text-slate-900 hover:text-emerald-700 hover:underline">
            {p.label}
          </button>
          {p.totalUsers === 0 && (
            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500">Not added</span>
          )}
          <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(p.totalUsers ? 4 : 0, p.sharePct)}%` }} />
          </div>
        </div>
      ),
    },
    { key: 'totalUsers', label: sortTh('totalUsers', 'Users'), render: (p) => <span className="font-bold text-slate-900">{fmtNum(p.totalUsers)}</span> },
    { key: 'sharePct', label: sortTh('sharePct', 'Share'), render: (p) => <span className="text-slate-500">{p.totalUsers ? `${p.sharePct}%` : '—'}</span> },
    { key: 'newInRange', label: sortTh('newInRange', 'New (range)'), render: (p) => <span className={p.newInRange ? 'font-semibold text-emerald-700' : 'text-slate-400'}>{p.newInRange ? `+${fmtNum(p.newInRange)}` : '0'}</span> },
    { key: 'activeInRange', label: sortTh('activeInRange', 'Active (range)'), render: (p) => fmtNum(p.activeInRange) },
    {
      key: 'kycVerifiedPct',
      label: sortTh('kycVerifiedPct', 'KYC verified'),
      render: (p) => (
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
          p.kycVerifiedPct === null ? 'bg-slate-100 text-slate-400'
          : p.kycVerifiedPct === 100 ? 'bg-emerald-100 text-emerald-800'
          : p.kycVerifiedPct >= 50 ? 'bg-harvest-100 text-harvest-800'
          : 'bg-red-100 text-red-700'
        }`}>
          {p.kycVerifiedPct === null ? 'No users' : `${p.kycVerifiedPct}% (${p.kycVerified}/${p.totalUsers})`}
        </span>
      ),
    },
    {
      key: 'suspended',
      label: sortTh('suspended', 'Suspended'),
      render: (p) => <span className={p.suspended ? 'font-bold text-red-600' : 'text-slate-400'}>{fmtNum(p.suspended)}</span>,
    },
    { key: 'agriCoins', label: sortTh('agriCoins', 'AgriCoins'), render: (p) => fmtNum(p.agriCoins) },
    {
      key: '__open',
      label: 'Open',
      render: (p) => (
        <Link to={p.route} className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
          Dashboard →
        </Link>
      ),
    },
  ];

  const featureBase = focusedPersona?.route ?? '';
  const features = focusedPersona ? PERSONA_FEATURES[focusedPersona.key] ?? [] : [];

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Personas</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Compare all 9 personas side by side — click any column header to sort, or pick a persona to jump into its features.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="btn-ghost !py-1.5 text-xs">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total persona users</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{t ? fmtNum(t.users) : '—'}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active personas</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{t ? `${t.activePersonas} / ${t.personas}` : '—'}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">KYC verified</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{t?.kycVerifiedPct != null ? `${t.kycVerifiedPct}%` : '—'}</p>
          {t?.pendingKycQueue != null && <p className="text-[11px] text-slate-400">{fmtNum(t.pendingKycQueue)} in KYC queue</p>}
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">New users ({RANGE_OPTIONS.find((r) => r.key === range)?.label.toLowerCase()})</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{t ? `+${fmtNum(t.newInRange)}` : '—'}</p>
          <p className="text-[11px] text-slate-400">{t ? `${fmtNum(t.activeInRange)} active in range` : ''}</p>
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <select value={range} onChange={(e) => setRange(e.target.value)} className="input-field !w-36" aria-label="Date range">
          {RANGE_OPTIONS.map((r) => (
            <option key={r.key} value={r.key}>{r.label}</option>
          ))}
        </select>
        <select value={personaFilter} onChange={(e) => setPersonaFilter(e.target.value)} className="input-field !w-48" aria-label="Persona filter">
          <option value="all">Persona: all</option>
          {PERSONAS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
        <select value={kycFilter} onChange={(e) => setKycFilter(e.target.value)} className="input-field !w-48" aria-label="KYC filter">
          {KYC_FILTERS.map((k) => (
            <option key={k.key} value={k.key}>{k.label}</option>
          ))}
        </select>
        <select
          value={`${sortKey}:${sortDir}`}
          onChange={(e) => {
            const [k, d] = e.target.value.split(':') as [SortKey, 'asc' | 'desc'];
            setSortKey(k);
            setSortDir(d);
          }}
          className="input-field !w-48"
          aria-label="Sort by"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={`${o.key}:${o.dir}`} value={`${o.key}:${o.dir}`}>{o.label}</option>
          ))}
          {sortKey === 'sharePct' && <option value="sharePct:desc">Share %: high → low</option>}
          {sortKey === 'suspended' && <option value="suspended:desc">Suspended: high → low</option>}
          {sortKey === 'agriCoins' && <option value="agriCoins:desc">AgriCoins: high → low</option>}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search persona…"
          className="input-field !w-44"
          aria-label="Search personas"
        />
        {(personaFilter !== 'all' || kycFilter !== 'all' || search) && (
          <button
            type="button"
            onClick={() => { setPersonaFilter('all'); setKycFilter('all'); setSearch(''); }}
            className="text-xs font-bold text-emerald-700 hover:underline"
          >
            Clear filters
          </button>
        )}
        <span className="ml-auto text-xs text-slate-400">{rows.length} of {data?.personas.length ?? 9} shown</span>
      </div>

      <section className="card p-5">
        {emptyFocusedPersona && !loading && !error ? (
          <div className="rounded-xl border border-dashed border-harvest-300 bg-harvest-50/40 px-6 py-10 text-center" role="status">
            <p className="text-sm font-bold text-slate-900">Users is not added for {emptyFocusedPersona.label}</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              No users have been registered under {emptyFocusedPersona.label} yet. Register a user with this persona from the web or Android app to see dashboard data and feature views here.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link to="/users" className="btn-primary !px-4 !py-2 text-xs">Add user in Users &amp; KYC →</Link>
              <button type="button" onClick={() => setPersonaFilter('all')} className="btn-ghost !py-2 text-xs">
                Back to all personas
              </button>
            </div>
          </div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(p) => p.key} loading={loading} error={error} empty="No personas match these filters." />
        )}
      </section>

      {focusedPersona && focusedPersona.totalUsers > 0 && (
        <section className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">{focusedPersona.label} · Feature views</h2>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
            </div>
            <Link to={focusedPersona.route} className="text-xs font-bold text-emerald-700 hover:underline">
              Open {focusedPersona.label} overview →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <Link
                key={f.to}
                to={`${featureBase}/${f.to}`}
                className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"
              >
                {f.label}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
