import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { milkVendorApi } from '../lib/api';

export const MILK_VIEWS: Record<string, ModuleViewConfig> = {
  'bills-payments': {
    title: 'Bills & Payments',
    description: 'Vendor bills — audited cancellation only (billing amounts are never fabricated from superadmin).',
    opsFeature: 'milk_vendor_bills',
    kpis: [
      { key: 'issuedMonth', label: 'Bills issued (month)' },
      { key: 'paid', label: 'Paid' },
      { key: 'overdue', label: 'Overdue' },
      { key: 'collectionPct', label: 'Collection %' },
    ],
    columns: [
      { key: 'billNumber', label: 'Bill no', kind: 'text' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'grossTotalPaisa', label: 'Amount', kind: 'paise' },
      { key: 'balancePaisa', label: 'Balance', kind: 'paise' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'createdAt', label: 'Issued', kind: 'date' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'shared', label: 'Shared' }, { value: 'paid', label: 'Paid' }, { value: 'cancelled', label: 'Cancelled' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'amount', label: 'Amount (₹)', type: 'amount', field: 'grossTotalPaisa', divideBy: 100, options: [] },
    ],
  },
  clients: {
    title: 'Clients',
    description: 'Milk vendor clients — add, edit, pause/resume/deactivate and delete.',
    opsFeature: 'milk_vendor_clients',
    kpis: [
      { key: 'total', label: 'Total clients' },
      { key: 'active', label: 'Active' },
      { key: 'paused', label: 'Paused' },
      { key: 'new30d', label: 'New (30d)' },
    ],
    columns: [
      { key: 'name', label: 'Customer', kind: 'text' },
      { key: 'phone', label: 'Mobile', kind: 'text' },
      { key: 'vendorId', label: 'Vendor', kind: 'text' },
      { key: 'dailyQtyLitres', label: 'Daily qty (L)', kind: 'num' },
      { key: 'ratePaisaPerLitre', label: 'Rate (₹/L)', kind: 'paise' },
      { key: 'shift', label: 'Shift', kind: 'badge' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }, { value: 'deactivated', label: 'Deactivated' }] },
      { param: 'shift', label: 'Shift', options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }] },
      { param: 'qty', label: 'Daily qty (L)', type: 'amount', field: 'dailyQtyLitres', options: [] },
      { param: 'rate', label: 'Rate (₹/L)', type: 'amount', field: 'ratePaisaPerLitre', divideBy: 100, options: [] },
    ],
  },
  'customer-passbook': {
    title: 'Customer Passbook',
    description: 'Payment and advance entries per customer — audited void only.',
    opsFeature: 'milk_vendor_payments',
    kpis: [
      { key: 'entries30d', label: 'Entries (30d)' },
      { key: 'advanceBalance', label: 'Advance balance (₹)' },
      { key: 'avgDailyEntries', label: 'Avg daily entries' },
    ],
    columns: [
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'amountPaisa', label: 'Amount', kind: 'paise' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'type', label: 'Type', options: [{ value: 'payment', label: 'Payment' }, { value: 'advance', label: 'Advance' }, { value: 'bill', label: 'Bill' }] },
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'void', label: 'Void' }, { value: 'cancelled', label: 'Cancelled' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'amount', label: 'Amount (₹)', type: 'amount', field: 'amountPaisa', divideBy: 100, options: [] },
    ],
  },
  'delivery-analytics': {
    title: 'Delivery Analytics',
    description: 'Delivery performance across vendors (read-only analytics).',
    kpis: [
      { key: 'deliveriesToday', label: 'Deliveries today' },
      { key: 'onTimePct', label: 'On-time %' },
      { key: 'skipped', label: 'Skipped' },
      { key: 'avgRouteTime', label: 'Avg route time' },
    ],
    columns: [
      { key: 'deliveryDate', label: 'Date', kind: 'date' },
      { key: 'vendorId', label: 'Vendor', kind: 'text' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'shift', label: 'Shift', kind: 'badge' },
      { key: 'quantityMilliLitres', label: 'Qty (mL)', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'shift', label: 'Shift', options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }] },
      { param: 'status', label: 'Status', options: [{ value: 'delivered', label: 'Delivered' }, { value: 'skipped', label: 'Skipped' }, { value: 'pending', label: 'Pending' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'qty', label: 'Qty (mL)', type: 'amount', field: 'quantityMilliLitres', options: [] },
    ],
  },
  'milk-rates': {
    title: 'Milk and Rates',
    description: 'Milk rate cards — add, edit and remove (audited).',
    opsFeature: 'milk_vendor_rates',
    kpis: [
      { key: 'rateCards', label: 'Rate cards' },
      { key: 'avgFat', label: 'Avg fat %' },
      { key: 'avgSnf', label: 'Avg SNF %' },
      { key: 'changes30d', label: 'Rate changes (30d)' },
    ],
    columns: [
      { key: 'vendorId', label: 'Vendor', kind: 'text' },
      { key: 'milkType', label: 'Milk type', kind: 'badge' },
      { key: 'fatPercent', label: 'Fat %', kind: 'num' },
      { key: 'snfPercent', label: 'SNF %', kind: 'num' },
      { key: 'ratePaisaPerLitre', label: 'Rate (₹/L)', kind: 'paise' },
      { key: 'effectiveFrom', label: 'Effective', kind: 'date' },
    ],
    filters: [
      { param: 'milkType', label: 'Milk type', options: [{ value: 'cow', label: 'Cow' }, { value: 'buffalo', label: 'Buffalo' }, { value: 'goat', label: 'Goat' }, { value: 'mixed', label: 'Mixed' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'fat', label: 'Fat %', type: 'amount', field: 'fatPercent', options: [] },
      { param: 'snf', label: 'SNF %', type: 'amount', field: 'snfPercent', options: [] },
      { param: 'rate', label: 'Rate (₹/L)', type: 'amount', field: 'ratePaisaPerLitre', divideBy: 100, options: [] },
    ],
  },
  'monthly-billing': {
    title: 'Monthly Billing and Pay',
    description: 'Billing cycles by month — audited bill cancellation only.',
    opsFeature: 'milk_vendor_bills',
    kpis: [
      { key: 'cyclesOpen', label: 'Cycles open' },
      { key: 'generated', label: 'Generated' },
      { key: 'settled', label: 'Settled' },
      { key: 'disputed', label: 'Disputed' },
    ],
    columns: [
      { key: 'billNumber', label: 'Bill no', kind: 'text' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'grossTotalPaisa', label: 'Gross', kind: 'paise' },
      { key: 'balancePaisa', label: 'Balance', kind: 'paise' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'createdAt', label: 'Issued', kind: 'date' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'shared', label: 'Shared' }, { value: 'paid', label: 'Paid' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'disputed', label: 'Disputed' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'amount', label: 'Gross (₹)', type: 'amount', field: 'grossTotalPaisa', divideBy: 100, options: [] },
    ],
  },
  'punch-sheet': {
    title: 'Punch Sheet',
    description: 'Daily delivery punches — audited corrections or removal of wrong entries.',
    opsFeature: 'milk_vendor_deliveries',
    kpis: [
      { key: 'punchesToday', label: 'Punches today' },
      { key: 'missed', label: 'Missed' },
      { key: 'avgQtyLitres', label: 'Avg qty (L)' },
      { key: 'corrections', label: 'Corrections' },
    ],
    columns: [
      { key: 'deliveryDate', label: 'Date', kind: 'date' },
      { key: 'vendorId', label: 'Vendor', kind: 'text' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'shift', label: 'Shift', kind: 'badge' },
      { key: 'quantityMilliLitres', label: 'Qty (mL)', kind: 'num' },
      { key: 'fatPercent', label: 'Fat %', kind: 'num' },
      { key: 'snfPercent', label: 'SNF %', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'shift', label: 'Shift', options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }] },
      { param: 'status', label: 'Status', options: [{ value: 'delivered', label: 'Delivered' }, { value: 'skipped', label: 'Skipped' }, { value: 'pending', label: 'Pending' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'qty', label: 'Qty (mL)', type: 'amount', field: 'quantityMilliLitres', options: [] },
    ],
  },
  'todays-schedule': {
    title: "Today's Schedule",
    description: 'Live view of today’s delivery stops — auto-refreshes every 60 seconds.',
    liveMs: 60_000,
    kpis: [
      { key: 'routesToday', label: 'Routes today' },
      { key: 'stopsDone', label: 'Stops done' },
      { key: 'stopsPending', label: 'Stops pending' },
      { key: 'litresSoFar', label: 'Litres delivered' },
      { key: 'delayed', label: 'Delayed stops' },
    ],
    columns: [
      { key: 'deliveryDate', label: 'Date', kind: 'date' },
      { key: 'vendorId', label: 'Vendor', kind: 'text' },
      { key: 'clientId', label: 'Customer', kind: 'text' },
      { key: 'shift', label: 'Shift', kind: 'badge' },
      { key: 'quantityMilliLitres', label: 'Planned qty (mL)', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'shift', label: 'Shift', options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }] },
      { param: 'status', label: 'Status', options: [{ value: 'delivered', label: 'Delivered' }, { value: 'skipped', label: 'Skipped' }, { value: 'pending', label: 'Pending' }] },
    ],
  },
};

export default function MilkVendorViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Milk Vendor"
      basePath="/personas/milk-vendor"
      views={MILK_VIEWS}
      fetcher={milkVendorApi.view}
    />
  );
}
