import type { ReactNode } from 'react';
import { fmtNum } from './exporters';

export type Row = Record<string, unknown>;

export const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export const fmtDate = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN');
};

export const fmtDateTime = (v: unknown) => {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

export const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v)))}`);

export const badge = (text: string) => {
  const t = text.toLowerCase();
  const tone = ['open', 'active', 'approved', 'accepted', 'completed', 'delivered', 'leased', 'verified', 'live', 'growing', 'true', 'matched', 'a', 'paid', 'shared', 'published', 'responded', 'acknowledged', 'fulfilled'].includes(t)
    ? 'bg-emerald-100 text-emerald-800'
    : ['pending', 'pending_review', 'pending_admin', 'awaiting_instructor', 'paused', 'requested', 'contacted', 'draft', 'suspended', 'b', 'shared_pending', 'applicationsreceived'].includes(t)
      ? 'bg-harvest-100 text-harvest-800'
      : ['rejected', 'declined', 'cancelled', 'expired', 'false', 'harvested', 'deleted', 'withdrawn', 'taken_down', 'overdue', 'disputed'].includes(t)
        ? 'bg-red-100 text-red-700'
        : 'bg-slate-100 text-slate-500';
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{text ? text.replace(/_/g, ' ') : '—'}</span>;
};

export function cell(row: Row, key: string, kind: string): ReactNode {
  const v = row[key];
  if (kind === 'date') return <span className="text-slate-500">{fmtDate(v)}</span>;
  if (kind === 'datetime') return <span className="whitespace-nowrap text-slate-600">{fmtDateTime(v)}</span>;
  if (kind === 'code') return <span className="whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">{s(v) || '—'}</span>;
  if (kind === 'matches') {
    const n = Number(v ?? 0);
    return (
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${n > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
        {n > 0 ? `${fmtNum(n)} found` : '0 found'}
      </span>
    );
  }
  if (kind === 'money') return money(v);
  if (kind === 'price') {
    if (v === null || v === undefined || v === '' || Number(v) <= 0) {
      return <span className="text-xs text-slate-400">Not set</span>;
    }
    return <span className="font-semibold text-slate-800">₹{fmtNum(Number(v))}<span className="text-[10px] font-normal text-slate-400">/q</span></span>;
  }
  if (kind === 'priceHr') {
    if (v === null || v === undefined || v === '' || Number(v) <= 0) {
      return <span className="text-xs text-slate-400">Not set</span>;
    }
    return <span className="font-semibold text-slate-800">₹{fmtNum(Number(v))}<span className="text-[10px] font-normal text-slate-400">/hr</span></span>;
  }
  if (kind === 'quotes') {
    const list = Array.isArray(v) ? (v.filter((q) => q && typeof q === 'object') as Row[]) : [];
    if (!list.length) return <span className="text-xs text-slate-400">No quotes yet</span>;
    return (
      <div className="space-y-1.5">
        {list.map((q, i) => (
          <div key={s(q.id) || i} className="min-w-52 rounded-lg border border-slate-100 bg-slate-50/70 px-2 py-1.5">
            <p className="text-xs font-semibold text-slate-800">
              {s(q.ownerName) || s(q.ownerId) || 'Owner'} · ₹{fmtNum(Number(q.rateRupees ?? 0))}/hr
            </p>
            <p className="text-[10px] text-slate-500">
              {fmtDate(q.availableFrom)} – {fmtDate(q.availableTo)} · {s(q.status) || 'open'}
            </p>
            {q.message ? <p className="text-[10px] text-slate-500">{s(q.message)}</p> : null}
          </div>
        ))}
      </div>
    );
  }
  if (kind === 'produce') {
    return (
      <div>
        <p className="font-semibold capitalize text-slate-900">{s(row.crop) || '—'}</p>
        {row.id ? <p className="text-[10px] text-slate-400">{s(row.id)}</p> : null}
      </div>
    );
  }
  if (kind === 'entity') {
    return (
      <div>
        <p className="font-semibold text-slate-900">{s(v) || '—'}</p>
        {row.id ? <p className="text-[10px] text-slate-400">{s(row.id)}</p> : null}
      </div>
    );
  }
  if (kind === 'link') {
    const url = s(v);
    return url ? (
      <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs font-bold text-emerald-700 hover:underline">
        View doc
      </a>
    ) : (
      <span className="text-xs text-slate-400">Not uploaded</span>
    );
  }
  if (kind === 'boolAvail') {
    return v === true ? (
      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">Available now</span>
    ) : (
      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500">Not available</span>
    );
  }
  if (kind === 'driverContact') {
    const name = s(row.assignedDriverName);
    const phone = s(row.driverPhone);
    const lic = s(row.driverLicense);
    if (!name && !phone) return <span className="text-xs text-slate-400">No driver assigned</span>;
    return (
      <div>
        <p className="font-semibold text-slate-800">{name || '—'}</p>
        <p className="text-[11px] text-slate-500">{[phone, lic ? `Lic: ${lic}` : ''].filter(Boolean).join(' · ')}</p>
      </div>
    );
  }
  if (kind === 'driverSource') {
    return v === 'vehicle' ? (
      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600" title="Listed on a vehicle — edit from the Vehicles tab">On vehicle</span>
    ) : (
      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">Team account</span>
    );
  }
  if (kind === 'paise') return v === null || v === undefined || v === '' ? '—' : `₹${fmtNum(Math.round(Number(v) / 100))}`;
  if (kind === 'num') return <span className="text-right">{v === null || v === undefined ? '—' : fmtNum(Number(v))}</span>;
  if (kind === 'pct') return <span>{v === null || v === undefined ? '—' : `${Math.round(Number(v) * 100)}%`}</span>;
  if (kind === 'pctbar') {
    const pct = Math.max(0, Math.min(100, Number(v ?? 0)));
    return (
      <div className="flex items-center gap-2">
        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs text-slate-500">{pct}%</span>
      </div>
    );
  }
  if (kind === 'badge') return badge(s(v));
  if (kind === 'diag') {
    const d = v as Row | null;
    const label = d && typeof d === 'object' ? s(d.label ?? d.disease ?? d.issue) : s(v);
    return <span className="font-semibold text-slate-800">{label || '—'}</span>;
  }
  if (kind === 'route') {
    const from = s(row.pickup ?? row.consignor ?? '');
    const to = s(row.drop ?? row.consignee ?? '');
    if (from || to) return <span>{from || '—'} → {to || '—'}</span>;
    return <span>{s(v) || '—'}</span>;
  }
  if (kind === 'npk') {
    const n = v as Row | null;
    if (!n || typeof n !== 'object') return <span className="text-xs text-slate-400">—</span>;
    const general = n.source === 'general';
    return (
      <div className="min-w-48">
        <p className="text-xs font-semibold text-slate-800">
          Urea {s(n.ureaKgPerAcre)} · DAP {s(n.dapKgPerAcre)} · MOP {s(n.mopKgPerAcre)} kg
        </p>
        <p className={`text-[10px] font-bold ${general ? 'text-slate-400' : 'text-emerald-700'}`}>
          {general
            ? `General dose${n.soilType ? ` · ${s(n.soilType)} soil` : ''}`
            : `Farmer NPK ${s(n.n)}/${s(n.p)}/${s(n.k)} · ${fmtDate(n.calculatedAt)}`}
        </p>
      </div>
    );
  }
  if (kind === 'photos') {
    const urls = Array.isArray(v) ? v.filter(Boolean).map(String) : v ? [String(v)] : [];
    if (!urls.length) return <span className="text-xs text-slate-400">—</span>;
    return (
      <a href={urls[0]} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="flex w-fit items-center gap-2" title="Open photo">
        <img src={urls[0]} alt="Photo" className="h-9 w-9 rounded-lg border border-slate-200 object-cover" />
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
          {urls.length} photo{urls.length === 1 ? '' : 's'}
        </span>
      </a>
    );
  }
  if (kind === 'farmer') {
    const u = (row._user ?? {}) as Row;
    const label = s(u.name) || s(row.farmerName) || s(row.userId) || s(row.farmerId);
    const sub = [s(u.persona), s(u.phone) || s(row.farmerPhone)].filter(Boolean).join(' · ');
    return (
      <div>
        <p className="font-semibold text-slate-900">{label || '—'}</p>
        {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
      </div>
    );
  }
  if (kind === 'booking') {
    const b = (v ?? null) as Row | null;
    if (!b || typeof b !== 'object') return <span className="text-slate-400">—</span>;
    return (
      <div>
        <p className="font-semibold text-slate-700">{s(b.slotName ?? b.date) || '—'}</p>
        <p className="text-[11px] text-slate-400">{s(b.userId)}</p>
      </div>
    );
  }
  const text = s(v);
  if (text.length > 40) return <span title={text}>{text.slice(0, 40)}…</span>;
  return text || '—';
}

export const isBreakdown = (v: unknown): boolean =>
  (typeof v === 'object' && v !== null) || Array.isArray(v);

export function formatKpi(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'number') return fmtNum(raw);
  if (Array.isArray(raw)) return raw.length ? raw.map(formatKpi).join(' · ') : '—';
  if (typeof raw === 'object') {
    const entries = Object.entries(raw as Row);
    if (!entries.length) return '—';
    return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${formatKpi(v)}`).join(' · ');
  }
  return String(raw);
}

