import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { farmerApi } from '../lib/api';

const CONNECTION_COLS: ModuleViewConfig['columns'] = [
  { key: 'followerName', label: 'Farmer', kind: 'text' },
  { key: 'followerPersona', label: 'Persona', kind: 'badge' },
  { key: 'targetName', label: 'Counterpart', kind: 'text' },
  { key: 'targetPersona', label: 'CP persona', kind: 'badge' },
  { key: 'connectedAt', label: 'Connected', kind: 'date' },
];

const CONNECTION_KPIS: ModuleViewConfig['kpis'] = [
  { key: 'total', label: 'Total connections' },
  { key: 'new30d', label: 'New (30d)' },
  { key: 'mostConnected', label: 'Most connected farmer' },
];

const MANDI_COLS: ModuleViewConfig['columns'] = [
  { key: 'crop', label: 'Crop', kind: 'text' },
  { key: 'mandi', label: 'Mandi', kind: 'text' },
  { key: 'modalPrice', label: 'Modal (₹/q)', kind: 'money' },
  { key: 'minPrice', label: 'Min', kind: 'money' },
  { key: 'maxPrice', label: 'Max', kind: 'money' },
  { key: 'date', label: 'Date', kind: 'date' },
  { key: 'status', label: 'Status', kind: 'badge' },
];

const STATUS_FILTER: ModuleViewConfig['filters'] = [
  { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }] },
];

