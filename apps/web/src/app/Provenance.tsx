import type { ReactNode } from 'react';
import type { SourceSummary } from '../api/client';
import { sourceAttribution, sourceName } from '../features/stations/sources';
import { t } from '../i18n';
import './Provenance.css';

/** Al pie del panel, siempre: de quién son los datos y, si hay más de una fuente, cuál se ve. */
export function Provenance({
  source,
  sources,
  onPick,
  onAbout,
  children,
}: {
  source: SourceSummary;
  sources: readonly SourceSummary[];
  onPick: (id: string) => void;
  onAbout: (() => void) | null;
  children?: ReactNode;
}) {
  const m = t().source;
  return (
    <footer className="provenance">
      <p>
        {source.kind === 'synthetic' ? (
          m.demoLead
        ) : (
          <>
            {sourceAttribution(source)}
            {source.license !== null && <> {m.license(source.license)}</>}
          </>
        )}
      </p>
      {sources.length > 1 && (
        <label>
          {t().app.source}
          <select
            className="field"
            value={source.id}
            onChange={(e) => {
              onPick(e.target.value);
            }}
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {sourceName(s)} {s.kind === 'synthetic' && t().app.demoSuffix}
              </option>
            ))}
          </select>
        </label>
      )}
      {onAbout !== null && (
        <button type="button" className="link-button" onClick={onAbout}>
          {m.limits}
        </button>
      )}
      {children}
    </footer>
  );
}
