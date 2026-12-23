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

export const FARMER_VIEWS: Record<string, ModuleViewConfig> = {
  'ai-crop-plan': {
    title: 'AI Crop Plan',
    description: 'AI-generated crop plans confirmed by farmers — add, edit or remove registrations.',
    opsFeature: 'farmer_crop_cycles',
    liveMs: 15000,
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
    dynamicFilterOptions: { crop: 'cropOptions' },
    filters: [
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'season', label: 'Season', options: [{ value: 'kharif', label: 'Kharif' }, { value: 'rabi', label: 'Rabi' }, { value: 'zaid', label: 'Zaid' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'area', label: 'Area (acres)', type: 'amount', field: 'areaAcres', options: [] },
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
    filters: [
      { param: 'flag', label: 'Flag', options: [{ value: 'true', label: 'Low confidence' }, { value: 'false', label: 'OK' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'confidence', label: 'Confidence %', type: 'amount', field: 'confidence', options: [] },
    ],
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
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'fare', label: 'Fare (₹)', type: 'amount', field: 'fare', options: [] },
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
    description: 'Farmer follow relationships — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: CONNECTION_KPIS,
    columns: CONNECTION_COLS,
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'broker', label: 'Vyapari' }, { value: 'transporter', label: 'Transporter' }, { value: 'seller', label: 'Seller' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
  },
  crops: {
    title: 'My Crops',
    description: 'All crop registrations by farmers (manual + AI plans), including deleted crops — add, edit stage/area, or delete.',
    opsFeature: 'farmer_crop_cycles',
    liveMs: 15000,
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
      { key: 'npk', label: 'Fertiliser (NPK / acre)', kind: 'npk' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'deletedAt', label: 'Deleted at', kind: 'date' },
      { key: 'deleteReason', label: 'Delete reason', kind: 'text' },
    ],
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'deleted', label: 'Deleted' }] },
      { param: 'stage', label: 'Stage', options: [{ value: 'growing', label: 'Growing' }, { value: 'harvested', label: 'Harvested' }] },
      { param: 'season', label: 'Season', options: [{ value: 'kharif', label: 'Kharif' }, { value: 'rabi', label: 'Rabi' }, { value: 'zaid', label: 'Zaid' }] },
      { param: 'source', label: 'Source', options: [{ value: 'planner', label: 'AI Plan' }, { value: 'manual', label: 'Manual' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'area', label: 'Area (acres)', type: 'amount', field: 'areaAcres', options: [] },
    ],
  },
  produce: {
    title: 'My Produce',
    description: 'All produce lots posted by farmers (Android + web) with full crop, quantity, price, location and photo details.',
    opsFeature: 'lots',
    liveMs: 15000,
    minWidth: 1350,
    kpis: [
      { key: 'listings30d', label: 'Listings (30d)' },
      { key: 'live', label: 'Live' },
      { key: 'sold', label: 'Sold' },
      { key: 'qtySold30d', label: 'Qty sold 30d (q)' },
    ],
    columns: [
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'crop', label: 'Crop', kind: 'produce' },
      { key: 'variety', label: 'Variety', kind: 'text' },
      { key: 'grade', label: 'Grade', kind: 'badge' },
      { key: 'quantityQuintals', label: 'Qty (q)', kind: 'num' },
      { key: 'expectedRate', label: 'Expected (₹/q)', kind: 'price' },
      { key: 'harvestDate', label: 'Harvest date', kind: 'date' },
      { key: 'locationLabel', label: 'Village / Location', kind: 'text' },
      { key: 'photos', label: 'Photos', kind: 'photos' },
      { key: 'createdAt', label: 'Posted on', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { crop: 'cropOptions', grade: 'gradeOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'pending_review', label: 'Pending review' }, { value: 'sold', label: 'Sold' }, { value: 'withdrawn', label: 'Withdrawn' }, { value: 'rejected', label: 'Rejected' }, { value: 'taken_down', label: 'Taken down' }, { value: 'cancelled', label: 'Cancelled' }] },
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'grade', label: 'Grade', options: [{ value: 'A', label: 'Grade A' }, { value: 'B', label: 'Grade B' }, { value: 'C', label: 'Grade C' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'qty', label: 'Qty (q)', type: 'amount', field: 'quantityQuintals', options: [] },
      { param: 'rate', label: 'Expected rate (₹/q)', type: 'amount', field: 'expectedRate', options: [] },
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
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'rent', label: 'Rent (₹)', type: 'amount', field: 'offeredRentRupees', options: [] },
      { param: 'tenure', label: 'Tenure (months)', type: 'amount', field: 'durationMonths', options: [] },
    ],
  },
  'rent-machinery': {
    title: 'Rent Machinery',
    description: 'Machinery requirements posted by farmers (with owner quotes) and direct slot bookings.',
    opsFeature: 'equipment_owner_bookings',
    liveMs: 15000,
    minWidth: 1250,
    kpis: [
      { key: 'requests30d', label: 'Requests (30d)' },
      { key: 'openRequests', label: 'Open requests' },
      { key: 'activeRentals', label: 'Active bookings' },
      { key: 'revenue30d', label: 'Rent revenue (30d)' },
    ],
    columns: [],
    tabs: [
      {
        key: 'demands',
        label: 'Machinery Requests',
        columns: [
          { key: '_user', label: 'Farmer', kind: 'farmer' },
          { key: 'machineType', label: 'Machine', kind: 'text' },
          { key: 'period', label: 'Required period', kind: 'text' },
          { key: 'village', label: 'Village', kind: 'text' },
          { key: 'acres', label: 'Acres', kind: 'num' },
          { key: 'budgetPerHourRupees', label: 'Budget (₹/hr)', kind: 'priceHr' },
          { key: 'quotes', label: 'Owner quotes', kind: 'quotes' },
          { key: 'notes', label: 'Notes', kind: 'text' },
          { key: 'createdAt', label: 'Posted on', kind: 'date' },
          { key: 'status', label: 'Status', kind: 'badge' },
        ],
      },
      {
        key: 'bookings',
        label: 'Direct Bookings',
        actions: true,
        columns: [
          { key: '_user', label: 'Farmer', kind: 'farmer' },
          { key: 'equipmentName', label: 'Equipment', kind: 'text' },
          { key: 'period', label: 'Slot / Period', kind: 'text' },
          { key: 'rentRupees', label: 'Rent', kind: 'money' },
          { key: 'createdAt', label: 'Booked on', kind: 'date' },
          { key: 'status', label: 'Status', kind: 'badge' },
        ],
      },
    ],
    dynamicFilterOptions: { machineType: 'machineTypeOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open request' }, { value: 'closed', label: 'Closed request' }, { value: 'pending', label: 'Pending booking' }, { value: 'accepted', label: 'Active booking' }, { value: 'completed', label: 'Completed booking' }, { value: 'cancelled', label: 'Cancelled' }] },
      { param: 'machineType', label: 'Machine type', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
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
    dynamicFilterOptions: { crop: 'cropOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'applicationsReceived', label: 'Applications received' }, { value: 'fulfilled', label: 'Fulfilled' }] },
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'budget', label: 'Budget (₹)', type: 'amount', field: 'maxPrice', options: [] },
      { param: 'qty', label: 'Qty', type: 'amount', field: 'quantity', options: [] },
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
