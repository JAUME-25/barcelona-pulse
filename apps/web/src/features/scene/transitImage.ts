export const TRANSIT_PIXEL_RATIO = 2;
/** Tamaño lógico del pictograma en píxeles CSS a icon-size 1. */
export const TRANSIT_CSS_SIZE = 18;

const INK = '#0b1a3a';
const PAPER = '#ffffff';

/**
 * Metro, tren y tranvía: un círculo claro con la cara de un tren. Redondo y sin color de estado,
 * para que no se confunda con una estación de Bicing (octógono).
 */
export function createTransitImage(): ImageData {
  const r = TRANSIT_PIXEL_RATIO;
  const size = TRANSIT_CSS_SIZE * r;
  const el = document.createElement('canvas');
  el.width = size;
  el.height = size;
  const ctx = el.getContext('2d');
  if (ctx === null) throw new Error('Canvas 2D no disponible');
  const mid = size / 2;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(mid, mid, 9 * r - 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.arc(mid, mid, 7.4 * r, 0, Math.PI * 2);
  ctx.fill();
  // La cara del tren: cuerpo, parabrisas, faros y raíles.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(5.6 * r, 4.4 * r, 6.8 * r, 7.6 * r, 1.6 * r);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.fillRect(6.7 * r, 5.6 * r, 4.6 * r, 2.6 * r);
  ctx.beginPath();
  ctx.arc(7.4 * r, 10.1 * r, 0.75 * r, 0, Math.PI * 2);
  ctx.arc(10.6 * r, 10.1 * r, 0.75 * r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1 * r;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(7 * r, 12.2 * r);
  ctx.lineTo(6 * r, 13.6 * r);
  ctx.moveTo(11 * r, 12.2 * r);
  ctx.lineTo(12 * r, 13.6 * r);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}
