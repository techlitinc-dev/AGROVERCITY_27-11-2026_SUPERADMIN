import { useEffect, useState, type FormEvent } from 'react';
import Modal from './Modal';
import { api, ApiClientError, commonApi, type AdminUser } from '../lib/api';
import { PERSONAS, personaLabel } from '../lib/personas';
import { diaryUserReportPdf } from '../lib/pdf';
import { s, type Row } from '../lib/tableCells';

/** Fetch every diary entry for a user — the gateway caps pageSize at 100, so
 * page forward until the reported total is covered. */
async function loadAllEntries(userId: string): Promise<Row[]> {
  const collected: Row[] = [];
  let page = 1;
  for (;;) {
    const res = await commonApi.view('my-diary', { user: userId, page, pageSize: 100 });
    collected.push(...(res.rows ?? []));
    const total = res.total ?? collected.length;
    if (collected.length >= total || !(res.rows ?? []).length || page >= 20) return collected;
    page += 1;
  }
}

const within30d = (r: Row): boolean => {
  const raw = s(r.date ?? r.createdAt);
  if (!raw) return false;
  const t = Date.parse(raw);
  return !Number.isNaN(t) && Date.now() - t <= 30 * 86400_000;
};

/** Per-user My Diary PDF export (Common Feature 05.11): pick a persona, pick a
 * user, preview the diary summary, then download the audited PDF report. */
export default function DiaryUserReportModal({ generatedBy, onClose }: { generatedBy: string; onClose: () => void }) {
  const [persona, setPersona] = useState('');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [userId, setUserId] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!persona) {
      setUsers(null);
      return;
    }
    let alive = true;
    setLoadingUsers(true);
    setUsers(null);
    setUserId('');
    setRows(null);
    api
      .personaUsers(persona, { page: 1, pageSize: 100 })
      .then((res) => {
        if (!alive) return;
        const list = [...(res.data ?? [])].sort((a, b) =>
          (a.name ?? a.full_name ?? '').localeCompare(b.name ?? b.full_name ?? ''),
        );
        setUsers(list);
      })
      .catch(() => alive && setError('Could not load users for this persona.'))
      .finally(() => alive && setLoadingUsers(false));
    return () => {
      alive = false;
    };
  }, [persona]);

  const onUserChange = (uid: string) => {
    setUserId(uid);
    setRows(null);
    if (!uid) return;
    setLoadingData(true);
    setError(null);
    loadAllEntries(uid)
      .then(setRows)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Could not load diary entries.'))
      .finally(() => setLoadingData(false));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rows || !user) return;
    if (reason.trim().length < 3) {
      setError('A reason is mandatory (min 3 characters) — it is recorded in the audit log.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const dates = rows.map((r) => s(r.date)).filter(Boolean).sort();
      const cash = (t: string) => rows.filter((r) => r.type === t).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      const doc = diaryUserReportPdf(
        {
          user: {
            id: user.id,
            name: user.name ?? user.full_name ?? user.phone ?? user.id,
            phone: user.phone ?? '—',
            persona: personaLabel(persona) ?? persona,
          },
          kpis: {
            total: rows.length,
            entries30d: rows.filter(within30d).length,
            withPhotos: rows.filter((r) => Array.isArray(r.photos) && r.photos.length > 0).length,
            income: Math.round(cash('income') * 100) / 100,
            expense: Math.round(cash('expense') * 100) / 100,
            firstDate: dates[0] ?? null,
            lastDate: dates[dates.length - 1] ?? null,
          },
          rows: [...rows].sort((a, b) => s(b.date).localeCompare(s(a.date))),
        },
        { generatedBy },
      );
      const safeName = (user.name ?? user.full_name ?? user.id).replace(/[^\w.-]+/g, '_');
      doc.save(`my_diary_report-${safeName}-${stamp()}.pdf`);
      await api.logExport('my_diary_user_report', 'pdf', reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Export failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const user = users?.find((u) => u.id === userId);
  const label = user ? user.name ?? user.full_name ?? user.phone ?? userId : userId;
  const income = rows ? rows.filter((r) => r.type === 'income').reduce((sum, r) => sum + (Number(r.amount) || 0), 0) : 0;
  const expense = rows ? rows.filter((r) => r.type === 'expense').reduce((sum, r) => sum + (Number(r.amount) || 0), 0) : 0;

  return (
    <Modal title="Export user My Diary report (PDF)" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">
          Pick a persona and a user to generate their complete My Diary report (summary and every entry: date, title,
          category, type, amount, crop, party, photos). The export is recorded in the audit log.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">Persona <span className="text-red-600">*</span></span>
            <select value={persona} onChange={(e) => setPersona(e.target.value)} className="input-field" required>
              <option value="">Select persona…</option>
              {PERSONAS.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">User <span className="text-red-600">*</span></span>
            <select
              value={userId}
              onChange={(e) => onUserChange(e.target.value)}
              className="input-field"
              disabled={!persona || loadingUsers}
              required
            >
              <option value="">{loadingUsers ? 'Loading users…' : users ? `Select user (${users.length})…` : 'Select persona first…'}</option>
              {(users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name ?? u.full_name ?? u.phone ?? u.id}
                  {u.phone ? ` — ${u.phone}` : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        {persona && users && users.length === 0 && !loadingUsers && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            No users found for {personaLabel(persona) ?? persona}.
          </p>
        )}

        {userId && rows && !loadingData && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="font-bold text-slate-900">{label}</p>
            <p className="mt-1">
              {rows.length} entr{rows.length === 1 ? 'y' : 'ies'}
              {' · '}{rows.filter(within30d).length} in last 30 days
              {' · '}{rows.filter((r) => Array.isArray(r.photos) && r.photos.length > 0).length} with photos
              {' · '}₹{income.toLocaleString('en-IN')} income / ₹{expense.toLocaleString('en-IN')} expense
            </p>
            {rows.length === 0 && (
              <p className="mt-1 text-xs text-slate-500">This user has no diary entries — the PDF will show empty sections.</p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="diary-user-report-reason" className="mb-1 block text-sm font-medium text-slate-700">
            Reason <span className="text-red-600">*</span>
          </label>
          <textarea
            id="diary-user-report-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is this report being exported? Recorded in the audit log."
            className="input-field"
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
          <button
            type="submit"
            className="btn-primary !px-4 !py-2"
            disabled={busy || !userId || !rows || loadingData}
          >
            {busy ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const stamp = (): string => new Date().toISOString().slice(0, 10);
