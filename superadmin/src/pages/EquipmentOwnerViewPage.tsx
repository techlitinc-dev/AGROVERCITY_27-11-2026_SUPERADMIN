import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { equipmentOwnerApi } from '../lib/api';

/* Doc-defined view configurations (doc/04-personas/04-03-equipment-owner.md). */
export const EQUIPMENT_OWNER_VIEWS: Record<string, ModuleViewConfig> = {
  'booking-requests': {
    title: 'Booking Request',
    description: 'Booking requests from farmers — approve/decline, correct details, or force-cancel (fraud/dispute cases).',
    opsFeature: 'equipment_owner_bookings',
    kpis: [
      { key: 'pending', label: 'Pending' },
      { key: 'accepted', label: 'Accepted' },
      { key: 'declined', label: 'Declined' },
      { key: 'expired', label: 'Expired' },
    ],
    columns: [
      { key: 'id', label: 'Request ID', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'equipmentName', label: 'Equipment', kind: 'text' },
      { key: 'date', label: 'Slot date', kind: 'date' },
      { key: 'slotName', label: 'Slot', kind: 'text' },
      { key: 'rentRupees', label: 'Rent', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { equipment: 'equipmentOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'accepted', label: 'Accepted' }, { value: 'rejected', label: 'Declined' }, { value: 'cancelled', label: 'Cancelled' }] },
      { param: 'equipment', label: 'Equipment', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'rent', label: 'Rent (₹)', type: 'amount', field: 'rentRupees', options: [] },
    ],
  },
  schedule: {
    title: 'Equipment Schedule',
    description: 'Per-unit schedule board — current booking, next booking, and 30-day utilization. Read-only.',
    kpis: [
      { key: 'unitsBookedToday', label: 'Units booked today' },
      { key: 'utilizationPct', label: 'Utilization %' },
      { key: 'idleUnits', label: 'Idle units' },
      { key: 'upcomingReturns', label: 'Upcoming bookings' },
    ],
    columns: [
      { key: 'name', label: 'Equipment', kind: 'text' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: 'ownerId', label: 'Owner', kind: 'text' },
      { key: 'currentBooking', label: 'Current booking', kind: 'booking' },
      { key: 'nextBooking', label: 'Next booking', kind: 'booking' },
      { key: 'utilizationPct', label: 'Utilization (30d)', kind: 'pctbar' },
    ],
    dynamicFilterOptions: { type: 'typeOptions' },
    filters: [
      { param: 'type', label: 'Type', options: [] },
      { param: 'util', label: 'Utilization %', type: 'amount', field: 'utilizationPct', options: [] },
    ],
  },
  equipment: {
    title: 'My Equipment',
    description: 'Equipment listings — add, edit, approve/verify, or suspend/reject listings (reasons mandatory).',
    opsFeature: 'equipment_owner_equipment',
    kpis: [
      { key: 'listed', label: 'Listed' },
      { key: 'live', label: 'Live' },
      { key: 'pendingApproval', label: 'Pending approval' },
      { key: 'suspended', label: 'Suspended' },
    ],
    columns: [
      { key: 'name', label: 'Equipment', kind: 'text' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: '_user', label: 'Owner', kind: 'farmer' },
      { key: 'location', label: 'Location', kind: 'text' },
      { key: 'hourlyRate', label: 'Rate/hr', kind: 'money' },
      { key: 'docStatus', label: 'Status', kind: 'badge' },
      { key: 'active', label: 'Active', kind: 'badge' },
    ],
    dynamicFilterOptions: { type: 'typeOptions', location: 'locationOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'verified', label: 'Live/verified' }, { value: 'pending', label: 'Pending approval' }, { value: 'suspended', label: 'Suspended' }, { value: 'rejected', label: 'Rejected' }] },
      { param: 'type', label: 'Type', options: [] },
      { param: 'location', label: 'Location', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'rate', label: 'Rate/hr (₹)', type: 'amount', field: 'hourlyRate', options: [] },
    ],
  },
  progress: {
    title: 'Progress Status',
    description: 'Work progress on bookings — in-progress, delayed, and completed with average completion time.',
    opsFeature: 'equipment_owner_bookings',
    kpis: [
      { key: 'inProgress', label: 'In progress' },
      { key: 'delayed', label: 'Delayed' },
      { key: 'completed30d', label: 'Completed (30d)' },
      { key: 'avgCompletionHours', label: 'Avg completion (hrs)' },
    ],
    columns: [
      { key: 'id', label: 'Booking ID', kind: 'text' },
      { key: 'equipmentName', label: 'Equipment', kind: 'text' },
      { key: '_user', label: 'Farmer', kind: 'farmer' },
      { key: 'date', label: 'Start date', kind: 'date' },
      { key: 'slotName', label: 'Expected end', kind: 'text' },
      { key: 'progressPct', label: 'Progress', kind: 'pctbar' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { equipment: 'equipmentOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'accepted', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'delayed', label: 'Delayed' }] },
      { param: 'equipment', label: 'Equipment', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'progress', label: 'Progress %', type: 'amount', field: 'progressPct', options: [] },
    ],
  },
};

export default function EquipmentOwnerViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Equipment Owner"
      basePath="/personas/equipment-owner"
      views={EQUIPMENT_OWNER_VIEWS}
      fetcher={equipmentOwnerApi.view}
    />
  );
}
