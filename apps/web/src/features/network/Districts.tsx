import { t } from '../../i18n';
import type { DistrictRow } from '../stations/districts';

/** Una barra por distrito: qué parte de sus estaciones está sin bicis, sin sitio o sin dato. */
export function Districts({
  rows,
  selected,
  onPick,
}: {
  rows: readonly DistrictRow[];
  selected: string | null;
  onPick: (key: string | null) => void;
}) {
  const m = t().districts;
  return (
    <details className="districts" open={selected !== null ? true : undefined}>
      <summary>{m.title}</summary>
      <ul>
        {rows.map((r) => {
          const share = (n: number) => `${String((n / Math.max(r.stations, 1)) * 100)}%`;
          return (
            <li key={r.key}>
              <button
                type="button"
                className="districts__row"
                aria-pressed={selected === r.key}
                onClick={() => {
                  onPick(selected === r.key ? null : r.key);
                }}
              >
                <span className="districts__name" lang="ca" translate="no">
                  {r.name}
                </span>
                <span className="districts__bar" aria-hidden="true">
                  <span style={{ width: share(r.empty), background: 'var(--empty)' }} />
                  <span style={{ flex: 1 }} />
                  <span className="districts__unknown" style={{ width: share(r.unknown) }} />
                  <span style={{ width: share(r.full), background: 'var(--full)' }} />
                </span>
                <span className="districts__figures">
                  {r.known === 0 ? m.noneKnown : m.figures(r.empty, r.full, r.stations)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="note">{m.note}</p>
    </details>
  );
}
