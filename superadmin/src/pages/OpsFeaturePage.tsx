import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import CourseDetailDrawer from '../components/CourseDetailDrawer';
import { opsApi, ApiClientError, type OpsAction, type OpsFeature } from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { rowMatchesSearch } from '../lib/tableCells';

type Row = Record<string, unknown>;

/* Catalog is static per deploy — fetch once and share across pages. */
let catalogCache: OpsFeature[] | null = null;
let catalogPromise: Promise<OpsFeature[]> | null = null;

export function loadCatalog(): Promise<OpsFeature[]> {
  if (catalogCache) return Promise.resolve(catalogCache);
  catalogPromise ??= opsApi.catalog().then((c) => {
    catalogCache = c.features;
    return c.features;
  });
  return catalogPromise;
}

export function useOpsCatalog(): { features: OpsFeature[] | null; error: string | null } {
  const [features, setFeatures] = useState<OpsFeature[] | null>(catalogCache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (features) return;
    loadCatalog().then(setFeatures).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load operations catalog.'),
    );
  }, [features]);
  return { features, error };
}

/* ---------- cell rendering ---------- */

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const toneByValue = (v: string): 'emerald' | 'harvest' | 'red' | 'slate' => {
  const t = v.toLowerCase();
  if (['live', 'active', 'approved', 'verified', 'delivered', 'published', 'true', 'paid', 'open'].includes(t)) return 'emerald';
  if (['pending', 'requested', 'review', 'in_transit', 'draft'].includes(t)) return 'harvest';
  if (['rejected', 'suspended', 'cancelled', 'false', 'delisted', 'refunded'].includes(t)) return 'red';
  return 'slate';
};

const badge = (text: string, tone: 'emerald' | 'harvest' | 'red' | 'slate' = 'slate') => {
  const tones = {
    emerald: 'bg-emerald-100 text-emerald-800',
    harvest: 'bg-harvest-100 text-harvest-800',
    red: 'bg-red-100 text-red-700',
    slate: 'bg-slate-100 text-slate-500',
  };
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tones[tone]}`}>{text || '—'}</span>;
};

const fmtDate = (v: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-IN');
};

const money = (v: unknown) =>
  v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`;

function cell(row: Row, key: string, kind: string) {
  const v = row[key];
  if (kind === 'date') return <span className="text-slate-500">{fmtDate(s(v))}</span>;
  if (kind === 'money') return <span>{money(v)}</span>;
  if (kind === 'num') return <span className="text-right">{v === null || v === undefined ? '—' : fmtNum(Number(v))}</span>;
  if (kind === 'badge') return badge(s(v), toneByValue(s(v)));
  const text = s(v);
  if (text.length > 48) return <span title={text}>{text.slice(0, 48)}…</span>;
  return text || '—';
}

