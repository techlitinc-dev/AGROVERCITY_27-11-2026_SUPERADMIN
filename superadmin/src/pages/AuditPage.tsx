import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import KpiStat from '../components/KpiStat';
import Modal from '../components/Modal';
import { auditApi, ApiClientError, type AuditEntry } from '../lib/api';
import { fmtNum } from '../lib/exporters';

type Row = Record<string, unknown>;

const IST = 'en-IN-u-ca-gregory-nu-latn'; // Indian locale; timestamps stored in UTC

const fmtTs = (ts: string) => {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString(IST, { timeZone: 'Asia/Kolkata' });
};

/** Module → owning data view (deep-link target). */
function deepLink(e: AuditEntry): { to: string; label: string } | null {
  const m = e.module;
  if (m.startsWith('ops/')) return { to: `/ops/${m.slice(4)}`, label: e.target };
  if (m.startsWith('common/')) return { to: `/common/${m.slice(7)}`, label: e.target };
  if (m === 'dashboard') return { to: '/', label: e.target };
  if (m === 'reports') return { to: '/reports', label: e.target };
  if (m === 'audit') return { to: '/audit', label: e.target };
  if (m === 'users' && e.target && e.target !== '(new)') return { to: `/users/${e.target}`, label: e.target };
  if (m === 'kyc') return { to: '/kyc', label: e.target };
  return null;
}

