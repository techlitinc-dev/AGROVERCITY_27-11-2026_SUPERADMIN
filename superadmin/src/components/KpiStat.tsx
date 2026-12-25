interface KpiStatProps {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'default' | 'harvest' | 'danger';
  compact?: boolean;
  /** Explicit icon glyph; falls back to a keyword match on the label. */
  icon?: string;
  /** Show a shimmer placeholder instead of the value. */
  loading?: boolean;
}

const TONE_STYLES: Record<string, { card: string; strip: string; value: string }> = {
  default: {
    card: 'bg-white',
    strip: 'bg-slate-300',
    value: 'text-slate-900',
  },
  harvest: {
    card: 'bg-amber-50/80',
    strip: 'bg-amber-400',
    value: 'text-amber-700',
  },
  danger: {
    card: 'bg-red-50/80',
    strip: 'bg-red-400',
    value: 'text-red-600',
  },
};

const TONE_ICON_RING: Record<string, string> = {
  default: 'bg-slate-100 text-slate-500',
  harvest: 'bg-amber-100 text-amber-600',
  danger: 'bg-red-100 text-red-500',
};

const KEYWORD_ICONS: [RegExp, string][] = [
  [/user|farmer|seller|vyapari|landlord|vendor|instructor|owner|transporter|women|client|participant/i, '👥'],
  [/kyc|verified|verification|shield/i, '🛡'],
  [/gmv|revenue|billing|income|earn|spend|price|value|amount|collection|aov/i, '💰'],
  [/order|deal|purchase/i, '🛒'],
  [/product|listing|stock|equipment listed/i, '📦'],
  [/trip|vehicle|transport|booking|route|delivery/i, '🚚'],
  [/milk|litre|liter/i, '🥛'],
  [/course|enrollment|completion|student|batch|question/i, '🎓'],
  [/crop|produce|harvest|garden/i, '🌾'],
  [/chat|message|conversation/i, '💬'],
  [/search/i, '🔍'],
  [/connection|network/i, '🤝'],
  [/rate|ctr|pct|%/i, '📈'],
  [/pending|request|approval|backlog|queue/i, '⏳'],
  [/suspend|block|seal|reject|fail|attempted/i, '🚫'],
  [/active|live|online/i, '⚡'],
  [/new|today|24h|30d|range/i, '🗓'],
  [/news|publish/i, '📰'],
  [/view|like|share|impression|click/i, '👁'],
  [/export|audit|action|operator|module/i, '📋'],
];

const fallbackIcon = (label: string): string => {
  for (const [re, icon] of KEYWORD_ICONS) {
    if (re.test(label)) return icon;
  }
  return '📊';
};

export default function KpiStat({ label, value, sub, tone = 'default', compact = false, icon, loading = false }: KpiStatProps) {
  const t = TONE_STYLES[tone] ?? TONE_STYLES.default;
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200/70 p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${t.card}`}
    >
      <span className={`absolute inset-x-0 top-0 h-1 ${t.strip}`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2">
        <p className="pr-6 text-xs font-semibold text-slate-500">{label}</p>
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm ${TONE_ICON_RING[tone] ?? TONE_ICON_RING.default}`}
          aria-hidden="true"
        >
          {icon ?? fallbackIcon(label)}
        </span>
      </div>
      {loading ? (
        <div className={`mt-1.5 h-8 animate-pulse rounded-lg bg-slate-200/70 ${compact ? 'w-20' : 'w-24'}`} aria-label="Loading" />
      ) : (
        <p className={`mt-1.5 tabular-nums ${compact ? 'text-base font-bold leading-snug' : 'text-2xl font-extrabold tracking-tight'} ${t.value}`}>{value}</p>
      )}
      {sub && <p className="mt-1.5 inline-block rounded-full bg-slate-100/90 px-2 py-0.5 text-[11px] font-medium text-slate-500">{sub}</p>}
    </div>
  );
}
