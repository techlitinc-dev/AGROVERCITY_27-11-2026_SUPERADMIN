import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { opsApi, ApiClientError, type CourseDetail } from '../lib/api';
import { cell, money, s, type Row } from '../lib/tableCells';
import { fmtNum } from '../lib/exporters';

/* Course drill-down (Gurukul): full course information rendered from the course
   document, followed by the enrolled users and their certification state
   (fetched per course). Read-only — Verify/Reject/Edit live in the
   Certificates tab. */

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

const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => s(x).trim()).filter(Boolean) : [];

const courseChips = (course: Row): string[] =>
  [s(course.category), s(course.level), s(course.language), s(course.kind), s(course.mode)]
    .map((x) => x.trim())
    .filter(Boolean);

function InfoList({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="min-w-0 sm:col-span-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-1">
        <ul className="space-y-1">
          {items.map((item, i) => (
            <li key={i} className="flex gap-2 text-sm text-slate-800">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span className="break-words">{item}</span>
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

function CourseInfoSection({ course }: { course: Row }) {
  const thumbnail = s(course.thumbnailUrl);
  const price = Number(course.priceRupees ?? 0);
  const originalPrice = Number(course.originalPriceRupees ?? 0);
  const ratingCount = Number(course.ratingCount ?? 0);
  const ratingAvg = ratingCount > 0 ? Number(course.ratingSum ?? 0) / ratingCount : null;
  const sales = Number(course.salesCount ?? course.enrollments ?? 0);
  const earnings = Number(course.instructorEarningsRupees ?? 0);
  const accessType = s(course.accessType).toLowerCase();
  const statusText = s(course.status ?? course.reviewStatus);
  const moderation = s(course.moderationStatus);
  const modules = Array.isArray(course.modules) ? (course.modules as Row[]) : [];
  const tags = strList(course.tags);
  const learn = strList(course.whatYouWillLearn);
  const requirements = strList(course.requirements);
  const audience = strList(course.targetAudience);
  const materials = strList(course.materialsList);
  const description = s(course.description).trim();
  const rejectedReason = s(course.rejectedReason).trim();

  const stats: { label: string; value: string }[] = [
    { label: 'Rating', value: ratingAvg !== null ? `${ratingAvg.toFixed(1)} ★ (${fmtNum(ratingCount)})` : '—' },
    { label: 'Sales', value: fmtNum(sales) },
    { label: 'Instructor earnings', value: earnings > 0 ? money(earnings) : '—' },
    { label: 'Created', value: fmtDate(course.createdAt) },
    { label: 'Published', value: fmtDate(course.publishedAt) },
    { label: 'Last updated', value: fmtDate(course.lastUpdatedAt ?? course.updatedAt) },
  ];

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Course information</h3>

      <div className="flex flex-wrap gap-4">
        {thumbnail ? (
          <a href={thumbnail} target="_blank" rel="noreferrer" className="shrink-0">
            <img src={thumbnail} alt="Course thumbnail" className="h-24 w-40 rounded-lg border border-slate-200 object-cover" />
          </a>
        ) : (
          <div className="flex h-24 w-40 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] text-slate-400">No thumbnail</div>
        )}
        <div className="min-w-0 flex-1">
          {s(course.subtitle) && <p className="text-sm text-slate-600">{s(course.subtitle)}</p>}
          {courseChips(course).length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {courseChips(course).map((chip) => (
                <span key={chip} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{chip}</span>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-baseline gap-2">
            <span className="text-xl font-extrabold text-slate-900">
              {price > 0 ? money(price) : 'Free'}
            </span>
            {originalPrice > price && originalPrice > 0 && (
              <span className="text-sm text-slate-400 line-through">{money(originalPrice)}</span>
            )}
            {accessType && <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">{accessType}</span>}
          </div>
          <div className="mt-2 flex items-center gap-2.5">
            {s(course.instructorAvatarUrl) ? (
              <img src={s(course.instructorAvatarUrl)} alt="" className="h-8 w-8 rounded-full border border-slate-200 object-cover" />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                {(s(course.instructorName) || 'I').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">{s(course.instructorName) || s(course.instructorId) || '—'}</p>
              {s(course.instructorHeadline) && <p className="truncate text-[11px] text-slate-500">{s(course.instructorHeadline)}</p>}
            </div>
          </div>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{stat.label}</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold text-slate-800" title={stat.value}>{stat.value}</dd>
          </div>
        ))}
      </dl>

      {(description || learn.length > 0 || requirements.length > 0 || audience.length > 0) && (
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
          {description && (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{description}</dd>
            </div>
          )}
          <InfoList label="What you will learn" items={learn} />
          <InfoList label="Requirements" items={requirements} />
          <InfoList label="Target audience" items={audience} />
          <InfoList label="Materials" items={materials} />
          {tags.length > 0 && (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Tags</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span key={tag} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{tag}</span>
                ))}
              </dd>
            </div>
          )}
        </dl>
      )}

      {modules.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Curriculum — {fmtNum(modules.length)} module{modules.length === 1 ? '' : 's'}
          </p>
          <div className="mt-2 space-y-2">
            {modules.map((mod, mi) => {
              const lessons = Array.isArray(mod.lessons) ? (mod.lessons as Row[]) : [];
              const totalMin = lessons.reduce((acc, l) => acc + (Number(l.durationMinutes) || 0), 0);
              return (
                <details key={s(mod.id) || mi} className="rounded-lg border border-slate-100 bg-slate-50/60" open={mi === 0}>
                  <summary className="cursor-pointer px-3 py-2 text-sm font-bold text-slate-800 hover:text-emerald-700">
                    {s(mod.order) ? `${s(mod.order)}. ` : ''}{s(mod.title) || `Module ${mi + 1}`}
                    <span className="ml-2 text-[11px] font-semibold text-slate-400">
                      {fmtNum(lessons.length)} lesson{lessons.length === 1 ? '' : 's'}
                      {totalMin > 0 ? ` · ${fmtNum(totalMin)} min` : ''}
                    </span>
                  </summary>
                  {s(mod.description) && <p className="px-3 pb-1 text-xs text-slate-500">{s(mod.description)}</p>}
                  {lessons.length > 0 && (
                    <ol className="px-3 pb-2">
                      {lessons.map((lesson, li) => (
                        <li key={s(lesson.id) || li} className="flex items-center gap-2 border-t border-slate-100 py-1.5 text-xs text-slate-600">
                          <span className="w-5 text-right font-bold text-slate-400">{s(lesson.order) || li + 1}</span>
                          <span className="min-w-0 flex-1 truncate font-medium text-slate-700">{s(lesson.title) || `Lesson ${li + 1}`}</span>
                          {Number(lesson.durationMinutes) > 0 && <span className="shrink-0 text-slate-400">{fmtNum(Number(lesson.durationMinutes))} min</span>}
                          {s(lesson.previewUrl) && <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600">Preview</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              );
            })}
          </div>
        </div>
      )}

      {(moderation || rejectedReason || s(course.reviewedBy) || s(course.certificateTitle)) && (
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 sm:grid-cols-2">
          {moderation && (
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Moderation</dt>
              <dd className="mt-0.5">{cell({ moderationStatus: moderation }, 'moderationStatus', 'badge')}</dd>
            </div>
          )}
          {s(course.reviewedBy) && (
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Reviewed by</dt>
              <dd className="mt-0.5 text-sm text-slate-800">{s(course.reviewedBy)}</dd>
            </div>
          )}
          {rejectedReason && (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Rejection reason</dt>
              <dd className="mt-0.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{rejectedReason}</dd>
            </div>
          )}
          {s(course.certificateTitle) && (
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Certificate</dt>
              <dd className="mt-0.5 text-sm text-slate-800">
                {course.certificateEnabled === false ? 'Disabled' : s(course.certificateTitle)}
              </dd>
            </div>
          )}
        </dl>
      )}

      {statusText && (
        <p className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-400">
          Status: <span className="font-bold">{statusText}</span>
          {s(course.id ?? course.courseId) && <> · Course ID: {s(course.id ?? course.courseId)}</>}
        </p>
      )}
    </section>
  );
}

export default function CourseDetailDrawer({ course, onClose }: { course: Row | null; onClose: () => void }) {
  const courseId = course ? s(course.id ?? course.courseId) : '';
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    opsApi
      .courseDetail(courseId)
      .then((d) => !cancelled && setDetail(d))
      .catch((err) => !cancelled && setError(err instanceof ApiClientError ? err.message : 'Could not load course detail.'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  useEffect(() => {
    if (!course) return;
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
  }, [course, onClose]);

  if (!course) return null;

  const title = s(course.title) || courseId;
  const summary = detail?.summary ?? {};
  const chips: { key: string; label: string }[] = [
    { key: 'enrolled', label: 'Enrolled' },
    { key: 'completed', label: 'Completed' },
    { key: 'inProgress', label: 'In progress' },
    { key: 'notStarted', label: 'Not started' },
    { key: 'awaitingInstructor', label: 'Awaiting instructor' },
    { key: 'pendingVerification', label: 'Pending verification' },
    { key: 'approved', label: 'Verified & issued' },
    { key: 'rejected', label: 'Rejected' },
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 animate-fade-in" onClick={onClose} role="presentation">
      <aside
        className="flex h-full w-full max-w-4xl flex-col bg-slate-50 shadow-2xl animate-slide-in-right"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${title} — course details`}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold tracking-tight text-slate-900 break-words">{title}</h2>
                {s(course.status) && cell({ status: s(course.status) }, 'status', 'badge')}
                {s(course.moderationStatus) && cell({ moderationStatus: s(course.moderationStatus) }, 'moderationStatus', 'badge')}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 break-words">
                {[s(course.instructorName) || s(course.instructorId), s(course.category), courseId].filter(Boolean).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close course detail"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
                <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <CourseInfoSection course={course} />

          {loading && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading enrolled users…</p>}
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>
          )}

          {detail && (
            <>
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Enrollment & certification summary</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {chips.map((c) => (
                    <div key={c.key} className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-lg font-extrabold text-slate-900">{fmtNum(summary[c.key] ?? 0)}</p>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{c.label}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Enrolled users ({fmtNum(detail.users.length)})
                </h3>
                {detail.users.length === 0 ? (
                  <p className="text-sm text-slate-400">No users are enrolled in this course yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[860px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <th className="py-2 pr-3">Learner</th>
                          <th className="py-2 pr-3">Location</th>
                          <th className="py-2 pr-3">Enrolled</th>
                          <th className="py-2 pr-3">Progress</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">Certificate</th>
                          <th className="py-2 pr-3">Certificate ID</th>
                          <th className="py-2 pr-3">Requested</th>
                          <th className="py-2">Issued</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.users.map((u) => {
                          const certStatus = u.certificateStatus || 'none';
                          const rejection = u.certificateRejection?.reason;
                          return (
                            <tr key={u.enrollmentId || u.userId} className="border-b border-slate-100 align-top last:border-0">
                              <td className="py-2 pr-3">
                                <p className="font-bold text-slate-900">{u.learnerName || '—'}</p>
                                <p className="text-[11px] text-slate-500">
                                  {[u.phone, u.accountName && u.accountName !== u.learnerName ? `account: ${u.accountName}` : ''].filter(Boolean).join(' · ')}
                                </p>
                                {u.userId && <p className="text-[10px] text-slate-400">{u.userId}</p>}
                              </td>
                              <td className="py-2 pr-3 text-slate-600">{[u.village, u.district, u.state].filter(Boolean).join(', ') || '—'}</td>
                              <td className="py-2 pr-3 text-slate-500">{fmtDate(u.enrolledAt)}</td>
                              <td className="py-2 pr-3">
                                <div className="flex items-center gap-1.5">
                                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                                    <div
                                      className={`h-full rounded-full ${Number(u.progressPercent) >= 100 ? 'bg-emerald-500' : 'bg-harvest-500'}`}
                                      style={{ width: `${Math.min(100, Math.max(0, Number(u.progressPercent) || 0))}%` }}
                                    />
                                  </div>
                                  <span className="text-slate-600">{fmtNum(Number(u.progressPercent) || 0)}%</span>
                                </div>
                              </td>
                              <td className="py-2 pr-3">
                                {cell({ learningStatus: u.learningStatus }, 'learningStatus', 'badge')}
                                {u.completedAt && <p className="mt-0.5 text-[10px] text-slate-400">done {fmtDate(u.completedAt)}</p>}
                              </td>
                              <td className="py-2 pr-3">
                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${CERT_TONES[certStatus] ?? CERT_TONES.none}`}>
                                  {CERT_LABELS[certStatus] ?? certStatus}
                                </span>
                                {rejection && <p className="mt-0.5 max-w-40 text-[10px] text-red-600" title={rejection}>{rejection}</p>}
                              </td>
                              <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">{u.certificateId || '—'}</td>
                              <td className="py-2 pr-3 text-slate-500">{fmtDate(u.certificateRequestedAt)}</td>
                              <td className="py-2 text-slate-500">{fmtDate(u.certificateIssuedAt)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600">
              Raw record (JSON)
            </summary>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
              {JSON.stringify(course, null, 2)}
            </pre>
          </details>
        </div>

        <footer className="border-t border-slate-200 bg-white px-5 py-3">
          <p className="text-[11px] text-slate-400">
            Read-only view. Approve/reject/suspend from the row actions — verify certificates from Common Features → Courses → Certificates.
          </p>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
