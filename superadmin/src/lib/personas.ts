/** The 9 in-scope personas (doc/superadmin_modules.md §2.2), alphabetical. */
export interface Persona {
  key: string;
  label: string;
}

export const PERSONAS: Persona[] = [
  { key: 'agriMarketSeller', label: 'Agri Market Seller' },
  { key: 'agriVyapari', label: 'Agri Vyapari' },
  { key: 'equipmentOwner', label: 'Equipment Owner' },
  { key: 'farmLandlord', label: 'Farm Landlord' },
  { key: 'farmer', label: 'Farmer' },
  { key: 'gurukulInstructor', label: 'Gurukul Instructor' },
  { key: 'milkVendor', label: 'Milk Vendor' },
  { key: 'transporter', label: 'Transporter' },
  { key: 'womenHub', label: 'Women Hub' },
];

export const personaLabel = (key: string): string | undefined =>
  PERSONAS.find((p) => p.key === key)?.label;

/** URL slug for a persona's module home (custom-built modules use kebab-case). */
const PERSONA_ROUTES: Record<string, string> = {
  agriMarketSeller: 'agri-market-seller',
  agriVyapari: 'agri-vyapari',
  equipmentOwner: 'equipment-owner',
  farmLandlord: 'farm-landlord',
  gurukulInstructor: 'gurukul-instructor',
  milkVendor: 'milk-vendor',
  womenHub: 'women-hub',
};

export const personaRoute = (key: string): string => PERSONA_ROUTES[key] ?? key;

export const personaKeyFromRoute = (slug: string): string =>
  Object.entries(PERSONA_ROUTES).find(([, route]) => route === slug)?.[0] ?? slug;

/** Personas with a live module in this build — navigation only lists these. */
export const BUILT_PERSONAS: Persona[] = PERSONAS.filter((p) =>
  [
    'agriMarketSeller',
    'agriVyapari',
    'equipmentOwner',
    'farmLandlord',
    'farmer',
    'gurukulInstructor',
    'milkVendor',
    'transporter',
  ].includes(p.key),
);
