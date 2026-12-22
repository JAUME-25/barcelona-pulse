/**
 * La estación se dibuja como una manzana del Eixample: un cuadrado con chaflanes.
 */
const CHAMFER_RATIO = 0.28;

type Point = [number, number];

/** Vértices de un octógono de lado `size` con origen en (x, y). */
function octagonPoints(x: number, y: number, size: number): Point[] {
  const c = size * CHAMFER_RATIO;
  return [
    [x + c, y],
    [x + size - c, y],
    [x + size, y + c],
    [x + size, y + size - c],
    [x + size - c, y + size],
    [x + c, y + size],
    [x, y + size - c],
    [x, y + c],
  ];
}

function svgPath(points: Point[]): string {
  return (
    points
      .map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(2)} ${py.toFixed(2)}`)
      .join(' ') + ' Z'
  );
}

export function octagonSvgPath(x: number, y: number, size: number): string {
  return svgPath(octagonPoints(x, y, size));
}
