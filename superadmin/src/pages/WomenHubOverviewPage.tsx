import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import PersonaToolbar from '../components/PersonaToolbar';
import { womenHubApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today', short: 'today' },
  { key: '7d', label: 'Last 7 days', short: '7d' },
  { key: '30d', label: 'Last 30 days', short: '30d' },
  { key: '90d', label: 'Last 90 days', short: '90d' },
  { key: 'all', label: 'All time', short: 'all time' },
  { key: 'custom', label: 'Custom dates', short: 'selected dates' },
];

export default function WomenHubOverviewPage() {
  const [range, setRange] = useState('30d');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [data, setData] = useState<Awaited<ReturnType<typeof womenHubApi.overview>> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (range === 'custom' && (!dateFrom || !dateTo)) return;
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = range === 'custom'
        ? { date_from: dateFrom, date_to: dateTo }
        : { range };
      setData(await womenHubApi.overview(params));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.');
    } finally {
      setLoading(false);
    }
  }, [range, dateFrom, dateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const k = data?.kpis;
  const rangeLabel = RANGE_OPTIONS.find((r) => r.key === range)?.short ?? '30d';
  const windowText = data?.window?.start
    ? `${data.window.start} → ${data.window.end ?? 'today'}`
    : 'All recorded dates';

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Women Hub</p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Women Hub</h1>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="btn-ghost !py-1.5 text-xs">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <PersonaToolbar personaKey="womenHub" />

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <select
          value={range}
          onChange={(e) => setRange(e.target.value)}
          className="input-field !w-44"
          aria-label="Date range filter"
        >
          {RANGE_OPTIONS.map((r) => (
            <option key={r.key} value={r.key}>{r.label}</option>
          ))}
        </select>
        {range === 'custom' && (
          <>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              From
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
                className="input-field !w-40 !py-1.5 text-xs"
                aria-label="From date"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              To
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
                className="input-field !w-40 !py-1.5 text-xs"
                aria-label="To date"
              />
            </label>
            {(!dateFrom || !dateTo) && <span className="text-xs text-slate-400">Pick both dates to apply</span>}
          </>
        )}
        <span className="ml-auto text-xs text-slate-400">{windowText}</span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Women-hub users" value={k ? fmtNum(k.totalWomen) : '—'} icon="👩‍🌾" />
        <KpiStat label={`Active enterprises (${rangeLabel})`} value={k ? fmtNum(k.activeEnterprises) : '—'} icon="🏪" />
        <KpiStat label={`Income recorded (${rangeLabel})`} value={k ? `₹${fmtNum(k.income30d)}` : '—'} icon="💰" />
        <KpiStat label="Gardens active" value={k ? fmtNum(k.gardensActive) : '—'} icon="🌿" />
        <KpiStat label={`Ledger entries (${rangeLabel})`} value={k ? fmtNum(k.ledgerEntries30d) : '—'} icon="📒" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest income entries</h2>
            <Link to="/personas/women-hub/home-enterprise-income" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentIncome.length ? (
            <ul className="space-y-2">
              {data.recentIncome.map((r) => (
                <li key={String(r.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(r.enterpriseName ?? '—')} · {String(r.month ?? '')}</span>
                  <span className="text-slate-400">₹{fmtNum(Number(r.revenuePaisa ?? 0) / 100)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No income entries in this period.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest garden crops</h2>
            <Link to="/personas/women-hub/kitchen-garden-planner" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentGardens.length ? (
            <ul className="space-y-2">
              {data.recentGardens.map((g) => (
                <li key={String(g.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(g.name ?? '—')} · {String(g.planCategory ?? '')}</span>
                  <span className="text-slate-400">{String(g.stage ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No gardens planted in this period.</p>
          )}
        </section>
      </div>
    </div>
  );
}
