import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import KpiStat from '../components/KpiStat';
import { gurukulApi, ApiClientError } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const FEATURE_ITEMS = [
  { to: 'academic-studio', label: 'Academic Studio' },
  { to: 'batches-questions', label: 'Batches & Questions' },
  { to: 'course-builder', label: 'Course Builder' },
];

export default function GurukulOverviewPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof gurukulApi.overview>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void gurukulApi.overview().then(setData).catch((err) =>
      setError(err instanceof ApiClientError ? err.message : 'Could not load persona overview.'),
    );
  }, []);

  const k = data?.kpis;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Persona / Gurukul Instructor</p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Gurukul Instructor</h1>
        <p className="text-sm text-slate-500">
          Persona overview — KPI wall, recent records, and the three persona-specific feature views with full
          course-management permissions (list, add, edit, approve/reject, suspend, delete).
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiStat label="Total instructors" value={k ? fmtNum(k.totalInstructors) : '—'} />
        <KpiStat label="Active courses" value={k ? fmtNum(k.activeCourses) : '—'} />
        <KpiStat label="Total enrollments" value={k ? fmtNum(k.totalEnrollments) : '—'} />
        <KpiStat label="Completions (30d)" value={k ? fmtNum(k.completions30d) : '—'} />
        <KpiStat label="Questions answered" value={k ? `${fmtNum(k.questionsAnsweredPct)}%` : '—'} />
      </div>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Feature views</h2>
        <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
          {FEATURE_ITEMS.map((f) => (
            <Link
              key={f.to}
              to={`/personas/gurukul-instructor/${f.to}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
            >
              {f.label}
            </Link>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest courses</h2>
            <Link to="/personas/gurukul-instructor/course-builder" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentCourses.length ? (
            <ul className="space-y-2">
              {data.recentCourses.map((c) => (
                <li key={String(c.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(c.title ?? '—')}</span>
                  <span className="text-slate-400">{String(c.status ?? '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No courses yet.</p>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Newest questions</h2>
            <Link to="/personas/gurukul-instructor/batches-questions" className="text-xs font-bold text-emerald-700 hover:underline">View all</Link>
          </div>
          {data?.recentQuestions.length ? (
            <ul className="space-y-2">
              {data.recentQuestions.map((q) => (
                <li key={String(q.id)} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700">{String(q.questionText ?? '—')}</span>
                  <span className="text-slate-400">{q.answered ? 'answered' : 'open'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">No questions yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
