export interface AuthUser {
  id?: string;
  name?: string;
  phone?: string;
  isAdmin?: boolean;
  adminRole?: string;
  status?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface SessionInfo {
  jti: string;
  userAgent?: string;
  ip?: string;
  createdAt?: string;
  lastActiveAt?: string;
  current?: boolean;
  [key: string]: unknown;
}

/* --- Module 02: Dashboard (Global KPIs) — envelope mirrors backend/app/routers/dashboard.py --- */

export interface DashboardWidget {
  error: string | null;
}

export interface PersonaCountItem {
  key: string;
  label: string;
  count: number;
}

export interface TrendDay {
  date: string; // YYYY-MM-DD
  count: number;
}

export interface DashboardKpis {
  generatedAt: string;
  trendWindow: { start: string; end: string; range: string };
  users: DashboardWidget & {
    total: number;
    newToday: number;
    newYesterday: number;
    delta: number;
  };
  personas: DashboardWidget & { items: PersonaCountItem[] };
  trend: DashboardWidget & { days: TrendDay[] };
  kyc: DashboardWidget & { pending: number; oldestWaiting: string | null };
  approvals: DashboardWidget & {
    items: { key: string; label: string; count: number }[];
    total: number;
    personaFiltered: boolean;
  };
  activity: DashboardWidget & {
    orders: number;
    bookings: number;
    trips: number;
    personaFiltered: boolean;
  };
  coins: DashboardWidget & { inCirculation: number };
}

export interface PersonaSummaryRow {
  key: string;
  label: string;
  route: string;
  totalUsers: number;
  sharePct: number;
  newInRange: number;
  activeInRange: number;
  kycVerified: number;
  kycVerifiedPct: number | null;
  unverifiedKyc: number;
  suspended: number;
  agriCoins: number;
}

export interface PersonasSummary {
  generatedAt: string;
  window: { start: string; end: string; range: string };
  totals: {
    personas: number;
    activePersonas: number;
    users: number;
    newInRange: number;
    activeInRange: number;
    kycVerified: number;
    kycVerifiedPct: number | null;
    agriCoins: number;
    pendingKycQueue: number | null;
  };
  personas: PersonaSummaryRow[];
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
  user: AuthUser;
}

const TOKEN_KEY = 'sa.accessToken';
const REFRESH_KEY = 'sa.refreshToken';

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function persistSession(accessToken: string, refreshToken: string): void {
  localStorage.setItem(TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  fieldErrors: Record<string, string>;
  raw: unknown;

  constructor(status: number, code: string, message: string, fieldErrors: Record<string, string>, raw: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.raw = raw;
  }
}

async function request<T>(method: string, path: string, opts: { json?: unknown; form?: FormData; headers?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const token = getAccessToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let body: string | FormData | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form !== undefined) {
    body = opts.form; // browser sets the multipart boundary
  }

  const res = await fetch(path, { method, headers, body });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const envelope = (data ?? {}) as { error?: { code?: string; message?: string; fieldErrors?: Record<string, string> } };
    const err = envelope.error ?? {};
    throw new ApiClientError(
      res.status,
      err.code ?? 'UNKNOWN',
      err.message ?? `Request failed (${res.status})`,
      err.fieldErrors ?? {},
      data,
    );
  }
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<LoginResponse>('POST', '/api/auth/login-email', { json: { email, password } }),

  me: () => request<AuthUser>('GET', '/api/auth/me'),

  refresh: (refreshToken: string) =>
    request<LoginResponse>('POST', '/api/auth/refresh', { json: { refreshToken } }),

  logout: (refreshToken: string) =>
    request<{ ok: boolean }>('POST', '/api/auth/logout', { json: { refreshToken } }),

  sessions: () => request<unknown>('GET', '/api/auth/sessions'),

  revokeSession: (jti: string, reason: string) =>
    request<{ ok: boolean }>('DELETE', `/api/auth/sessions/${encodeURIComponent(jti)}`, {
      headers: { 'X-Audit-Reason': reason },
    }),

  changePassword: (currentPassword: string, newPassword: string, reason?: string) =>
    request<{ ok: boolean }>('POST', '/api/auth/change-password', {
      json: { currentPassword, newPassword },
      headers: reason ? { 'X-Audit-Reason': reason } : {},
    }),

  recoveryEmail: () => request<{ email: string | null }>('GET', '/api/auth/recovery-email'),

  setRecoveryEmail: (email: string, currentPassword: string) =>
    request<{ ok: boolean; email: string }>('PUT', '/api/auth/recovery-email', {
      json: { email, currentPassword },
    }),

  dashboardKpis: (params: { dateRange?: string; personas?: string[]; from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.dateRange) qs.set('date_range', params.dateRange);
    if (params.personas && params.personas.length) qs.set('personas', params.personas.join(','));
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DashboardKpis>('GET', `/api/dashboard/kpis${suffix}`);
  },

  personasSummary: (params: { dateRange?: string; from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.dateRange) qs.set('date_range', params.dateRange);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PersonasSummary>('GET', `/api/personas/summary${suffix}`);
  },

  personaUsers: (personaKey: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: AdminUser[]; total: number; page?: number; totalPages?: number }>(
      'GET',
      `/api/personas/${encodeURIComponent(personaKey)}/users${suffix}`,
    );
  },

