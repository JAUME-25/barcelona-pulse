// Descarga el relieve de Barcelona y alrededores (Terrain Tiles de AWS Open Data, formato
// «terrarium») y lo guarda en apps/web/public/relief para que el mapa no dependa de otro servidor.
//
//   node scripts/build-relief.mjs
//
// La altitud se redondea a 1/8 de metro: de sobra para sombrear laderas y las teselas pesan la
// mitad. Fuentes de los datos: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../apps/web/public/relief');
const BOUNDS = { west: 1.85, south: 41.24, east: 2.42, north: 41.56 };
const ZOOMS = [8, 9, 10, 11];
const SIZE = 256;

const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z);
};

/** Un PNG RGB de 8 bits sin entrelazar: sus píxeles. */
function decode(png) {
  let at = 8;
  const data = [];
  let channels = 3;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      if (body[8] !== 8 || body[12] !== 0) throw new Error('PNG no admitido');
      channels = { 2: 3, 6: 4 }[body[9]];
      if (channels === undefined) throw new Error('Tipo de color no admitido');
    } else if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = SIZE * channels;
  const out = Buffer.alloc(stride * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const value = raw[y * (stride + 1) + 1 + i];
      const left = i >= channels ? out[y * stride + i - channels] : 0;
      const up = y > 0 ? out[(y - 1) * stride + i] : 0;
      const corner = i >= channels && y > 0 ? out[(y - 1) * stride + i - channels] : 0;
      out[y * stride + i] = (value + predict(filter, left, up, corner)) & 255;
    }
  }
  return { pixels: out, channels };
}

function predict(filter, left, up, corner) {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  const p = left + up - corner;
  const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, body) {
  const head = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  let crc = 0xffffffff;
  for (const byte of head) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(head.length + 8);
  out.writeUInt32BE(body.length, 0);
  head.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, head.length + 4);
  return out;
}

/** Cada fila con el filtro que da la suma más pequeña: el criterio habitual. */
function encode(rgb) {
  const stride = SIZE * 3;
  const rows = [];
  for (let y = 0; y < SIZE; y++) {
    let best = null;
    for (const filter of [1, 2, 3, 4]) {
      const row = Buffer.alloc(stride + 1);
      row[0] = filter;
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const left = i >= 3 ? rgb[y * stride + i - 3] : 0;
        const up = y > 0 ? rgb[(y - 1) * stride + i] : 0;
        const corner = i >= 3 && y > 0 ? rgb[(y - 1) * stride + i - 3] : 0;
        const v = (rgb[y * stride + i] - predict(filter, left, up, corner)) & 255;
        row[i + 1] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (best === null || sum < best.sum) best = { row, sum };
    }
    rows.push(best.row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let total = 0;
let count = 0;
for (const z of ZOOMS) {
  for (let x = tileX(BOUNDS.west, z); x <= tileX(BOUNDS.east, z); x++) {
    for (let y = tileY(BOUNDS.north, z); y <= tileY(BOUNDS.south, z); y++) {
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      const { pixels, channels } = decode(Buffer.from(await response.arrayBuffer()));
      const rgb = Buffer.alloc(SIZE * SIZE * 3);
      for (let i = 0; i < SIZE * SIZE; i++) {
        const metres = pixels[i * channels] * 256 + pixels[i * channels + 1] + pixels[i * channels + 2] / 256 - 32768;
        // El fondo del mar no interesa: llano a nivel cero.
        const value = Math.round((Math.max(metres, 0) + 32768) * 8) / 8;
        rgb[i * 3] = Math.floor(value / 256);
        rgb[i * 3 + 1] = Math.floor(value) % 256;
        rgb[i * 3 + 2] = Math.round((value % 1) * 256);
      }
      const png = encode(rgb);
      const file = join(OUT, String(z), String(x), `${y}.png`);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, png);
      total += png.length;
      count++;
    }
  }
}
console.log(`${count} teselas, ${Math.round(total / 1024)} KB`);
