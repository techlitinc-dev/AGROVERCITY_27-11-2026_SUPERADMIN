import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import { reportsApi, ApiClientError, type ReportJob, type ReportPreview, type ReportSource } from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { personaKeyFromRoute, personaLabel } from '../lib/personas';

const PRESET_RANGES = [
  { key: 'all', label: 'All time' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'custom', label: 'Custom range' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'open', label: 'Open' },
  { value: 'verified', label: 'Verified' },
  { value: 'growing', label: 'Growing' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'suspended', label: 'Suspended' },
];

const JOB_STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'ready', label: 'Ready' },
  { value: 'running', label: 'In progress' },
  { value: 'failed', label: 'Failed' },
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
}: {
  title: string;
  onClose: () => void;
  onSubmit: (reason: string, email: string) => Promise<void>;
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

export default function ReportsPage() {
  const [sources, setSources] = useState<ReportSource[]>([]);
  const [prebuilt, setPrebuilt] = useState<{ key: string; label: string }[]>([]);
  const [jobs, setJobs] = useState<ReportJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // compact builder state
  const [selection, setSelection] = useState(''); // "prebuilt:<key>" | "source:<key>"
  const [tab, setTab] = useState('');
  const [range, setRange] = useState('30d');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [paramRows, setParamRows] = useState<{ key: string; value: string }[]>([]);
  const [format, setFormat] = useState<'csv' | 'json'>('csv');

  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // jobs filter state
  const [jobStatus, setJobStatus] = useState('all');
  const [jobSearch, setJobSearch] = useState('');

  const isPrebuilt = selection.startsWith('prebuilt:');
  const sourceKey = isPrebuilt ? '' : selection.replace(/^source:/, '');
  const prebuiltKey = isPrebuilt ? selection.replace(/^prebuilt:/, '') : '';
  const selected = useMemo(() => sources.find((x) => x.key === sourceKey) ?? null, [sources, sourceKey]);
  const selectedPrebuilt = useMemo(() => prebuilt.find((x) => x.key === prebuiltKey) ?? null, [prebuilt, prebuiltKey]);

  const sourceGroups = useMemo(() => {
    const map = new Map<string, ReportSource[]>();
    sources.forEach((src) => {
      const group = src.group === 'Personas'
        ? personaLabel(personaKeyFromRoute(src.persona ?? '')) ?? src.persona ?? 'Personas'
        : src.group;
      const list = map.get(group) ?? [];
      list.push(src);
      map.set(group, list);
    });
    return [...map.entries()];
  }, [sources]);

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
    if (status) out.status = status;
    if (search.trim()) out.search = search.trim();
    paramRows.forEach((p) => {
      if (p.key.trim() && p.value.trim()) out[p.key.trim()] = p.value.trim();
    });
    return out;
  }, [status, search, paramRows]);

  const customIncomplete = range === 'custom' && (!dateFrom || !dateTo);

  const runPreview = useCallback(async () => {
    if (!selection || customIncomplete) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await reportsApi.preview({
        sourceKey: sourceKey || undefined,
        prebuilt: prebuiltKey || undefined,
        tab: tab || undefined,
        params: params(),
        ...dates(),
      });
      setPreview(result);
      setColumns(result.columns);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  }, [selection, sourceKey, prebuiltKey, tab, params, dates, customIncomplete]);

  const queueExport = async (reason: string, email: string) => {
    const job = await reportsApi.createJob({
      sourceKey: sourceKey || undefined,
      prebuilt: prebuiltKey || undefined,
      tab: tab || undefined,
      params: params(),
      ...dates(),
      format,
      reason,
      columns,
      email,
    });
    await loadJobs();
    setNotice(`Export queued (${job.job.sourceLabel} · ${format.toUpperCase()}). It will appear under Recent exports below.`);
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

  const removeJob = async (id: string) => {
    try {
      await reportsApi.removeJob(id);
      await loadJobs();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete failed.');
    }
  };

  const stats = useMemo(() => ({
    ready: jobs.filter((j) => j.status === 'ready').length,
    active: jobs.filter((j) => j.status === 'queued' || j.status === 'running').length,
    failed: jobs.filter((j) => j.status === 'failed').length,
    total: jobs.length,
  }), [jobs]);

  const filteredJobs = useMemo(() => {
    const needle = jobSearch.trim().toLowerCase();
    return jobs.filter((j) => {
      if (jobStatus === 'ready' && j.status !== 'ready') return false;
      if (jobStatus === 'running' && j.status !== 'queued' && j.status !== 'running') return false;
      if (jobStatus === 'failed' && j.status !== 'failed') return false;
      if (needle && ![j.sourceLabel, j.reason, j.format, j.operator].some((v) => s(v).toLowerCase().includes(needle))) return false;
      return true;
    });
  }, [jobs, jobStatus, jobSearch]);

  const jobColumns: Column<ReportJob>[] = [
    { key: 'createdAt', label: 'Created', render: (j) => <span className="text-slate-500">{new Date(j.createdAt).toLocaleString('en-IN')}</span> },
    { key: 'sourceLabel', label: 'Report', render: (j) => <span className="font-semibold text-slate-800">{j.sourceLabel}</span> },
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
    { key: 'reason', label: 'Reason', render: (j) => cell(j.reason) },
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
          <button type="button" onClick={() => void removeJob(j.id)} className="rounded-lg bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100">
            Delete
          </button>
        </div>
      ),
    },
  ];

  const previewColumns: Column<Record<string, unknown>>[] = columns.map((c) => ({
    key: c,
    label: c,
    render: (r: Record<string, unknown>) => cell(r[c]),
  }));

  const activeLabel = isPrebuilt ? selectedPrebuilt?.label : selected?.label;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Reports &amp; Exports</h1>
          <p className="mt-0.5 text-xs text-slate-500">Choose a report and filters from the dropdowns, preview, then export CSV or JSON.</p>
        </div>
        <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          Export format
          <select value={format} onChange={(e) => setFormat(e.target.value as 'csv' | 'json')} className="input-field !w-28">
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </label>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">{notice}</p>}

      {/* compact summary tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          { key: 'ready', label: 'Ready to download', value: stats.ready, tone: 'text-emerald-700' },
          { key: 'active', label: 'In progress', value: stats.active, tone: 'text-harvest-700' },
          { key: 'failed', label: 'Failed', value: stats.failed, tone: 'text-red-600' },
          { key: 'total', label: 'Total exports (30d)', value: stats.total, tone: 'text-slate-900' },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setJobStatus(t.key === 'active' ? 'running' : t.key === 'total' ? 'all' : t.key)}
            className="card p-4 text-left transition hover:border-emerald-300"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t.label}</p>
            <p className={`mt-1 text-2xl font-extrabold ${t.tone}`}>{fmtNum(t.value)}</p>
          </button>
        ))}
      </div>

      {/* single-card dropdown builder */}
      <section className="card space-y-3 p-5">
        <h2 className="text-sm font-bold text-slate-900">Build a report</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block lg:col-span-2">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Report / data source</span>
            <select
              value={selection}
              onChange={(e) => {
                const val = e.target.value;
                setSelection(val);
                setPreview(null);
                const src = sources.find((x) => `source:${x.key}` === val);
                setTab(src?.tabs?.[0]?.key ?? '');
              }}
              className="input-field"
            >
              <option value="">Select a report…</option>
              <optgroup label="Quick summaries (pre-built)">
                {prebuilt.map((p) => (
                  <option key={p.key} value={`prebuilt:${p.key}`}>{p.label}</option>
                ))}
              </optgroup>
              {sourceGroups.map(([group, items]) => (
                <optgroup key={group} label={group}>
                  {items.map((item) => (
                    <option key={item.key} value={`source:${item.key}`}>{item.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          {selected?.tabs && !isPrebuilt ? (
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Section</span>
              <select value={tab} onChange={(e) => { setTab(e.target.value); setPreview(null); }} className="input-field">
                {selected.tabs.map((t) => (
                  <option key={t.key} value={t.key}>{t.label}</option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Status filter</span>
              <select value={status} onChange={(e) => { setStatus(e.target.value); setPreview(null); }} className="input-field" disabled={isPrebuilt}>
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Date range</span>
            <select value={range} onChange={(e) => { setRange(e.target.value); setPreview(null); }} className="input-field">
              {PRESET_RANGES.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </select>
          </label>

          {range === 'custom' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">From</span>
                <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPreview(null); }} className="input-field" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">To</span>
                <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPreview(null); }} className="input-field" />
              </label>
            </div>
          ) : (
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Search keyword</span>
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPreview(null); }}
                placeholder="Name, phone, crop…"
                className="input-field"
                disabled={isPrebuilt}
              />
            </label>
          )}
        </div>

        {selected?.tabs && !isPrebuilt && range !== 'custom' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Status filter</span>
              <select value={status} onChange={(e) => { setStatus(e.target.value); setPreview(null); }} className="input-field">
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="block lg:col-span-2">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Search keyword</span>
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPreview(null); }}
                placeholder="Name, phone, crop…"
                className="input-field"
              />
            </label>
          </div>
        )}

        {!isPrebuilt && (
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer font-semibold text-emerald-700 hover:underline">Advanced filters (optional)</summary>
            <div className="mt-2 space-y-2">
              {paramRows.map((row, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    value={row.key}
                    onChange={(e) => setParamRows((prev) => prev.map((p, j) => (j === i ? { ...p, key: e.target.value } : p)))}
                    placeholder="Filter name (e.g. district)"
                    className="input-field !w-48"
                  />
                  <input
                    value={row.value}
                    onChange={(e) => setParamRows((prev) => prev.map((p, j) => (j === i ? { ...p, value: e.target.value } : p)))}
                    placeholder="Value (e.g. Pune)"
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
          </details>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => void runPreview()}
            disabled={!selection || busy || customIncomplete}
            className="btn-ghost"
          >
            {busy ? 'Loading…' : preview ? 'Refresh preview' : 'Preview'}
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={!selection || busy || customIncomplete}
            className="btn-primary"
          >
            Export {format.toUpperCase()}…
          </button>
          {activeLabel && (
            <span className="ml-auto text-xs text-slate-500">
              Selected: <span className="font-semibold text-slate-800">{activeLabel}</span>
              {selected?.tabs && tab ? ` · ${selected.tabs.find((t) => t.key === tab)?.label ?? tab}` : ''}
              {preview ? ` · ${fmtNum(preview.total)} row(s)` : ''}
            </span>
          )}
          {customIncomplete && <span className="text-xs text-harvest-700">Pick both dates for a custom range.</span>}
        </div>
      </section>

      {/* inline preview (only when requested) */}
      {preview && (
        <section className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Preview · {fmtNum(preview.total)} row(s)
              <span className="ml-2 text-xs font-normal text-slate-400">showing first {fmtNum(preview.rows.length)}</span>
            </h2>
            <button type="button" onClick={() => setPreview(null)} className="btn-ghost !py-1 text-xs">Hide preview</button>
          </div>
          {preview.columns.length > 0 && (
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
          )}
          <div className="max-h-80 overflow-auto">
            <DataTable columns={previewColumns} rows={preview.rows} rowKey={(r) => JSON.stringify(r).slice(0, 48)} empty="No rows match these filters." />
          </div>
        </section>
      )}

      {/* compact, filterable export history */}
      <section className="card p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-slate-900">Recent exports (last 30 days)</h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select value={jobStatus} onChange={(e) => setJobStatus(e.target.value)} className="input-field !w-36 !py-1.5 text-xs" aria-label="Filter jobs by status">
              {JOB_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <input
              type="search"
              value={jobSearch}
              onChange={(e) => setJobSearch(e.target.value)}
              placeholder="Search exports…"
              className="input-field !w-48 !py-1.5 text-xs"
              aria-label="Search export jobs"
            />
            <button type="button" onClick={() => void loadJobs()} className="btn-ghost !py-1.5 text-xs">Refresh</button>
          </div>
        </div>
        <DataTable columns={jobColumns} rows={filteredJobs} rowKey={(j) => j.id} empty="No export jobs match." />
      </section>

      {exportOpen && (
        <ReasonModal
          title={`Export ${preview ? `${fmtNum(preview.total)} rows ` : ''}(${format.toUpperCase()})`}
          onClose={() => setExportOpen(false)}
          onSubmit={queueExport}
        />
      )}
    </div>
  );
}
