import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ChatLogsPanel from '../components/ChatLogsPanel';
import Modal from '../components/Modal';
import ExportMenu, { type ExportPayload } from '../components/ExportMenu';
import {
  api,
  ApiClientError,
  type UserActivityEntry,
  type UserAuditEntry,
  type UserLoginEntry,
  type UserSessionEntry,
} from '../lib/api';
import { fmtNum } from '../lib/exporters';
import { ALL_STATES, STATE_DISTRICTS } from '../lib/statesDistricts';

const PERSONA_LABELS: Record<string, string> = {
  farmer: 'Farmer', farmlandlord: 'Farm Landlord', transporter: 'Transporter',
  broker: 'Agri Vyapari', seller: 'Agri Market Seller', agrimarketseller: 'Agri Market Seller',
  equipmentrental: 'Equipment Owner', equipmentowner: 'Equipment Owner',
  instructor: 'Gurukul Instructor', gurukulinstructor: 'Gurukul Instructor',
  milkseller: 'Milk Vendor', dairymanager: 'Milk Vendor', milkvendor: 'Milk Vendor',
  womenhub: 'Women Hub', transport: 'Transporter',
};
const personaLabel = (raw: string): string =>
  PERSONA_LABELS[raw.toLowerCase()] ?? raw.replace(/([a-z])([A-Z])/g, '$1 $2');

function Section({ title, children, error }: { title: string; children: ReactNode; error?: string | null }) {
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-sm font-bold text-slate-900">{title}</h2>
      {error ? <p className="text-xs text-red-600">{error}</p> : children}
    </section>
  );
}

const fmtDateTime = (v?: string): string => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const fmtDuration = (minutes: number): string => {
  if (minutes < 1) return '<1 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
};

const PAGE_SIZE = 20;

