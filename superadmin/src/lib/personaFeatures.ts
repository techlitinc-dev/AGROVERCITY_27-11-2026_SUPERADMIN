export interface PersonaFeatureLink {
  to: string;
  label: string;
}

/** Persona-specific feature views, matching App.tsx routes and the module docs. */
export const PERSONA_FEATURES: Record<string, PersonaFeatureLink[]> = {
  agriMarketSeller: [
    { to: 'chats', label: 'Chats' },
    { to: 'enquiries', label: 'Enquiry Management' },
    { to: 'products', label: 'My Products' },
    { to: 'offers', label: 'Offers & Discounts' },
    { to: 'orders', label: 'Orders Received' },
    { to: 'quotations', label: 'Quotation Management' },
    { to: 'shops', label: 'Shop Profile' },
    { to: 'stock', label: 'Stock Management' },
  ],
  agriVyapari: [
    { to: 'chats', label: 'Chats' },
    { to: 'find-produce', label: 'Find Produce' },
    { to: 'mandi-prices', label: 'Mandi Prices' },
    { to: 'connections', label: 'My Connections' },
    { to: 'requirements', label: 'Post Requirement' },
  ],
  equipmentOwner: [
    { to: 'chats', label: 'Chats' },
    { to: 'booking-requests', label: 'Booking Requests' },
    { to: 'schedule', label: 'Equipment Schedule' },
    { to: 'equipment', label: 'My Equipment' },
    { to: 'progress', label: 'Progress Status' },
  ],
  farmLandlord: [
    { to: 'chats', label: 'Chats' },
    { to: 'connections', label: 'My Connections' },
    { to: 'land-requests', label: 'Post Land Request' },
    { to: 'requirement-requests', label: 'Requirement Requests' },
  ],
  farmer: [
    { to: 'ai-crop-plan', label: 'AI Crop Plan' },
    { to: 'ai-doctor', label: 'AI Doctor' },
    { to: 'book-vehicle', label: 'Book Vehicle' },
    { to: 'chats', label: 'Farmer Chats' },
    { to: 'mandi-prices', label: 'Mandi Prices' },
    { to: 'connections', label: 'My Connections' },
    { to: 'crops', label: 'My Crops' },
    { to: 'produce', label: 'My Produce' },
    { to: 'rent-land', label: 'Rent Land' },
    { to: 'rent-machinery', label: 'Rent Machinery' },
    { to: 'vyapari-requirements', label: 'Vyapari Requirements' },
  ],
  gurukulInstructor: [
    { to: 'chats', label: 'Chats' },
    { to: 'academic-studio', label: 'Academic Studio' },
    { to: 'batches-questions', label: 'Batches & Questions' },
    { to: 'course-builder', label: 'Course Builder' },
  ],
  milkVendor: [
    { to: 'chats', label: 'Chats' },
    { to: 'bills-payments', label: 'Bills & Payments' },
    { to: 'clients', label: 'Clients' },
    { to: 'customer-passbook', label: 'Customer Passbook' },
    { to: 'delivery-analytics', label: 'Delivery Analytics' },
    { to: 'milk-rates', label: 'Milk and Rates' },
    { to: 'monthly-billing', label: 'Monthly Billing and Pay' },
    { to: 'punch-sheet', label: 'Punch Sheet' },
    { to: 'todays-schedule', label: 'Today\'s Schedule' },
  ],
  transporter: [
    { to: 'chats', label: 'Chats' },
    { to: 'bilty', label: 'Bilty' },
    { to: 'booking-requests', label: 'Booking Requests' },
    { to: 'load-board', label: 'Load Board' },
    { to: 'live-trips', label: 'Live Trips' },
    { to: 'connections', label: 'My Connections' },
    { to: 'trip-pnl', label: 'Trip P&L' },
    { to: 'vehicles-drivers', label: 'Vehicles and Drivers' },
  ],
  womenHub: [
    { to: 'chats', label: 'Chats' },
    { to: 'businesses', label: 'Businesses Directory' },
    { to: 'enquiries', label: 'Enquiries Directory' },
    { to: 'home-enterprise-income', label: 'Home Enterprise Income' },
    { to: 'kitchen-garden-planner', label: 'Kitchen Garden Planner' },
    { to: 'business-management', label: 'My Business & Management' },
  ],
};
