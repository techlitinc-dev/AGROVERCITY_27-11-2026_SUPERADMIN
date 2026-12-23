import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cell, fmtDateTime, money, s, type Row } from '../lib/tableCells';
import { fmtNum } from '../lib/exporters';

export interface DetailField {
  key: string;
  label: ReactNode;
  kind?: string;
}

interface RecordDetailsDrawerProps {
  row: Row | null;
  title?: string;
  subtitle?: string;
  fields?: DetailField[];
  onClose: () => void;
  footer?: ReactNode;
}

const ACRONYMS: Record<string, string> = {
  id: 'ID', kyc: 'KYC', npk: 'NPK', rc: 'RC', puc: 'PUC', snf: 'SNF', fat: 'Fat',
  url: 'URL', ip: 'IP', qty: 'Qty', amt: 'Amount', no: 'No', cp: 'Counterpart',
  pnl: 'P&L', lr: 'LR', mrp: 'MRP', upi: 'UPI', otp: 'OTP', mpin: 'MPIN',
};

export function humanizeKey(key: string): string {
  const clean = key.replace(/^_+/, '');
  const words = clean
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => ACRONYMS[w.toLowerCase()] ?? (w.toLowerCase() === 'paisa' || w.toLowerCase() === 'paise' ? 'Paise' : w.charAt(0).toUpperCase() + w.slice(1)));
  return words.join(' ') || key;
}

const DATE_KEY = /(At|Date|On|From|To|Until|Expiry|Since|Timestamp)$/i;
const MONEY_KEY = /(Rupees|Price|Fare|Amount|Rent|Budget|Rate|Income|Expense|Profit|Freight|Balance|Total|Coins|Advance|Outstanding)$/i;

function isImageUrl(url: string): boolean {
  return /\.(png|jpe?g|webp|gif|bmp|avif)(\?.*)?$/i.test(url) || /\/(uploads|images|photos)\//i.test(url);
}

function isUrl(val: string): boolean {
  return /^https?:\/\//i.test(val) || val.startsWith('/uploads/') || val.startsWith('data:image/');
}

function isIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}|$)/.test(val) && !Number.isNaN(Date.parse(val));
}

