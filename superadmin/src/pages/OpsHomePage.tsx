import { Link } from 'react-router-dom';
import { useOpsCatalog } from './OpsFeaturePage';
import { PERSONAS } from '../lib/personas';

const personaLabel = (key: string): string =>
  key === 'platform' ? 'Platform-wide' : (PERSONAS.find((p) => p.key === key)?.label ?? key);

/** Catalog home: every registered operation, grouped by persona. */
export default function OpsHomePage() {
  const { features, error } = useOpsCatalog();

  if (error) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Operations</h1>
        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>
      </div>
    );
  }
  if (!features) return null;

  const groups: { persona: string; items: typeof features }[] = [];
  for (const f of features) {
    const g = groups.find((x) => x.persona === f.persona);
    if (g) g.items.push(f);
    else groups.push({ persona: f.persona, items: [f] });
  }
  groups.sort((a, b) => (a.persona === 'platform' ? -1 : b.persona === 'platform' ? 1 : personaLabel(a.persona).localeCompare(personaLabel(b.persona))));

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Operations</h1>
        <p className="text-sm text-slate-500">
          Full operational control — list, edit, delete and approve/reject — across personas and platform features.
          Every action is verified against the platform immediately and recorded in the audit log.
        </p>
      </div>

      {groups.map((g) => (
        <section key={g.persona}>
          <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{personaLabel(g.persona)}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((f) => (
              <Link
                key={f.key}
                to={`/ops/${f.key}`}
                className="card hover-lift group p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 group-hover:text-emerald-800">{f.title}</h3>
                  {f.actions.length > 0 && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200/70">
                      {f.actions.length} action{f.actions.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{f.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
