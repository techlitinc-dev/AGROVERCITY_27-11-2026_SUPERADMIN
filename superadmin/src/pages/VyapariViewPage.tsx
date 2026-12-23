import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { vyapariApi } from '../lib/api';
import { fmtNum } from '../lib/exporters';

/* Doc-defined view configurations (doc/04-personas/04-02-agri-vyapari.md). */
export const VYAPARI_VIEWS: Record<string, ModuleViewConfig> = {
  'find-produce': {
    title: 'Find Produce',
    description: 'Produce searches run by vyaparis (web + Android) with crop, quantity, price range, region, results and matching lots.',
    opsFeature: 'vyapari_searches',
    minWidth: 1100,
    kpis: [
      { key: 'searches30d', label: 'Searches (30d)' },
      { key: 'uniqueSearchers', label: 'Unique searchers' },
      { key: 'topCrop', label: 'Top searched crop' },
      { key: 'zeroResult', label: 'Zero-result searches' },
    ],
    columns: [
      { key: 'at', label: 'Date & Time', kind: 'datetime' },
      { key: '_user', label: 'Vyapari', kind: 'farmer' },
      { key: 'cropLabel', label: 'Crop / Commodity', kind: 'text' },
      { key: 'qtyLabel', label: 'Min Qty', kind: 'text' },
      { key: 'priceRangeLabel', label: 'Price range', kind: 'text' },
      { key: 'state', label: 'Region (State)', kind: 'text' },
      { key: 'resultCount', label: 'Results', kind: 'matches' },
    ],
    dynamicFilterOptions: { crop: 'cropOptions', state: 'stateOptions' },
    filters: [
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'state', label: 'Region', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'zeroResult', label: 'Results', options: [{ value: 'false', label: 'Has results' }, { value: 'true', label: 'Zero results' }] },
    ],
  },
  'mandi-prices': {
    title: 'Mandi Prices',
    description: 'Mandi price rates — publish overrides and approve or reject submitted rates.',
    opsFeature: 'mandi_rates',
    kpis: [
      { key: 'cropsTracked', label: 'Crops tracked' },
      { key: 'mandisCovered', label: 'Mandis covered' },
      { key: 'updates7d', label: 'Updates (7d)' },
      { key: 'mover', label: '7d mover' },
    ],
    kpiFormat: (kpis, key) => {
      if (key === 'mover') {
        const mover = kpis.mover;
        if (!mover || typeof mover !== 'string') return '—';
        const pct = typeof kpis.moverPct === 'number' ? kpis.moverPct : 0;
        return `${mover} ${pct >= 0 ? '↑' : '↓'}${Math.abs(pct)}%`;
      }
      const v = kpis[key];
      return typeof v === 'number' ? fmtNum(v) : v !== null && v !== undefined && v !== '' ? String(v) : '—';
    },
    columns: [
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'mandi', label: 'Mandi', kind: 'text' },
      { key: 'modalPrice', label: 'Modal (₹/q)', kind: 'money' },
      { key: 'minPrice', label: 'Min', kind: 'money' },
      { key: 'maxPrice', label: 'Max', kind: 'money' },
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { crop: 'cropOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }] },
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'price', label: 'Modal (₹/q)', type: 'amount', field: 'modalPrice', options: [] },
    ],
  },
  connections: {
    title: 'My Connections',
    description: 'Follow relationships between vyaparis and counterpart personas — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: [
      { key: 'total', label: 'Total connections' },
      { key: 'new30d', label: 'New (30d)' },
      { key: 'mostConnected', label: 'Most connected vyapari' },
    ],
    columns: [
      { key: 'followerName', label: 'Vyapari', kind: 'text' },
      { key: 'followerPersona', label: 'Persona', kind: 'badge' },
      { key: 'targetName', label: 'Counterpart', kind: 'text' },
      { key: 'targetPersona', label: 'CP persona', kind: 'badge' },
      { key: 'connectedAt', label: 'Connected', kind: 'date' },
    ],
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'farmer', label: 'Farmer' }, { value: 'transporter', label: 'Transporter' }, { value: 'seller', label: 'Seller' }, { value: 'broker', label: 'Vyapari' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
  },
  requirements: {
    title: 'Post Requirement',
    description: 'Requirements posted by vyaparis/buyers — add, edit, approve/reject and delete.',
    opsFeature: 'vyapari_requirements',
    kpis: [
      { key: 'open', label: 'Open' },
      { key: 'matched', label: 'Matched' },
      { key: 'fulfilled', label: 'Fulfilled' },
      { key: 'expired', label: 'Expired/rejected' },
    ],
    columns: [
      { key: 'id', label: 'Req ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'buyerId', label: 'Vyapari', kind: 'text' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'quantity', label: 'Qty', kind: 'num' },
      { key: 'unit', label: 'Unit', kind: 'text' },
      { key: 'maxPrice', label: 'Budget', kind: 'money' },
      { key: 'district', label: 'Region', kind: 'text' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'responses', label: 'Responses', kind: 'num' },
    ],
    dynamicFilterOptions: { crop: 'cropOptions', region: 'regionOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'applicationsReceived', label: 'Applications received' }, { value: 'fulfilled', label: 'Fulfilled' }, { value: 'rejected', label: 'Rejected' }] },
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'region', label: 'Region', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'budget', label: 'Budget (₹)', type: 'amount', field: 'maxPrice', options: [] },
    ],
  },
};

export default function VyapariViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Agri Vyapari"
      basePath="/personas/agri-vyapari"
      views={VYAPARI_VIEWS}
      fetcher={vyapariApi.view}
    />
  );
}