  logExport: (widget: string, format: 'csv' | 'json' | 'pdf', reason: string) =>
    request<{ ok: boolean }>('POST', '/api/dashboard/export', {
      json: { widget, format, reason },
    }),

  /* --- Module 03: Users & KYC --- */

  usersList: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: AdminUser[]; total: number; page?: number; totalPages?: number }>('GET', `/api/users${suffix}`);
  },

  usersStats: () => request<UsersStats>('GET', '/api/users/stats'),

  userDetail: (userId: string) =>
    request<{
      userId: string;
      profile: { data?: UserProfile; error: string | null };
      activity: { data?: UserActivitySummary; error: string | null };
      kyc: { data?: unknown; error: string | null };
      reviews: { data?: { data?: unknown[]; total?: number }; error: string | null };
    }>('GET', `/api/users/${encodeURIComponent(userId)}`),

  userSetStatus: (userId: string, action: 'suspend' | 'reactivate', reason: string) =>
    request<unknown>('POST', `/api/users/${encodeURIComponent(userId)}/status`, { json: { action, reason } }),

  userResetMpin: (userId: string, reason: string) =>
    request<{ tempMpin?: string }>('POST', `/api/users/${encodeURIComponent(userId)}/reset-mpin`, { json: { reason } }),

  userActivities: (userId: string, page = 1) =>
    request<{ activities?: UserActivityEntry[]; total?: number }>(
      'GET',
      `/api/users/${encodeURIComponent(userId)}/activities?page=${page}&limit=20`,
    ),

  userLogins: (userId: string, page = 1) =>
    request<{ logins?: UserLoginEntry[]; total?: number }>(
      'GET',
      `/api/users/${encodeURIComponent(userId)}/logins?page=${page}&limit=20`,
    ),

  userSessions: (userId: string) =>
    request<{ sessions?: UserSessionEntry[]; fcmTokens?: string[] }>(
      'GET',
      `/api/users/${encodeURIComponent(userId)}/sessions`,
    ),

  userAuditTrail: (userId: string, page = 1) =>
    request<{ auditTrail?: UserAuditEntry[]; total?: number }>(
      'GET',
      `/api/users/${encodeURIComponent(userId)}/audit-trail?page=${page}&limit=20`,
    ),

  userRevokeSessions: (userId: string, reason: string, sessionId = 'all') =>
    request<unknown>('POST', `/api/users/${encodeURIComponent(userId)}/sessions/revoke`, {
      json: { reason, session_id: sessionId },
    }),

  userCreate: (payload: {
    name: string;
    phone: string;
    persona: string;
    email?: string;
    state?: string;
    district?: string;
    status?: string;
    kyc_status?: string;
    reason: string;
  }) =>
    request<{ user: Record<string, unknown>; initialOtp: string | null; warning?: string | null }>(
      'POST',
      '/api/users',
      { json: payload },
    ),

  userUpdateProfile: (userId: string, payload: Record<string, string> & { reason: string }) =>
    request<unknown>('PATCH', `/api/users/${encodeURIComponent(userId)}/profile`, { json: payload }),

  userOverrideKyc: (userId: string, payload: { status: string; remarks?: string; document_id?: string; reason: string }) =>
    request<unknown>('PUT', `/api/users/${encodeURIComponent(userId)}/kyc`, { json: payload }),

  kycQueue: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: KycDoc[]; total: number }>('GET', `/api/kyc/queue${suffix}`);
  },

  kycVerify: (docId: string, comment?: string) =>
    request<unknown>('POST', `/api/kyc/${encodeURIComponent(docId)}/verify`, { json: { comment } }),

  kycReject: (docId: string, remark: string) =>
    request<unknown>('POST', `/api/kyc/${encodeURIComponent(docId)}/reject`, { json: { remark } }),

  /* --- Module 04.01: Agri Market Seller --- */

  amsOverview: () => request<AmsOverview>('GET', '/api/personas/agri-market-seller/overview'),

  amsProducts: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AmsProductsResponse>('GET', `/api/personas/agri-market-seller/products${suffix}`);
  },

  marketProducts: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: Record<string, unknown>[]; total: number }>('GET', `/api/marketplace/products${suffix}`);
  },

  marketOrders: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: Record<string, unknown>[]; total: number }>('GET', `/api/marketplace/orders${suffix}`);
  },

  amsShops: (search?: string) =>
    request<{ data: Record<string, unknown>[]; total: number }>(
      'GET',
      `/api/personas/agri-market-seller/shops${search ? `?search=${encodeURIComponent(search)}` : ''}`,
    ),

  amsList: (feature: 'enquiries' | 'quotations' | 'stock' | 'offers', search?: string) =>
    request<{ data: Record<string, unknown>[]; total: number }>(
      'GET',
      `/api/personas/agri-market-seller/${feature}${search ? `?search=${encodeURIComponent(search)}` : ''}`,
    ),
};

