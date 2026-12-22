import type { StationState } from '../../api/client';
import { t } from '../../i18n';

const CELL = 18;
const GAP = 4;
const PER_ROW = 14;

type Slot = 'ebike' | 'bike' | 'broken' | 'free' | 'silent';

const CHAMFER = 'M5 0h8l5 5v8l-5 5H5l-5-5V5z';

/**
 * Los anclajes de la estación, uno por uno: con eléctrica, con mecánica, averiado o libre. Los que
 * la fuente no cuenta en ningún grupo quedan punteados: no se reparten a ojo.
 */
export function Rack({ state, capacity }: { state: StationState; capacity: number | null }) {
  const m = t().detail;
  const bikes = state.bikesAvailable ?? 0;
  const ebikes = state.ebikesAvailable ?? 0;
  const free = state.docksAvailable ?? 0;
  const broken = (state.bikesDisabled ?? 0) + (state.docksDisabled ?? 0);
  const slots: Slot[] = [
    ...Array<Slot>(ebikes).fill('ebike'),
    ...Array<Slot>(Math.max(bikes - ebikes, 0)).fill('bike'),
    ...Array<Slot>(broken).fill('broken'),
    ...Array<Slot>(free).fill('free'),
  ];
  const silent = Math.max((capacity ?? 0) - slots.length, 0);
  slots.push(...Array<Slot>(silent).fill('silent'));
  if (slots.length === 0) return null;
  const rows = Math.ceil(slots.length / PER_ROW);
  const step = CELL + GAP;
  const key: [Slot, string][] = [
    ['ebike', m.rack.ebikes(ebikes)],
    ['bike', m.rack.bikes(Math.max(bikes - ebikes, 0))],
    ['free', m.rack.free(free)],
    ['broken', m.rack.broken(broken)],
    ['silent', m.rack.silent(silent)],
  ];
  const drawn = new Set(slots);
  return (
    <div className="rack">
      <svg
        viewBox={`0 0 ${String(PER_ROW * step - GAP)} ${String(rows * step - GAP)}`}
        aria-hidden="true"
        focusable="false"
      >
        {slots.map((slot, i) => (
          <g
            key={i}
            transform={`translate(${String((i % PER_ROW) * step)} ${String(Math.floor(i / PER_ROW) * step)})`}
            className={`rack__slot rack__slot--${slot}`}
          >
            <path d={CHAMFER} />
            {slot === 'ebike' && (
              <path className="rack__bolt" d="M10.4 2.6 5 10h3.4l-.7 5.4L13 8H9.7z" />
            )}
            {slot === 'broken' && <path className="rack__cross" d="M5.5 5.5l7 7M12.5 5.5l-7 7" />}
          </g>
        ))}
      </svg>
      <ul className="rack__key">
        {key
          .filter(([slot]) => drawn.has(slot))
          .map(([slot, text]) => (
            <li key={slot}>
              <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
                <g className={`rack__slot rack__slot--${slot}`}>
                  <path d={CHAMFER} />
                  {slot === 'ebike' && (
                    <path className="rack__bolt" d="M10.4 2.6 5 10h3.4l-.7 5.4L13 8H9.7z" />
                  )}
                  {slot === 'broken' && (
                    <path className="rack__cross" d="M5.5 5.5l7 7M12.5 5.5l-7 7" />
                  )}
                </g>
              </svg>
              {text}
            </li>
          ))}
      </ul>
    </div>
  );
}
