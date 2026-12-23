import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { womenHubApi } from '../lib/api';

export const WOMEN_VIEWS: Record<string, ModuleViewConfig> = {
  'home-enterprise-income': {
    title: 'Home Enterprise Income',
    description: 'Monthly income entries per home enterprise — add, edit and delete (audited).',
    opsFeature: 'women_hub_income',
    kpis: [
      { key: 'entries30d', label: 'Income entries (30d)' },
      { key: 'totalIncome30d', label: 'Total income (30d)' },
      { key: 'avgPerUser', label: 'Avg per user' },
      { key: 'topCategory', label: 'Top enterprise category' },
    ],
    columns: [
      { key: '_user', label: 'User', kind: 'farmer' },
      { key: 'enterpriseName', label: 'Enterprise', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'month', label: 'Month', kind: 'text' },
      { key: 'revenuePaisa', label: 'Income', kind: 'paise' },
      { key: 'profitPaisa', label: 'Profit', kind: 'paise' },
      { key: 'updatedAt', label: 'Updated on', kind: 'date' },
      { key: 'note', label: 'Note', kind: 'text' },
    ],
    dynamicFilterOptions: { category: 'categoryOptions' },
    filters: [
      { param: 'month', label: 'Month', type: 'month', options: [] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'income', label: 'Income (₹)', type: 'amount', field: 'revenuePaisa', divideBy: 100, options: [] },
      { param: 'profit', label: 'Profit (₹)', type: 'amount', field: 'profitPaisa', divideBy: 100, options: [] },
    ],
  },
  'kitchen-garden-planner': {
    title: 'Kitchen Garden Planner',
    description: 'Garden plans and crops with the growth-stage pipeline — add, edit stage and delete (audited).',
    opsFeature: 'women_hub_gardens',
    kpis: [
      { key: 'planned', label: 'Gardens planned' },
      { key: 'active', label: 'Active' },
      { key: 'harvestsLogged', label: 'Harvests logged' },
      { key: 'topItem', label: 'Top grown item' },
    ],
    columns: [
      { key: '_user', label: 'User', kind: 'farmer' },
      { key: 'name', label: 'Item', kind: 'text' },
      { key: 'planCategory', label: 'Garden', kind: 'text' },
      { key: 'season', label: 'Season', kind: 'badge' },
      { key: 'sownOn', label: 'Planted', kind: 'date' },
      { key: 'stage', label: 'Stage', kind: 'badge' },
    ],
    dynamicFilterOptions: { item: 'itemOptions' },
    filters: [
      { param: 'stage', label: 'Stage', options: [{ value: 'sowing', label: 'Sowing' }, { value: 'sprout', label: 'Sprout' }, { value: 'vegetative', label: 'Vegetative' }, { value: 'flowering', label: 'Flowering' }, { value: 'harvest', label: 'Harvest' }] },
      { param: 'item', label: 'Item', options: [] },
      { param: 'season', label: 'Season', options: [{ value: 'kharif', label: 'Kharif' }, { value: 'rabi', label: 'Rabi' }, { value: 'zaid', label: 'Zaid' }] },
      { param: 'date_from', label: 'Planted from', type: 'date', options: [] },
      { param: 'date_to', label: 'Planted to', type: 'date', options: [] },
    ],
  },
  'business-management': {
    title: 'My Business & Management',
    description: 'Business khata — customer P&L, remaining-payment and cash-payment ledgers; add customers (audited).',
    opsFeature: 'women_hub_ledgers',
    kpis: [
      { key: 'ledgersActive', label: 'Ledgers active' },
      { key: 'pnlEntries30d', label: 'P&L entries (30d)' },
      { key: 'outstanding', label: 'Outstanding (₹)' },
      { key: 'cashPayments30d', label: 'Cash payments (30d)' },
    ],
    columns: [
      { key: 'customer', label: 'Customer', kind: 'text' },
      { key: 'businessId', label: 'Business', kind: 'text' },
      { key: 'incomePaisa', label: 'Income', kind: 'paise' },
      { key: 'expensePaisa', label: 'Expense', kind: 'paise' },
      { key: 'profitPaisa', label: 'Profit/Loss', kind: 'paise' },
      { key: 'remainingPaisa', label: 'Remaining', kind: 'paise' },
    ],
    filters: [
      { param: 'customer', label: 'Customer', type: 'text', placeholder: 'Customer name…', options: [] },
      { param: 'sign', label: 'P&L', options: [{ value: 'profit', label: 'Profit' }, { value: 'loss', label: 'Loss' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
    tabs: [
      {
        key: 'pnl',
        label: 'Customer P&L',
        columns: [
          { key: 'customer', label: 'Customer', kind: 'text' },
          { key: 'businessId', label: 'Business', kind: 'text' },
          { key: 'incomePaisa', label: 'Income', kind: 'paise' },
          { key: 'expensePaisa', label: 'Expense', kind: 'paise' },
          { key: 'profitPaisa', label: 'Profit/Loss', kind: 'paise' },
        ],
      },
      {
        key: 'remaining',
        label: 'Remaining payments',
        columns: [
          { key: 'customer', label: 'Customer', kind: 'text' },
          { key: 'remainingPaisa', label: 'Amount due', kind: 'paise' },
          { key: 'updatedAt', label: 'Since', kind: 'date' },
          { key: 'records', label: 'Entries', kind: 'num' },
        ],
      },
      {
        key: 'payments',
        label: 'Cash payments',
        columns: [
          { key: 'date', label: 'Date', kind: 'date' },
          { key: 'customer', label: 'Customer', kind: 'text' },
          { key: 'amountPaisa', label: 'Amount', kind: 'paise' },
          { key: 'note', label: 'Received by / note', kind: 'text' },
        ],
      },
    ],
  },
};

export default function WomenHubViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Women Hub"
      basePath="/personas/women-hub"
      views={WOMEN_VIEWS}
      fetcher={womenHubApi.view}
    />
  );
}