/* --- Module 03/04 entity shapes (upstream camelCase/snake_case mixed — normalized at render) --- */

export interface AdminUser {
  id: string;
  name?: string;
  full_name?: string;
  phone?: string;
  primaryProfile?: string;
  activeProfile?: string;
  linkedProfiles?: string[];
  kycStatus?: string;
  createdAt?: string;
  is_blocked?: boolean;
  status?: string;
  agriCoins?: number;
  [key: string]: unknown;
}

export interface UsersStats {
  total_users?: number;
  new_users_in_range?: number;
  blocked_accounts?: number;
  kyc_backlog?: number;
  kycVerifiedPct?: number | null;
  [key: string]: unknown;
}

export interface UserProfile {
  id: string;
  full_name?: string;
  phone?: string;
  email?: string | null;
  status?: string;
  is_blocked?: boolean;
  kyc_status?: string;
  created_at?: string;
  trust_score?: number;
  personas?: { role: string; is_active?: boolean }[];
  [key: string]: unknown;
}

export interface UserActivitySummary {
  userId?: string;
  lotsCount?: number;
  ordersCount?: number;
  tripsCount?: number;
  reviewsCount?: number;
  productsCount?: number;
  uploadsCount?: number;
  [key: string]: unknown;
}

/* Per-user activity / login / session / audit-trail entries (upstream shapes) */

export interface UserActivityEntry {
  id: string;
  timestamp: string;
  eventType: string;
  category?: string;
  resource?: string;
  ipAddress?: string;
  summary?: string;
  payload?: Record<string, unknown>;
}

export interface UserLoginEntry {
  id: string;
  timestamp: string;
  logoutAt?: string | null;
  durationMinutes?: number | null;
  sessionState?: 'active' | 'logged_out';
  ipAddress?: string;
  userAgent?: string;
  geoLocation?: string;
  device?: string;
  authMethod?: string;
  status?: string;
}

export interface UserSessionEntry {
  sessionId: string;
  device?: string;
  ipAddress?: string;
  lastActive?: string;
  isCurrent?: boolean;
}

export interface UserAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  adminName?: string;
  reason?: string;
  ipAddress?: string;
}

export interface KycDoc {
  docId?: string;
  id?: string;
  docType?: string;
  status?: string;
  submittedAt?: string;
  createdAt?: string;
  reviewer?: string;
  remark?: string;
  user?: { name?: string; phone?: string };
  images?: string[];
  [key: string]: unknown;
}

