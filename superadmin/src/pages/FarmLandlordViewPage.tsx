import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { farmLandlordApi } from '../lib/api';

export const LANDLORD_VIEWS: Record<string, ModuleViewConfig> = {
  connections: {
    title: 'My Connections',
    description: 'Follow relationships involving farm landlords — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: [
      { key: 'total', label: 'Total connections' },
      { key: 'new30d', label: 'New (30d)' },
      { key: 'mostConnected', label: 'Most connected landlord' },
    ],
    columns: [
      { key: 'followerName', label: 'Landlord', kind: 'text' },
      { key: 'followerPersona', label: 'Persona', kind: 'badge' },
      { key: 'targetName', label: 'Counterpart', kind: 'text' },
      { key: 'targetPersona', label: 'CP persona', kind: 'badge' },
      { key: 'connectedAt', label: 'Connected', kind: 'date' },
    ],
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'farmer', label: 'Farmer' }, { value: 'broker', label: 'Vyapari' }, { value: 'transporter', label: 'Transporter' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
  },
  'land-requests': {
    title: 'Post Land Request',
    description: 'Land listings posted by landlords — add, edit, moderate status and delete.',
    opsFeature: 'farm_landlord_listings',
    kpis: [
      { key: 'open', label: 'Open' },
      { key: 'matched', label: 'Matched' },
      { key: 'leased', label: 'Leased' },
      { key: 'expired', label: 'Expired/suspended' },
    ],
    columns: [
      { key: 'id', label: 'Request ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'landlordId', label: 'Landlord', kind: 'text' },
      { key: 'areaAcres', label: 'Size (acres)', kind: 'num' },
      { key: 'expectedRentRupees', label: 'Rent', kind: 'money' },
      { key: 'district', label: 'Region', kind: 'text' },
      { key: 'tenureMonths', label: 'Tenure (mo)', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { region: 'regionOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'matched', label: 'Matched' }, { value: 'leased', label: 'Leased' }, { value: 'expired', label: 'Expired' }] },
      { param: 'region', label: 'Region', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'rent', label: 'Rent (₹)', type: 'amount', field: 'expectedRentRupees', options: [] },
      { param: 'area', label: 'Area (acres)', type: 'amount', field: 'areaAcres', options: [] },
    ],
  },
  'requirement-requests': {
    title: 'Requirement Requests',
    description: 'Lease/interest requests from farmers — accept/decline, correct or remove.',
    opsFeature: 'farm_landlord_lease_requests',
    kpis: [
      { key: 'received30d', label: 'Received (30d)' },
      { key: 'accepted', label: 'Accepted' },
      { key: 'declined', label: 'Declined' },
      { key: 'pending', label: 'Pending' },
    ],
    columns: [
      { key: 'id', label: 'Request ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'farmerName', label: 'Requester', kind: 'text' },
      { key: 'durationMonths', label: 'Tenure (mo)', kind: 'num' },
      { key: 'offeredRentRupees', label: 'Offered rent', kind: 'money' },
      { key: 'intendedCrop', label: 'Intended crop', kind: 'text' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { crop: 'cropOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'contacted', label: 'Contacted' }, { value: 'accepted', label: 'Accepted' }, { value: 'declined', label: 'Declined' }] },
      { param: 'crop', label: 'Intended crop', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'rent', label: 'Offered rent (₹)', type: 'amount', field: 'offeredRentRupees', options: [] },
      { param: 'tenure', label: 'Tenure (months)', type: 'amount', field: 'durationMonths', options: [] },
    ],
  },
};

export default function FarmLandlordViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Farm Landlord"
      basePath="/personas/farm-landlord"
      views={LANDLORD_VIEWS}
      fetcher={farmLandlordApi.view}
    />
  );
}
