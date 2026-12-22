import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { opsApi, ApiClientError, type CertificateViewPayload } from '../lib/api';
import { s, type Row } from '../lib/tableCells';

/* Certificate drill-down (Courses → Certificates tab): the particular user's
   details and the certificate's state, in a readable layout. Read-only —
   Verify & issue / Edit user info / Reject stay on the row actions. */

const CERT_LABELS: Record<string, string> = {
  none: 'No certificate',
  awaiting_instructor: 'Awaiting instructor',
  pending_admin: 'Pending verification',
  approved: 'Verified & issued',
  rejected: 'Rejected',
};

const CERT_TONES: Record<string, string> = {
  none: 'bg-slate-100 text-slate-500',
  awaiting_instructor: 'bg-harvest-100 text-harvest-800',
  pending_admin: 'bg-amber-100 text-amber-800',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-700',
};

const fmtDate = (v: unknown) => {
  const str = s(v);
  if (!str) return '—';
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? str : d.toLocaleDateString('en-IN');
};

function Field({ label, value, mono }: { label: string; value: unknown; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm text-slate-800 ${mono ? 'font-mono text-[12px]' : 'font-semibold'}`}>
        {s(value) || '—'}
      </dd>
    </div>
  );
}

export default function CertificateDetailDrawer({ cert, onClose }: { cert: Row | null; onClose: () => void }) {
  const certificateId = cert ? s(cert.certificateId) : '';
  const [view, setView] = useState<CertificateViewPayload | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  useEffect(() => {
    if (!certificateId) return;
    let cancelled = false;
    setView(null);
    setViewError(null);
    opsApi
      .certificateView(certificateId)
      .then((payload) => !cancelled && setView(payload))
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof ApiClientError ? err.message : 'Could not load the certificate.';
        setViewError(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [certificateId]);

  useEffect(() => {
    if (!cert) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [cert, onClose]);

  if (!cert) return null;

  const status = s(cert.certificateStatus ?? cert.status) || 'none';
  const rejection = (cert.certificateRejection ?? null) as Row | null;
  const heading = s(cert.certificateId) || `Certificate ${s(cert.id)}`;
  const recipient = s(cert.studentName) || s(cert.accountName);

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 animate-fade-in" onClick={onClose} role="presentation">
      <aside
        className="flex h-full w-full max-w-2xl flex-col bg-slate-50 shadow-2xl animate-slide-in-right"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${heading} details`}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold tracking-tight text-slate-900 break-words">{heading}</h2>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${CERT_TONES[status] ?? CERT_TONES.none}`}>
                  {CERT_LABELS[status] ?? status}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 break-words">
                {[recipient, s(cert.courseTitle), s(cert.instructorName) && `Instructor: ${s(cert.instructorName)}`].filter(Boolean).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close certificate detail"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
                <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Recipient (user) details</h3>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
              <Field label="Name on certificate" value={cert.studentName} />
              <Field label="Account name" value={cert.accountName} />
              <Field label="Phone" value={cert.studentPhone} />
              <Field label="User ID" value={cert.userId} mono />
              <Field label="Village" value={cert.village} />
              <Field label="District" value={cert.district} />
              <Field label="State" value={cert.state} />
              <Field label="Enrollment ID" value={cert.enrollmentId ?? cert.id} mono />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Course & completion</h3>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
              <Field label="Course" value={cert.courseTitle} />
              <Field label="Instructor" value={cert.instructorName} />
              <Field label="Course ID" value={cert.courseId} mono />
              <Field label="Progress" value={s(cert.progressPercent) ? `${s(cert.progressPercent)}%` : ''} />
              <Field label="Completed on" value={fmtDate(cert.completedAt)} />
              <Field label="Certificate title" value={cert.certificateTitle} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Certificate state</h3>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
              <Field label="Certificate ID" value={cert.certificateId} mono />
              <Field label="Requested on" value={fmtDate(cert.certificateRequestedAt)} />
              <Field label="Issued on" value={fmtDate(cert.certificateIssuedAt)} />
              <Field label="Last updated" value={fmtDate(cert.updatedAt)} />
              {s(cert.certificateNote) && (
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Admin note</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">{s(cert.certificateNote)}</dd>
                </div>
              )}
            </dl>
            {rejection && s(rejection.reason) && (
              <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                <p className="font-bold">Rejection reason</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{s(rejection.reason)}</p>
                <p className="mt-1 text-[11px] text-red-500">
                  {[s(rejection.by), fmtDate(rejection.at)].filter(Boolean).join(' · ')}
                </p>
              </div>
            )}
            {Boolean(cert.certificateRevoked) && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                This certificate has been revoked.
              </p>
            )}
          </section>

          {certificateId && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">
                Certificate as issued to the learner
              </h3>
              {viewError && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
                  Preview not available yet — {viewError}
                </p>
              )}
              {view && (
                <div className="rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50/40 p-4 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-600">{view.institution}</p>
                  <h4 className="mt-1 text-base font-extrabold text-slate-900">{view.certificateTitle}</h4>
                  <p className="mt-2 text-xs text-slate-500">This certificate is proudly presented to</p>
                  <p className="mt-0.5 text-lg font-extrabold text-slate-900">{view.recipientName}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    for successfully completing <span className="font-bold">{view.courseTitle}</span>
                    {view.instructorName && <> under {view.instructorName}</>}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-500">Issued on {fmtDate(view.issuedAt)} · {view.platform}</p>
                  <div className="mt-3 grid grid-cols-1 gap-2 border-t border-emerald-100 pt-3 text-left sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Verify at</p>
                      <a href={view.verificationUrl} target="_blank" rel="noreferrer" className="break-all text-[11px] font-bold text-emerald-700 hover:underline">
                        {view.verificationUrl}
                      </a>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">SHA-256 fingerprint</p>
                      <p className="truncate font-mono text-[11px] text-slate-600" title={view.fingerprintSha256}>
                        {view.fingerprintSha256}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-400">
                    The learner's QR encodes this fingerprint — it must match the issued payload (tamper-evident).
                  </p>
                </div>
              )}
            </section>
          )}
        </div>

        <footer className="border-t border-slate-200 bg-white px-5 py-3">
          <p className="text-[11px] text-slate-400">
            Read-only view. Row actions: Generate certificate (for a completed learner, e.g. when the instructor has not),
            Edit user info, Verify & issue, Reject — every action is audit-logged.
          </p>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
