import {
  api,
  equipmentOwnerApi,
  farmLandlordApi,
  farmerApi,
  gurukulApi,
  milkVendorApi,
  transporterApi,
  vyapariApi,
  womenHubApi,
  type VyapariViewData,
} from './api';
import type { Column } from '../components/DataTable';
import type { FilterDef, Row } from './tableCells';
import type { ModuleViewColumn, ModuleViewConfig } from '../pages/ModuleViewPage';
import { AMS_CONFIGS } from '../pages/PersonaFeaturePage';
import { VYAPARI_VIEWS } from '../pages/VyapariViewPage';
import { EQUIPMENT_OWNER_VIEWS } from '../pages/EquipmentOwnerViewPage';
import { LANDLORD_VIEWS } from '../pages/FarmLandlordViewPage';
import { FARMER_VIEWS } from '../pages/FarmerViewPage';
import { GURUKUL_VIEWS } from '../pages/GurukulViewPage';
import { MILK_VIEWS } from '../pages/MilkVendorViewPage';
import { TRANSPORTER_VIEWS } from '../pages/TransporterViewPage';
import { WOMEN_VIEWS } from '../pages/WomenHubViewPage';

export interface ExplorerTab {
  key: string;
  label: string;
  columns: ModuleViewColumn[];
}

export interface ExplorerTable {
  key: string;
  label: string;
  description?: string;
  basePath: string;
  fullPath: string;
  kpis?: { key: string; label: string }[];
  columns: ModuleViewColumn[];
  customColumns?: Column<Row>[];
  tabs?: ExplorerTab[];
  filters?: FilterDef[];
  dynamicFilterOptions?: Record<string, string>;
  serverPaginated?: boolean;
  exportName: string;
  fetcher: (params: Record<string, string | number | undefined>) => Promise<VyapariViewData>;
}

export interface PersonaTableSet {
  personaKey: string;
  basePath: string;
  tables: ExplorerTable[];
}

const fromModuleViews = (
  basePath: string,
  views: Record<string, ModuleViewConfig>,
  fetcher: (view: string, params: Record<string, string | number | undefined>) => Promise<VyapariViewData>,
  order: string[],
): ExplorerTable[] =>
  order
    .filter((key) => Boolean(views[key]))
    .map((key) => {
      const v = views[key];
      return {
        key,
        label: v.title,
        description: v.description,
        basePath,
        fullPath: `${basePath}/${key}`,
        kpis: v.kpis,
        columns: v.columns,
        tabs: v.tabs?.map((t) => ({ key: t.key, label: t.label, columns: t.columns })),
        filters: v.filters,
        dynamicFilterOptions: v.dynamicFilterOptions,
        exportName: `${basePath.replace(/\//g, '_')}_${key}`,
        fetcher: (params) => fetcher(key, params),
      };
    });

const amsTable = (key: string): ExplorerTable => {
  const cfg = AMS_CONFIGS[key];
  return {
    key,
    label: cfg.title,
    description: cfg.description,
    basePath: '/personas/agri-market-seller',
    fullPath: `/personas/agri-market-seller/${key}`,
    columns: cfg.columns.map((c) => ({ key: c.key, label: c.label, kind: 'custom' })),
    customColumns: cfg.columns,
    filters: cfg.filters
      ?.filter((f) => !f.type || f.type === 'select')
      .map((f) => ({ param: f.key, label: f.label, options: f.options ?? [] })),
    dynamicFilterOptions: cfg.dynamicFilterOptions ? { category: 'categoryOptions' } : undefined,
    serverPaginated: cfg.paginated,
    exportName: cfg.exportName,
    fetcher: async (params) => {
      if (!cfg.fetcher) return { kpis: {}, rows: [], total: 0, page: 1, pageSize: 20 };
      const res = await cfg.fetcher(params as Record<string, string | undefined>);
      return {
        kpis: (res.kpis ?? {}) as VyapariViewData['kpis'],
        rows: res.data as Row[],
        total: res.total,
        page: Number(params.page ?? 1),
        pageSize: Number(params.pageSize ?? 20),
        categoryOptions: (res.categories ?? []).map((c) => ({ value: c, label: c })),
      };
    },
  };
};