export interface AmsOverview {
  analytics: { data?: Record<string, unknown>; error: string | null };
  products: { total: number; recent: Record<string, unknown>[]; error: string | null };
  orders: { total: number; recent: Record<string, unknown>[]; error: string | null };
  kpis: {
    sellers?: number;
    gmv?: number;
    totalOrders?: number;
    aov?: number;
    returnRate?: number;
    monthlyGmv?: { month: string; amount: number }[];
    ordersByStatus?: Record<string, number>;
    topProducts?: { name?: string; quantity?: number; revenue?: number }[];
    topSellers?: { name?: string; revenue?: number }[];
  };
}

export interface AmsProductsResponse {
  data: Record<string, unknown>[];
  rows: Record<string, unknown>[];
  total: number;
  page: number;
  pageSize: number;
  kpis: {
    total: number;
    live: number;
    outOfStock: number;
    lowStock: number;
    avgPrice: number | null;
  };
  categories: string[];
}

/** Upstream session list shape varies; normalize to the fields the table needs.
 *  Real API returns {id, userId, device, createdAt, lastUsedAt}; older mocks used
 *  {jti, userAgent, ip, lastActiveAt, current}. We accept both. */
export function normalizeSessions(data: unknown): SessionInfo[] {
  const wrap = (data ?? {}) as { sessions?: unknown[]; data?: unknown[] };
  const raw = Array.isArray(data) ? data : (wrap.sessions ?? wrap.data ?? []);
  const browserUa = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return raw
    .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
    .map((s) => {
      const device = (s.device ?? s.userAgent ?? '') as string;
      return {
        ...s,
        jti: (s.jti ?? s.id ?? '') as string,
        userAgent: device || undefined,
        ip: (s.ip ?? undefined) as string | undefined,
        createdAt: s.createdAt as string | undefined,
        lastActiveAt: (s.lastActiveAt ?? s.lastUsedAt) as string | undefined,
        current: s.current === undefined ? browserUa !== '' && device === browserUa : (s.current as boolean),
      };
    })
    .filter((s) => s.jti !== '');
}

/* --- Operations engine — types mirror backend/app/routers/operations.py --- */

export interface OpsActionField {
  key: string;
  label: string;
  kind: string; // text | textarea | number | boolean
  required: boolean;
  placeholder: string;
}

export interface OpsAction {
  key: string;
  label: string;
  path: string; // upstream path template ({id}/{farmerId}/… placeholders)
  fields: OpsActionField[];
  confirm: boolean;
  tone: string;
  auditHeader?: boolean; // upstream requires an audit reason for this action
  creates: boolean; // no row target — the action creates something new
}

export interface OpsFeature {
  key: string;
  persona: string; // persona key or "platform"
  title: string;
  description: string;
  idKeys: string[];
  idTemplate?: string; // e.g. "{followerId}/{id}" — overrides idKeys
  columns: { key: string; label: string; kind: string }[];
  filters: { param: string; label: string; kind?: string; field?: string; options: { value: string; label: string }[] }[];
  search: boolean;
  actions: OpsAction[];
}

export interface OpsRows {
  rows: Record<string, unknown>[];
  total: number | null;
  page: number;
  pageSize: number;
}

export const opsApi = {
  catalog: () => request<{ features: OpsFeature[] }>('GET', '/api/operations/catalog'),

  rows: (feature: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<OpsRows>('GET', `/api/operations/${encodeURIComponent(feature)}/rows${suffix}`);
  },

  courseDetail: (courseId: string) =>
    request<CourseDetail>(
      'GET',
      `/api/operations/gurukul/course-detail?courseId=${encodeURIComponent(courseId)}`,
    ),

  certificateView: (certificateId: string) =>
    request<CertificateViewPayload>(
      'GET',
      `/api/operations/gurukul/certificate-view?certificateId=${encodeURIComponent(certificateId)}`,
    ),

  act: (
    feature: string,
    action: string,
    payload: { targetId?: string; fields?: Record<string, unknown>; reason?: string; pathParams?: Record<string, string> },
  ) =>
    request<unknown>('POST', `/api/operations/${encodeURIComponent(feature)}/${encodeURIComponent(action)}`, { json: payload }),
};

