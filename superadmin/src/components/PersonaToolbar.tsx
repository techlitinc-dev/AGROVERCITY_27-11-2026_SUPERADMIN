import { Link, useNavigate } from 'react-router-dom';
import { PERSONAS, personaRoute } from '../lib/personas';
import { PERSONA_FEATURES } from '../lib/personaFeatures';

export default function PersonaToolbar({ personaKey, activeView = '' }: { personaKey: string; activeView?: string }) {
  const navigate = useNavigate();
  const base = `/personas/${personaRoute(personaKey)}`;
  const features = PERSONA_FEATURES[personaKey] ?? [];

  const linkClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
      active ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20' : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-900'
    }`;

  return (
    <div className="space-y-2">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Persona
          <select
            value={personaKey}
            onChange={(e) => {
              const k = e.target.value;
              navigate(k === 'all' ? '/personas' : `/personas/${personaRoute(k)}`);
            }}
            className="input-field !w-48 !py-1.5 text-xs"
            aria-label="Switch persona"
          >
            <option value="all">All Personas (comparison)</option>
            {PERSONAS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
        </label>

        <Link to="/personas" className="ml-auto text-xs font-bold text-emerald-700 hover:underline">
          All Personas comparison →
        </Link>
      </div>

      {features.length > 0 && (
        <nav className="card flex flex-wrap items-center gap-1.5 p-2" aria-label="Persona features">
          <Link to={base} className={linkClass(activeView === '')}>
            Overview
          </Link>
          {features.map((f) => (
            <Link key={f.to} to={`${base}/${f.to}`} className={linkClass(activeView === f.to)}>
              {f.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
