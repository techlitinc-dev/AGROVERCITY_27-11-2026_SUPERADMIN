import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import DataTable, { type Column } from '../components/DataTable';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import KpiStat from '../components/KpiStat';
import Modal from '../components/Modal';
import { api, ApiClientError, type AdminUser, type UsersStats } from '../lib/api';
import { PERSONAS } from '../lib/personas';
import { fmtNum } from '../lib/exporters';

const PROFILE_LABELS: Record<string, string> = Object.fromEntries(
  PERSONAS.flatMap((p) => [
    [p.key.toLowerCase(), p.label],
    [p.label.toLowerCase(), p.label],
  ]),
);
const profileLabel = (raw: string): string =>
  PROFILE_LABELS[raw.toLowerCase()] ?? raw.replace(/([a-z])([A-Z])/g, '$1 $2');

const personaChips = (u: AdminUser): string[] => {
  const raw = u.linkedProfiles?.length ? u.linkedProfiles : [u.primaryProfile ?? u.activeProfile ?? ''];
  return [...new Set(raw.filter(Boolean).map(profileLabel))].sort((a, b) => a.localeCompare(b));
};

const KYC_BADGE: Record<string, string> = {
  verified: 'bg-emerald-100 text-emerald-800',
  pending: 'bg-harvest-100 text-harvest-800',
  rejected: 'bg-red-100 text-red-700',
};

function fmtDate(value?: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-IN');
}

const PAGE_SIZE = 15;

interface CreatedUser {
  id: string;
  name: string;
  phone: string;
  otp: string | null;
  warning: string | null;
}

const PHONE_RE = /^\+?[0-9]{10,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Digits only, with at most one leading '+'. */
const cleanPhone = (v: string): string => (v.startsWith('+') ? '+' : '') + v.replace(/[^\d]/g, '');

interface AddUserForm {
  name: string; phone: string; email: string; persona: string; state: string; district: string;
  status: string; kyc_status: string; reason: string;
}

function validateAddUser(form: AddUserForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.name.trim().length < 2) errors.name = 'Name is required (min 2 characters).';
  if (!PHONE_RE.test(form.phone.trim())) errors.phone = 'Enter 10-15 digits with optional leading + (e.g. +919876543210).';
  if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) errors.email = 'Email format is invalid.';
  if (form.reason.trim().length < 3) errors.reason = 'Reason is mandatory (min 3 characters) — recorded in the audit log.';
  return errors;
}

function AddUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (u: CreatedUser) => void }) {
  const [form, setForm] = useState<AddUserForm>({
    name: '', phone: '', email: '', persona: 'farmer', state: '', district: '',
    status: 'ACTIVE', kyc_status: 'PENDING', reason: '',
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientErrors = validateAddUser(form);
  const errMsg = (key: keyof AddUserForm): string | null => {
    if (serverErrors[key]) return serverErrors[key];
    return touched[key] ? clientErrors[key] ?? null : null;
  };
  const inputCls = (key: keyof AddUserForm) => `input-field ${errMsg(key) ? '!border-red-300 !ring-red-100' : ''}`;

  const set = (key: keyof AddUserForm, sanitize?: (v: string) => string) => (e: { target: { value: string } }) => {
    const value = sanitize ? sanitize(e.target.value) : e.target.value;
    setServerErrors((prev) => ({ ...prev, [key]: '' }));
    setTouched((prev) => ({ ...prev, [key]: true }));
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched({ name: true, phone: true, email: true, reason: true, state: true, district: true });
    setServerErrors({});
    if (Object.keys(clientErrors).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.userCreate({
        name: form.name.trim(),
        phone: form.phone.trim(),
        persona: form.persona,
        email: form.email.trim() || undefined,
        state: form.state.trim() || undefined,
        district: form.district.trim() || undefined,
        status: form.status,
        kyc_status: form.kyc_status,
        reason: form.reason.trim(),
      });
      const u = res.user ?? {};
      onCreated({
        id: String(u.id ?? u.uid ?? ''),
        name: String(u.name ?? u.fullName ?? form.name.trim()),
        phone: String(u.phone ?? form.phone.trim()),
        otp: res.initialOtp,
        warning: res.warning ?? null,
      });
    } catch (err) {
      if (err instanceof ApiClientError && Object.keys(err.fieldErrors).length > 0) {
        const friendly = Object.fromEntries(
          Object.entries(err.fieldErrors).map(([k, v]) => [
            k,
            v.includes('match pattern') ? 'Invalid format.' : v,
          ]),
        );
        setServerErrors(friendly);
        setTouched((prev) => ({ ...prev, ...Object.fromEntries(Object.keys(friendly).map((k) => [k, true])) }));
      }
      setError(err instanceof ApiClientError ? err.message : 'Could not create user.');
      setBusy(false);
    }
  };

  const label = 'mb-1 block text-xs font-semibold text-slate-600';
  const FieldError = ({ k }: { k: keyof AddUserForm }) =>
    errMsg(k) ? <p className="mt-0.5 text-xs font-medium text-red-600" role="alert">{errMsg(k)}</p> : null;

  return (
    <Modal title="Add user" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-1" noValidate>
        <div className="mb-3">
          <label className={label} htmlFor="au-name">Full name *</label>
          <input id="au-name" className={inputCls('name')} value={form.name} onChange={set('name')} placeholder="e.g. Ramesh Patel" />
          <FieldError k="name" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="mb-3">
            <label className={label} htmlFor="au-phone">Phone *</label>
            <input id="au-phone" className={inputCls('phone')} value={form.phone} onChange={set('phone', cleanPhone)} placeholder="+91…" inputMode="tel" />
            <FieldError k="phone" />
          </div>
          <div className="mb-3">
            <label className={label} htmlFor="au-persona">Persona *</label>
            <select id="au-persona" className="input-field" value={form.persona} onChange={set('persona')}>
              {PERSONAS.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mb-3">
          <label className={label} htmlFor="au-email">Email</label>
          <input id="au-email" type="email" className={inputCls('email')} value={form.email} onChange={set('email')} placeholder="optional" />
          <FieldError k="email" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="mb-3">
            <label className={label} htmlFor="au-state">State</label>
            <input id="au-state" className="input-field" value={form.state} onChange={set('state')} />
          </div>
          <div className="mb-3">
            <label className={label} htmlFor="au-district">District</label>
            <input id="au-district" className="input-field" value={form.district} onChange={set('district')} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="mb-3">
            <label className={label} htmlFor="au-status">Account status</label>
            <select id="au-status" className="input-field" value={form.status} onChange={set('status')}>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
          </div>
          <div className="mb-3">
            <label className={label} htmlFor="au-kyc">KYC status</label>
            <select id="au-kyc" className="input-field" value={form.kyc_status} onChange={set('kyc_status')}>
              <option value="PENDING">Pending</option>
              <option value="VERIFIED">Verified</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>
        </div>
        <div className="mb-3">
          <label className={label} htmlFor="au-reason">Reason *</label>
          <textarea id="au-reason" rows={2} className={inputCls('reason')} value={form.reason} onChange={set('reason')}
            placeholder="Why is this account being created? Recorded in the audit log." />
          <FieldError k="reason" />
        </div>
        <p className="text-xs text-slate-400">
          An initial 6-digit OTP will be issued for this account — share it with the user so they can set their own MPIN.
        </p>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary !px-4 !py-2" disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CreatedUserModal({ created, onClose }: { created: CreatedUser; onClose: () => void }) {
  return (
    <Modal title="User created" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          <span className="font-bold text-slate-900">{created.name}</span> ({created.phone}) is registered.
          {created.id && <span className="block text-xs text-slate-400">ID: {created.id}</span>}
        </p>
        {created.otp ? (
          <div className="rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Initial OTP — shown once</p>
            <p className="font-mono text-2xl font-bold tracking-widest text-emerald-900">{created.otp}</p>
            <p className="mt-1 text-xs text-emerald-700">The user enters this OTP in the app to set their own MPIN.</p>
          </div>
        ) : (
          <div className="rounded-lg border border-harvest-200 bg-harvest-50 px-4 py-3 text-xs text-harvest-800">
            {created.warning ?? 'User created, but no OTP was returned — issue an MPIN reset from User 360° to bootstrap login.'}
          </div>
        )}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="btn-primary !px-4 !py-2">Done</button>
        </div>
      </div>
    </Modal>
  );
}

export default function UsersDirectoryPage() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<UsersStats | null>(null);

  const [q, setQ] = useState('');
  const [personas, setPersonas] = useState<string[]>([]);
  const [kycStatus, setKycStatus] = useState('');
  const [suspendedOnly, setSuspendedOnly] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<{ key: string; order: 'asc' | 'desc' }>({ key: 'createdAt', order: 'desc' });
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [created, setCreated] = useState<CreatedUser | null>(null);

  const params = useCallback(
    () => ({
      q: q || undefined,
      role: personas.length ? personas.join(',') : undefined,
      kyc_status: kycStatus || undefined,
      is_blocked: suspendedOnly ? 'true' : undefined,
      start_date: from || undefined,
      end_date: to || undefined,
      sort_by: sort.key,
      order: sort.order,
      page,
      pageSize: PAGE_SIZE,
    }),
    [q, personas, kycStatus, suspendedOnly, from, to, sort, page],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.usersList(params());
      setRows(res.data ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api.usersStats().then(setStats).catch(() => setStats(null));
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const exportAll = async (): Promise<ExportPayload> => {
    const first = await api.usersList({ ...params(), page: 1, pageSize: 100 });
    const all = [...(first.data ?? [])];
    const pages = Math.min(first.totalPages ?? 1, 5);
    for (let p = 2; p <= pages; p++) {
      const more = await api.usersList({ ...params(), page: p, pageSize: 100 });
      all.push(...(more.data ?? []));
    }
    return {
      name: 'users_directory',
      rows: all.map((u) => ({
        id: u.id,
        name: u.name ?? u.full_name ?? '',
        phone: u.phone ?? '',
        personas: personaChips(u).join('|'),
        kycStatus: u.kycStatus ?? '',
        joined: u.createdAt ?? '',
        suspended: u.is_blocked === true ? 'yes' : 'no',
      })),
    };
  };

  const columns: Column<AdminUser>[] = [
    { key: 'name', label: 'Name', sortable: true, render: (u) => <span className="font-semibold text-slate-900">{u.name ?? u.full_name ?? '—'}</span> },
    { key: 'phone', label: 'Mobile', render: (u) => u.phone ?? '—' },
    {
      key: 'personas',
      label: 'Persona(s)',
      render: (u) => (
        <span className="flex flex-wrap gap-1">
          {personaChips(u).map((p) => (
            <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
              {p}
            </span>
          ))}
        </span>
      ),
    },
    {
      key: 'kyc',
      label: 'KYC',
      render: (u) =>
        u.kycStatus ? (
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${KYC_BADGE[u.kycStatus] ?? 'bg-slate-100 text-slate-500'}`}>
            {u.kycStatus}
          </span>
        ) : (
          '—'
        ),
    },
    { key: 'createdAt', label: 'Joined', sortable: true, render: (u) => fmtDate(u.createdAt) },
    {
      key: 'status',
      label: 'Status',
      render: (u) =>
        u.is_blocked ? (
          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700">suspended</span>
        ) : (
          <span className="text-xs text-slate-400">active</span>
        ),
    },
  ];

  const onSort = (key: string) =>
    setSort((prev) => (prev.key === key ? { key, order: prev.order === 'asc' ? 'desc' : 'asc' } : { key, order: 'asc' }));

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Users Directory</h1>
          <p className="text-sm text-slate-500">Every registered user — search, filter, sort; row click opens User 360°.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowAdd(true)} className="btn-primary !px-4 !py-2">
            Add User
          </button>
          <ExportMenu getPayload={exportAll} disabled={loading} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Total users" value={stats?.total_users != null ? fmtNum(stats.total_users) : '—'} />
        <KpiStat label="New (range)" value={stats?.new_users_in_range != null ? fmtNum(stats.new_users_in_range) : '—'} />
        <KpiStat label="KYC verified" value={stats?.kycVerifiedPct != null ? `${stats.kycVerifiedPct}%` : '—'} />
        <KpiStat label="KYC pending" value={stats?.kyc_backlog != null ? fmtNum(stats.kyc_backlog) : '—'} tone={stats?.kyc_backlog ? 'harvest' : 'default'} />
        <KpiStat label="Suspended" value={stats?.blocked_accounts != null ? fmtNum(stats.blocked_accounts) : '—'} tone={stats?.blocked_accounts ? 'danger' : 'default'} />
      </div>

      {/* filter bar */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search name or mobile…"
            className="input-field !w-60"
          />
          <select
            value={kycStatus}
            onChange={(e) => {
              setKycStatus(e.target.value);
              setPage(1);
            }}
            className="input-field !w-40"
          >
            <option value="">KYC: all</option>
            <option value="verified">Verified</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={suspendedOnly}
              onChange={(e) => {
                setSuspendedOnly(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 accent-emerald-600"
            />
            Suspended only
          </label>
          <span className="flex items-center gap-2 text-xs text-slate-500">
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="input-field !w-auto !py-1" />
            →
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="input-field !w-auto !py-1" />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Personas</span>
          {PERSONAS.map((p) => {
            const active = personas.includes(p.key);
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPersonas((prev) => (active ? prev.filter((k) => k !== p.key) : [...prev, p.key]));
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  active ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card p-5">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(u) => u.id}
          loading={loading}
          error={error}
          sortKey={sort.key}
          sortOrder={sort.order}
          onSort={onSort}
          onRowClick={(u) => navigate(`/users/${u.id}`)}
        />
        <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
          <span>{fmtNum(total)} user(s)</span>
          <span className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-ghost !px-3 !py-1 disabled:opacity-40">
              Prev
            </button>
            <span className="font-semibold text-slate-600">{page} / {totalPages}</span>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="btn-ghost !px-3 !py-1 disabled:opacity-40">
              Next
            </button>
          </span>
        </div>
      </div>

      {showAdd && (
        <AddUserModal
          onClose={() => setShowAdd(false)}
          onCreated={(u) => {
            setShowAdd(false);
            setCreated(u);
            void load();
          }}
        />
      )}
      {created && (
        <CreatedUserModal
          created={created}
          onClose={() => {
            setCreated(null);
            void api.usersStats().then(setStats).catch(() => setStats(null));
          }}
        />
      )}
    </div>
  );
}
