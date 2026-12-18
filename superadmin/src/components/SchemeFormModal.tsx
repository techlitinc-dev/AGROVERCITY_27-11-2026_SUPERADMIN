import { useEffect, useState } from 'react';
import Modal from './Modal';
import { ApiClientError, commonApi } from '../lib/api';

const CATEGORIES = [
  'income-support',
  'insurance',
  'soil',
  'solar',
  'market',
  'irrigation',
  'subsidy',
  'credit',
  'other',
];

const STATE_PRESETS = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const DOC_PRESETS = ['Aadhaar', '7/12', 'Bank passbook', 'PAN', 'KCC card', 'Passport photo'];

const inputCls = 'input-field w-full';
const labelCls = 'block text-[11px] font-bold uppercase tracking-wider text-slate-400';
const errCls = 'mt-1 text-[11px] font-semibold text-red-600';

function Section({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="border-b border-slate-100 pb-1">
      <h4 className="text-xs font-extrabold uppercase tracking-widest text-emerald-700">{title}</h4>
      {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

function Field({
  label, error, children,
}: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <div className="mt-1">{children}</div>
      {error && <p className={errCls} role="alert">{error}</p>}
    </label>
  );
}

/** Chip picker: click presets to toggle, type custom values and press Enter/Add. */
function ChipPicker({
  presets, values, onChange, addLabel,
}: {
  presets: string[];
  values: string[];
  onChange: (next: string[]) => void;
  addLabel: string;
}) {
  const [draft, setDraft] = useState('');

  const add = (raw: string) => {
    const value = raw.trim();
    if (value && !values.includes(value)) onChange([...values, value]);
    setDraft('');
  };
  const toggle = (preset: string) => {
    if (values.includes(preset)) onChange(values.filter((v) => v !== preset));
    else onChange([...values, preset]);
  };

  return (
    <div className="rounded-xl border border-slate-200 p-2">
      <div className="flex flex-wrap gap-1">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">
            {v}
            <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} className="text-white/80 hover:text-white" aria-label={`Remove ${v}`}>×</button>
          </span>
        ))}
        {values.length === 0 && <span className="px-1 py-1 text-[11px] text-slate-400">None selected</span>}
      </div>
      <div className="mt-2 flex gap-1">
        <input
          className="input-field !w-48 !py-1 text-xs"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(draft); } }}
          placeholder={addLabel}
        />
        <button type="button" onClick={() => add(draft)} disabled={!draft.trim()} className="btn-ghost !px-2.5 !py-1 text-xs">
          Add
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-100 pt-2">
        {presets.map((p) => {
          const active = values.includes(p);
          return (
            <button
              key={p}
              type="button"
              onClick={() => toggle(p)}
              className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition ${
                active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700'
              }`}
              aria-pressed={active}
            >
              {p}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SERVER_FIELD_MESSAGES: Record<string, string> = {
  name: 'Scheme name must be 3–120 characters.',
  category: 'Category must be 2–60 characters.',
  nextDeadline: 'Deadline must be a valid date (YYYY-MM-DD).',
  portalUrl: 'Portal link must be a valid URL (max 300 characters).',
  description: 'Description is too long (max 2000 characters).',
  benefitAmount: 'Benefit text is too long (max 120 characters).',
  status: 'Status must be "open" or "closed".',
  level: 'Level must be "central" or "state".',
};

export default function SchemeFormModal({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [level, setLevel] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const [documents, setDocuments] = useState<string[]>([]);
  const [benefitAmount, setBenefitAmount] = useState('');
  const [description, setDescription] = useState('');
  const [nextDeadline, setNextDeadline] = useState('');
  const [portalUrl, setPortalUrl] = useState('');
  const [status, setStatus] = useState('open');
  const [maxLandAcres, setMaxLandAcres] = useState('');
  const [requiresKcc, setRequiresKcc] = useState(false);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    commonApi
      .view('government-schemes', { page: 1, pageSize: 100 })
      .then((data) => {
        if (!live) return;
        const tabs = (data as { tabsData?: { schemes?: { rows: Record<string, unknown>[] } } }).tabsData;
        const names = (tabs?.schemes?.rows ?? []).map((r) => String(r.name ?? '').trim().toLowerCase()).filter(Boolean);
        setExisting(new Set(names));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const duplicate = name.trim().length >= 3 && existing.has(name.trim().toLowerCase());

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (name.trim().length < 3) e.name = 'Scheme name is required (min 3 characters).';
    if (!category) e.category = 'Pick a category, or choose "Custom…".';
    if (category === 'custom' && customCategory.trim().length < 2) e.customCategory = 'Type the custom category (min 2 characters).';
    if (nextDeadline && !/^\d{4}-\d{2}-\d{2}$/.test(nextDeadline)) e.nextDeadline = 'Deadline must be a date like 2027-03-31.';
    if (portalUrl.trim() && !/^https?:\/\/.+\..+/.test(portalUrl.trim())) e.portalUrl = 'Link must start with http:// or https://';
    if (maxLandAcres.trim() !== '' && Number.isNaN(Number(maxLandAcres))) e.maxLandAcres = 'Enter a number, e.g. 2.5';
    if (reason.trim().length < 3) e.reason = 'Audit reason is required — it is stored in the audit log.';
    return e;
  };

  const submit = async () => {
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      const res = await commonApi.createScheme(
        {
          name: name.trim(),
          category: category === 'custom' ? customCategory.trim() : category,
          level,
          states,
          benefitAmount: benefitAmount.trim(),
          description: description.trim(),
          documentsRequired: documents,
          nextDeadline,
          portalUrl: portalUrl.trim(),
          status,
          maxLandAcres: maxLandAcres.trim() === '' ? undefined : Number(maxLandAcres),
          requiresKcc,
        },
        reason.trim(),
      );
      onDone(String((res as { scheme?: { name?: unknown } }).scheme?.name ?? name.trim()));
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (Object.keys(err.fieldErrors).length) {
          setErrors(
            Object.fromEntries(
              Object.entries(err.fieldErrors).map(([field, msg]) => [
                field,
                SERVER_FIELD_MESSAGES[field] ?? `${field}: ${msg}`,
              ]),
            ),
          );
          setFormError('Some fields need attention — see the marked fields below.');
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Could not save the scheme. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const clearError = (field: string) => {
    if (errors[field]) setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  return (
    <Modal
      title="Add Government Scheme"
      onClose={onClose}
      wide
      footer={(
        <div className="flex items-center justify-end gap-2">
          {formError && <p className="mr-auto text-xs font-semibold text-red-600" role="alert">{formError}</p>}
          <button type="button" onClick={onClose} disabled={saving} className="btn-ghost !py-2 text-xs">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={saving} className="btn-primary !py-2 text-xs">
            {saving ? 'Saving…' : 'Add scheme'}
          </button>
        </div>
      )}
    >
      <p className="mb-4 text-xs text-slate-500">
        The scheme is added to the global catalog and becomes visible to every persona in the app. This action is audited.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
        noValidate
      >
        <Section title="Scheme details" hint="What users see in the app" />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Scheme name *" error={errors.name}>
              <input
                className={inputCls}
                value={name}
                onChange={(e) => { setName(e.target.value); clearError('name'); }}
                placeholder="e.g. PM-KISAN"
                aria-invalid={Boolean(errors.name)}
              />
            </Field>
            {duplicate && (
              <p className="mt-1 rounded-lg bg-harvest-50 px-2 py-1 text-[11px] font-semibold text-harvest-800">
                A scheme with this name already exists — saving will create a duplicate entry.
              </p>
            )}
          </div>

          <Field label="Category *" error={errors.category}>
            <select
              className={inputCls}
              value={category}
              onChange={(e) => { setCategory(e.target.value); clearError('category'); }}
              aria-invalid={Boolean(errors.category)}
            >
              <option value="">Select category…</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </Field>
          {category === 'custom' && (
            <Field label="Custom category *" error={errors.customCategory}>
              <input
                className={inputCls}
                value={customCategory}
                onChange={(e) => { setCustomCategory(e.target.value); clearError('customCategory'); }}
                placeholder="e.g. horticulture"
                aria-invalid={Boolean(errors.customCategory)}
              />
            </Field>
          )}

          <Field label="Level">
            <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="">—</option>
              <option value="central">Central</option>
              <option value="state">State</option>
            </select>
          </Field>
          <Field label="Status">
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </Field>

          <Field label="Benefit amount" error={errors.benefitAmount}>
            <input
              className={inputCls}
              value={benefitAmount}
              onChange={(e) => setBenefitAmount(e.target.value)}
              placeholder="e.g. ₹6,000/year — Hindi text is fine"
            />
          </Field>
          <Field label="Next deadline" error={errors.nextDeadline}>
            <input
              type="date"
              className={inputCls}
              value={nextDeadline}
              onChange={(e) => { setNextDeadline(e.target.value); clearError('nextDeadline'); }}
              aria-invalid={Boolean(errors.nextDeadline)}
            />
          </Field>

          <Field label="Portal URL" error={errors.portalUrl}>
            <input
              type="url"
              className={inputCls}
              value={portalUrl}
              onChange={(e) => { setPortalUrl(e.target.value); clearError('portalUrl'); }}
              placeholder="https://… (official application portal)"
              aria-invalid={Boolean(errors.portalUrl)}
            />
          </Field>

          <div className="sm:col-span-2">
            <Field label="Description" error={errors.description}>
              <textarea
                className={`${inputCls} min-h-20`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short summary shown in the app (Hindi or English)"
              />
            </Field>
          </div>
        </div>

        <Section title="Eligibility" hint="Who can apply — leave empty when the scheme is open to all" />

        <div className="grid grid-cols-1 gap-3">
          <Field label="Applicable states">
            <ChipPicker presets={STATE_PRESETS} values={states} onChange={setStates} addLabel="Type a state and press Enter" />
          </Field>
          <Field label="Documents required">
            <ChipPicker presets={DOC_PRESETS} values={documents} onChange={setDocuments} addLabel="Type a document and press Enter" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Max land acres (eligibility)" error={errors.maxLandAcres}>
              <input
                type="number"
                min="0"
                step="0.1"
                className={inputCls}
                value={maxLandAcres}
                onChange={(e) => { setMaxLandAcres(e.target.value); clearError('maxLandAcres'); }}
                placeholder="optional — e.g. 2.5"
                aria-invalid={Boolean(errors.maxLandAcres)}
              />
            </Field>
            <label className="flex items-end gap-2 pb-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={requiresKcc} onChange={(e) => setRequiresKcc(e.target.checked)} />
              Applicant must have a KCC card
            </label>
          </div>
        </div>

        <Section title="Audit" hint="Every scheme creation is recorded in the audit log" />
        <Field label="Audit reason *" error={errors.reason}>
          <input
            className={inputCls}
            value={reason}
            onChange={(e) => { setReason(e.target.value); clearError('reason'); }}
            placeholder="Why is this scheme being added?"
            aria-invalid={Boolean(errors.reason)}
          />
        </Field>

        {/* Hidden submit so Enter in any field saves the form. */}
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Submit</button>
      </form>
    </Modal>
  );
}
