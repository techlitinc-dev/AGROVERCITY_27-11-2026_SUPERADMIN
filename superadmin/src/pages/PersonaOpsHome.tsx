import { Link, useParams } from 'react-router-dom';
import { useOpsCatalog } from './OpsFeaturePage';
import { PERSONAS } from '../lib/personas';

/** Generic persona home: every operational feature registered for this persona. */
export default function PersonaOpsHome() {
  const { personaKey = '' } = useParams();
  const { features } = useOpsCatalog();

  const persona = PERSONAS.find((p) => p.key === personaKey);
  const mine = (features ?? []).filter((f) => f.persona === personaKey);

  if (!persona) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Unknown persona</h1>
        <p className="mt-2 text-sm text-slate-500">“{personaKey}” is not a known persona.</p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          <Link to="/ops" className="hover:underline">Operations</Link> / persona
        </p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{persona.label}</h1>
        <p className="text-sm text-slate-500">
          Operational control for the {persona.label} persona — every action is recorded in the audit log.
        </p>
      </div>

      {mine.length === 0 ? (
        <p className="card p-5 text-sm text-slate-500">
          No operational features are wired for this persona yet.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {mine.map((f) => (
            <Link key={f.key} to={`/ops/${f.key}`} className="card hover-lift group p-4">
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
      )}
    </div>
  );
}
