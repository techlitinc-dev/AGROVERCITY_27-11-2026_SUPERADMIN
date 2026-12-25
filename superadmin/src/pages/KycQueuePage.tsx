import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Modal from '../components/Modal';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import { api, ApiClientError, type KycDoc } from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { rowMatchesSearch, type Row } from '../lib/tableCells';

// Fields already rendered elsewhere in the review modal (summary, images, actions).
const MODAL_RENDERED_KEYS = new Set([
  'id', 'docId', 'docType', 'status', 'user', 'persona', 'source',
  'submittedAt', 'submitted_at', 'createdAt', 'created_at',
  'images', 'imageUrls', 'documents', 'docs', 'fileUrl',
  'maskedAadhaar', 'signatureVerified', 'error',
]);

const sourceLabel = (raw: unknown): string => (String(raw ?? '') === 'digilocker' ? 'DigiLocker' : 'Case upload');
const sourceBadge = (raw: unknown) =>
  String(raw ?? '') === 'digilocker'
    ? <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-800">DigiLocker</span>
    : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500">Case upload</span>;

const PERSONA_LABELS: Record<string, string> = {
  farmer: 'Farmer',
  seller: 'Agri Vyapari',
  vyapari: 'Agri Vyapari',
  broker: 'Agri Vyapari',
  equipmentrental: 'Equipment Owner',
  equipmentowner: 'Equipment Owner',
  equipment_owner: 'Equipment Owner',
  farmlandlord: 'Farm Landlord',
  farm_landlord: 'Farm Landlord',
  landlord: 'Farm Landlord',
  instructor: 'Gurukul Instructor',
  teacher: 'Gurukul Instructor',
  milkseller: 'Milk Vendor',
  milk_seller: 'Milk Vendor',
  milkvendor: 'Milk Vendor',
  dairymanager: 'Milk Vendor',
  transporter: 'Transporter',
  transport: 'Transporter',
  womenhub: 'Women Hub',
  women_hub: 'Women Hub',
  womanhub: 'Women Hub',
  agrimarketseller: 'Agri Market Seller',
  agri_market_seller: 'Agri Market Seller',
};

const personaLabel = (raw: unknown): string => {
  const key = String(raw ?? '').trim();
  if (!key) return '—';
  return PERSONA_LABELS[key.toLowerCase()] ?? key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const friendlyKey = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function renderValue(v: unknown): ReactNode {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return fmtNum(v);
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}/.test(v) && v.length >= 10 && !Number.isNaN(new Date(v).getTime())) return fmtDateTime(v);
    return v;
  }
  if (Array.isArray(v)) {
    if (!v.length) return '—';
    return <span className="space-y-0.5">{v.map((item, i) => <span key={i} className="block">{renderValue(item)}</span>)}</span>;
  }
  if (v && typeof v === 'object') {
    return (
      <span className="block space-y-0.5 rounded-lg bg-slate-50 px-2 py-1 text-xs">
        {Object.entries(v as Record<string, unknown>).map(([k2, v2]) => (
          <span key={k2} className="block">
            <span className="font-semibold text-slate-500">{friendlyKey(k2)}:</span> {renderValue(v2) ?? '—'}
          </span>
        ))}
      </span>
    );
  }
  return String(v);
}

