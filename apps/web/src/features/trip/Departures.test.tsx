import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Departures } from './Departures';

const good = () => ({ ok: 4, known: 4 });

afterEach(cleanup);

function setup() {
  const onStep = vi.fn();
  const onDrag = vi.fn();
  render(
    <Departures step={96} days={4} usual={good} other={null} onStep={onStep} onDrag={onDrag} />,
  );
  const slider = screen.getByRole('slider');
  // 25 barras de 10 píxeles: de las 7:00 a las 9:00.
  slider.getBoundingClientRect = () => new DOMRect(0, 0, 250, 100);
  slider.setPointerCapture = vi.fn();
  const touch = (x: number, y: number) => ({
    clientX: x,
    clientY: y,
    pointerType: 'touch',
    button: 0,
  });
  return { onStep, onDrag, slider, touch };
}

it('con el dedo, desplazar la página por encima del gráfico no cambia la hora', () => {
  const { onStep, onDrag, slider, touch } = setup();
  fireEvent.pointerDown(slider, touch(20, 50));
  fireEvent.pointerMove(slider, touch(22, 30));
  fireEvent.pointerCancel(slider);
  expect(onStep).not.toHaveBeenCalled();
  expect(onDrag).not.toHaveBeenCalled();
});

it('con el dedo, de lado la arrastra y un toque la elige', () => {
  const { onStep, onDrag, slider, touch } = setup();
  fireEvent.pointerDown(slider, touch(125, 50));
  fireEvent.pointerMove(slider, touch(105, 52));
  expect(onDrag).toHaveBeenLastCalledWith(true);
  expect(onStep).toHaveBeenLastCalledWith(84 + 10);
  fireEvent.pointerUp(slider, touch(105, 52));
  expect(onDrag).toHaveBeenLastCalledWith(false);

  fireEvent.pointerDown(slider, touch(5, 50));
  fireEvent.pointerUp(slider, touch(5, 50));
  expect(onStep).toHaveBeenLastCalledWith(84);
});