export const rowId = (row: Row, feature: Pick<OpsFeature, 'idKeys' | 'idTemplate'>): string => {
  if (feature.idTemplate) {
    return feature.idTemplate.replace(/\{(\w+)\}/g, (_, k: string) => s(row[k]));
  }
  for (const key of feature.idKeys ?? []) {
    const v = row[key];
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  return '';
};

/* Row actions: inline buttons when there are 1–2, a dropdown menu when there
   are more — keeps wide operation tables (certificates, referrals) readable.
   The menu portals to <body> with fixed positioning because the table's
   overflow-x container would clip an absolutely positioned dropdown. */

export function RowActionsMenu({ actions, onSelect }: { actions: OpsAction[]; onSelect: (a: OpsAction) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const toggle = () => {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const width = 192;
      setPos({
        top: rect.bottom + 4,
        left: Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8),
      });
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-actions-menu]') || t.closest('[data-actions-menu-portal]')) return;
      setOpen(false);
    };
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('scroll', close, true); // any container scroll repositions/closes
    window.addEventListener('resize', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (actions.length <= 2) {
    return (
      <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => onSelect(a)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              a.tone === 'danger'
                ? 'bg-red-50 text-red-700 hover:bg-red-100'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="relative" data-actions-menu onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-emerald-100 hover:text-emerald-800"
      >
        Actions <span className={`text-[9px] transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            data-actions-menu-portal
            role="menu"
            className="fixed z-[60] w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-2xl animate-fade-in"
            style={{ top: pos.top, left: pos.left }}
          >
            {actions.map((a) => (
              <button
                key={a.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelect(a);
                }}
                className={`block w-full rounded-lg px-2.5 py-1.5 text-left text-[11px] font-bold transition hover:bg-slate-50 ${
                  a.tone === 'danger' ? 'text-red-700' : 'text-slate-700'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/* ---------- action modal ---------- */

export function OpsActionModal({
  feature,
  action,
  target,
  onClose,
  onDone,
}: {
  feature: OpsFeature;
  action: OpsAction;
  target: Row | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (target) {
      for (const f of action.fields) {
        const v = target[f.key];
        if (v !== undefined && v !== null && typeof v !== 'object') initial[f.key] = String(v);
      }
    }
    return initial;
  });
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reasonKeys = new Set(['reason', 'note', 'resolution', 'resolutionnotes']);
  const reasonFieldKey = action.fields.find((f) => reasonKeys.has(f.key.toLowerCase()))?.key;
  // Audited actions are refused upstream without a reason (X-Audit-Reason) —
  // require it here so the operator gets a clear inline prompt instead of a
  // failed request.
  const auditReasonRequired = Boolean(action.auditHeader);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Fill any extra path placeholders ({farmerId}, {scanId}, ...) from the
      // target row — e.g. the AI-scan review path needs both ids.
      const pathParams: Record<string, string> = {};
      if (target) {
        for (const match of action.path.matchAll(/\{(\w+)\}/g)) {
          const key = match[1];
          if (key !== 'id' && target[key] !== undefined && target[key] !== null && target[key] !== '') {
            pathParams[key] = String(target[key]);
          }
        }
      }
      await opsApi.act(feature.key, action.key, {
        targetId: target ? rowId(target, feature) : undefined,
        fields: values,
        reason: reasonFieldKey ? values[reasonFieldKey] ?? '' : reason,
        pathParams,
      });
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Action failed.');
      setBusy(false);
    }
  };

  const targetLabel = target
    ? (s(target.title ?? target.headline ?? target.name) || rowId(target, feature))
    : null;

  return (
    <Modal title={`${action.label}${targetLabel ? ` — ${targetLabel}` : ''}`} onClose={onClose}>
      <p className="mb-3 text-xs text-slate-500">
        {feature.title} {target ? `· target ${rowId(target, feature)}` : '· new record'} — the action is sent to the
        platform immediately and recorded in the audit log.
      </p>
      <form onSubmit={submit} className="space-y-3">
        {action.fields.map((f) => (
          <label key={f.key} className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              {f.label}
              {f.required && <span className="text-red-500"> *</span>}
            </span>
            {f.kind === 'textarea' ? (
              <textarea
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                rows={3}
                required={f.required || (auditReasonRequired && f.key === reasonFieldKey)}
                className="input-field"
              />
            ) : f.kind === 'boolean' ? (
              <select
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className="input-field"
              >
                <option value="">—</option>
                <option value="true">True</option>
                <option value="false">False</option>
              </select>
            ) : (
              <input
                type={f.kind === 'number' ? 'number' : 'text'}
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                required={f.required || (auditReasonRequired && f.key === reasonFieldKey)}
                className="input-field"
              />
            )}
          </label>
        ))}

        {!reasonFieldKey && (
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              Note for the audit log
              {auditReasonRequired && <span className="text-red-500"> *</span>}
            </span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              required={auditReasonRequired}
              className="input-field"
              placeholder="Why is this being done? Recorded in the audit log."
            />
          </label>
        )}

        {action.confirm && (
          <label className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
            I understand this operation is destructive and cannot be undone.
          </label>
        )}

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button
            type="submit"
            disabled={busy || (action.confirm && !confirmed)}
            className={action.tone === 'danger' ? 'btn-danger' : 'btn-primary'}
          >
            {busy ? 'Working…' : action.label}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- page ---------- */

export default function OpsFeaturePage() {
  const { featureKey = '' } = useParams();
  const { features, error: catalogError } = useOpsCatalog();
  const feature = useMemo(() => features?.find((f) => f.key === featureKey) ?? null, [features, featureKey]);

  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: OpsAction; target: Row | null } | null>(null);
  const [courseRow, setCourseRow] = useState<Row | null>(null);

  const load = useCallback(async () => {
    if (!feature) return;
    setLoading(true);
    setError(null);
    try {
      // Only `status` is meaningful upstream; other filters apply client-side
      // over the full (paged) result set.
      const res = await opsApi.rows(feature.key, { page: 1, pageSize: 100, status: filters.status ?? '' });
      setRows(res.rows);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load data.');
    } finally {
      setLoading(false);
    }
  }, [feature, filters.status]);

  useEffect(() => {
    setFilters({});
    setSearch('');
    setCourseRow(null);
  }, [featureKey]);

  useEffect(() => {
    void load();
  }, [load]);

  if (catalogError) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Operations</h1>
        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{catalogError}</p>
      </div>
    );
  }

  if (features && !feature) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Unknown operation</h1>
        <p className="mt-2 text-sm text-slate-500">
          No operation named “{featureKey}” is registered. <Link to="/ops" className="font-bold text-emerald-700 hover:underline">Back to operations</Link>
        </p>
      </div>
    );
  }

  if (!feature) return null;

  const columns: Column<Row>[] = [
    ...feature.columns.map((c) => ({ key: c.key, label: c.label, render: (r: Row) => cell(r, c.key, c.kind) })),
    {
      key: '__actions',
      label: 'Actions',
      render: (r: Row) => {
        // Maker-checker decisions (approve/reject) only apply to pending rows;
        // decided or auto-approved rows stay read-only.
        const decided = s(r.status) !== '' && s(r.status).toLowerCase() !== 'pending';
        const rowActions = feature.actions.filter(
          (a) => !a.creates && !(decided && (a.key === 'approve' || a.key === 'reject')),
        );
        if (!rowActions.length) return <span className="text-xs text-slate-300">—</span>;
        return (
          <RowActionsMenu
            actions={rowActions}
            onSelect={(a) => setPending({ action: a, target: r })}
          />
        );
      },
    },
  ];

  const createActions = feature.actions.filter((a) => a.creates);

  // Search + filters (AND), client-side over the full fetched set. Select
  // filters with no configured options derive their choices from the rows.
  const dayOf = (v: unknown): string => String(v ?? '').slice(0, 10);
  const visible = rows.filter((r) => {
    for (const f of feature.filters) {
      if ((f.kind ?? 'select') === 'date') {
        const from = filters[`${f.param}_from`] ?? '';
        const to = filters[`${f.param}_to`] ?? '';
        if (!from && !to) continue;
        const day = dayOf(r[f.field ?? f.param]);
        if (!day || (from && day < from) || (to && day > to)) return false;
      } else {
        const want = (filters[f.param] ?? '').toLowerCase();
        if (want && String(r[f.param] ?? '').toLowerCase() !== want) return false;
      }
    }
    const needle = search.trim().toLowerCase();
    if (needle && !rowMatchesSearch(r, needle)) return false;
    return true;
  });
  const dynamicOptions = (f: (typeof feature.filters)[number]): { value: string; label: string }[] => {
    if (f.options.length) return f.options;
    const values = [...new Set(rows.map((r) => String(r[f.param] ?? '')).filter(Boolean))].sort();
    return values.map((v) => ({ value: v, label: v }));
  };

  const hasActiveFilters = search.trim() !== '' || Object.values(filters).some(Boolean);

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            <Link to="/ops" className="hover:underline">Operations</Link> / {feature.persona === 'platform' ? 'Platform' : feature.persona}
          </p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{feature.title}</h1>
        </div>
        <div className="flex gap-2">
          {createActions.map((a) => (
            <button key={a.key} type="button" onClick={() => setPending({ action: a, target: null })} className="btn-primary">
              {a.label}
            </button>
          ))}
          <button type="button" onClick={() => void load()} className="btn-ghost" disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {notice && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">{notice}</p>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-4">
        {feature.search && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all fields…"
            className="input-field !w-60"
            aria-label="Search rows"
          />
        )}
        {feature.filters.map((f) =>
          (f.kind ?? 'select') === 'date' ? (
            <span key={f.param} className="flex items-center gap-1 text-xs font-semibold text-slate-500">
              {f.label}
              <input
                type="date"
                value={filters[`${f.param}_from`] ?? ''}
                onChange={(e) => setFilters((prev) => ({ ...prev, [`${f.param}_from`]: e.target.value }))}
                className="input-field !w-32 !py-1.5 text-xs"
                aria-label={`${f.label} from`}
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={filters[`${f.param}_to`] ?? ''}
                onChange={(e) => setFilters((prev) => ({ ...prev, [`${f.param}_to`]: e.target.value }))}
                className="input-field !w-32 !py-1.5 text-xs"
                aria-label={`${f.label} to`}
              />
            </span>
          ) : (
            <select
              key={f.param}
              value={filters[f.param] ?? ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, [f.param]: e.target.value }))}
              className="input-field !w-44"
              aria-label={`Filter by ${f.label}`}
            >
              <option value="">{f.label}: all</option>
              {dynamicOptions(f).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          ),
        )}
        {hasActiveFilters && (
          <button type="button" onClick={() => { setFilters({}); setSearch(''); }} className="btn-ghost !py-1.5 text-xs">
            Clear
          </button>
        )}
        <span className="ml-auto text-xs text-slate-400">
          {visible.length === rows.length
            ? `${fmtNum(rows.length)} row(s)${total !== null && total !== rows.length ? ` · ${fmtNum(total)} total` : ''}`
            : `${fmtNum(visible.length)} of ${fmtNum(rows.length)} shown`}
        </span>
      </div>

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={visible}
          rowKey={(r) => (rowId(r, feature) || JSON.stringify(r)).slice(0, 48)}
          loading={loading}
          error={error}
          onRowClick={feature.key === 'gurukul_courses' ? (r) => setCourseRow(r) : undefined}
        />
      </div>

      <CourseDetailDrawer course={courseRow} onClose={() => setCourseRow(null)} />

      {pending && (
        <OpsActionModal
          feature={feature}
          action={pending.action}
          target={pending.target}
          onClose={() => setPending(null)}
          onDone={() => {
            setNotice(`${pending.action.label} completed.`);
            void load();
          }}
        />
      )}
    </div>
  );
}