/* Per-course drill-down (Gurukul Courses tab): enrolled users + certificate state. */

export interface CourseDetailUser {
  enrollmentId: string;
  userId: string;
  learnerName: string;
  accountName: string;
  phone: string;
  village: string;
  district: string;
  state: string;
  enrolledAt: string;
  progressPercent: number;
  learningStatus: string;
  isCompleted: boolean;
  completedAt: string;
  certificateStatus: string; // none | awaiting_instructor | pending_admin | approved | rejected
  certificateId: string;
  certificateRequestedAt: string;
  certificateIssuedAt: string;
  certificateRejection?: { reason?: string } | null;
}

export interface CourseDetail {
  course: Record<string, unknown>;
  summary: Record<string, number>;
  users: CourseDetailUser[];
}

/* Certificate payload exactly as issued to the learner (public upstream download). */
export interface CertificateViewPayload {
  certificateId: string;
  recipientName: string;
  courseTitle: string;
  instructorName: string;
  issuedAt: string;
  institution: string;
  platform: string;
  certificateTitle: string;
  fingerprintSha256: string;
  verificationUrl: string;
  qrPayload: string;
  note?: string;
}

/* --- Module 04.02: Agri Vyapari — rows + KPIs from the gateway --- */

export interface VyapariViewData {
  kpis: Record<string, number | string | Record<string, number> | null>;
  rows: Record<string, unknown>[];
  total: number | null;
  page: number;
  pageSize: number;
  /** Present on tabbed views (e.g. Batches & Questions). */
  tabsData?: Record<string, { rows: Record<string, unknown>[]; total: number }>;
  metrics?: Record<string, unknown>;
  analysisTypes?: { value: string; label: string }[];
  cropOptions?: { value: string; label: string }[];
  gradeOptions?: { value: string; label: string }[];
  machineTypeOptions?: { value: string; label: string }[];
  vehicleTypeOptions?: { value: string; label: string }[];
  categoryOptions?: { value: string; label: string }[];
  [key: string]: unknown;
}

export const vyapariApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentRequirements: Record<string, unknown>[];
      recentSearches: Record<string, unknown>[];
      recentConnections: Record<string, unknown>[];
    }>('GET', '/api/personas/agri-vyapari/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/agri-vyapari/${encodeURIComponent(view)}${suffix}`);
  },
};

/* --- Module 04.03: Equipment Owner — rows + KPIs from the gateway --- */

export const equipmentOwnerApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentBookings: Record<string, unknown>[];
      recentEquipment: Record<string, unknown>[];
    }>('GET', '/api/personas/equipment-owner/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/equipment-owner/${encodeURIComponent(view)}${suffix}`);
  },
};

/* --- Modules 04.04/04.05: Farm Landlord & Farmer — rows + KPIs --- */

export const farmLandlordApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentListings: Record<string, unknown>[];
      recentRequests: Record<string, unknown>[];
    }>('GET', '/api/personas/farm-landlord/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/farm-landlord/${encodeURIComponent(view)}${suffix}`);
  },
};

export const farmerApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentLots: Record<string, unknown>[];
      recentTrips: Record<string, unknown>[];
    }>('GET', '/api/personas/farmer/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/farmer/${encodeURIComponent(view)}${suffix}`);
  },
};

/* --- Modules 04.06/04.07: Gurukul Instructor & Milk Vendor --- */

export const gurukulApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentCourses: Record<string, unknown>[];
      recentQuestions: Record<string, unknown>[];
    }>('GET', '/api/personas/gurukul-instructor/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/gurukul-instructor/${encodeURIComponent(view)}${suffix}`);
  },
};

export const milkVendorApi = {
  overview: () =>
    request<{
      kpis: Record<string, number>;
      recentBills: Record<string, unknown>[];
      recentClients: Record<string, unknown>[];
    }>('GET', '/api/personas/milk-vendor/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/milk-vendor/${encodeURIComponent(view)}${suffix}`);
  },
};

/* --- Modules 04.08/04.09: Transporter & Women Hub --- */

