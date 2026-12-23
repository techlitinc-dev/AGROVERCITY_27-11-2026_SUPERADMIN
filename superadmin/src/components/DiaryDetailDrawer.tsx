import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cell, fmtDateTime, s, type Row } from '../lib/tableCells';

const TYPE_TONE: Record<string, string> = {
  income: 'bg-emerald-100 text-emerald-800',
  expense: 'bg-rose-100 text-rose-700',
  farmActivity: 'bg-lime-100 text-lime-800',
};

function TypeBadge({ type }: { type: string }) {
  if (!type) return <span className="text-slate-400">—</span>;
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${TYPE_TONE[type] ?? 'bg-slate-100 text-slate-600'}`}>
      {type.replace(/([a-z])([A-Z])/g, '$1 $2')}
    </span>
  );
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-1 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

/** Diary entry drill-down (Common Features → My Diary, 05.11): user card, entry
 * details, full notes, photo gallery and record-keeping timestamps. */
export default function DiaryDetailDrawer({ entry, onClose }: { entry: Row | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!entry) return;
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
  }, [entry, onClose]);

  if (!entry) return null;

  const type = s(entry.type);
  const cashType = type === 'income' || type === 'expense';
  const amount = Number(entry.amount ?? 0);
  const photos = Array.isArray(entry.photos) ? entry.photos.filter(Boolean).map(String) : [];
  const quantity = entry.quantity != null && entry.quantity !== '' ? `${s(entry.quantity)}${entry.unit ? ` ${s(entry.unit)}` : ''}` : '';
  const notes = s(entry.notes);
  const heading = s(entry.title) || 'Diary entry';

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 animate-fade-in" onClick={onClose} role="presentation">
      <aside
        className="flex h-full w-full max-w-2xl flex-col bg-slate-50 shadow-2xl animate-slide-in-right"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold tracking-tight text-slate-900 break-words">{heading}</h2>
                <TypeBadge type={type} />
                {cashType && amount > 0 && (
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${type === 'income' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                    ₹{amount.toLocaleString('en-IN')}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                My Diary · {s(entry.userName) || 'Unknown user'} · {s(entry.date) || 'no date'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close details"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
                <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">User</h3>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">{s(entry.userName) || '—'}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {[s(entry.userPersona), s(entry.userId)].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Entry details</h3>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
              <Field label="Date">{s(entry.date) ? fmtDateTime(entry.date) : <span className="text-slate-400">—</span>}</Field>
              <Field label="Category">{s(entry.category) ? cell({ category: entry.category }, 'category', 'badge') : <span className="text-slate-400">—</span>}</Field>
              <Field label="Type"><TypeBadge type={type} /></Field>
              <Field label="Amount">{cashType ? <span className="font-semibold text-slate-900">₹{amount.toLocaleString('en-IN')}</span> : <span className="text-slate-400">—</span>}</Field>
              <Field label="Crop">{s(entry.cropName) || <span className="text-slate-400">—</span>}</Field>
              <Field label="Party (counterparty)">{s(entry.party) || <span className="text-slate-400">—</span>}</Field>
              <Field label="Trade type">{s(entry.tradeType) ? cell({ tradeType: entry.tradeType }, 'tradeType', 'badge') : <span className="text-slate-400">—</span>}</Field>
              <Field label="Quantity">{quantity || <span className="text-slate-400">—</span>}</Field>
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Notes</h3>
            {notes ? (
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{notes}</p>
            ) : (
              <p className="text-sm text-slate-400">No notes for this entry.</p>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Photos ({photos.length})</h3>
            {photos.length === 0 ? (
              <p className="text-sm text-slate-400">No photos attached to this entry.</p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {photos.map((url, i) => (
                  <a key={i} href={url} target="_blank" rel="noreferrer" className="inline-block">
                    <img src={url} alt={`Diary photo ${i + 1}`} className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Record keeping</h3>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
              <Field label="Entry ID">{s(entry.id) || '—'}</Field>
              <Field label="Created">{s(entry.createdAt) ? fmtDateTime(entry.createdAt) : '—'}</Field>
              <Field label="Last edited">{s(entry.updatedAt) ? fmtDateTime(entry.updatedAt) : '—'}</Field>
            </dl>
          </section>

          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600">
              Raw record (JSON)
            </summary>
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(entry, null, 2));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="rounded bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200"
              >
                {copied ? 'Copied!' : 'Copy JSON'}
              </button>
            </div>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
              {JSON.stringify(entry, null, 2)}
            </pre>
          </details>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
