import { useRef, useState } from 'react';
import { t } from '../../i18n';
import { clockOf, gradeOf, STEPS_PER_DAY, type Tally } from './trip';

/** Una hora antes y una después. */
const REACH = 12;
/** Lo que se mueve el dedo, en píxeles, antes de saber si arrastra la hora o desplaza la página. */
const SLOP = 6;

/**
 * En cuántos días habría salido bien según a qué hora se sale. Es también el mando de la hora: se
 * arrastra o se mueve con las flechas.
 */
export function Departures({
  step,
  days,
  usual,
  other,
  onStep,
  onDrag,
}: {
  step: number;
  /** De cuántos días se habla: la altura de una barra entera. */
  days: number;
  usual: (step: number) => Tally;
  /** Con las otras estaciones, si se proponen otras. */
  other: ((step: number) => Tally) | null;
  onStep: (step: number) => void;
  onDrag: (dragging: boolean) => void;
}) {
  const m = t().trip;
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  /** Dónde se apoyó el dedo, mientras no se sabe qué quiere hacer. */
  const touch = useRef<{ x: number; y: number } | null>(null);
  // La ventana se queda quieta mientras se arrastra: si siguiera a la hora, la barra huiría del dedo.
  const [centre, setCentre] = useState(step);
  if (!dragging && Math.abs(step - centre) >= REACH) setCentre(step);
  const first = Math.min(Math.max(centre - REACH, 0), STEPS_PER_DAY - 1 - REACH * 2);
  const steps = Array.from({ length: REACH * 2 + 1 }, (_, i) => first + i);

  const text = (count: Tally) =>
    count.known === 0 ? m.days.outcome.unknown : m.outOf(count.ok, count.known);
  const seek = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0) return;
    const i = Math.floor(((clientX - rect.left) / rect.width) * steps.length);
    onStep(first + Math.min(Math.max(i, 0), steps.length - 1));
  };
  const drag = (on: boolean) => {
    setDragging(on);
    onDrag(on);
  };

  return (
    <div className="departures">
      <div
        ref={box}
        className="departures__bars"
        role="slider"
        tabIndex={0}
        aria-label={m.leave.slider}
        aria-valuemin={0}
        aria-valuemax={STEPS_PER_DAY - 1}
        aria-valuenow={step}
        aria-valuetext={m.leave.value(
          clockOf(step),
          text(usual(step)),
          other === null ? null : text(other(step)),
        )}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (e.pointerType === 'touch') {
            // Puede ser el principio de un desplazamiento de la página: aún no se toca la hora.
            touch.current = { x: e.clientX, y: e.clientY };
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(true);
          seek(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging) {
            seek(e.clientX);
            return;
          }
          if (touch.current === null) return;
          const across = Math.abs(e.clientX - touch.current.x);
          if (across < SLOP || across < Math.abs(e.clientY - touch.current.y)) return;
          touch.current = null;
          drag(true);
          seek(e.clientX);
        }}
        onPointerUp={(e) => {
          // Un toque sin arrastrar elige esa hora.
          if (touch.current !== null) seek(e.clientX);
          touch.current = null;
          if (dragging) drag(false);
        }}
        onPointerCancel={() => {
          // Era un desplazamiento: se lo queda el navegador.
          touch.current = null;
          if (dragging) drag(false);
        }}
        onKeyDown={(e) => {
          const by = {
            ArrowLeft: -1,
            ArrowDown: -1,
            ArrowRight: 1,
            ArrowUp: 1,
            PageDown: -6,
            PageUp: 6,
          }[e.key];
          if (by === undefined) return;
          e.preventDefault();
          onStep(Math.min(Math.max(step + by, 0), STEPS_PER_DAY - 1));
        }}
      >
        {steps.map((s) => {
          const count = usual(s);
          const mark = other?.(s);
          return (
            <span
              key={s}
              className="departures__slot"
              data-current={s === step ? '' : undefined}
              data-grade={gradeOf(count)}
            >
              {count.known > 0 && (
                <i style={{ height: `${String((count.ok / Math.max(days, 1)) * 100)}%` }} />
              )}
              {mark !== undefined && mark.known > 0 && (
                <b style={{ bottom: `${String((mark.ok / Math.max(days, 1)) * 100)}%` }} />
              )}
              {s === step && <em>{clockOf(s)}</em>}
            </span>
          );
        })}
      </div>
      <div className="departures__axis" aria-hidden="true">
        {steps.map((s, i) =>
          s % 6 === 0 ? (
            <span key={s} style={{ left: `${String(((i + 0.5) / steps.length) * 100)}%` }}>
              {clockOf(s)}
            </span>
          ) : null,
        )}
      </div>
      {other !== null && (
        <p className="departures__key">
          <span data-key="usual">{m.leave.usual}</span>
          <span data-key="other">{m.leave.other}</span>
        </p>
      )}
      <p className="note">{m.leave.note}</p>
    </div>
  );
}