export function compareValues(a: unknown, b: unknown): number {
  const an = typeof a === 'number' ? a : (typeof a === 'string' && a.trim() !== '' && !Number.isNaN(Number(a)) ? Number(a) : null);
  const bn = typeof b === 'number' ? b : (typeof b === 'string' && b.trim() !== '' && !Number.isNaN(Number(b)) ? Number(b) : null);
  if (an !== null && bn !== null) return an - bn;
  if (an !== null) return 1;
  if (bn !== null) return -1;
  const as = s(a);
  const bs = s(b);
  const ad = /^\d{4}-\d{2}-\d{2}/.test(as) ? Date.parse(as) : NaN;
  const bd = /^\d{4}-\d{2}-\d{2}/.test(bs) ? Date.parse(bs) : NaN;
  if (!Number.isNaN(ad) && !Number.isNaN(bd)) return ad - bd;
  return as.localeCompare(bs);
}

export function rowSortValue(r: Row, key: string): unknown {
  if (key === '_user') return (r._user as Row | undefined)?.name ?? r.userId ?? r.farmerId;
  if (key === 'photos') return Array.isArray(r.photos) ? r.photos.length : r.photos ? 1 : 0;
  if (key === 'period') return r.dateFrom ?? r.date ?? r.createdAt ?? '';
  if (key === 'quotes') return Array.isArray(r.quotes) ? r.quotes.length : 0;
  if (key === 'shop') return r.shopName || r.sellerName || '';
  if (key === 'status' && r.stockState === 'out_of_stock') return 'out_of_stock';
  if (key === 'route' || key === '_route') return `${s(r.pickup)} ${s(r.drop)}`;
  if (key === 'qtyLabel') return r.minQty ?? 0;
  if (key === 'cropLabel') return r.crop || 'All crops';
  if (key === 'priceRangeLabel') return r.minRate ?? r.maxRate ?? 0;
  return r[key];
}