const FARMER_VIEWS: Record<string, ModuleViewConfig> = {
  'ai-crop-plan': {
    title: 'AI Crop Plan',
    description: 'AI-generated crop plans confirmed by farmers — add, edit or remove registrations.',
    opsFeature: 'farmer_crop_cycles',
    kpis: [
      { key: 'plans30d', label: 'Plans generated (30d)' },
      { key: 'uniqueFarmers', label: 'Unique farmers' },
      { key: 'topCrop', label: 'Top planned crop' },
      { key: 'avgSteps', label: 'Avg plan tasks' },
    ],
    columns: [
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'season', label: 'Season', kind: 'badge' },
      { key: 'areaAcres', label: 'Land (acres)', kind: 'num' },
      { key: 'stage', label: 'Plan status', kind: 'badge' },
    ],
    filters: [
      { param: 'crop', label: 'Crop (type to filter upstream)', options: [] },
      { param: 'season', label: 'Season', options: [{ value: 'kharif', label: 'Kharif' }, { value: 'rabi', label: 'Rabi' }, { value: 'zaid', label: 'Zaid' }] },
    ],
  },
  'ai-doctor': {
    title: 'AI Doctor',
    description: 'AI disease consultations with photos and confidence metrics — review/correct diagnoses (audited).',
    opsFeature: 'farmer_disease_scans',
    kpis: [
      { key: 'consultations30d', label: 'Consultations (30d)' },
      { key: 'topIssue', label: 'Top detected issue' },
      { key: 'photoBasedPct', label: 'Photo-based %' },
      { key: 'escalationRate', label: 'Escalation rate %' },
    ],
    columns: [
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'farmerId', label: 'Farmer', kind: 'text' },
      { key: 'diagnosis', label: 'Detected issue', kind: 'diag' },
      { key: 'confidence', label: 'Confidence', kind: 'pct' },
      { key: 'lowConfidence', label: 'Flag', kind: 'badge' },
    ],
    filters: [],
  },
  'book-vehicle': {
    title: 'Book Vehicle',
    description: 'Vehicle bookings by farmers — update status or force-cancel (dispute cases, reason mandatory).',
    opsFeature: 'transport_bookings',
    kpis: [
      { key: 'bookings30d', label: 'Bookings (30d)' },
      { key: 'pending', label: 'Pending' },
      { key: 'completed', label: 'Completed' },
      { key: 'cancelled', label: 'Cancelled' },
    ],
    columns: [
      { key: 'id', label: 'Booking ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'userId', label: 'Farmer', kind: 'text' },
      { key: 'vehicleNo', label: 'Vehicle', kind: 'text' },
      { key: '_route', label: 'Route', kind: 'route' },
      { key: 'fare', label: 'Fare', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'requested', label: 'Requested' }, { value: 'accepted', label: 'Accepted' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }] },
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
    columns: MANDI_COLS,
    filters: STATUS_FILTER,
  },
  connections: {
    title: 'My Connections',
    description: 'Farmer follow relationships — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: CONNECTION_KPIS,
    columns: CONNECTION_COLS,
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'broker', label: 'Vyapari' }, { value: 'transporter', label: 'Transporter' }, { value: 'seller', label: 'Seller' }] },
    ],
  },
  crops: {
    title: 'My Crops',
    description: 'All crop registrations by farmers (manual entries + confirmed AI plans) — add, edit stage/area, or remove.',
    opsFeature: 'farmer_crop_cycles',
    kpis: [
      { key: 'registered', label: 'Crops registered' },
      { key: 'hectares', label: 'Hectares covered' },
      { key: 'growing', label: 'Growing' },
      { key: 'harvested', label: 'Harvested' },
    ],
    columns: [
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'source', label: 'Source', kind: 'badge' },
      { key: 'areaAcres', label: 'Area (acres)', kind: 'num' },
      { key: 'plannedDate', label: 'Sowing date', kind: 'date' },
      { key: 'stage', label: 'Stage', kind: 'badge' },
      { key: 'season', label: 'Season', kind: 'badge' },
    ],
    filters: [
      { param: 'stage', label: 'Stage', options: [{ value: 'growing', label: 'Growing' }, { value: 'harvested', label: 'Harvested' }] },
    ],
  },
  produce: {
    title: 'My Produce',
    description: 'Produce lots listed by farmers — update status (listings have no hard delete upstream).',
    opsFeature: 'lots',
    kpis: [
      { key: 'listings30d', label: 'Listings (30d)' },
      { key: 'live', label: 'Live' },
      { key: 'sold', label: 'Sold' },
      { key: 'qtySold30d', label: 'Qty sold 30d (q)' },
    ],
    columns: [
      { key: 'id', label: 'Listing ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'farmerId', label: 'Farmer', kind: 'text' },
      { key: 'crop', label: 'Produce', kind: 'text' },
      { key: 'quantityQuintals', label: 'Qty (q)', kind: 'num' },
      { key: 'expectedRate', label: 'Price', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'sold', label: 'Sold' }, { value: 'cancelled', label: 'Cancelled' }] },
    ],
  },
  'rent-land': {
    title: 'Rent Land',
    description: 'Land enquiries by farmers and signed leases — manage enquiry status.',
    opsFeature: 'farm_landlord_lease_requests',
    kpis: [
      { key: 'enquiries30d', label: 'Enquiries (30d)' },
      { key: 'leasesSigned', label: 'Leases signed' },
      { key: 'activeLeases', label: 'Active leases' },
      { key: 'avgRent', label: 'Avg rent' },
    ],
    columns: [
      { key: 'id', label: 'Enquiry ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'farmerName', label: 'Farmer', kind: 'text' },
      { key: 'durationMonths', label: 'Tenure (mo)', kind: 'num' },
      { key: 'offeredRentRupees', label: 'Rent', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'accepted', label: 'Accepted' }, { value: 'declined', label: 'Declined' }] },
    ],
  },
  'rent-machinery': {
    title: 'Rent Machinery',
    description: 'Machinery bookings by farmers — approve/decline or force-cancel (same audited actions as the equipment module).',
    opsFeature: 'equipment_owner_bookings',
    kpis: [
      { key: 'bookings30d', label: 'Bookings (30d)' },
      { key: 'activeRentals', label: 'Active rentals' },
      { key: 'completed', label: 'Completed' },
      { key: 'revenue30d', label: 'Revenue (30d)' },
    ],
    columns: [
      { key: 'id', label: 'Booking ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'userId', label: 'Farmer', kind: 'text' },
      { key: 'equipmentName', label: 'Equipment', kind: 'text' },
      { key: 'date', label: 'Slot date', kind: 'date' },
      { key: 'rentRupees', label: 'Rent', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'accepted', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }] },
    ],
  },
  'vyapari-requirements': {
    title: 'Vyapari Requirements',
    description: 'Requirements posted by vyaparis visible to farmers — manage status and responses.',
    opsFeature: 'vyapari_requirements',
    kpis: [
      { key: 'visible', label: 'Requirements visible' },
      { key: 'responses30d', label: 'Farmer responses' },
      { key: 'matched', label: 'Matched' },
      { key: 'fulfilmentPct', label: 'Fulfilment %' },
    ],
    columns: [
      { key: 'id', label: 'Requirement', kind: 'text' },
      { key: 'buyerId', label: 'Vyapari', kind: 'text' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'quantity', label: 'Qty', kind: 'num' },
      { key: 'maxPrice', label: 'Budget', kind: 'money' },
      { key: 'district', label: 'Region', kind: 'text' },
      { key: 'responses', label: 'Responses', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'applicationsReceived', label: 'Applications received' }, { value: 'fulfilled', label: 'Fulfilled' }] },
    ],
  },
};

export default function FarmerViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Farmer"
      basePath="/personas/farmer"
      views={FARMER_VIEWS}
      fetcher={farmerApi.view}
    />
  );
}
