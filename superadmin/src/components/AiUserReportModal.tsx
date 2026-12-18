import { useEffect, useState, type FormEvent } from 'react';
import Modal from './Modal';
import { api, ApiClientError, commonApi, type AdminUser, type AiUserDecisionsResponse } from '../lib/api';
import { PERSONAS, personaLabel } from '../lib/personas';
import { aiUserReportPdf } from '../lib/pdf';

/** Per-user AI Analysis PDF export (Common Feature 05.04): pick a persona, pick a
 * user, optionally filter by feature, then download the audited PDF report. */
export default function AiUserReportModal({ generatedBy, onClose }: { generatedBy: string; onClose: () => void }) {
  const [persona, setPersona] = useState('');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [userId, setUserId] = useState('');
  const [feature, setFeature] = useState('');
  const [data, setData] = useState<AiUserDecisionsResponse | null>(null);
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
    setData(null);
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

  const loadDecisions = (uid: string, feat: string) => {
    if (!uid) return;
    setLoadingData(true);
    setError(null);
    commonApi
      .aiUserDecisions(uid, feat ? { feature: feat } : {})
      .then(setData)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Could not load AI decisions.'))
      .finally(() => setLoadingData(false));
  };

  const onUserChange = (uid: string) => {
    setUserId(uid);
    setData(null);
    loadDecisions(uid, feature);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    if (reason.trim().length < 3) {
      setError('A reason is mandatory (min 3 characters) — it is recorded in the audit log.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const doc = aiUserReportPdf(data, { generatedBy });
      doc.save(`ai_analysis_user_report-${stamp()}.pdf`);
      await api.logExport('ai_analysis_user_report', 'pdf', reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Export failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const userName = users?.find((u) => u.id === userId);
  const label = userName ? userName.name ?? userName.full_name ?? userName.phone ?? userId : userId;

  return (
    <Modal title="Export user AI Analysis report (PDF)" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">
          Pick a persona and a user to generate their AI decision report (summary, per-feature breakdown and the
          decision log). The export is recorded in the audit log.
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

        {userId && (
          <div className="flex items-end gap-2">
            <label className="block flex-1">
              <span className="mb-1 block text-sm font-medium text-slate-700">Feature filter (optional)</span>
              <input
                type="text"
                value={feature}
                onChange={(e) => setFeature(e.target.value)}
                placeholder="e.g. crop_plan — leave empty for all"
                className="input-field"
              />
            </label>
            <button type="button" onClick={() => loadDecisions(userId, feature)} disabled={loadingData} className="btn-ghost !py-2 text-xs">
              {loadingData ? 'Loading…' : 'Apply'}
            </button>
          </div>
        )}

        {userId && data && !loadingData && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="font-bold text-slate-900">{label}</p>
            <p className="mt-1">
              {data.kpis.total} AI decision{data.kpis.total === 1 ? '' : 's'}
              {' · '}{data.kpis.runs30d} in last 30 days
              {' · '}{data.kpis.failures} failure{data.kpis.failures === 1 ? '' : 's'}
              {data.kpis.avgConfidence != null && ` · avg confidence ${data.kpis.avgConfidence}`}
              {' · '}{data.kpis.features} feature{data.kpis.features === 1 ? '' : 's'}
            </p>
            {data.kpis.total === 0 && (
              <p className="mt-1 text-xs text-slate-500">This user has no recorded AI decisions — the PDF will show empty sections.</p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="ai-user-report-reason" className="mb-1 block text-sm font-medium text-slate-700">
            Reason <span className="text-red-600">*</span>
          </label>
          <textarea
            id="ai-user-report-reason"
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
            disabled={busy || !userId || !data || loadingData}
          >
            {busy ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const stamp = (): string => new Date().toISOString().slice(0, 10);