function flattenText(value: unknown, depth = 0): string {
  if (value === null || value === undefined || depth > 3) return '';
  if (typeof value === 'object') {
    return Object.values(value as Row).map((v) => flattenText(v, depth + 1)).join(' ');
  }
  return String(value);
}

export function rowMatchesSearch(row: Row, needle: string): boolean {
  if (!needle) return true;
  return flattenText(row).toLowerCase().includes(needle);
}

export interface FilterDef {
  param: string;
  label: string;
  type?: 'select' | 'date' | 'month' | 'text' | 'amount';
  placeholder?: string;
  /** Row field an amount range compares against (defaults to the param name). */
  field?: string;
  /** Divide a numeric field before comparing (e.g. paisa → rupees). */
  divideBy?: number;
  options: { value: string; label: string }[];
}

const ROW_DATE_KEYS = ['updatedAt', 'createdAt', 'connectedAt', 'publishedAt', 'deliveryDate', 'effectiveFrom', 'pickupDate', 'startedAt', 'startDate', 'endDate', 'sownOn', 'date', 'respondedAt', 'harvestDate', 'plannedDate', 'month', 'period', 'at'];

function rowDay(row: Row): string {
  for (const k of ROW_DATE_KEYS) {
    const v = row[k];
    if (typeof v === 'string' && /^\d{4}-\d{2}/.test(v)) return v.slice(0, 10);
  }
  return '';
}

export function matchesFilterInputs(row: Row, filters: Record<string, string>): boolean {
  const from = filters.date_from;
  const to = filters.date_to;
  if (from || to) {
    const day = rowDay(row);
    if (!day) return false;
    // Compare at the row's granularity: monthly summary rows carry YYYY-MM,
    // so a YYYY-MM-DD bound is truncated instead of hiding the whole month.
    if (from && day < from.slice(0, day.length)) return false;
    if (to && day > to.slice(0, day.length)) return false;
  }
  if (filters.month && String(row.month ?? '') !== filters.month) return false;
  const customerNeedle = (filters.customer ?? '').trim().toLowerCase();
  if (customerNeedle && !s(row.customer ?? row.customerName ?? '').toLowerCase().includes(customerNeedle)) return false;
  return true;
}