/** One paginated upstream collection (20/page, Prev/Next) — list only, no card chrome. */
function PagedList<T extends { id?: string }>({
  fetchPage,
  renderItem,
  emptyText,
}: {
  fetchPage: (page: number) => Promise<{ items: T[]; total: number }>;
  renderItem: (item: T) => ReactNode;
  emptyText: string;
}) {
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPage(page)
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiClientError ? err.message : 'Could not load.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, fetchPage]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : loading && items.length === 0 ? (
        <p className="text-xs text-slate-400">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-400">{emptyText}</p>
      ) : (
        <ul className={`space-y-2 ${loading ? 'opacity-60' : ''}`}>
          {items.map((item, i) => (
            <li key={item.id ?? i}>{renderItem(item)}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
        <span>{total > 0 ? `${fmtNum(total)} entr${total === 1 ? 'y' : 'ies'}` : ''}</span>
        {pages > 1 && (
          <span className="flex items-center gap-2 text-slate-500">
            <button type="button" className="btn-ghost !px-2.5 !py-1" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              ← Prev
            </button>
            <span>{page} / {pages}</span>
            <button type="button" className="btn-ghost !px-2.5 !py-1" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
              Next →
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

const ACTIVITY_TABS = [
  { key: 'logins', label: 'Login activity' },
  { key: 'activity', label: 'Activity log' },
  { key: 'chats', label: 'Chats' },
  { key: 'sessions', label: 'Active sessions' },
  { key: 'admin', label: 'Admin actions' },
] as const;

type ActivityTab = (typeof ACTIVITY_TABS)[number]['key'];

/** Tabbed per-user activity viewer behind the "User Activity" button. */
function UserActivityModal({
  userId,
  userName,
  fetchLogins,
  fetchActivities,
  fetchAuditTrail,
  sessions,
  onRevoke,
  onClose,
}: {
  userId: string;
  userName: string;
  fetchLogins: (page: number) => Promise<{ items: UserLoginEntry[]; total: number }>;
  fetchActivities: (page: number) => Promise<{ items: UserActivityEntry[]; total: number }>;
  fetchAuditTrail: (page: number) => Promise<{ items: UserAuditEntry[]; total: number }>;
  sessions: { items: UserSessionEntry[]; error: string | null };
  onRevoke: (target: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ActivityTab>('logins');

  return (
    <Modal title={`User activity — ${userName}`} onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap gap-1 border-b border-slate-200">
        {ACTIVITY_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-t-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className={`${tab === 'chats' ? 'max-h-[36rem]' : 'max-h-96'} overflow-y-auto pr-1`}>
        {tab === 'chats' && <ChatLogsPanel userId={userId} compact />}
        {tab === 'logins' && (
          <PagedList
            fetchPage={fetchLogins}
            emptyText="No logins recorded yet."
            renderItem={(l: UserLoginEntry) => (
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">{l.device ?? 'Unknown device'}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      l.sessionState === 'active'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {l.sessionState === 'active' ? 'Active' : 'Logged out'}
                  </span>
                </div>
                <p className="mt-0.5 text-slate-500">
                  In {fmtDateTime(l.timestamp)}
                  {l.logoutAt
                    ? ` · Out ${fmtDateTime(l.logoutAt)}${
                        l.durationMinutes != null ? ` (${fmtDuration(l.durationMinutes)})` : ''
                      }`
                    : ' · still logged in'}
                </p>
                <p className="mt-0.5 text-slate-500">
                  IP {l.ipAddress ?? '—'}
                  {l.geoLocation ? ` · ${l.geoLocation}` : ''}
                  {l.authMethod ? ` · ${l.authMethod}` : ''}
                </p>
              </div>
            )}
          />
        )}
        {tab === 'activity' && (
          <PagedList
            fetchPage={fetchActivities}
            emptyText="No activity recorded yet."
            renderItem={(a: UserActivityEntry) => (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {a.eventType.replace(/_/g, ' ')}
                    </span>
                    {a.summary && <span className="font-medium text-slate-800">{a.summary}</span>}
                  </div>
                  <span className="mt-0.5 block text-[11px] text-slate-400">{[a.category, a.resource].filter(Boolean).join(' · ')}</span>
                </div>
                <span className="text-slate-500">
                  {fmtDateTime(a.timestamp)}
                  {a.ipAddress ? ` · IP ${a.ipAddress}` : ''}
                </span>
              </div>
            )}
          />
        )}
        {tab === 'sessions' &&
          (sessions.error ? (
            <p className="text-xs text-red-600">{sessions.error}</p>
          ) : sessions.items.length === 0 ? (
            <p className="text-xs text-slate-400">No active sessions.</p>
          ) : (
            <>
              <div className="mb-2 flex justify-end">
                <button type="button" onClick={() => onRevoke('all')} className="btn-danger !px-3 !py-1 text-[11px]">
                  Revoke all
                </button>
              </div>
              <ul className="space-y-2">
                {sessions.items.map((s) => (
                  <li key={s.sessionId} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <p className="font-semibold text-slate-700">
                        {s.device ?? 'Unknown device'}
                        {s.isCurrent && (
                          <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                            current
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        IP {s.ipAddress ?? '—'} · last active {fmtDateTime(s.lastActive)}
                      </p>
                    </div>
                    {!s.isCurrent && (
                      <button type="button" onClick={() => onRevoke(s.sessionId)} className="btn-ghost !px-2.5 !py-1 text-[11px]">
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ))}
        {tab === 'admin' && (
          <PagedList
            fetchPage={fetchAuditTrail}
            emptyText="No admin actions recorded against this user."
            renderItem={(t: UserAuditEntry) => (
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">{t.action}</span>
                  <span className="text-slate-400">{fmtDateTime(t.timestamp)}</span>
                </div>
                <p className="mt-0.5 text-slate-500">
                  {t.adminName ?? 'admin'}
                  {t.reason ? ` — ${t.reason}` : ''}
                </p>
              </div>
            )}
          />
        )}
      </div>
    </Modal>
  );
}

function ReasonActionModal({
  title,
  cta,
  onConfirm,
  onClose,
  textareaLabel = 'Reason',
  mandatory = true,
}: {
  title: string;
  cta: string;
  onConfirm: (text: string) => Promise<string | null>; // returns error message or null on success
  onClose: () => void;
  textareaLabel?: string;
  mandatory?: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mandatory && text.trim().length < 3) {
      setError(`${textareaLabel} is mandatory (min 3 characters) — recorded in the audit log.`);
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onConfirm(text.trim());
    setBusy(false);
    if (failure) setError(failure);
    else onClose();
  };

  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
        <div>
          <label htmlFor="action-reason" className="mb-1 block text-sm font-medium text-slate-700">
            {textareaLabel} {mandatory && <span className="text-red-600">*</span>}
          </label>
          <textarea
            id="action-reason"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="input-field"
            placeholder="Recorded in the audit log."
          />
        </div>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn-primary !px-4 !py-2" disabled={busy}>
            {busy ? 'Working…' : cta}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const strVal = (v: unknown): string => (typeof v === 'string' ? v : '');
const PHONE_RE = /^\+?[0-9]{10,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PROFILE_FIELDS: { key: string; label: string; placeholder?: string }[] = [
  { key: 'full_name', label: 'Full name' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'state', label: 'State' },
  { key: 'district', label: 'District' },
  { key: 'address', label: 'Address' },
  { key: 'language', label: 'Language' },
  { key: 'bank_account_number', label: 'Bank account no.' },
  { key: 'bank_ifsc', label: 'Bank IFSC' },
  { key: 'bank_name', label: 'Bank name' },
];

function EditProfileModal({
  userId,
  profile,
  onClose,
  onSaved,
}: {
  userId: string;
  profile: Record<string, unknown> | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      PROFILE_FIELDS.map((f) => [
        f.key,
        strVal(profile?.[f.key]) || strVal(profile?.[f.key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())]),
      ]),
    ),
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stateValue = values.state ?? '';
  const stateOptions = stateValue && !ALL_STATES.includes(stateValue) ? [stateValue, ...ALL_STATES] : ALL_STATES;
  const knownDistricts = STATE_DISTRICTS[stateValue] ?? [];
  const districtValue = values.district ?? '';
  const districtOptions =
    districtValue && !knownDistricts.includes(districtValue) ? [districtValue, ...knownDistricts] : knownDistricts;

  const setState = (next: string) =>
    setValues((prev) => {
      const nextDistricts = STATE_DISTRICTS[next] ?? [];
      const keep = (prev.district ?? '') !== '' && nextDistricts.includes(prev.district ?? '');
      return { ...prev, state: next, district: keep ? prev.district : '' };
    });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const patch: Record<string, string> = {};
    for (const f of PROFILE_FIELDS) {
      const v = (values[f.key] ?? '').trim();
      if (v) patch[f.key] = v;
    }
    if ((patch.phone ?? '') && !PHONE_RE.test(patch.phone)) return setError('Phone must be 10-15 digits with optional leading +.');
    if ((patch.email ?? '') && !EMAIL_RE.test(patch.email)) return setError('Email format is invalid.');
    if ((patch.full_name ?? '') && patch.full_name.length < 2) return setError('Name must be at least 2 characters.');
    if (Object.keys(patch).length === 0) return setError('Change at least one field.');
    if (reason.trim().length < 3) return setError('Reason is mandatory (min 3 characters) — recorded in the audit log.');
    setBusy(true);
    setError(null);
    try {
      await api.userUpdateProfile(userId, { ...patch, reason: reason.trim() });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Profile update failed.');
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit profile" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-2" noValidate>
        <p className="text-xs text-slate-400">Only filled fields are sent — empty fields stay unchanged.</p>
        <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
          {PROFILE_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="mb-0.5 block text-xs font-semibold text-slate-600">{f.label}</span>
              {f.key === 'state' ? (
                <select className="input-field" value={stateValue} onChange={(e) => setState(e.target.value)}>
                  <option value="">unchanged</option>
                  {stateOptions.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              ) : f.key === 'district' ? (
                <select
                  className="input-field"
                  value={districtValue}
                  onChange={(e) => setValues((prev) => ({ ...prev, district: e.target.value }))}
                  disabled={districtOptions.length === 0}
                >
                  <option value="">{stateValue ? 'unchanged' : 'select state first'}</option>
                  {districtOptions.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="input-field"
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  placeholder={f.placeholder ?? 'unchanged'}
                />
              )}
            </label>
          ))}
        </div>
        <div>
          <label htmlFor="ep-reason" className="mb-0.5 block text-xs font-semibold text-slate-600">
            Reason <span className="text-red-600">*</span>
          </label>
          <textarea id="ep-reason" rows={2} className="input-field" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Recorded in the audit log." />
        </div>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary !px-4 !py-2" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}

const KYC_OVERRIDE_STATUSES = [
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'RESUBMISSION_REQUESTED', label: 'Resubmission requested' },
  { value: 'pending', label: 'Pending' },
];

function OverrideKycModal({
  userId,
  docs,
  onClose,
  onSaved,
}: {
  userId: string;
  docs: Record<string, unknown>[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [status, setStatus] = useState('RESUBMISSION_REQUESTED');
  const [docId, setDocId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setError('Reason is mandatory (min 3 characters) — recorded in the audit log.');
    setBusy(true);
    setError(null);
    try {
      await api.userOverrideKyc(userId, {
        status,
        remarks: remarks.trim() || undefined,
        document_id: docId || undefined,
        reason: reason.trim(),
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'KYC override failed.');
      setBusy(false);
    }
  };

  return (
    <Modal title="Override KYC" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-3" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ok-status" className="mb-0.5 block text-xs font-semibold text-slate-600">New status *</label>
            <select id="ok-status" className="input-field" value={status} onChange={(e) => setStatus(e.target.value)}>
              {KYC_OVERRIDE_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ok-doc" className="mb-0.5 block text-xs font-semibold text-slate-600">Document</label>
            <select id="ok-doc" className="input-field" value={docId} onChange={(e) => setDocId(e.target.value)}>
              <option value="">User-level (all documents)</option>
              {docs.map((d, i) => (
                <option key={String(d.docId ?? i)} value={String(d.docId ?? '')}>
                  {String(d.docType ?? 'document')} · {String(d.docId ?? i)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="ok-remarks" className="mb-0.5 block text-xs font-semibold text-slate-600">Remarks to user</label>
          <textarea id="ok-remarks" rows={2} className="input-field" value={remarks} onChange={(e) => setRemarks(e.target.value)}
            placeholder="Optional — shown to the user with the decision." />
        </div>
        <div>
          <label htmlFor="ok-reason" className="mb-0.5 block text-xs font-semibold text-slate-600">
            Reason <span className="text-red-600">*</span>
          </label>
          <textarea id="ok-reason" rows={2} className="input-field" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Recorded in the audit log." />
        </div>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary !px-4 !py-2" disabled={busy}>{busy ? 'Applying…' : 'Apply override'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function UserDetailPage() {
  const { userId = '' } = useParams();
  const navigate = useNavigate();
  const [bundle, setBundle] = useState<Awaited<ReturnType<typeof api.userDetail>> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState<'suspend' | 'reactivate' | 'mpin' | 'edit-profile' | 'override-kyc' | null>(null);
  const [tempMpin, setTempMpin] = useState<string | null>(null);
  const [sessions, setSessions] = useState<{ items: UserSessionEntry[]; error: string | null }>({ items: [], error: null });
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null); // 'all' or one session id
  const [activityOpen, setActivityOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setBundle(await api.userDetail(userId));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : 'Could not load this user.');
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadSessions = useCallback(async () => {
    try {
      const res = await api.userSessions(userId);
      setSessions({ items: res.sessions ?? [], error: null });
    } catch (err) {
      setSessions({ items: [], error: err instanceof ApiClientError ? err.message : 'Could not load sessions.' });
    }
  }, [userId]);

  // Sessions load lazily when the activity modal opens.
  const openActivity = () => {
    setActivityOpen(true);
    void loadSessions();
  };

  const fetchLogins = useCallback(
    async (page: number) => {
      const res = await api.userLogins(userId, page);
      return { items: res.logins ?? [], total: res.total ?? 0 };
    },
    [userId],
  );

  const fetchActivities = useCallback(
    async (page: number) => {
      const res = await api.userActivities(userId, page);
      return { items: res.activities ?? [], total: res.total ?? 0 };
    },
    [userId],
  );

  const fetchAuditTrail = useCallback(
    async (page: number) => {
      const res = await api.userAuditTrail(userId, page);
      return { items: res.auditTrail ?? [], total: res.total ?? 0 };
    },
    [userId],
  );

  const profile = bundle?.profile.data;
  const activity = bundle?.activity.data;
  const blocked = profile?.is_blocked === true || profile?.status === 'SUSPENDED';

  const doStatus = async (reason: string): Promise<string | null> => {
    try {
      await api.userSetStatus(userId, blocked ? 'reactivate' : 'suspend', reason);
      await load();
      return null;
    } catch (err) {
      return err instanceof ApiClientError ? err.message : 'Action failed.';
    }
  };

  const doMpinReset = async (reason: string): Promise<string | null> => {
    try {
      const res = await api.userResetMpin(userId, reason);
      setTempMpin(res.tempMpin ?? 'issued (not returned by upstream — user will set a new MPIN at next login)');
      return null;
    } catch (err) {
      return err instanceof ApiClientError ? err.message : 'MPIN reset failed.';
    }
  };

  const doRevokeSessions = async (reason: string): Promise<string | null> => {
    try {
      await api.userRevokeSessions(userId, reason, revokeTarget ?? 'all');
      await loadSessions();
      return null;
    } catch (err) {
      return err instanceof ApiClientError ? err.message : 'Revoke failed.';
    }
  };

  const exportBundle = (): ExportPayload => ({
    name: `user_360_${userId}`,
    rows: [
      {
        section: 'profile',
        id: profile?.id,
        name: profile?.full_name,
        phone: profile?.phone,
        email: profile?.email ?? '',
        status: profile?.status,
        kyc: profile?.kyc_status,
        trust: profile?.trust_score,
        personas: (profile?.personas ?? []).map((p) => personaLabel(p.role)).join('|'),
        joined: profile?.created_at,
      },
      ...(activity
        ? ([
            ['lots', activity.lotsCount],
            ['orders', activity.ordersCount],
            ['trips', activity.tripsCount],
            ['reviews', activity.reviewsCount],
            ['products', activity.productsCount],
            ['uploads', activity.uploadsCount],
          ] as const).map(([feature, count]) => ({ section: 'activity', feature, count }))
        : []),
    ],
  });

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate('/users')} className="btn-ghost !px-3 !py-1.5">
            ← Directory
          </button>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              User 360° <span className="text-sm font-semibold text-slate-400">/ {profile?.full_name ?? userId}</span>
            </h1>
          </div>
        </div>
        <ExportMenu getPayload={exportBundle} disabled={!bundle} />
      </div>

      {loadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {loadError}
        </div>
      )}

      {/* profile header + actions */}
      <section className="card p-6">
        {bundle?.profile.error ? (
          <p className="text-xs text-red-600">{bundle.profile.error}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-800">
              {(profile?.full_name ?? 'U').trim().charAt(0).toUpperCase()}
            </div>
            <div className="min-w-44">
              <p className="text-base font-bold text-slate-900">{profile?.full_name ?? '—'}</p>
              <p className="text-sm text-slate-500">{profile?.phone ?? '—'}{profile?.email ? ` · ${profile.email}` : ''}</p>
              <p className="mt-1 flex flex-wrap gap-1">
                {(profile?.personas ?? []).map((p) => (
                  <span key={p.role} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {personaLabel(p.role)}
                  </span>
                ))}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded px-2 py-1 font-bold uppercase tracking-wide ${blocked ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-800'}`}>
                {blocked ? 'suspended' : (profile?.status ?? 'active')}
              </span>
              <span className="rounded bg-slate-100 px-2 py-1 font-bold uppercase tracking-wide text-slate-600">
                KYC {profile?.kyc_status ?? '—'}
              </span>
              {profile?.trust_score != null && (
                <span className="rounded bg-slate-100 px-2 py-1 font-bold uppercase tracking-wide text-slate-600">
                  trust {profile.trust_score}
                </span>
              )}
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <button type="button" onClick={openActivity} className="btn-ghost">
                User Activity
              </button>
              <button type="button" onClick={() => setAction('edit-profile')} className="btn-ghost">
                Edit Profile
              </button>
              <button type="button" onClick={() => setAction('override-kyc')} className="btn-ghost">
                Override KYC
              </button>
              <button type="button" onClick={() => setAction(blocked ? 'reactivate' : 'suspend')} className={blocked ? 'btn-primary' : 'btn-danger !px-4 !py-2'}>
                {blocked ? 'Reactivate' : 'Suspend'}
              </button>
              <button type="button" onClick={() => setAction('mpin')} className="btn-ghost">
                Reset MPIN
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="KYC documents" error={bundle?.kyc.error}>
          {(() => {
            const docs = (bundle?.kyc.data as { data?: Record<string, unknown>[] } | undefined)?.data ?? [];
            return docs.length ? (
              <ul className="space-y-2">
                {docs.map((d, i) => (
                  <li key={String(d.docId ?? i)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-700">{String(d.docType ?? 'document')}</span>
                    <span className="rounded bg-harvest-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-harvest-800">
                      {String(d.status ?? 'pending')}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">No KYC documents on file.</p>
            );
          })()}
        </Section>

        <Section title="Activity by feature" error={bundle?.activity.error}>
          {(() => {
            const features = activity
              ? (Object.entries({
                  Lots: activity.lotsCount,
                  Orders: activity.ordersCount,
                  Trips: activity.tripsCount,
                  Reviews: activity.reviewsCount,
                  Products: activity.productsCount,
                  Uploads: activity.uploadsCount,
                }).filter(([, c]) => (c ?? 0) > 0) as [string, number][])
              : [];
            return features.length ? (
              <ul className="space-y-2">
                {features
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([feature, count]) => (
                    <li key={feature} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-700">{feature}</span>
                      <span className="font-bold text-slate-900">{fmtNum(count ?? 0)}</span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">No feature activity recorded yet.</p>
            );
          })()}
        </Section>

        <Section title="Ratings & reviews" error={bundle?.reviews.error}>
          <p className="text-xs text-slate-500">
            {bundle?.reviews.data?.total != null ? `${fmtNum(bundle.reviews.data.total)} review(s) on record.` : 'No reviews on record.'}
          </p>
        </Section>
      </div>

      {activityOpen && (
        <UserActivityModal
          userId={userId}
          userName={profile?.full_name ?? userId}
          fetchLogins={fetchLogins}
          fetchActivities={fetchActivities}
          fetchAuditTrail={fetchAuditTrail}
          sessions={sessions}
          onRevoke={(target) => setRevokeTarget(target)}
          onClose={() => setActivityOpen(false)}
        />
      )}

      {action === 'suspend' && (
        <ReasonActionModal title="Suspend user" cta="Suspend" onConfirm={doStatus} onClose={() => setAction(null)} />
      )}
      {action === 'reactivate' && (
        <ReasonActionModal title="Reactivate user" cta="Reactivate" onConfirm={doStatus} onClose={() => setAction(null)} />
      )}
      {action === 'mpin' && (
        <ReasonActionModal title="Reset MPIN" cta="Reset MPIN" onConfirm={doMpinReset} onClose={() => setAction(null)} />
      )}
      {revokeTarget && (
        <ReasonActionModal
          title={revokeTarget === 'all' ? 'Revoke all sessions' : 'Revoke session'}
          cta="Revoke"
          onConfirm={doRevokeSessions}
          onClose={() => setRevokeTarget(null)}
        />
      )}
      {action === 'edit-profile' && profile && (
        <EditProfileModal
          userId={userId}
          profile={profile as Record<string, unknown>}
          onClose={() => setAction(null)}
          onSaved={load}
        />
      )}
      {action === 'override-kyc' && (
        <OverrideKycModal
          userId={userId}
          docs={(bundle?.kyc.data as { data?: Record<string, unknown>[] } | undefined)?.data ?? []}
          onClose={() => setAction(null)}
          onSaved={load}
        />
      )}
      {tempMpin && (
        <Modal title="MPIN reset issued" onClose={() => setTempMpin(null)}>
          <p className="mb-4 text-sm text-slate-600">
            Temporary MPIN: <span className="font-mono text-base font-bold text-slate-900">{tempMpin}</span>
          </p>
          <p className="mb-4 text-xs text-slate-400">Shown once. The user will be forced to set a new MPIN at next login.</p>
          <div className="flex justify-end">
            <button type="button" onClick={() => setTempMpin(null)} className="btn-primary !px-4 !py-2">
              Done
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
