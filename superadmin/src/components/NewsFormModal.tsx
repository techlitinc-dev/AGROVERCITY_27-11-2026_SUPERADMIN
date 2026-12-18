import { useState, type FormEvent } from 'react';
import Modal from './Modal';
import { ApiClientError, commonApi } from '../lib/api';

const CATEGORIES = ['mandi', 'schemes', 'weather', 'technology', 'crops', 'general'];

/** Add-news form for the Agriculture News hub (Common Feature 05.03).
 * Publishes immediately to every persona; the action is audit-logged. */
export default function NewsFormModal({ onClose, onDone }: { onClose: () => void; onDone: (title: string) => void }) {
  const [title, setTitle] = useState('');
  const [vernacularTitle, setVernacularTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('hi');
  const [source, setSource] = useState('Agrovercity Editorial');
  const [imageUrl, setImageUrl] = useState('');
  const [breaking, setBreaking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) {
      setFieldErrors({ title: 'Title is required (min 3 characters).' });
      return;
    }
    if (reason.trim().length < 3) {
      setError('A reason is mandatory (min 3 characters) — it is recorded in the audit log.');
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await commonApi.createNews(
        {
          title: title.trim(),
          vernacularTitle: vernacularTitle.trim() || null,
          summary: summary.trim() || null,
          body: body.trim(),
          category: category.trim() || 'general',
          language,
          source: source.trim() || null,
          imageUrl: imageUrl.trim() || null,
          breaking,
          status: 'published',
        },
        reason.trim(),
      );
      onDone(title.trim());
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError('Could not publish the news item. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const input = (label: string, node: React.ReactNode, key?: string) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">
        {label} {key && <span className="text-red-600">*</span>}
      </span>
      {node}
      {key && fieldErrors[key] && <span className="mt-1 block text-xs text-red-600">{fieldErrors[key]}</span>}
    </label>
  );

  return (
    <Modal title="Add news item" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">
          Publishes immediately to the News hub of every persona. The action is recorded in the audit log.
        </p>
        {input('Title', (
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="input-field" placeholder="e.g. MSP hike announced for wheat" />
        ), 'title')}
        {input('Vernacular title (optional)', (
          <input type="text" value={vernacularTitle} onChange={(e) => setVernacularTitle(e.target.value)} className="input-field" placeholder="गेहूं के लिए MSP बढ़ोतरी की घोषणा" />
        ))}
        {input('Summary', (
          <textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} className="input-field" placeholder="One-line teaser shown in the app feed" />
        ))}
        {input('Body', (
          <textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="input-field" placeholder="Full article text…" />
        ))}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {input('Category', (
            <>
              <input type="text" list="news-categories" value={category} onChange={(e) => setCategory(e.target.value)} className="input-field" placeholder="mandi, schemes, weather…" />
              <datalist id="news-categories">
                {CATEGORIES.map((c) => <option key={c} value={c} />)}
              </datalist>
            </>
          ))}
          {input('Language', (
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="input-field">
              <option value="hi">Hindi</option>
              <option value="mr">Marathi</option>
              <option value="en">English</option>
            </select>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {input('Author / source', (
            <input type="text" value={source} onChange={(e) => setSource(e.target.value)} className="input-field" />
          ))}
          {input('Image URL (optional)', (
            <input type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} className="input-field" placeholder="https://…" />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={breaking} onChange={(e) => setBreaking(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
          Mark as breaking news
        </label>
        {input('Reason', (
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="input-field" placeholder="Why is this news being published? Recorded in the audit log." />
        ), 'reason')}
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary !px-4 !py-2" disabled={busy}>
            {busy ? 'Publishing…' : 'Publish news'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
