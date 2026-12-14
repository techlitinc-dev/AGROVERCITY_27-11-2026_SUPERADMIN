import { Link } from 'react-router-dom';
import { PERSONA_FEATURES } from '../lib/personaFeatures';

export default function PersonaFeatureGrid({ personaKey, basePath }: { personaKey: string; basePath: string }) {
  const features = PERSONA_FEATURES[personaKey] ?? [];
  if (!features.length) return null;

  return (
    <details className="card group p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Feature views ({features.length})</h2>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Persona-specific features · click to expand</p>
        </div>
        <span className="text-xs font-bold text-emerald-700 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-1 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
        {features.map((f) => (
          <Link
            key={f.to}
            to={`${basePath}/${f.to}`}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-900"
          >
            {f.label}
          </Link>
        ))}
      </div>
    </details>
  );
}
