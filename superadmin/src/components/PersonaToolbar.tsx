import { Link, useNavigate } from 'react-router-dom';
import { PERSONAS, personaRoute } from '../lib/personas';
import { PERSONA_FEATURES } from '../lib/personaFeatures';

export default function PersonaToolbar({ personaKey, activeView = '' }: { personaKey: string; activeView?: string }) {
  const navigate = useNavigate();
  const base = `/personas/${personaRoute(personaKey)}`;
  const features = PERSONA_FEATURES[personaKey] ?? [];

  return (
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

      <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        Feature view
        <select
          value={activeView}
          onChange={(e) => {
            const v = e.target.value;
            navigate(v ? `${base}/${v}` : base);
          }}
          className="input-field !w-56 !py-1.5 text-xs"
          aria-label="Jump to feature view"
        >
          <option value="">Overview (dashboard)</option>
          {features.map((f) => (
            <option key={f.to} value={f.to}>{f.label}</option>
          ))}
        </select>
      </label>

      <Link to="/personas" className="ml-auto text-xs font-bold text-emerald-700 hover:underline">
        All Personas comparison →
      </Link>
    </div>
  );
}