function FieldValue({ fieldKey, value, kind }: { fieldKey: string; value: unknown; kind?: string }): ReactNode {
  if (kind === 'money') return <span className="font-semibold text-slate-900">{money(value)}</span>;
  if (kind === 'paise' || (!kind && /Paisa|Paise$/i.test(fieldKey) && typeof value === 'number')) {
    return <span className="font-semibold text-slate-900">₹{fmtNum(Math.round(Number(value) / 100))}</span>;
  }
  if (kind === 'price' || kind === 'priceHr') {
    return cell({ [fieldKey]: value }, fieldKey, kind);
  }
  if (kind === 'datetime') {
    return <span>{fmtDateTime(value)}</span>;
  }
  if (kind === 'date') {
    return <span>{String(value ?? '').length > 10 ? fmtDateTime(value) : cell({ [fieldKey]: value }, fieldKey, 'date')}</span>;
  }
  if (kind === 'npk' || kind === 'quotes' || kind === 'photos' || kind === 'diag' || kind === 'booking' || kind === 'badge' || kind === 'boolAvail' || kind === 'pctbar' || kind === 'pct') {
    return <>{cell({ [fieldKey]: value }, fieldKey, kind)}</>;
  }
  if (value === null || value === undefined || value === '') {
    return <span className="text-slate-400">—</span>;
  }
  if (typeof value === 'boolean') {
    return (
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${value ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
        {value ? 'Yes' : 'No'}
      </span>
    );
  }
  if (typeof value === 'number') {
    if (MONEY_KEY.test(fieldKey) && !/Pct|Percent|Qty|Quantity|Acres|Litres|Months|Days|Hours|Count|Responses|Items/i.test(fieldKey)) {
      return <span className="font-semibold text-slate-900">{money(value)}</span>;
    }
    return <span className="font-semibold text-slate-900">{fmtNum(value)}</span>;
  }
  const text = String(value);
  if (isUrl(text)) {
    if (isImageUrl(text) || /photo|image|avatar|thumb/i.test(fieldKey)) {
      return (
        <a href={text} target="_blank" rel="noreferrer" className="inline-block">
          <img src={text} alt={humanizeKey(fieldKey)} className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
        </a>
      );
    }
    return (
      <a href={text} target="_blank" rel="noreferrer" className="break-all text-sm font-bold text-emerald-700 hover:underline">
        Open link / document ↗
      </a>
    );
  }
  if (isIsoDate(text) || (DATE_KEY.test(fieldKey) && !Number.isNaN(Date.parse(text)) && text.length >= 10)) {
    return <span>{fmtDateTime(text)}</span>;
  }
  if (kind === 'badge' || /^(status|stage|state|role|persona|primaryProfile|activeProfile|kycStatus|docStatus|source|type|grade|season|shift)$/i.test(fieldKey)) {
    return <>{cell({ [fieldKey]: text }, fieldKey, 'badge')}</>;
  }
  return <span className="whitespace-pre-wrap break-words text-slate-800">{text}</span>;
}

function NestedValue({ value }: { value: unknown }): ReactNode {
  if (value === null || value === undefined || value === '') return <span className="text-slate-400">—</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-slate-400">None</span>;
    if (value.every((v) => typeof v !== 'object' || v === null)) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v, i) => {
            const str = String(v ?? '');
            if (isUrl(str) && isImageUrl(str)) {
              return (
                <a key={i} href={str} target="_blank" rel="noreferrer">
                  <img src={str} alt="" className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                </a>
              );
            }
            return <span key={i} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{str}</span>;
          })}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <div key={i} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Item {i + 1}</p>
            <NestedValue value={item} />
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Row).filter(([, v]) => v !== undefined);
    if (!entries.length) return <span className="text-slate-400">—</span>;
    return (
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
        {entries.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{humanizeKey(k)}</dt>
            <dd className="mt-0.5 text-sm text-slate-800">
              {v && typeof v === 'object' ? <NestedValue value={v} /> : <FieldValue fieldKey={k} value={v} />}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <FieldValue fieldKey="" value={value} />;
}

export default function RecordDetailsDrawer({ row, title, subtitle, fields = [], onClose, footer }: RecordDetailsDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!row) return;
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
  }, [row, onClose]);

  const { primaryFields, extraScalars, nestedFields, matchedLots, matchCount } = useMemo(() => {
    if (!row) return { primaryFields: [], extraScalars: [], nestedFields: [], matchedLots: [], matchCount: null };
    const seen = new Set<string>(['matchedLots', 'currentMatchCount']);
    const primary: { key: string; label: ReactNode; kind?: string; value: unknown }[] = [];
    for (const f of fields) {
      if (f.key === '__actions' || seen.has(f.key)) continue;
      if (f.key in row || (f.key === '_user' && row._user)) {
        seen.add(f.key);
        primary.push({ ...f, value: row[f.key] });
      } else if (f.kind === 'route' && (row.pickup || row.drop || row.consignor || row.consignee)) {
        seen.add('pickup');
        seen.add('drop');
        seen.add('consignor');
        seen.add('consignee');
        primary.push({ ...f, value: `${s(row.pickup ?? row.consignor) || '—'} → ${s(row.drop ?? row.consignee) || '—'}` });
      }
    }
    const extra: { key: string; label: ReactNode; value: unknown }[] = [];
    const nested: { key: string; label: ReactNode; value: unknown }[] = [];
    for (const [k, v] of Object.entries(row)) {
      if (seen.has(k)) continue;
      if (v && typeof v === 'object') {
        nested.push({ key: k, label: humanizeKey(k), value: v });
      } else {
        extra.push({ key: k, label: humanizeKey(k), value: v });
      }
    }
    const lots = Array.isArray(row.matchedLots) ? (row.matchedLots as Row[]) : [];
    const count = typeof row.currentMatchCount === 'number' ? row.currentMatchCount : (Array.isArray(row.matchedLots) ? lots.length : null);
    return { primaryFields: primary, extraScalars: extra, nestedFields: nested, matchedLots: lots, matchCount: count };
  }, [row, fields]);

  if (!row) return null;

  const statusText = s(row.status ?? row.stage ?? row.docStatus);
  const heading = title || s(row.name ?? row.title ?? row.crop ?? row.shopName ?? row.vehicleNo ?? row.billNumber ?? row.orderId ?? row.id) || 'Record details';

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
                {statusText && cell({ status: statusText }, 'status', 'badge')}
              </div>
              {subtitle && <p className="mt-0.5 text-xs text-slate-500 break-words">{subtitle}</p>}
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
          {primaryFields.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">Key details</h3>
              <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
                {primaryFields.map((f) => {
                  const wide = ['npk', 'quotes', 'photos', 'diag'].includes(f.kind ?? '') || (f.value !== null && typeof f.value === 'object');
                  return (
                    <div key={f.key} className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{f.label}</dt>
                      <dd className="mt-1 text-sm text-slate-800">
                        {f.kind === 'farmer' && row._user && typeof row._user === 'object' ? (
                          <div className="rounded-lg bg-slate-50 p-2.5">
                            <p className="font-semibold text-slate-900">{s((row._user as Row).name) || s(row.farmerName) || '—'}</p>
                            <p className="text-xs text-slate-500">
                              {[s((row._user as Row).phone), s((row._user as Row).persona)].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                        ) : f.value !== null && typeof f.value === 'object' && !['npk', 'quotes', 'photos', 'diag', 'booking'].includes(f.kind ?? '') ? (
                          <NestedValue value={f.value} />
                        ) : (
                          <FieldValue fieldKey={f.key} value={f.value} kind={f.kind} />
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          )}

          {extraScalars.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">More information</h3>
              <dl className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
                {extraScalars.map((f) => (
                  <div key={f.key} className="min-w-0">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{f.label}</dt>
                    <dd className="mt-0.5 text-sm text-slate-800 break-words">
                      <FieldValue fieldKey={f.key} value={f.value} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {matchCount !== null && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-700">
                Matching produce lots right now ({fmtNum(matchCount)})
              </h3>
              {matchedLots.length === 0 ? (
                <p className="text-sm text-slate-400">No open produce lots match this search right now.</p>
              ) : (
                <ul className="space-y-2.5">
                  {matchedLots.map((lot, idx) => {
                    const photos = Array.isArray(lot.photos) ? lot.photos.filter(Boolean).map(String) : [];
                    const title = [s(lot.crop), s(lot.variety)].filter(Boolean).join(' · ') || 'Produce lot';
                    return (
                      <li key={s(lot.id) || idx} className="flex gap-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                        {photos[0] ? (
                          <a href={photos[0]} target="_blank" rel="noreferrer" className="shrink-0">
                            <img src={photos[0]} alt={title} className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                          </a>
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] text-slate-400">No photo</div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-bold capitalize text-slate-900">{title}</p>
                            {s(lot.grade) && cell({ grade: lot.grade }, 'grade', 'badge')}
                          </div>
                          <p className="mt-0.5 text-xs font-semibold text-slate-800">
                            {s(lot.quantityQuintals) || '—'} q · {Number(lot.expectedRate) > 0 ? `₹${fmtNum(Number(lot.expectedRate))}/q` : 'Price not set'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {[s(lot.farmerName), s(lot.locationLabel)].filter(Boolean).join(' · ') || '—'}
                          </p>
                          {s(lot.harvestDate) && <p className="text-[11px] text-slate-400">Harvest: {fmtDateTime(lot.harvestDate).split(',')[0]}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {nestedFields.map((f) => (
            <section key={f.key} className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">{f.label}</h3>
              <NestedValue value={f.value} />
            </section>
          ))}

          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600">
              Raw record (JSON)
            </summary>
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(row, null, 2));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="rounded bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200"
              >
                {copied ? 'Copied!' : 'Copy JSON'}
              </button>
            </div>
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
              {JSON.stringify(row, null, 2)}
            </pre>
          </details>
        </div>

        {footer && <footer className="border-t border-slate-200 bg-white px-5 py-3">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}
