import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import { reportsApi, ApiClientError, type ReportJob, type ReportPreview, type ReportSource } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const PRESET_RANGES = [
  { key: 'all', label: 'All time' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'custom', label: 'Custom range' },
];

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const cell = (v: unknown) => {
  const text = s(v);
  if (text.length > 42) return <span title={text}>{text.slice(0, 42)}…</span>;
  return text || '—';
};

function ReasonModal({
  title,
  onClose,
  onSubmit,
  extra,
}: {
  title: string;
  onClose: () => void;
  onSubmit: (reason: string, email: string) => Promise<void>;
  extra?: React.ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(reason.trim(), email.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Export failed.');
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {extra}
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
            Reason <span className="text-red-500">*</span>
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="input-field"
            placeholder="Why is this export being generated? Recorded in the audit log."
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
            Email (optional)
          </span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-field"
            placeholder="Recorded on the job — delivery not configured yet"
          />
        </label>
        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" disabled={busy || reason.trim().length < 3} className="btn-primary">
            {busy ? 'Queueing…' : 'Queue export'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function JobsTable({ jobs, onChanged }: { jobs: ReportJob[]; onChanged: () => void }) {

  const [error, setError] = useState<string | null>(null);
  const remove = async (id: string) => {
    try {
      await reportsApi.removeJob(id);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete failed.');
    }
  };
  const columns: Column<ReportJob>[] = [
    { key: 'createdAt', label: 'Created', render: (j) => <span className="text-slate-500">{new Date(j.createdAt).toLocaleString('en-IN')}</span> },
    { key: 'sourceLabel', label: 'Report' },
    { key: 'format', label: 'Format', render: (j) => j.format.toUpperCase() },
    {
      key: 'status',
      label: 'Status',
      render: (j) => (
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
          j.status === 'ready' ? 'bg-emerald-100 text-emerald-800'
          : j.status === 'failed' ? 'bg-red-100 text-red-700'
          : 'bg-harvest-100 text-harvest-800'
        }`}>
          {j.status}{j.rowCount != null && j.status === 'ready' ? ` · ${fmtNum(j.rowCount)} rows` : ''}
        </span>
      ),
    },
    { key: 'reason', label: 'Reason', render: (j) => <span className="text-slate-500">{j.reason}</span> },
    {
      key: '__actions',
      label: 'Actions',
      render: (j) => (
        <div className="flex gap-1.5">
          {j.status === 'ready' && (
            <a href={reportsApi.downloadUrl(j.id)} className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
              Download
            </a>
          )}
          <button type="button" onClick={() => void remove(j.id)} className="rounded-lg bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100">
            Delete
          </button>
        </div>
      ),
    },
  ];
  return (
    <div className="card p-5">
      <h2 className="mb-3 text-sm font-bold text-slate-900">Export jobs (last 30 days)</h2>
      {error && <p className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}
      <DataTable columns={columns} rows={jobs} rowKey={(j) => j.id} empty="No export jobs yet." />
    </div>
  );
}

export default function ReportsPage() {
  const [sources, setSources] = useState<ReportSource[]>([]);
  const [prebuilt, setPrebuilt] = useState<{ key: string; label: string }[]>([]);
  const [jobs, setJobs] = useState<ReportJob[]>([]);
  const [error, setError] = useState<string | null>(null);

  // wizard state
  const [step, setStep] = useState(1);
  const [sourceKey, setSourceKey] = useState('');
  const [prebuiltKey, setPrebuiltKey] = useState('');
  const [tab, setTab] = useState('');
  const [range, setRange] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [paramRows, setParamRows] = useState<{ key: string; value: string }[]>([]);
  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [format, setFormat] = useState<'csv' | 'json'>('csv');

  const selected = useMemo(() => sources.find((x) => x.key === sourceKey) ?? null, [sources, sourceKey]);
  const isPrebuilt = prebuiltKey !== '';

  const loadJobs = useCallback(async () => {
    try {
      setJobs((await reportsApi.jobs()).jobs);
    } catch {
      /* jobs list refreshes on next poll */
    }
  }, []);

  useEffect(() => {
    reportsApi.sources().then((r) => {
      setSources(r.sources);
      setPrebuilt(r.prebuilt);
    }).catch((err) => setError(err instanceof ApiClientError ? err.message : 'Could not load sources.'));
    void loadJobs();
    const timer = setInterval(() => void loadJobs(), 10_000);
    return () => clearInterval(timer);
  }, [loadJobs]);

  const dates = useCallback((): { dateFrom: string; dateTo: string } => {
    const today = new Date();
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    if (range === 'today') return { dateFrom: iso(today), dateTo: iso(today) };
    if (range === '7d') return { dateFrom: iso(new Date(today.getTime() - 6 * 864e5)), dateTo: iso(today) };
    if (range === '30d') return { dateFrom: iso(new Date(today.getTime() - 29 * 864e5)), dateTo: iso(today) };
    if (range === 'custom') return { dateFrom, dateTo };
    return { dateFrom: '', dateTo: '' };
  }, [range, dateFrom, dateTo]);

  const params = useCallback((): Record<string, string> => {
    const out: Record<string, string> = {};
    paramRows.forEach((p) => {
      if (p.key.trim() && p.value.trim()) out[p.key.trim()] = p.value.trim();
    });
    return out;
  }, [paramRows]);

  const runPreview = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const d = dates();
      const result = await reportsApi.preview({
        sourceKey: sourceKey || undefined,
        prebuilt: prebuiltKey || undefined,
        tab: tab || undefined,
        params: params(),
        ...d,
      });
      setPreview(result);
      setColumns(result.columns);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  }, [sourceKey, prebuiltKey, tab, dates, params]);

  const queueExport = async (reason: string, email: string) => {
    const d = dates();
    await reportsApi.createJob({
      sourceKey: sourceKey || undefined,
      prebuilt: prebuiltKey || undefined,
      tab: tab || undefined,
      params: params(),
      ...d,
      format,
      reason,
      columns,
      email,
    });
    await loadJobs();
  };

  const moveColumn = (index: number, dir: -1 | 1) => {
    setColumns((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const groups = useMemo(() => {
    const map = new Map<string, ReportSource[]>();
    sources.forEach((x) => {
      const list = map.get(x.group) ?? [];
      list.push(x);
      map.set(x.group, list);
    });
    return [...map.entries()];
  }, [sources]);

  const resetWizard = () => {
    setStep(1);
    setSourceKey('');
    setPrebuiltKey('');
    setTab('');
    setPreview(null);
    setColumns([]);
    setParamRows([]);
    setRange('all');
  };

  const previewColumns: Column<Record<string, unknown>>[] = [
    ...columns.map((c) => ({ key: c, label: c, render: (r: Record<string, unknown>) => cell(r[c]) })),
  ];

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Reports &amp; Exports</h1>
        <p className="text-sm text-slate-500">
          One export engine for the whole superadmin — pick a source, constrain, preview, export.
          Every export is audited with a mandatory reason and runs as an async job.
        </p>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Pre-built reports</h2>
          {step > 1 && (
            <button type="button" onClick={resetWizard} className="btn-ghost !py-1">
              Back to builder
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {prebuilt.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                resetWizard();
                setPrebuiltKey(p.key);
                setStep(2);
              }}
              className="card hover-lift p-4 text-left"
            >
              <p className="text-sm font-bold text-slate-900 group-hover:text-emerald-800">{p.label}</p>
              <p className="mt-1 text-xs text-slate-500">Fixed filters · date range adjustable · one-click export</p>
            </button>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <div className="mb-3 flex items-center gap-2">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => n < step && setStep(n)}
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                step === n ? 'bg-emerald-600 text-white' : step > n ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-400'
              }`}
            >
              {n}. {['Source', 'Filters', 'Preview', 'Export'][n - 1]}
            </button>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">The picker tree mirrors the navbar — anything reachable in the UI is reachable here.</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {groups.map(([group, items]) => (
                <div key={group}>
                  <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group}</p>
                  <div className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
                    {items.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setSourceKey(item.key);
                          setPrebuiltKey('');
                          setTab(item.tabs?.[0]?.key ?? '');
                          setStep(2);
                        }}
                        className={`w-full rounded-lg px-3 py-1.5 text-left text-xs font-semibold transition ${
                          sourceKey === item.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-900'
                        }`}
                      >
                        {item.persona ? <span className="opacity-60">{item.persona} / </span> : null}
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Source: <span className="font-bold text-slate-900">{isPrebuilt ? prebuilt.find((p) => p.key === prebuiltKey)?.label : selected?.label}</span>
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Date range</span>
                <select value={range} onChange={(e) => setRange(e.target.value)} className="input-field !w-40">
                  {PRESET_RANGES.map((r) => (
                    <option key={r.key} value={r.key}>{r.label}</option>
                  ))}
                </select>
              </label>
              {range === 'custom' && (
                <>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">From</span>
                    <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field !w-40" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">To</span>
                    <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field !w-40" />
                  </label>
                </>
              )}
              {selected?.tabs && (
                <label className="block">
                  <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Tab</span>
                  <select value={tab} onChange={(e) => setTab(e.target.value)} className="input-field !w-44">
                    {selected.tabs.map((t) => (
                      <option key={t.key} value={t.key}>{t.label}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!isPrebuilt && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-700">Source filters (query params)</p>
                <div className="space-y-2">
                  {paramRows.map((row, i) => (
                    <div key={i} className="flex gap-2">
                      <input
                        value={row.key}
                        onChange={(e) => setParamRows((prev) => prev.map((p, j) => (j === i ? { ...p, key: e.target.value } : p)))}
                        placeholder="param (e.g. status)"
                        className="input-field !w-44"
                      />
                      <input
                        value={row.value}
                        onChange={(e) => setParamRows((prev) => prev.map((p, j) => (j === i ? { ...p, value: e.target.value } : p)))}
                        placeholder="value (e.g. pending)"
                        className="input-field !w-56"
                      />
                      <button type="button" onClick={() => setParamRows((prev) => prev.filter((_, j) => j !== i))} className="btn-ghost !py-1.5">
                        Remove
                      </button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setParamRows((prev) => [...prev, { key: '', value: '' }])} className="btn-ghost !py-1.5">
                    + Add filter
                  </button>
                </div>
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => void runPreview().then(() => setStep(3))} disabled={busy} className="btn-primary">
                {busy ? 'Loading preview…' : 'Preview'}
              </button>
              <button type="button" onClick={() => setStep(1)} className="btn-ghost">Back</button>
            </div>
          </div>
        )}

        {step === 3 && preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-600">
                <span className="font-bold text-slate-900">{fmtNum(preview.total)}</span> row(s) match — previewing the first {fmtNum(preview.rows.length)}.
                {preview.dateField ? ` Date column: ${preview.dateField}.` : ' No date column on this source.'}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => void runPreview()} disabled={busy} className="btn-ghost">{busy ? 'Refreshing…' : 'Refresh'}</button>
                <button type="button" onClick={() => setStep(2)} className="btn-ghost">Back</button>
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-700">Columns (uncheck to drop, arrows to reorder)</p>
              <div className="flex flex-wrap gap-1.5">
                {preview.columns.map((c) => {
                  const on = columns.includes(c);
                  return (
                    <span key={c} className={`flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-bold ${on ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 text-slate-400'}`}>
                      <button type="button" onClick={() => setColumns((prev) => (on ? prev.filter((x) => x !== c) : [...prev, c]))}>{c}</button>
                      {on && (
                        <>
                          <button type="button" onClick={() => moveColumn(columns.indexOf(c), -1)} className="opacity-60 hover:opacity-100">←</button>
                          <button type="button" onClick={() => moveColumn(columns.indexOf(c), 1)} className="opacity-60 hover:opacity-100">→</button>
                        </>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="overflow-x-auto">
              <DataTable columns={previewColumns} rows={preview.rows} rowKey={(r, ) => JSON.stringify(r).slice(0, 48)} empty="No rows match." />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <select value={format} onChange={(e) => setFormat(e.target.value as 'csv' | 'json')} className="input-field !w-28">
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
              <button type="button" onClick={() => setExportOpen(true)} className="btn-primary">Export…</button>
            </div>
          </div>
        )}
      </section>

      <JobsTable jobs={jobs} onChanged={() => void loadJobs()} />

      {exportOpen && (
        <ReasonModal
          title={`Export ${fmtNum(preview?.total ?? 0)} rows (${format.toUpperCase()})`}
          onClose={() => setExportOpen(false)}
          onSubmit={async (reason, email) => {
            await queueExport(reason, email);
            setExportOpen(false);
            setStep(4);
          }}
        />
      )}
    </div>
  );
}