/** Renders every field an entry actually carries — dynamic per available KYC data. */
function DynamicFields({ row }: { row: Record<string, unknown> }) {
  const entries = Object.entries(row).filter(([k, v]) => !MODAL_RENDERED_KEYS.has(k) && v !== null && v !== undefined && v !== '');
  if (!entries.length) return null;
  return (
    <div className="rounded-xl border border-slate-100">
      <p className="border-b border-slate-100 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        All available fields
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-2">
        {entries.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{friendlyKey(k)}</dt>
            <dd className="break-words text-sm text-slate-700">{renderValue(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const pick = (row: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) if (row[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
  return undefined;
};

const docId = (d: KycDoc) => String(d.docId ?? d.id ?? '');
const submittedAt = (d: KycDoc) => String(pick(d, ['submittedAt', 'submitted_at', 'createdAt', 'created_at']) ?? '');
const reviewer = (d: KycDoc) => String(pick(d, ['reviewer', 'reviewedBy', 'reviewerName']) ?? '—');
const remark = (d: KycDoc) => String(pick(d, ['remark', 'comment', 'reviewNote']) ?? '—');
const images = (d: KycDoc): string[] => {
  const raw = pick(d, ['images', 'imageUrls', 'documents', 'docs']);
  if (Array.isArray(raw)) return raw.filter((u): u is string => typeof u === 'string');
  const single = pick(d, ['fileUrl', 'file_url', 'storagePath']);
  return typeof single === 'string' && single ? [single] : [];
};

const STATUS_BADGE: Record<string, string> = {
  pending: 'bg-harvest-100 text-harvest-800',
  verified: 'bg-emerald-100 text-emerald-800',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-700',
};

const isToday = (iso: string): boolean => {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return d.toDateString() === now.toDateString();
};

function fmtDateTime(value: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-IN');
}

export default function KycQueuePage() {
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<KycDoc[]>([]);
  const [search, setSearch] = useState('');
  const [docType, setDocType] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [personaFilter, setPersonaFilter] = useState('');
  const [reviewerFilter, setReviewerFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<KycDoc | null>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.kycQueue({ status, page: 1, pageSize: 100 });
      const sorted = [...(res.data ?? [])].sort((a, b) => submittedAt(a).localeCompare(submittedAt(b))); // oldest first
      setRows(sorted);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load the KYC queue.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSearch('');
    setDocType('');
    setSourceFilter('');
    setPersonaFilter('');
    setReviewerFilter('');
    setDateFrom('');
    setDateTo('');
  }, [status]);

  // KPI counts are computed from the fetched rows (per-status fetch).
  const pendingCount = status === 'pending' ? rows.length : status === 'all' ? rows.filter((d) => String(d.status).toLowerCase() === 'pending').length : undefined;
  const approvedToday = rows.filter((d) => (String(d.status).toLowerCase().includes('verif') || String(d.status).toLowerCase() === 'approved') && isToday(String(pick(d, ['reviewedAt', 'updatedAt']) ?? submittedAt(d)))).length;
  const rejectedToday = rows.filter((d) => String(d.status).toLowerCase() === 'rejected' && isToday(String(pick(d, ['reviewedAt', 'updatedAt']) ?? submittedAt(d)))).length;
  const turnaroundDays = rows
    .map((d) => {
      const sub = new Date(submittedAt(d)).getTime();
      const rev = new Date(String(pick(d, ['reviewedAt', 'updatedAt']) ?? '')).getTime();
      return sub && rev ? (rev - sub) / 86_400_000 : null;
    })
    .filter((v): v is number => v !== null);
  const avgTurnaround = turnaroundDays.length
    ? Math.round((turnaroundDays.reduce((s, v) => s + v, 0) / turnaroundDays.length) * 10) / 10
    : null;

  // Search + filters (AND) on top of the selected status; KPIs stay status-wide.
  const docTypeOptions = [...new Set(rows.map((d) => String(d.docType ?? '')).filter(Boolean))].sort();
  const reviewerOptions = [...new Set(rows.map((d) => reviewer(d)).filter((r) => r !== '—'))].sort();
  const personaOptions = [...new Set(rows.map((d) => personaLabel(d.persona)).filter((p) => p !== '—'))].sort();
  const sourceOptions = [...new Set(rows.map((d) => sourceLabel(d.source)))].sort();
  const visible = rows.filter((d) => {
    if (docType && String(d.docType ?? '') !== docType) return false;
    if (sourceFilter && sourceLabel(d.source) !== sourceFilter) return false;
    if (personaFilter && personaLabel(d.persona) !== personaFilter) return false;
    if (reviewerFilter && reviewer(d) !== reviewerFilter) return false;
    if (dateFrom || dateTo) {
      const day = submittedAt(d).slice(0, 10);
      if (!day) return false;
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
    }
    const needle = search.trim().toLowerCase();
    if (needle && !rowMatchesSearch(d as unknown as Row, needle)) return false;
    return true;
  });

  const exportQueue = (): ExportPayload => ({
    name: 'kyc_queue',
    rows: visible.map((d) => ({
      docId: docId(d),
      docType: d.docType ?? '',
      persona: personaLabel(d.persona),
      source: sourceLabel(d.source),
      user: d.user?.name ?? '',
      phone: d.user?.phone ?? '',
      status: d.status ?? '',
      submitted: submittedAt(d),
      reviewer: reviewer(d),
      remark: remark(d),
    })),
  });

  const decide = async (action: 'verify' | 'reject', text: string) => {
    if (!reviewTarget) return 'Nothing selected.';
    try {
      if (action === 'verify') await api.kycVerify(docId(reviewTarget), text || undefined);
      else await api.kycReject(docId(reviewTarget), text);
      setReviewTarget(null);
      setNotice(action === 'verify' ? 'Document approved — recorded in the audit log.' : 'Document rejected — user notified with your remark.');
      await load();
      return null;
    } catch (err) {
      return err instanceof ApiClientError ? err.message : 'Action failed.';
    }
  };

  const columns: Column<KycDoc>[] = [
    { key: 'submitted', label: 'Submitted', render: (d) => <span className="text-slate-600">{fmtDateTime(submittedAt(d))}</span> },
    {
      key: 'user',
      label: 'User',
      render: (d) => (
        <span>
          <span className="block font-semibold text-slate-900">{d.user?.name ?? '—'}</span>
          <span className="text-xs text-slate-400">{d.user?.phone ?? ''}</span>
        </span>
      ),
    },
    { key: 'docType', label: 'Doc type', render: (d) => d.docType ?? '—' },
    { key: 'source', label: 'Source', render: (d) => sourceBadge(d.source) },
    { key: 'persona', label: 'Persona', render: (d) => <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">{personaLabel(d.persona)}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (d) => (
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[String(d.status).toLowerCase()] ?? 'bg-slate-100 text-slate-500'}`}>
          {d.status ?? '—'}
        </span>
      ),
    },
    { key: 'reviewer', label: 'Reviewer', render: (d) => reviewer(d) },
    { key: 'remark', label: 'Remark', render: (d) => <span className="text-xs text-slate-500">{remark(d)}</span> },
  ];

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">KYC Queue</h1>
        </div>
        <ExportMenu getPayload={exportQueue} disabled={loading} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiStat label="Pending" value={pendingCount ?? '—'} tone={pendingCount ? 'harvest' : 'default'} icon="⏳" />
        <KpiStat label="Approved today" value={status === 'pending' ? '—' : approvedToday} sub={status === 'pending' ? 'switch status filter' : undefined} icon="✅" />
        <KpiStat label="Rejected today" value={status === 'pending' ? '—' : rejectedToday} sub={status === 'pending' ? 'switch status filter' : undefined} icon="🚫" />
        <KpiStat label="Avg turnaround (days)" value={avgTurnaround ?? '—'} icon="⏱" />
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Status</span>
        {(['pending', 'verified', 'rejected', 'all'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
              status === s ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, phone, doc type, remark…"
          className="input-field !w-64"
          aria-label="Search KYC queue"
        />
        <select value={docType} onChange={(e) => setDocType(e.target.value)} className="input-field !w-44" aria-label="Filter by doc type">
          <option value="">Doc type: all</option>
          {docTypeOptions.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select value={personaFilter} onChange={(e) => setPersonaFilter(e.target.value)} className="input-field !w-44" aria-label="Filter by persona">
          <option value="">Persona: all</option>
          {personaOptions.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="input-field !w-40" aria-label="Filter by source">
          <option value="">Source: all</option>
          {sourceOptions.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select value={reviewerFilter} onChange={(e) => setReviewerFilter(e.target.value)} className="input-field !w-44" aria-label="Filter by reviewer">
          <option value="">Reviewer: all</option>
          {reviewerOptions.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <span className="flex items-center gap-1 text-xs font-semibold text-slate-500">
          Submitted
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field !w-32 !py-1.5 text-xs" aria-label="Submitted from" />
          <span className="text-slate-400">to</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field !w-32 !py-1.5 text-xs" aria-label="Submitted to" />
        </span>
        <button
          type="button"
          onClick={() => { setSearch(''); setDocType(''); setSourceFilter(''); setPersonaFilter(''); setReviewerFilter(''); setDateFrom(''); setDateTo(''); }}
          className="btn-ghost !py-1.5 text-xs"
        >
          Clear
        </button>
        <span className="ml-auto text-xs text-slate-400">
          {visible.length === rows.length ? `${fmtNum(rows.length)} record(s)` : `${fmtNum(visible.length)} of ${fmtNum(rows.length)} shown`}
        </span>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {notice}
        </div>
      )}

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={visible}
          rowKey={(d) => docId(d) || submittedAt(d)}
          loading={loading}
          error={error}
          empty={'Queue clear — nothing here. KYC entries appear here automatically when users submit documents for verification.'}
          onRowClick={(d) => setReviewTarget(d)}
        />
      </div>

      {reviewTarget && (
        <Modal title={`Review ${reviewTarget.docType ?? 'document'}`} onClose={() => setReviewTarget(null)}>
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm">
              <p><span className="font-semibold text-slate-700">User:</span> {reviewTarget.user?.name ?? '—'} {reviewTarget.user?.phone ? `(${reviewTarget.user.phone})` : ''}</p>
              <p><span className="font-semibold text-slate-700">Persona:</span> {personaLabel(reviewTarget.persona)}</p>
              <p><span className="font-semibold text-slate-700">Source:</span> {sourceLabel(reviewTarget.source)}</p>
              <p><span className="font-semibold text-slate-700">Submitted:</span> {fmtDateTime(submittedAt(reviewTarget))}</p>
              <p><span className="font-semibold text-slate-700">Status:</span> {reviewTarget.status ?? '—'}</p>
            </div>

            {reviewTarget.source === 'digilocker' && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
                <p className="font-bold">Auto-verified via DigiLocker — no admin review required.</p>
                <p className="mt-1">
                  Masked Aadhaar: <span className="font-semibold">{String(reviewTarget.maskedAadhaar || '—')}</span>
                  {' · '}Signature verified: <span className="font-semibold">{reviewTarget.signatureVerified ? 'Yes' : 'No'}</span>
                </p>
                {String(reviewTarget.error || '') && (
                  <p className="mt-1 text-red-700">Provider error: {String(reviewTarget.error)}</p>
                )}
              </div>
            )}

            {typeof reviewTarget.riskScore === 'number' && (
              <div className={`rounded-xl px-4 py-3 text-xs ${reviewTarget.riskScore >= 70 ? 'border border-red-200 bg-red-50 text-red-700' : reviewTarget.riskScore >= 40 ? 'border border-amber-200 bg-amber-50 text-amber-800' : 'border border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                <p className="font-bold">AI risk score: {reviewTarget.riskScore}/100</p>
                {Array.isArray(reviewTarget.riskReasons) && reviewTarget.riskReasons.length > 0 && (
                  <ul className="mt-1 list-inside list-disc">
                    {(reviewTarget.riskReasons as unknown[]).map((r, i) => <li key={i}>{String(r)}</li>)}
                  </ul>
                )}
              </div>
            )}

            {images(reviewTarget).length ? (
              <div className="grid grid-cols-2 gap-3">
                {images(reviewTarget).map((src) => (
                  <button key={src} type="button" onClick={() => setZoomImage(src)} className="overflow-hidden rounded-xl border border-slate-200">
                    <img src={src} alt="KYC document" className="h-40 w-full object-cover transition hover:scale-105" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-400">
                No document images provided by the upstream API for this entry.
              </p>
            )}

            <DynamicFields row={reviewTarget as unknown as Record<string, unknown>} />

            {reviewTarget.source === 'digilocker'
              ? <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-500">This entry was verified by the DigiLocker provider itself — it is read-only here. Case-upload entries keep the approve/reject actions below.</p>
              : <ReviewActions onDecide={decide} />}
          </div>
        </Modal>
      )}

      {zoomImage && (
        <Modal title="Document image" onClose={() => setZoomImage(null)}>
          <img src={zoomImage} alt="KYC document zoomed" className="w-full rounded-xl" />
        </Modal>
      )}
    </div>
  );
}

function ReviewActions({ onDecide }: { onDecide: (action: 'verify' | 'reject', text: string) => Promise<string | null> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doDecide = async (action: 'verify' | 'reject') => {
    if (action === 'reject' && text.trim().length < 3) {
      setError('A remark is mandatory for rejection (min 3 characters) — the user sees it.');
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onDecide(action, text.trim());
    setBusy(false);
    if (failure) setError(failure);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void doDecide('verify');
      }}
      className="space-y-3"
      noValidate
    >
      <div>
        <label htmlFor="kyc-note" className="mb-1 block text-sm font-medium text-slate-700">
          Comment / remark <span className="text-xs font-normal text-slate-400">(remark mandatory for reject; recorded in the audit log)</span>
        </label>
        <textarea id="kyc-note" rows={3} value={text} onChange={(e) => setText(e.target.value)} className="input-field" />
      </div>
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => void doDecide('reject')} className="btn-danger !px-4 !py-2">
          Reject
        </button>
        <button type="submit" disabled={busy} className="btn-primary !px-4 !py-2">
          {busy ? 'Working…' : 'Approve'}
        </button>
      </div>
    </form>
  );
}
