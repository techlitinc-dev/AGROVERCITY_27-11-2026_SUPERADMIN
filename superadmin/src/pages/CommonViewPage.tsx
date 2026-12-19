import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { commonApi, type VyapariViewData } from '../lib/api';
import { aiAnalysisReportPdf } from '../lib/pdf';

/** Human-readable filter notes for the PDF header ("Filters: …" line). */
const aiFilterNotes = (filters: Record<string, string>, data: VyapariViewData): string[] => {
  const notes: string[] = [];
  if (filters.module) {
    const opt = data.analysisTypes?.find((t) => t.value === filters.module);
    notes.push(`Type: ${opt?.label ?? filters.module.replace(/_/g, ' ')}`);
  }
  if (filters.failed === 'true') notes.push('Status: failed only');
  if (filters.failed === 'false') notes.push('Status: succeeded only');
  return notes.length ? [`Filters: ${notes.join(' · ')}`] : [];
};

const COMMON_VIEWS: Record<string, ModuleViewConfig> = {
  'ads-promotions': {
    title: 'Ads & Promotions',
    description: 'Cross-persona ad campaigns — status and performance. Pause/resume with a mandatory reason (audited).',
    opsFeature: 'ads_campaigns',
    kpis: [
      { key: 'activeCampaigns', label: 'Active campaigns' },
      { key: 'impressions30d', label: 'Impressions (30d)' },
      { key: 'clicks30d', label: 'Clicks (30d)' },
      { key: 'ctrPct', label: 'CTR %' },
      { key: 'spend30d', label: 'Spend collected (30d)' },
    ],
    columns: [
      { key: 'headline', label: 'Campaign', kind: 'text' },
      { key: 'advertiserName', label: 'Advertiser', kind: 'text' },
      { key: 'advertiserPersona', label: 'Persona', kind: 'badge' },
      { key: 'targetType', label: 'Type', kind: 'badge' },
      { key: 'placement', label: 'Region/placement', kind: 'text' },
      { key: 'startDate', label: 'Start', kind: 'date' },
      { key: 'endDate', label: 'End', kind: 'date' },
      { key: 'impressions', label: 'Impr.', kind: 'num' },
      { key: 'clicks', label: 'Clicks', kind: 'num' },
      { key: 'ctrPercent', label: 'CTR', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }, { value: 'pending', label: 'Pending' }] },
      { param: 'type', label: 'Type', options: [{ value: 'course', label: 'Course' }, { value: 'product', label: 'Product' }, { value: 'shop', label: 'Shop' }] },
    ],
  },
  'agri-market': {
    title: 'Agri Market',
    description: 'Marketplace products & orders across all buyers and sellers. Force-cancel orders with a mandatory reason (audited).',
    opsFeature: 'marketplace_orders',
    kpis: [
      { key: 'gmv30d', label: 'GMV (30d)' },
      { key: 'orders30d', label: 'Orders (30d)' },
      { key: 'productsLive', label: 'Products live' },
      { key: 'sellersActive', label: 'Sellers active' },
      { key: 'aov', label: 'Avg order value' },
      { key: 'returnRate', label: 'Return rate %' },
    ],
    columns: [
      { key: 'title', label: 'Product', kind: 'text' },
      { key: 'sellerName', label: 'Seller', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'mrp', label: 'Price', kind: 'money' },
      { key: 'stock', label: 'Stock', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'createdAt', label: 'Listed', kind: 'date' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'status', label: 'Status', options: [{ value: 'live', label: 'Live' }, { value: 'delisted', label: 'Delisted' }] },
    ],
    tabs: [
      {
        key: 'products',
        label: 'Products',
        columns: [
          { key: 'title', label: 'Product', kind: 'text' },
          { key: 'sellerName', label: 'Seller', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'badge' },
          { key: 'mrp', label: 'Price', kind: 'money' },
          { key: 'stock', label: 'Stock', kind: 'num' },
          { key: 'status', label: 'Status', kind: 'badge' },
          { key: 'createdAt', label: 'Listed', kind: 'date' },
        ],
      },
      {
        key: 'orders',
        label: 'Orders',
        columns: [
          { key: 'id', label: 'Order ID', kind: 'text' },
          { key: 'createdAt', label: 'Date', kind: 'date' },
          { key: 'buyerName', label: 'Buyer', kind: 'text' },
          { key: 'sellerName', label: 'Seller', kind: 'text' },
          { key: 'itemsCount', label: 'Items', kind: 'num' },
          { key: 'amount', label: 'Amount', kind: 'money' },
          { key: 'paymentStatus', label: 'Payment', kind: 'badge' },
          { key: 'status', label: 'Fulfilment', kind: 'badge' },
        ],
      },
    ],
  },
  'agriculture-news': {
    title: 'Agriculture News',
    description: 'Published news items with engagement. Add news items from here (audited) or unpublish with a mandatory reason.',
    opsFeature: 'news',
    addNewsForm: true,
    kpis: [
      { key: 'items30d', label: 'Items published (30d)' },
      { key: 'views', label: 'Views' },
      { key: 'likes', label: 'Likes' },
      { key: 'shares', label: 'Shares' },
    ],
    columns: [
      { key: 'title', label: 'Item', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'language', label: 'Language', kind: 'text' },
      { key: 'timestamp', label: 'Published', kind: 'date' },
      { key: 'source', label: 'Author/source', kind: 'text' },
      { key: 'views', label: 'Views', kind: 'num' },
      { key: 'likes', label: 'Likes', kind: 'num' },
      { key: 'shares', label: 'Shares', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'category', label: 'Category', options: [{ value: 'mandi', label: 'Mandi' }, { value: 'schemes', label: 'Schemes' }, { value: 'weather', label: 'Weather' }] },
    ],
  },
  'coins-rewards': {
    title: 'Coins & Rewards',
    description: 'The coin economy — balances and the credit/debit ledger. Manual adjustments are financial actions: audited, with maker-checker approval for large values upstream.',
    opsFeature: 'coin_adjustments',
    kpis: [
      { key: 'inCirculation', label: 'Coins in circulation' },
      { key: 'earned30d', label: 'Coins earned (30d)' },
      { key: 'spent30d', label: 'Coins spent (30d)' },
      { key: 'liabilityRupees', label: 'Liability (₹)' },
      { key: 'adjustments30d', label: 'Adjustments (30d)' },
    ],
    columns: [
      { key: 'at', label: 'Timestamp', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'amount', label: 'Amount', kind: 'num' },
      { key: 'source', label: 'Source feature', kind: 'badge' },
      { key: 'reason', label: 'Reason', kind: 'text' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'entry_type', label: 'Entry type', options: [{ value: 'credit', label: 'Credit' }, { value: 'debit', label: 'Debit' }, { value: 'adjustment', label: 'Adjustment' }] },
    ],
    tabs: [
      {
        key: 'balances',
        label: 'Balances',
        columns: [
          { key: 'name', label: 'User', kind: 'text' },
          { key: 'persona', label: 'Persona', kind: 'badge' },
          { key: 'balance', label: 'Balance', kind: 'num' },
          { key: 'lifetimeEarned', label: 'Lifetime earned', kind: 'num' },
          { key: 'lifetimeSpent', label: 'Lifetime spent', kind: 'num' },
          { key: 'lastActivity', label: 'Last activity', kind: 'date' },
        ],
      },
      {
        key: 'ledger',
        label: 'Ledger',
        columns: [
          { key: 'id', label: 'Entry ID', kind: 'text' },
          { key: 'at', label: 'Timestamp', kind: 'date' },
          { key: 'userName', label: 'User', kind: 'text' },
          { key: 'amount', label: 'Amount', kind: 'num' },
          { key: 'source', label: 'Source', kind: 'badge' },
          { key: 'reason', label: 'Reason', kind: 'text' },
        ],
      },
    ],
  },
  courses: {
    title: 'Courses',
    description: 'Gurukul-wide courses, enrollments and completion. New instructor courses land in Pending approval — approve or reject them from the Courses tab (reason mandatory, audited). Only approved (published) courses are visible to app users.',
    opsFeature: 'gurukul_enrollments',
    kpis: [
      { key: 'coursesLive', label: 'Courses live' },
      { key: 'pendingApproval', label: 'Pending approval' },
      { key: 'enrollments30d', label: 'Enrollments (30d)' },
      { key: 'completions30d', label: 'Completions (30d)' },
      { key: 'completionRate', label: 'Completion rate %' },
      { key: 'revenue30d', label: 'Revenue (30d)' },
    ],
    columns: [
      { key: 'title', label: 'Course', kind: 'text' },
      { key: 'instructorId', label: 'Instructor', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'priceRupees', label: 'Price', kind: 'money' },
      { key: 'enrollments', label: 'Enrolled', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'status', label: 'Status', options: [{ value: 'published', label: 'Published' }, { value: 'pending', label: 'Pending approval' }, { value: 'draft', label: 'Draft' }, { value: 'rejected', label: 'Rejected' }] },
    ],
    tabs: [
      {
        key: 'courses',
        label: 'Courses',
        opsFeature: 'gurukul_courses',
        columns: [
          { key: 'title', label: 'Course', kind: 'text' },
          { key: 'instructorId', label: 'Instructor', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'badge' },
          { key: 'priceRupees', label: 'Price', kind: 'money' },
          { key: 'enrollments', label: 'Enrolled', kind: 'num' },
          { key: 'status', label: 'Status', kind: 'badge' },
        ],
      },
      {
        key: 'enrollments',
        label: 'Enrollments',
        columns: [
          { key: 'id', label: 'Enrollment ID', kind: 'text' },
          { key: 'createdAt', label: 'Date', kind: 'date' },
          { key: 'learnerName', label: 'Learner', kind: 'text' },
          { key: 'courseId', label: 'Course', kind: 'text' },
          { key: 'progressPercent', label: 'Progress %', kind: 'pctbar' },
          { key: 'learningStatus', label: 'Status', kind: 'badge' },
          { key: 'certificateId', label: 'Certificate', kind: 'text' },
        ],
      },
    ],
  },
  'government-schemes': {
    title: 'Government Schemes',
    description: 'Schemes listed in the app and user applications. Add a new scheme to the global catalog — it becomes visible to all personas (audited). Update application status with a mandatory remark — the user is notified (audited).',
    opsFeature: 'scheme_applications',
    addSchemeForm: true,
    kpis: [
      { key: 'schemesListed', label: 'Schemes listed' },
      { key: 'applications30d', label: 'Applications (30d)' },
      { key: 'applicationsByStatus', label: 'By status' },
      { key: 'assistViews30d', label: 'Assist views (30d)' },
      { key: 'topScheme', label: 'Top scheme' },
    ],
    columns: [
      { key: 'name', label: 'Scheme', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'level', label: 'Level', kind: 'badge' },
      { key: 'states', label: 'States', kind: 'text' },
      { key: 'benefitAmount', label: 'Benefit (₹)', kind: 'money' },
      { key: 'applicationsCount', label: 'Applications', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'level', label: 'Level', options: [{ value: 'central', label: 'Central' }, { value: 'state', label: 'State' }] },
      { param: 'status', label: 'Application status', options: [{ value: 'submitted', label: 'Submitted' }, { value: 'underReview', label: 'Under review' }, { value: 'approved', label: 'Approved' }] },
    ],
    tabs: [
      {
        key: 'schemes',
        label: 'Schemes',
        columns: [
          { key: 'name', label: 'Scheme', kind: 'text' },
          { key: 'category', label: 'Category', kind: 'badge' },
          { key: 'level', label: 'Level', kind: 'badge' },
          { key: 'states', label: 'States', kind: 'text' },
          { key: 'benefitAmount', label: 'Benefit (₹)', kind: 'money' },
          { key: 'applicationsCount', label: 'Applications', kind: 'num' },
          { key: 'status', label: 'Status', kind: 'badge' },
        ],
      },
      {
        key: 'applications',
        label: 'Applications',
        columns: [
          { key: 'id', label: 'Application', kind: 'text' },
          { key: 'submittedAt', label: 'Date', kind: 'date' },
          { key: 'userName', label: 'User', kind: 'text' },
          { key: 'schemeName', label: 'Scheme', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'badge' },
          { key: 'lastUpdate', label: 'Last update', kind: 'date' },
        ],
      },
    ],
  },
  'invite-earn': {
    title: 'Invite & Earn',
    description: 'Referral chains, rewards and fraud flags. Flag/unflag fraud (stops rewards) and reverse rewards — both audited.',
    opsFeature: 'referral_attributions',
    kpis: [
      { key: 'referrals30d', label: 'Referrals (30d)' },
      { key: 'signups30d', label: 'Signups via referral (30d)' },
      { key: 'rewardsPaid', label: 'Rewards paid (coins)' },
      { key: 'fraudFlagsOpen', label: 'Fraud flags open' },
      { key: 'topReferrer', label: 'Top referrer' },
    ],
    columns: [
      { key: 'referrerName', label: 'Referrer', kind: 'text' },
      { key: 'referrerPersona', label: 'Persona', kind: 'badge' },
      { key: 'referredName', label: 'Invitee', kind: 'text' },
      { key: 'referredPhone', label: 'Mobile', kind: 'text' },
      { key: 'code', label: 'Code', kind: 'text' },
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'status', label: 'Reward', kind: 'badge' },
      { key: 'fraudFlag', label: 'Fraud', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'reward_status', label: 'Reward', options: [{ value: 'joined', label: 'Joined' }, { value: 'credited', label: 'Credited' }, { value: 'clawed_back', label: 'Clawed back' }] },
      { param: 'flagged', label: 'Fraud', options: [{ value: 'true', label: 'Flagged' }, { value: 'false', label: 'Clean' }] },
    ],
    tabs: [
      {
        key: 'referrals',
        label: 'Referrals',
        columns: [
          { key: 'referrerName', label: 'Referrer', kind: 'text' },
          { key: 'referrerPersona', label: 'Persona', kind: 'badge' },
          { key: 'referredName', label: 'Invitee', kind: 'text' },
          { key: 'referredPhone', label: 'Mobile', kind: 'text' },
          { key: 'code', label: 'Code', kind: 'text' },
          { key: 'createdAt', label: 'Date', kind: 'date' },
          { key: 'status', label: 'Reward', kind: 'badge' },
          { key: 'fraudFlag', label: 'Fraud', kind: 'badge' },
        ],
      },
      {
        key: 'chains',
        label: 'Chains',
        columns: [
          { key: 'rootReferrer', label: 'Root referrer', kind: 'text' },
          { key: 'depth', label: 'Depth', kind: 'num' },
          { key: 'signups', label: 'Signups', kind: 'num' },
          { key: 'credited', label: 'Credited', kind: 'num' },
          { key: 'flagged', label: 'Flagged', kind: 'badge' },
        ],
      },
    ],
  },
  'my-diary': {
    title: 'My Diary',
    description: 'Read-only oversight of diary entries (sensitive personal content — every page view is audit-logged). No mutation controls by design.',
    kpis: [
      { key: 'entries30d', label: 'Entries (30d)' },
      { key: 'activeDiarists', label: 'Active diarists' },
      { key: 'withPhotos', label: 'Entries with photos' },
      { key: 'avgPerUser', label: 'Avg entries/user' },
    ],
    columns: [
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'userPersona', label: 'Persona', kind: 'badge' },
      { key: 'title', label: 'Title/excerpt', kind: 'text' },
      { key: 'category', label: 'Tags', kind: 'badge' },
      { key: 'photos', label: 'Photos', kind: 'photos' },
      { key: 'updatedAt', label: 'Last edited', kind: 'date' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'hasPhotos', label: 'Photos', options: [{ value: 'true', label: 'With photos' }, { value: 'false', label: 'Without photos' }] },
    ],
  },
  'my-land-records': {
    title: 'My Land Records',
    description: 'Land-record (7/12) documents added from the admin side and their verification status. Verify or reject with a mandatory remark — rejection notifies the user (audited).',
    opsFeature: 'land_record_documents',
    kpis: [
      { key: 'uploaded', label: 'Documents uploaded' },
      { key: 'verified', label: 'Verified' },
      { key: 'pending', label: 'Pending verification' },
      { key: 'rejected', label: 'Rejected' },
      { key: 'avgTurnaroundDays', label: 'Avg turnaround (days)' },
    ],
    columns: [
      { key: 'uploadedAt', label: 'Upload date', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'userPersona', label: 'Persona', kind: 'badge' },
      { key: 'docNo', label: 'Doc no', kind: 'text' },
      { key: 'village', label: 'Village', kind: 'text' },
      { key: 'district', label: 'District', kind: 'text' },
      { key: 'areaAcres', label: 'Area (ac)', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
      { key: 'verifier', label: 'Verifier', kind: 'text' },
      { key: 'verifiedAt', label: 'Verified date', kind: 'date' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'status', label: 'Status', options: [{ value: 'pending', label: 'Pending' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }] },
    ],
  },
  'profit-loss': {
    title: 'Profit & Loss',
    description: 'Per-user income/expense entries and computed summaries. Users own their books — this page is strictly read + export (audited).',
    kpis: [
      { key: 'entries30d', label: 'Entries (30d)' },
      { key: 'income30d', label: 'Income recorded (30d)' },
      { key: 'expense30d', label: 'Expense recorded (30d)' },
      { key: 'net30d', label: 'Net position (₹)' },
      { key: 'profitableUsersPct', label: 'Profitable users %' },
    ],
    columns: [
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'userPersona', label: 'Persona', kind: 'badge' },
      { key: 'type', label: 'Type', kind: 'badge' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'amount', label: 'Amount (₹)', kind: 'money' },
      { key: 'notes', label: 'Note', kind: 'text' },
      { key: 'updatedAt', label: 'Last edited', kind: 'date' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'entry_type', label: 'Type', options: [{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }] },
      { param: 'period', label: 'Period', type: 'month', options: [] },
      { param: 'date_from', label: 'From', type: 'date', options: [] },
      { param: 'date_to', label: 'To', type: 'date', options: [] },
    ],
    tabs: [
      {
        key: 'entries',
        label: 'Entries',
        columns: [
          { key: 'date', label: 'Date', kind: 'date' },
          { key: 'userName', label: 'User', kind: 'text' },
          { key: 'type', label: 'Type', kind: 'badge' },
          { key: 'category', label: 'Category', kind: 'badge' },
          { key: 'amount', label: 'Amount (₹)', kind: 'money' },
          { key: 'notes', label: 'Note', kind: 'text' },
        ],
      },
      {
        key: 'summaries',
        label: 'Summaries',
        columns: [
          { key: 'userName', label: 'User', kind: 'text' },
          { key: 'period', label: 'Period', kind: 'text' },
          { key: 'income', label: 'Income (₹)', kind: 'money' },
          { key: 'expense', label: 'Expense (₹)', kind: 'money' },
          { key: 'net', label: 'Net (₹)', kind: 'money' },
          { key: 'entries', label: 'Entries', kind: 'num' },
        ],
      },
    ],
  },
  'ratings-reviews': {
    title: 'Ratings & Reviews',
    description: 'The moderation desk for user-generated reviews. Remove / restore / clear flags — all with mandatory reasons (audited). Flagged reviews sort first.',
    opsFeature: 'ratings_reviews',
    kpis: [
      { key: 'reviews30d', label: 'Reviews (30d)' },
      { key: 'avgRating', label: 'Avg rating' },
      { key: 'oneStarPct', label: '1-star %' },
      { key: 'flaggedOpen', label: 'Flagged open' },
      { key: 'removed30d', label: 'Removed (30d)' },
    ],
    columns: [
      { key: 'createdAt', label: 'Date', kind: 'date' },
      { key: 'raterName', label: 'Reviewer', kind: 'text' },
      { key: 'raterPersona', label: 'Persona', kind: 'badge' },
      { key: 'providerName', label: 'Reviewee', kind: 'text' },
      { key: 'bookingKind', label: 'Context', kind: 'badge' },
      { key: 'stars', label: 'Rating', kind: 'num' },
      { key: 'comment', label: 'Text', kind: 'text' },
      { key: 'flagged', label: 'Flag', kind: 'badge' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'stars', label: 'Rating', options: [{ value: '5', label: '5★' }, { value: '4', label: '4★' }, { value: '3', label: '3★' }, { value: '2', label: '2★' }, { value: '1', label: '1★' }] },
      { param: 'flagged', label: 'Flag', options: [{ value: 'true', label: 'Flagged' }, { value: 'false', label: 'Unflagged' }] },
      { param: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'removed', label: 'Removed' }] },
    ],
  },
  'saved-following': {
    title: 'Saved & Following',
    description: 'The platform interest graph — saved items and follows per user. Read-only oversight; exports are audited.',
    kpis: [
      { key: 'saves30d', label: 'Saves (30d)' },
      { key: 'follows30d', label: 'Follows (30d)' },
      { key: 'uniqueSavers', label: 'Unique savers' },
      { key: 'mostSavedType', label: 'Most saved item type' },
      { key: 'mostFollowed', label: 'Most followed entity' },
    ],
    columns: [
      { key: 'savedAt', label: 'Date', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'userPersona', label: 'Persona', kind: 'badge' },
      { key: 'itemType', label: 'Item type', kind: 'badge' },
      { key: 'itemName', label: 'Item', kind: 'text' },
      { key: 'itemDetail', label: 'Detail', kind: 'text' },
      { key: 'collection', label: 'Collection', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'item_type', label: 'Item type', options: [{ value: 'product', label: 'Product' }, { value: 'course', label: 'Course' }] },
    ],
    tabs: [
      {
        key: 'saved',
        label: 'Saved',
        columns: [
          { key: 'savedAt', label: 'Date', kind: 'date' },
          { key: 'userName', label: 'User', kind: 'text' },
          { key: 'userPersona', label: 'Persona', kind: 'badge' },
          { key: 'itemType', label: 'Type', kind: 'badge' },
          { key: 'itemName', label: 'Item', kind: 'text' },
          { key: 'itemDetail', label: 'Detail', kind: 'text' },
          { key: 'collection', label: 'Collection', kind: 'badge' },
        ],
      },
      {
        key: 'following',
        label: 'Following',
        columns: [
          { key: 'connectedAt', label: 'Date', kind: 'date' },
          { key: 'followerName', label: 'Follower', kind: 'text' },
          { key: 'followerPersona', label: 'Persona', kind: 'badge' },
          { key: 'targetName', label: 'Followed entity', kind: 'text' },
          { key: 'targetPersona', label: 'Entity persona', kind: 'badge' },
        ],
      },
    ],
  },
  'ai-crop-scanner': {
    title: 'AI Crop Scanner',
    description: 'Crop-health scans with accuracy flags — flag scans as inaccurate (feeds the QA dataset, audited) or review/correct.',
    opsFeature: 'ai_crop_scans',
    kpis: [
      { key: 'scans30d', label: 'Scans (30d)' },
      { key: 'uniqueUsers', label: 'Unique users' },
      { key: 'topIssue', label: 'Top detected issue' },
      { key: 'lowConfPct', label: 'Low-confidence %' },
      { key: 'flaggedWrongPct', label: 'Flagged-wrong %' },
    ],
    columns: [
      { key: 'createdAt', label: 'Timestamp', kind: 'date' },
      { key: '_user', label: 'User', kind: 'farmer' },
      { key: 'crop', label: 'Crop', kind: 'text' },
      { key: 'diagnosis', label: 'Detected issue', kind: 'diag' },
      { key: 'confidence', label: 'Confidence', kind: 'pct' },
      { key: 'lowConfidence', label: 'Low conf.', kind: 'badge' },
      { key: 'adminFlag', label: 'Flag', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'crop', label: 'Crop', options: [] },
      { param: 'flag', label: 'Accuracy flag', options: [{ value: 'low', label: 'Low confidence' }, { value: 'wrong', label: 'Flagged wrong' }] },
    ],
  },
  climate: {
    title: 'Climate',
    description: 'Weather-data consumption per region — who viewed which forecast/alert, with the exact payload snapshot. Prune entries (audited).',
    opsFeature: 'climate_lookups',
    kpis: [
      { key: 'lookups30d', label: 'Lookups (30d)' },
      { key: 'regionsCovered', label: 'Regions covered' },
      { key: 'uniqueUsers', label: 'Unique users' },
      { key: 'alertViews', label: 'Alert views' },
      { key: 'topRegion', label: 'Top region' },
    ],
    columns: [
      { key: 'at', label: 'Timestamp', kind: 'date' },
      { key: 'userName', label: 'User', kind: 'text' },
      { key: 'state', label: 'State', kind: 'text' },
      { key: 'district', label: 'District', kind: 'text' },
      { key: 'dataType', label: 'Data type', kind: 'badge' },
      { key: 'cropContext', label: 'Crop context', kind: 'text' },
      { key: 'source', label: 'Source', kind: 'text' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'state', label: 'State', options: [{ value: 'maharashtra', label: 'Maharashtra' }, { value: 'madhya', label: 'Madhya Pradesh' }] },
      { param: 'type', label: 'Data type', options: [{ value: 'forecast', label: 'Forecast' }, { value: 'alert', label: 'Alert' }] },
    ],
  },
  'ai-analysis': {
    title: 'AI Analysis',
    description: 'Oversight of AI analysis runs — inputs, outputs, model/version and latency. The log is anonymized (no user identity); runs can be pruned (audited).',
    opsFeature: 'ai_analysis_runs',
    kpis: [
      { key: 'runs30d', label: 'Runs (30d)' },
      { key: 'uniqueUsers', label: 'Unique users' },
      { key: 'avgLatencyMs', label: 'Avg response (ms)' },
      { key: 'failureRate', label: 'Failure rate %' },
      { key: 'topModuleLabel', label: 'Top analysis type' },
    ],
    columns: [
      { key: 'id', label: 'Run ID', kind: 'text' },
      { key: 'at', label: 'Timestamp', kind: 'date' },
      { key: 'moduleLabel', label: 'Analysis type', kind: 'badge' },
      { key: 'model', label: 'Model', kind: 'text' },
      { key: 'confidence', label: 'Confidence', kind: 'num' },
      { key: 'latencyMs', label: 'Response (ms)', kind: 'num' },
      { key: 'fallbackUsed', label: 'Failed', kind: 'badge' },
    ],
    filters: [
      { param: 'personas', label: 'Personas', options: [] },
      { param: 'module', label: 'Type', options: [] },
      { param: 'failed', label: 'Status', options: [{ value: 'false', label: 'Succeeded' }, { value: 'true', label: 'Failed' }] },
    ],
    dynamicFilterOptions: { module: 'analysisTypes' },
    pdfReport: ({ data, filters, generatedBy }) => ({
      name: 'ai_analysis_report',
      doc: aiAnalysisReportPdf(
        {
          kpis: data.kpis ?? {},
          byModule: data.byModule as { module: string; label: string; runs: number; runs30d: number; failures: number; avgLatencyMs: number | null; avgConfidence: number | null }[] | undefined,
          rows: data.rows ?? [],
          total: data.total ?? undefined,
        },
        { generatedBy, extra: aiFilterNotes(filters, data) },
      ),
    }),
    userReport: true,
  },
};

export default function CommonViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Common Features"
      basePath="/ops"
      views={COMMON_VIEWS}
      fetcher={commonApi.view}
    />
  );
}