export const PERSONA_TABLES: Record<string, PersonaTableSet> = {
  farmer: {
    personaKey: 'farmer',
    basePath: '/personas/farmer',
    tables: fromModuleViews('/personas/farmer', FARMER_VIEWS, farmerApi.view, [
      'crops', 'produce', 'rent-machinery', 'book-vehicle', 'ai-crop-plan', 'ai-doctor',
      'rent-land', 'vyapari-requirements', 'connections', 'mandi-prices',
    ]),
  },
  agriMarketSeller: {
    personaKey: 'agriMarketSeller',
    basePath: '/personas/agri-market-seller',
    tables: ['products', 'orders', 'shops', 'enquiries', 'quotations', 'stock', 'offers'].map(amsTable),
  },
  transporter: {
    personaKey: 'transporter',
    basePath: '/personas/transporter',
    tables: fromModuleViews('/personas/transporter', TRANSPORTER_VIEWS, transporterApi.view, [
      'vehicles-drivers', 'booking-requests', 'live-trips', 'bilty', 'load-board', 'trip-pnl', 'connections',
    ]),
  },
  agriVyapari: {
    personaKey: 'agriVyapari',
    basePath: '/personas/agri-vyapari',
    tables: fromModuleViews('/personas/agri-vyapari', VYAPARI_VIEWS, vyapariApi.view, [
      'find-produce', 'requirements', 'connections', 'mandi-prices',
    ]),
  },
  equipmentOwner: {
    personaKey: 'equipmentOwner',
    basePath: '/personas/equipment-owner',
    tables: fromModuleViews('/personas/equipment-owner', EQUIPMENT_OWNER_VIEWS, equipmentOwnerApi.view, [
      'equipment', 'booking-requests', 'schedule', 'progress',
    ]),
  },
  farmLandlord: {
    personaKey: 'farmLandlord',
    basePath: '/personas/farm-landlord',
    tables: fromModuleViews('/personas/farm-landlord', LANDLORD_VIEWS, farmLandlordApi.view, [
      'land-requests', 'requirement-requests', 'connections',
    ]),
  },
  gurukulInstructor: {
    personaKey: 'gurukulInstructor',
    basePath: '/personas/gurukul-instructor',
    tables: fromModuleViews('/personas/gurukul-instructor', GURUKUL_VIEWS, gurukulApi.view, [
      'course-builder', 'batches-questions', 'academic-studio',
    ]),
  },
  milkVendor: {
    personaKey: 'milkVendor',
    basePath: '/personas/milk-vendor',
    tables: fromModuleViews('/personas/milk-vendor', MILK_VIEWS, milkVendorApi.view, [
      'clients', 'todays-schedule', 'punch-sheet', 'bills-payments', 'monthly-billing',
      'customer-passbook', 'milk-rates', 'delivery-analytics',
    ]),
  },
  womenHub: {
    personaKey: 'womenHub',
    basePath: '/personas/women-hub',
    tables: [
      ...fromModuleViews('/personas/women-hub', WOMEN_VIEWS, womenHubApi.view, [
        'home-enterprise-income', 'kitchen-garden-planner', 'business-management',
      ]),
      {
        key: 'businesses',
        label: 'Businesses Directory',
        description: 'Women-hub businesses with owner, category, location and status.',
        basePath: '/personas/women-hub',
        fullPath: '/personas/women-hub/businesses',
        filters: [
          { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }] },
          { param: 'date_from', label: 'From date', type: 'date', options: [] },
          { param: 'date_to', label: 'To date', type: 'date', options: [] },
        ],
        columns: [
          { key: 'name', label: 'Business', kind: 'entity' },
          { key: 'ownerName', label: 'Owner', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'badge' },
          { key: 'location', label: 'Location', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'badge' },
          { key: 'productCount', label: 'Products', kind: 'num' },
          { key: 'enquiryCount', label: 'Enquiries', kind: 'num' },
          { key: 'createdAt', label: 'Created', kind: 'date' },
        ],
        exportName: 'women_hub_businesses',
        fetcher: (params) => womenHubApi.businesses(params),
      },
      {
        key: 'enquiries',
        label: 'Enquiries Directory',
        description: 'Enquiries sent to women-hub businesses.',
        basePath: '/personas/women-hub',
        fullPath: '/personas/women-hub/enquiries',
        filters: [
          { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'responded', label: 'Responded' }] },
          { param: 'date_from', label: 'From date', type: 'date', options: [] },
          { param: 'date_to', label: 'To date', type: 'date', options: [] },
        ],
        columns: [
          { key: 'businessName', label: 'Business', kind: 'text' },
          { key: 'fromName', label: 'Enquirer', kind: 'text' },
          { key: 'productName', label: 'Product', kind: 'text' },
          { key: 'message', label: 'Message', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'badge' },
          { key: 'response', label: 'Response', kind: 'text' },
          { key: 'createdAt', label: 'Received', kind: 'date' },
        ],
        exportName: 'women_hub_enquiries',
        fetcher: (params) => womenHubApi.enquiries(params),
      },
    ],
  },
};

export const PERSONA_USER_COLUMNS: ModuleViewColumn[] = [
  { key: 'name', label: 'User', kind: 'entity' },
  { key: 'phone', label: 'Mobile', kind: 'text' },
  { key: 'primaryProfile', label: 'Primary persona', kind: 'badge' },
  { key: 'kycStatus', label: 'KYC status', kind: 'badge' },
  { key: 'status', label: 'Account status', kind: 'badge' },
  { key: 'state', label: 'State', kind: 'text' },
  { key: 'district', label: 'District', kind: 'text' },
  { key: 'agriCoins', label: 'AgriCoins', kind: 'num' },
  { key: 'createdAt', label: 'Joined on', kind: 'date' },
];

export const fetchPersonaUsers = (personaKey: string) => (params: Record<string, string | number | undefined>) =>
  api.personaUsers(personaKey, params).then((res) => ({
    kpis: {},
    rows: res.data as unknown as Row[],
    total: res.total,
    page: Number(params.page ?? 1),
    pageSize: Number(params.pageSize ?? 25),
  }));
