import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { transporterApi } from '../lib/api';

const BOOKING_COLS: ModuleViewConfig['columns'] = [
  { key: 'id', label: 'Request ID', kind: 'text' },
  { key: 'createdAt', label: 'Date', kind: 'date' },
  { key: 'userId', label: 'Farmer', kind: 'text' },
  { key: 'vehicleNo', label: 'Vehicle', kind: 'text' },
  { key: '_route', label: 'Route', kind: 'route' },
  { key: 'fare', label: 'Fare', kind: 'money' },
  { key: 'status', label: 'Status', kind: 'badge' },
];

const BOOKING_KPIS: ModuleViewConfig['kpis'] = [
  { key: 'pending', label: 'Pending' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'declined', label: 'Declined' },
  { key: 'expired', label: 'Expired' },
];

const STATUS_FILTERS: ModuleViewConfig['filters'] = [
  { param: 'status', label: 'Status', options: [{ value: 'requested', label: 'Requested' }, { value: 'accepted', label: 'Accepted' }, { value: 'enRoute', label: 'In transit' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }] },
  { param: 'date_from', label: 'From date', type: 'date', options: [] },
  { param: 'date_to', label: 'To date', type: 'date', options: [] },
  { param: 'fare', label: 'Fare (₹)', type: 'amount', field: 'fare', options: [] },
];

