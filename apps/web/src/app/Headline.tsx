import { useRef, type ReactNode } from 'react';
import { useClockFrame, type Clock } from '../features/day/clock';
import { localParts } from '../features/history/time';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * La hora, escrita fuera de React: al reproducir cambia en cada fotograma. Enseña el paso del dato,
 * no minutos inventados entre dos observaciones.
 */
export function BigClock({ clock }: { clock: Clock }) {
  const box = useRef<HTMLTimeElement>(null);
  useClockFrame(clock, () => {
    const el = box.current;
    if (el === null) return;
    const { from, stepMs } = clock.bounds;
    const { hour, minute } = localParts(from + clock.step * stepMs);
    const text = `${pad(hour)}:${pad(minute)}`;
    if (el.textContent !== text) el.textContent = text;
  });
  return <time ref={box} className="headline__clock" />;
}

/** El titular sobre el mapa: qué momento es y qué está pasando, con cifras. */
export function Headline({
  big,
  children,
  action,
}: {
  big: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="headline">
      <div className="headline__big">{big}</div>
      {children}
      {action}
    </section>
  );
}