export const transporterApi = {
  overview: () =>
    request<{ kpis: Record<string, number>; recentBookings: Record<string, unknown>[] }>(
      'GET', '/api/personas/transporter/overview'),

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/transporter/${encodeURIComponent(view)}${suffix}`);
  },
};

export const womenHubApi = {
  overview: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{
      kpis: Record<string, number>;
      recentIncome: Record<string, unknown>[];
      recentGardens: Record<string, unknown>[];
      window?: { start: string | null; end: string | null; range: string };
    }>('GET', `/api/personas/women-hub/overview${suffix}`);
  },

  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/women-hub/${encodeURIComponent(view)}${suffix}`);
  },

  /** G18 — read-only businesses & enquiries directory. */
  businesses: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/women-hub/businesses${suffix}`);
  },
  businessDetail: (businessId: string) =>
    request<{ business: Record<string, unknown>; recentEnquiries: Record<string, unknown>[] }>(
      'GET',
      `/api/personas/women-hub/businesses/${encodeURIComponent(businessId)}`,
    ),
  enquiries: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/personas/women-hub/enquiries${suffix}`);
  },
};

/* --- Module 05: Common features (cross-persona views) --- */

export const commonApi = {
  view: (view: string, params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<VyapariViewData>('GET', `/api/common/${encodeURIComponent(view)}${suffix}`);
  },

  createScheme: (payload: Record<string, unknown>, reason: string) =>
    request<{ success: boolean; scheme: Record<string, unknown> }>('POST', '/api/common/government-schemes', {
      json: payload,
      headers: { 'X-Audit-Reason': reason },
    }),

  /** Publish a news item to the News hub of every persona. */
  createNews: (payload: Record<string, unknown>, reason: string) =>
    request<{ success: boolean; news: Record<string, unknown> }>('POST', '/api/common/agriculture-news', {
      json: payload,
      headers: { 'X-Audit-Reason': reason },
    }),

  /** Per-user AI decision log for the admin PDF report (05.04). */
  aiUserDecisions: (userId: string, params: { feature?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.feature) qs.set('feature', params.feature);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AiUserDecisionsResponse>(
      'GET',
      `/api/common/ai-analysis/users/${encodeURIComponent(userId)}/decisions${suffix}`,
    );
  },
};

export interface AiUserDecisionsResponse {
  user: { id: string; name: string; phone: string; personas: unknown };
  kpis: { total: number; runs30d: number; failures: number; avgConfidence: number | null; features: number };
  byFeature: { feature: string; runs: number; runs30d: number; failures: number; avgConfidence: number | null }[];
  rows: Record<string, unknown>[];
  total: number;
}

/* --- Module 06: Reports & Exports engine --- */

export interface ReportSource {
  key: string;
  group: string;
  label: string;
  persona?: string;
  tabs?: { key: string; label: string }[];
}

export interface ReportPreview {
  columns: string[];
  rows: Record<string, unknown>[];
  total: number;
  dateField: string | null;
}

export type ReportJob = {
  id: string;
  sourceKey: string;
  sourceLabel: string;
  format: string;
  status: 'queued' | 'running' | 'ready' | 'failed';
  rowCount: number | null;
  reason: string;
  createdAt: string;
  finishedAt?: string;
  error?: string;
} & Record<string, unknown>;

export const reportsApi = {
  sources: () => request<{ sources: ReportSource[]; prebuilt: { key: string; label: string }[] }>('GET', '/api/reports/sources'),

  preview: (payload: {
    sourceKey?: string;
    params?: Record<string, string>;
    tab?: string;
    dateFrom?: string;
    dateTo?: string;
    prebuilt?: string;
  }) => request<ReportPreview>('POST', '/api/reports/preview', { json: payload }),

  createJob: (payload: {
    sourceKey?: string;
    params?: Record<string, string>;
    tab?: string;
    dateFrom?: string;
    dateTo?: string;
    prebuilt?: string;
    format: 'csv' | 'json';
    reason: string;
    columns?: string[];
    email?: string;
  }) => request<{ job: ReportJob }>('POST', '/api/reports/jobs', { json: payload }),

  jobs: () => request<{ jobs: ReportJob[] }>('GET', '/api/reports/jobs'),

  removeJob: (id: string) => request<void>('DELETE', `/api/reports/jobs/${encodeURIComponent(id)}`),

  downloadUrl: (id: string) => `/api/reports/jobs/${encodeURIComponent(id)}/download`,
};