function Drawer({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  const link = deepLink(entry);
  return (
    <Modal title={`Audit event · ${entry.source === 'console' ? 'console' : 'platform'}`} onClose={onClose}>
      <dl className="space-y-3 text-xs">
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">Timestamp (IST)</dt>
          <dd className="mt-0.5 font-semibold text-slate-900">{fmtTs(entry.ts)}</dd>
        </div>
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">Operator</dt>
          <dd className="mt-0.5 text-slate-900">{entry.operator}</dd>
        </div>
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">Module / action</dt>
          <dd className="mt-0.5 text-slate-900">{entry.module} — {entry.action}</dd>
        </div>
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">Target</dt>
          <dd className="mt-0.5 font-mono text-slate-900">
            {entry.target}
            {link && (
              <>
                {' '}
                <Link to={link.to} className="font-bold text-emerald-700 hover:underline">open in {link.to}</Link>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">Reason</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">{entry.reason}</dd>
        </div>
        <div>
          <dt className="font-bold uppercase tracking-wider text-slate-400">IP / status</dt>
          <dd className="mt-0.5 text-slate-700">{entry.ip || '—'} · {entry.status}</dd>
        </div>
        {(entry.previousState || entry.newState) && (
          <div>
            <dt className="font-bold uppercase tracking-wider text-slate-400">Before → after</dt>
            <dd className="mt-1 grid grid-cols-2 gap-2">
              <pre className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-2 text-[11px]">{JSON.stringify(entry.previousState ?? {}, null, 1)}</pre>
              <pre className="max-h-40 overflow-auto rounded-lg bg-emerald-50 p-2 text-[11px]">{JSON.stringify(entry.newState ?? {}, null, 1)}</pre>
            </dd>
          </div>
        )}
      </dl>
    </Modal>
  );
}

function ExportModal({ filters, onClose }: { filters: Record<string, string>; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('A reason is mandatory (min 3 characters).');
      return;
    }
    // The export-of-exports entry is written by the gateway.
    window.open(auditApi.exportUrl(filters, reason.trim(), format), '_blank');
    onClose();
  };

  return (
    <Modal title="Export audit log (audited)" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-slate-500">
          An export-of-exports entry is written to this log with your reason and filter snapshot.
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Format</span>
          <select value={format} onChange={(e) => setFormat(e.target.value as 'csv' | 'json')} className="input-field">
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Reason <span className="text-red-500">*</span></span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className="input-field" placeholder="Why is this audit export being generated?" />
        </label>
        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" className="btn-primary">Download</button>
        </div>
      </form>
    </Modal>
  );
}

export default function AuditPage() {
  const [kpis, setKpis] = useState<Awaited<ReturnType<typeof auditApi.kpis>>['kpis'] | null>(null);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const [operator, setOperator] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [action, setAction] = useState('');
  const [target, setTarget] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filters = (): Record<string, string> => ({
    operator, module: moduleFilter, action, target, search, dateFrom, dateTo,
  });

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError(null);
    try {
      const result = await auditApi.entries({ ...filters(), page: p, pageSize: 50 });
      setEntries(result.entries);
      setTotal(result.total);
      setPage(result.page);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load audit entries.');
    } finally {
      setLoading(false);
    }
  }, [operator, moduleFilter, action, target, search, dateFrom, dateTo]);

  useEffect(() => {
    auditApi.kpis().then((r) => setKpis(r.kpis)).catch(() => undefined);
  }, []);

  useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columns: Column<Row>[] = [
    { key: 'ts', label: 'Timestamp (IST)', render: (e) => <span className="whitespace-nowrap text-slate-600">{fmtTs(String(e.ts))}</span> },
    { key: 'operator', label: 'Operator', render: (e) => <span className="font-semibold text-slate-900">{String(e.operator)}</span> },
    { key: 'module', label: 'Module', render: (e) => <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">{String(e.module)}</span> },
    { key: 'action', label: 'Action', render: (e) => <span className="font-mono text-[11px]">{String(e.action).slice(0, 44)}</span> },
    {
      key: 'target',
      label: 'Target record',
      render: (e) => {
        const link = deepLink(e as unknown as AuditEntry);
        return link ? (
          <Link to={link.to} className="font-mono text-[11px] font-bold text-emerald-700 hover:underline">{link.label}</Link>
        ) : (
          <span className="font-mono text-[11px]">{String(e.target) || '—'}</span>
        );
      },
    },
    { key: 'reason', label: 'Reason', render: (e) => <span className="text-slate-500">{String(e.reason).slice(0, 60) || '—'}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (e) => (
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
          e.status === 'attempted' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-800'
        }`}>
          {String(e.status)}
        </span>
      ),
    },
    { key: 'ip', label: 'IP', render: (e) => <span className="text-slate-400">{String(e.ip) || '—'}</span> },
  ];

  const totalPages = Math.max(1, Math.ceil(total / 50));
  const rows = entries as unknown as Row[];

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Audit Log</h1>
        <p className="text-sm text-slate-500">
          The platform's memory — every admin action with its mandatory reason. Immutable and append-only:
          no edit, no delete. Investigating "who did what"? Start from the target record's data view.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiStat label="Actions (24h)" value={kpis ? fmtNum(kpis.actions24h) : '—'} />
        <KpiStat label="Actions (30d)" value={kpis ? fmtNum(kpis.actions30d) : '—'} />
        <KpiStat label="Operators" value={kpis ? fmtNum(Object.keys(kpis.byOperator).length) : '—'} />
        <KpiStat label="Modules touched" value={kpis ? fmtNum(Object.keys(kpis.byModule).length) : '—'} />
        <KpiStat label="Attempted (failed)" value={kpis ? fmtNum(kpis.attempted) : '—'} tone={kpis?.attempted ? 'danger' : 'default'} />
        <KpiStat label="Exports (30d)" value={kpis ? fmtNum(kpis.exports30d) : '—'} />
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}

      <div className="card flex flex-wrap items-end gap-2 p-4">
        <input value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="Operator" className="input-field !w-40" />
        <input value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} placeholder="Module (e.g. ops/)" className="input-field !w-40" />
        <input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Action" className="input-field !w-40" />
        <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target id" className="input-field !w-36" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reason/target" className="input-field !w-48" />
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field !w-36" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field !w-36" />
        <button type="button" onClick={() => void load(1)} disabled={loading} className="btn-primary">{loading ? 'Loading…' : 'Apply'}</button>
        <button type="button" onClick={() => setExportOpen(true)} className="btn-ghost">Export…</button>
        <span className="ml-auto text-xs text-slate-400">{fmtNum(total)} entr(ies)</span>
      </div>

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(e) => String(e.id)}
          loading={loading}
          onRowClick={(e) => setSelected(e as unknown as AuditEntry)}
          empty="No audit entries match."
        />
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1 || loading} onClick={() => void load(page - 1)} className="btn-ghost !py-1">Previous</button>
            <button type="button" disabled={page >= totalPages || loading} onClick={() => void load(page + 1)} className="btn-ghost !py-1">Next</button>
          </div>
        </div>
      </div>

      {selected && <Drawer entry={selected} onClose={() => setSelected(null)} />}
      {exportOpen && <ExportModal filters={filters()} onClose={() => setExportOpen(false)} />}
    </div>
  );
}
