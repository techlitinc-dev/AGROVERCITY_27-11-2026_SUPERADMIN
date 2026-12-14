import { Link } from 'react-router-dom';

const FEATURE_ITEMS = [
  { to: 'enquiries', label: 'Enquiry Management' },
  { to: 'products', label: 'My Products' },
  { to: 'offers', label: 'Offers & Discounts' },
  { to: 'orders', label: 'Orders Received' },
  { to: 'quotations', label: 'Quotation Management' },
  { to: 'shops', label: 'Shop Profile' },
  { to: 'stock', label: 'Stock Management' },
];

const OPS_ITEMS = [
  { to: '/ops/marketplace_products', label: 'Products (manage — edit, pricing, stock)' },
  { to: '/ops/marketplace_orders', label: 'Orders (refunds)' },
  { to: '/ops/ams_shops', label: 'Shops (approve / suspend)' },
];

export default function AmsFeatureMenu() {
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">Feature views</h2>
        <Link to="/personas/agri-market-seller" className="text-xs font-bold text-emerald-700 hover:underline">
          Open Agri Market Seller overview →
        </Link>
      </div>
      <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURE_ITEMS.map((f) => (
          <Link
            key={f.to}
            to={`/personas/agri-market-seller/${f.to}`}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
          >
            {f.label}
          </Link>
        ))}
      </div>
      <p className="mb-2 mt-4 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Operations</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {OPS_ITEMS.map((f) => (
          <Link
            key={f.to}
            to={f.to}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
          >
            {f.label}
          </Link>
        ))}
      </div>
    </section>
  );
}