/* --- Peer-to-peer chat logs & moderation --- */

export interface ChatParty {
  id: string;
  name: string;
  phone: string;
  persona: string;
  personaLabel?: string;
  chatMutedUntil?: string | null;
  chatStrikes?: number;
  chatSuspended?: boolean;
}

export interface ChatRoom {
  id: string;
  kind: string;
  kindLabel?: string;
  crop: string;
  farmerParty: ChatParty;
  otherParty: ChatParty;
  hasFarmer: boolean;
  counterpartyPersona: string;
  lastMessageAt?: string | null;
  lastMessageText: string;
  sealed: boolean;
  sealedAt?: string | null;
  sealReason?: string;
  sealedByDispute?: string | null;
  createdAt: string;
  messageCount?: number;
  hasMutedParty?: boolean;
}

export interface ChatMessage {
  id: string;
  fromId: string;
  fromName: string;
  fromSide?: string;
  text?: string;
  imageUrl?: string | null;
  audioUrl?: string | null;
  createdAt: string;
  sender?: ChatParty;
}

export interface ChatRoomsResponse {
  rows: ChatRoom[];
  total: number;
  page: number;
  pageSize: number;
  kpis: { totalChats: number; activeChats: number; sealedChats: number; messagesTotal: number };
  personaOptions: { value: string; label: string }[];
}

export interface ChatMessagesResponse {
  room: ChatRoom;
  data: ChatMessage[];
  total: number;
  page: number;
  pageSize: number;
}

export const chatApi = {
  rooms: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<ChatRoomsResponse>('GET', `/api/chat/rooms${suffix}`);
  },

  messages: (roomId: string, params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<ChatMessagesResponse>('GET', `/api/chat/rooms/${encodeURIComponent(roomId)}/messages${suffix}`);
  },

  seal: (roomId: string, body: { sealed: boolean; reason: string }) =>
    request<ChatRoom>('POST', `/api/chat/rooms/${encodeURIComponent(roomId)}/seal`, { json: body }),

  mute: (userId: string, body: { hours: number; reason: string }) =>
    request<{ userId: string; chatMutedUntil: string | null }>('POST', `/api/chat/users/${encodeURIComponent(userId)}/mute`, { json: body }),

  unmute: (userId: string, body: { reason: string }) =>
    request<{ userId: string; chatMutedUntil: string | null }>('POST', `/api/chat/users/${encodeURIComponent(userId)}/unmute`, { json: body }),
};

/* --- Module 07: Audit Log (read-only) --- */

export type AuditEntry = {
  id: string;
  ts: string;
  source: 'console' | 'platform';
  operator: string;
  module: string;
  action: string;
  target: string;
  reason: string;
  ip: string;
  status: 'performed' | 'attempted';
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown> | null;
} & Record<string, unknown>;

export const auditApi = {
  entries: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ entries: AuditEntry[]; total: number; page: number; pageSize: number }>(
      'GET', `/api/audit/entries${suffix}`);
  },

  kpis: () => request<{
    kpis: {
      actions24h: number;
      actions30d: number;
      byOperator: Record<string, number>;
      byModule: Record<string, number>;
      attempted: number;
      exports30d: number;
      total: number;
    };
  }>('GET', '/api/audit/kpis'),

  exportUrl: (params: Record<string, string>, reason: string, format: 'csv' | 'json') => {
    const qs = new URLSearchParams({ format, reason, ...params });
    return `/api/audit/export?${qs.toString()}`;
  },
};

/* --- Persona activity notifications (superadmin alert bell + popups) --- */

export interface ActivityEvent {
  id: string;
  ts: string;
  persona: string;
  personaLabel: string;
  kind: string;
  actorId: string;
  actorName: string;
  title: string;
  detail: string;
  status: string;
  link: string;
  needsAction: boolean;
}

export interface ActivityFeedResponse {
  data: ActivityEvent[];
  total: number;
  serverTime: string;
}

export const notificationsApi = {
  activity: (limit = 80) =>
    request<ActivityFeedResponse>('GET', `/api/notifications/activity?limit=${limit}`),
};