export const TRANSPORTER_VIEWS: Record<string, ModuleViewConfig> = {
  bilty: {
    title: 'Bilty',
    description: 'Digital bilty records derived from trip bookings (LR no., consignor → consignee). Read-only — legal receipts.',
    kpis: [
      { key: 'issued30d', label: 'Bilty issued (30d)' },
      { key: 'pendingAck', label: 'Pending acknowledgement' },
      { key: 'disputed', label: 'Disputed' },
    ],
    columns: [
      { key: 'biltyNo', label: 'Bilty no', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'transporterId', label: 'Transporter', kind: 'text' },
      { key: '_route', label: 'Consignor → consignee', kind: 'route' },
      { key: 'goods', label: 'Goods', kind: 'text' },
      { key: 'fare', label: 'Freight', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Ack', options: [{ value: 'acknowledged', label: 'Acknowledged' }, { value: 'pending', label: 'Pending' }, { value: 'disputed', label: 'Disputed' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'freight', label: 'Freight (₹)', type: 'amount', field: 'fare', options: [] },
    ],
  },
  'booking-requests': {
    title: 'Booking Requests',
    description: 'Trip booking requests from farmers — update status or force-cancel (audited, reason mandatory).',
    opsFeature: 'transport_bookings',
    kpis: BOOKING_KPIS,
    columns: BOOKING_COLS,
    filters: STATUS_FILTERS,
  },
  'load-board': {
    title: 'Load Board',
    description: 'Loads posted to the board — moderate status (audited).',
    opsFeature: 'transporter_load_board',
    kpis: [
      { key: 'posted', label: 'Loads posted' },
      { key: 'matched', label: 'Matched' },
      { key: 'fulfilled', label: 'Fulfilled' },
      { key: 'avgMatchTime', label: 'Avg match time' },
    ],
    columns: [
      { key: 'id', label: 'Load ID', kind: 'text' },
      { key: 'posterId', label: 'Poster', kind: 'text' },
      { key: 'goods', label: 'Goods', kind: 'text' },
      { key: 'targetFare', label: 'Budget', kind: 'money' },
      { key: 'pickupDate', label: 'Pickup', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { goods: 'goodsOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'matched', label: 'Matched' }, { value: 'fulfilled', label: 'Fulfilled' }, { value: 'expired', label: 'Expired' }] },
      { param: 'goods', label: 'Goods', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'budget', label: 'Budget (₹)', type: 'amount', field: 'targetFare', options: [] },
    ],
  },
  'live-trips': {
    title: 'Live Trips',
    description: 'Trips in progress — auto-refreshes every 60 seconds.',
    liveMs: 60_000,
    opsFeature: 'transport_bookings',
    kpis: [
      { key: 'liveNow', label: 'Live now' },
      { key: 'delayed', label: 'Delayed' },
      { key: 'completedToday', label: 'Completed today' },
      { key: 'avgTripHours', label: 'Avg trip time (hrs)' },
    ],
    columns: [
      { key: 'id', label: 'Trip ID', kind: 'text' },
      { key: 'startedAt', label: 'Started', kind: 'date' },
      { key: 'transporterId', label: 'Transporter', kind: 'text' },
      { key: 'vehicleNo', label: 'Vehicle', kind: 'text' },
      { key: '_route', label: 'Route', kind: 'route' },
      { key: 'progressPct', label: 'Progress', kind: 'pctbar' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'liveOnly', label: 'View', options: [{ value: 'true', label: 'Live only' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'progress', label: 'Progress %', type: 'amount', field: 'progressPct', options: [] },
    ],
  },
  connections: {
    title: 'My Connections',
    description: 'Transporter follow relationships — remove invalid connections.',
    opsFeature: 'vyapari_connections',
    kpis: [
      { key: 'total', label: 'Total connections' },
      { key: 'new30d', label: 'New (30d)' },
    ],
    columns: [
      { key: 'followerName', label: 'Transporter', kind: 'text' },
      { key: 'followerPersona', label: 'Persona', kind: 'badge' },
      { key: 'targetName', label: 'Counterpart', kind: 'text' },
      { key: 'targetPersona', label: 'CP persona', kind: 'badge' },
      { key: 'connectedAt', label: 'Connected', kind: 'date' },
    ],
    filters: [
      { param: 'persona', label: 'Counterpart', options: [{ value: 'farmer', label: 'Farmer' }, { value: 'broker', label: 'Vyapari' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
  },
  'trip-pnl': {
    title: 'Trip P&L',
    description: 'Per-trip profit & loss — freight minus expenses (diesel/tolls/driver).',
    kpis: [
      { key: 'trips30d', label: 'Trips with P&L (30d)' },
      { key: 'profitablePct', label: 'Profitable %' },
      { key: 'totalFreight', label: 'Total freight' },
      { key: 'totalExpense', label: 'Total expense' },
    ],
    columns: [
      { key: 'id', label: 'Trip ID', kind: 'text' },
      { key: 'transporterId', label: 'Transporter', kind: 'text' },
      { key: 'fare', label: 'Freight', kind: 'money' },
      { key: 'expenseTotalRupees', label: 'Expenses', kind: 'money' },
      { key: 'profitRupees', label: 'Profit/Loss', kind: 'money' },
      { key: 'marginPct', label: 'Margin %', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'sign', label: 'Margin', options: [{ value: 'profit', label: 'Profitable' }, { value: 'loss', label: 'Loss-making' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'freight', label: 'Freight (₹)', type: 'amount', field: 'fare', options: [] },
      { param: 'expense', label: 'Expenses (₹)', type: 'amount', field: 'expenseTotalRupees', options: [] },
      { param: 'margin', label: 'Margin %', type: 'amount', field: 'marginPct', options: [] },
    ],
  },
  'vehicles-drivers': {
    title: 'Vehicles and Drivers',
    description: 'Full fleet vehicle registry (owner, driver, permit, pricing, documents, availability) and team/vehicle-listed drivers.',
    opsFeature: 'transporter_vehicles',
    liveMs: 15000,
    minWidth: 1350,
    kpis: [
      { key: 'vehicles', label: 'Vehicles' },
      { key: 'drivers', label: 'Drivers' },
      { key: 'verifiedPairs', label: 'Verified pairs' },
      { key: 'pendingApproval', label: 'Pending approval' },
    ],
    columns: [],
    tabs: [
      {
        key: 'vehicles',
        label: 'Vehicles',
        opsFeature: 'transporter_vehicles',
        columns: [
          { key: 'vehicleNo', label: 'Vehicle no', kind: 'entity' },
          { key: 'type', label: 'Type', kind: 'text' },
          { key: 'capacityTonnes', label: 'Capacity (t)', kind: 'num' },
          { key: '_user', label: 'Transporter / Owner', kind: 'farmer' },
          { key: 'permitLabel', label: 'Permit', kind: 'text' },
          { key: 'pricingLabel', label: 'Rate', kind: 'text' },
          { key: 'assignedDriverName', label: 'Driver on vehicle', kind: 'driverContact' },
          { key: 'rcDocUrl', label: 'RC doc', kind: 'link' },
          { key: 'insuranceDocUrl', label: 'Insurance doc', kind: 'link' },
          { key: 'insuranceExpiry', label: 'Insurance exp', kind: 'date' },
          { key: 'pucExpiry', label: 'PUC exp', kind: 'date' },
          { key: 'fitnessExpiry', label: 'Fitness exp', kind: 'date' },
          { key: 'availableNow', label: 'Availability', kind: 'boolAvail' },
          { key: 'docStatus', label: 'Verification', kind: 'badge' },
          { key: 'createdAt', label: 'Registered on', kind: 'date' },
        ],
      },
      {
        key: 'drivers',
        label: 'Drivers',
        opsFeature: 'transporter_drivers',
        columns: [
          { key: 'name', label: 'Driver', kind: 'entity' },
          { key: 'phone', label: 'Mobile', kind: 'text' },
          { key: 'licenceNo', label: 'Licence no', kind: 'text' },
          { key: '_user', label: 'Transporter / Fleet owner', kind: 'farmer' },
          { key: 'assignedVehiclesLabel', label: 'Assigned vehicles', kind: 'text' },
          { key: 'source', label: 'Source', kind: 'driverSource' },
          { key: 'status', label: 'Status', kind: 'badge' },
          { key: 'createdAt', label: 'Added on', kind: 'date' },
        ],
      },
    ],
    dynamicFilterOptions: { vehicleType: 'vehicleTypeOptions' },
    filters: [
      { param: 'status', label: 'Verification', options: [{ value: 'verified', label: 'Verified' }, { value: 'pending', label: 'Pending approval' }, { value: 'rejected', label: 'Rejected' }, { value: 'suspended', label: 'Suspended' }] },
      { param: 'vehicleType', label: 'Vehicle type', options: [] },
      { param: 'availability', label: 'Availability', options: [{ value: 'available', label: 'Available now' }, { value: 'unavailable', label: 'Not available' }, { value: 'suspended', label: 'Suspended' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
  },
};

export default function TransporterViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Transporter"
      basePath="/personas/transporter"
      views={TRANSPORTER_VIEWS}
      fetcher={transporterApi.view}
    />
  );
}
