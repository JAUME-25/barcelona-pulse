import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type LngLat,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import { groundIndex, labelOpacity, radiusPx, unitPx, type Bar } from './bars';
import { hexToRgb } from './light';

/**
 * Las estaciones como columnas de planta octogonal (una manzana del Eixample), en una capa propia
 * de WebGL2 dentro del mapa. Todas van en una sola llamada de dibujo por parte (sombras, suelos,
 * columnas, tapas, halos y números), y el paso de un estado al siguiente lo hace la GPU: moverse
 * por el día no pasa por el motor de teselas ni cuesta más con más estaciones.
 *
 * La altura transita de un estado observado al siguiente; el número es siempre el del estado.
 */

const SIDES = 8;
const TRANSITION_MS = 240;
/** Flotantes por estación: sitio (2), y dos veces alto, tapa, hueco, tenue, suelo y color (8). */
const STRIDE = 18;
const LABEL_STRIDE = 11;

const PRISM_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 a_shape;   // esquina (xy), arriba (z), tapa (w)
layout(location=1) in vec2 a_normal;
layout(location=2) in vec2 i_pos;
layout(location=3) in vec4 i_a;       // alto, tapa, hueco, tenue
layout(location=4) in vec4 i_ac;      // color, suelo
layout(location=5) in vec4 i_b;
layout(location=6) in vec4 i_bc;
uniform mat4 u_matrix;
uniform float u_t, u_radius, u_unit, u_lid;
out vec3 v_color;
out vec2 v_normal;
out float v_cap, v_height, v_hollow, v_dim, v_edge, v_total;
void main() {
  vec4 s = mix(i_a, i_b, u_t);
  float h = s.x * u_unit;
  float r = u_radius;
  float z = a_shape.z * h;
  float keep = step(0.001, s.x);
  if (u_lid > 0.5) {
    // La tapa de las llenas: una losa más ancha, encima.
    r *= 1.0 + 0.55 * s.y;
    z = h + a_shape.z * u_radius * 0.42;
    keep *= step(0.02, s.y);
  }
  v_color = mix(i_ac.rgb, i_bc.rgb, u_t);
  v_normal = a_normal;
  v_cap = a_shape.w;
  v_height = a_shape.z * s.x;
  v_total = s.x;
  v_hollow = s.z;
  v_dim = s.w;
  v_edge = 0.0;
  gl_Position = u_matrix * vec4(i_pos + a_shape.xy * r * keep, z * keep, 1.0);
}`;

const PRISM_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_color;
in vec2 v_normal;
in float v_cap, v_height, v_hollow, v_dim, v_edge, v_total;
uniform vec3 u_sun;      // dirección horizontal (xy) y altura (z), 0 a 1
uniform vec3 u_ground;
uniform float u_night, u_alpha, u_marks;
out vec4 color;
void main() {
  float facing = dot(normalize(v_normal + 1e-5), u_sun.xy) * 0.5 + 0.5;
  // La cara en sombra no se ensucia de gris: se satura, como el plástico pintado.
  vec3 deep = pow(v_color, vec3(1.45)) * 0.8;
  vec3 day = mix(mix(deep, v_color, facing * 0.92), min(v_color * 1.05 + 0.02, 1.0), v_cap);
  // De noche la columna es la lámpara: brilla más arriba que en la base.
  float glow = mix(0.52 + 0.42 * clamp(v_height / max(v_total, 1.0), 0.0, 1.0), 1.12, v_cap);
  vec3 c = mix(day, v_color * glow, u_night);
  // Una marca cada diez bicis, para leer la altura de cerca.
  float m = abs(fract(v_height / 10.0 + 0.5) - 0.5) * 10.0;
  float w = fwidth(v_height) * 0.9;
  float mark = (1.0 - smoothstep(w * 0.5, w, m)) * step(5.0, v_height) * (1.0 - v_cap);
  c = mix(c, c * 0.62, mark * u_marks);
  float alpha = u_alpha;
  c = mix(c, u_ground, v_dim * 0.72);
  if (v_hollow > 0.01) {
    // Hueca: el cuerpo translúcido; las aristas y la tapa las dibuja el mismo color, más denso.
    alpha *= mix(1.0, mix(0.34, 0.16, v_cap), v_hollow);
  }
  color = vec4(c * alpha, alpha);
}`;

const FLAT_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_quad;
layout(location=2) in vec2 i_pos;
layout(location=3) in vec4 i_a;
layout(location=4) in vec4 i_ac;
layout(location=5) in vec4 i_b;
layout(location=6) in vec4 i_bc;
uniform mat4 u_matrix;
uniform float u_t, u_radius, u_unit, u_night, u_mode;
uniform int u_only;
uniform float u_open;
uniform vec3 u_shadow;   // hacia dónde cae (xy) y cuánto se alarga (z)
out vec2 v_uv;
out vec3 v_color;
out float v_kind, v_dim, v_len, v_height;
void main() {
  vec4 s = mix(i_a, i_b, u_t);
  v_color = mix(i_ac.rgb, i_bc.rgb, u_t);
  v_kind = u_t < 0.5 ? i_ac.a : i_bc.a;
  v_dim = s.w;
  v_height = s.x;
  vec2 p;
  if (u_mode < 0.5) {
    // Suelo: un cuadro alrededor de la planta. El anillo se abre de cerca, para que quepa su cifra.
    v_uv = a_quad * 1.2;
    p = a_quad * 1.2 * u_radius * u_open;
    v_len = 0.0;
  } else if (u_mode < 1.5) {
    // Sombra: una cápsula desde la base hasta donde cae la punta.
    float len = s.x * u_unit * u_shadow.z / u_radius;
    vec2 dir = u_shadow.xy;
    vec2 side = vec2(-dir.y, dir.x);
    float along = a_quad.x > 0.0 ? len + 1.1 : -1.1;
    v_uv = vec2(along, a_quad.y * 1.1);
    v_len = len;
    p = (dir * along + side * a_quad.y * 1.1) * u_radius * step(0.001, s.x);
  } else if (u_mode < 2.5) {
    // Charco de luz: mayor cuantas más bicis.
    v_uv = a_quad;
    v_len = 0.0;
    p = a_quad * u_radius * (2.6 + 0.16 * s.x);
  } else {
    // El anillo de una sola: la elegida o la que está bajo el ratón.
    v_uv = a_quad * 3.0;
    v_len = 0.0;
    p = gl_InstanceID == u_only ? a_quad * 3.0 * u_radius : vec2(0.0);
  }
  gl_Position = u_matrix * vec4(i_pos + p, 0.0, 1.0);
}`;

const FLAT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec3 v_color;
in float v_kind, v_dim, v_len, v_height;
uniform float u_mode, u_night, u_strength;
uniform vec3 u_shade, u_ground, u_ink;
out vec4 color;
float octagon(vec2 p, float r) {
  p = abs(p);
  return max(max(p.x, p.y), (p.x + p.y) * 0.7071) - r;
}
void main() {
  float aa = fwidth(v_uv.x) + 1e-4;
  if (u_mode < 0.5) {
    int kind = int(v_kind + 0.5);
    if (kind == 0) discard;
    float d = octagon(v_uv, 1.0);
    float alpha = 0.0;
    vec3 c = v_color;
    float ring = 1.0 - smoothstep(0.17 - aa, 0.17 + aa, abs(d + 0.17));
    if (kind == 1) {
      alpha = ring;
      float inside = 1.0 - smoothstep(-aa, aa, d + 0.3);
      c = mix(c, u_ground, inside * (1.0 - ring));
      alpha = max(alpha, inside * 0.85);
    } else if (kind == 2) {
      float angle = atan(v_uv.y, v_uv.x) / 6.28318 * 8.0;
      alpha = ring * step(0.42, fract(angle + 0.2)) * 0.9;
    } else if (kind == 3) {
      float fill = 1.0 - smoothstep(-aa, aa, d);
      float slash = 1.0 - smoothstep(0.13, 0.13 + aa, abs(v_uv.x + v_uv.y) * 0.7071);
      alpha = fill * 0.92;
      c = mix(c, u_ground, slash);
    } else {
      alpha = 1.0 - smoothstep(-aa, aa, octagon(v_uv, 0.62));
    }
    c = mix(c, u_ground, v_dim * 0.72);
    if (alpha < 0.01) discard;
    color = vec4(c * alpha, alpha);
  } else if (u_mode < 1.5) {
    vec2 q = vec2(v_uv.x - clamp(v_uv.x, 0.0, v_len), v_uv.y);
    float d = octagon(q, 0.96);
    float alpha = (1.0 - smoothstep(-aa, aa, d)) * u_strength * (1.0 - v_dim);
    // La sombra se deshace hacia la punta, como con un sol que no es un punto.
    alpha *= 1.0 - 0.55 * smoothstep(0.0, max(v_len, 0.01), v_uv.x);
    color = vec4(u_shade * alpha, alpha);
  } else if (u_mode > 2.5) {
    float d = abs(octagon(v_uv, 2.1)) - 0.2;
    float alpha = (1.0 - smoothstep(-aa, aa, d)) * u_strength;
    color = vec4(u_ink * alpha, alpha);
  } else {
    float r = length(v_uv);
    float alpha = pow(max(1.0 - r, 0.0), 2.2) * u_strength * step(0.5, v_height) * (1.0 - v_dim);
    // Aditivo: la luz se suma al suelo.
    color = vec4(v_color * alpha, 0.0);
  }
}`;

const LABEL_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_quad;
layout(location=1) in vec2 i_pos;
layout(location=2) in float i_height;
layout(location=3) in vec2 i_cell;
layout(location=4) in vec3 i_ink;
layout(location=5) in vec3 i_halo;
uniform mat4 u_matrix;
uniform vec2 u_viewport, u_size, u_grid;
uniform float u_unit, u_depth;
out vec2 v_uv;
out vec3 v_ink, v_halo;
out float v_scale;
void main() {
  vec4 at = u_matrix * vec4(i_pos, i_height * u_unit, 1.0);
  // Mengua a lo lejos con su columna, para caber siempre en la tapa.
  v_scale = clamp(u_depth / at.w, 0.55, 1.35);
  at.xy += a_quad * u_size * 0.5 * v_scale / u_viewport * 2.0 * at.w;
  v_ink = i_ink;
  v_halo = i_halo;
  v_uv = (i_cell + vec2(a_quad.x * 0.5 + 0.5, 0.5 - a_quad.y * 0.5)) / u_grid;
  gl_Position = at;
}`;

const LABEL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec3 v_ink, v_halo;
in float v_scale;
uniform sampler2D u_atlas;
uniform float u_alpha;
out vec4 color;
void main() {
  vec4 t = texture(u_atlas, v_uv);
  float a = max(t.r, t.g) * u_alpha * smoothstep(0.55, 0.68, v_scale);
  if (a < 0.01) discard;
  color = vec4(mix(v_halo, v_ink, t.r) * a, a);
}`;

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) throw new Error('Sin shader: el contexto gráfico se ha perdido.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'El shader no compila.');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

/** Prisma octogonal de radio 1 y altura 1: caras laterales y la de arriba. La de abajo no se ve. */
function prism(): Float32Array {
  const corners = Array.from({ length: SIDES }, (_, i) => {
    // Lados paralelos a los ejes del mapa girado: chaflanes en las esquinas.
    const angle = ((i + 0.5) / SIDES) * 2 * Math.PI;
    return [Math.cos(angle) * 1.0824, Math.sin(angle) * 1.0824] as const;
  });
  const out: number[] = [];
  for (let i = 0; i < SIDES; i++) {
    const [ax, ay] = corners[i] ?? [0, 0];
    const [bx, by] = corners[(i + 1) % SIDES] ?? [0, 0];
    const mid = (i + 1) / SIDES;
    const nx = Math.cos(mid * 2 * Math.PI);
    const ny = Math.sin(mid * 2 * Math.PI);
    const side = (x: number, y: number, up: number) => out.push(x, y, up, 0, nx, ny);
    side(ax, ay, 0);
    side(bx, by, 0);
    side(bx, by, 1);
    side(ax, ay, 0);
    side(bx, by, 1);
    side(ax, ay, 1);
    out.push(0, 0, 1, 1, 0, 0, ax, ay, 1, 1, 0, 0, bx, by, 1, 1, 0, 0);
  }
  return new Float32Array(out);
}

const PRISM_VERTICES = SIDES * 9;

/** Números ya dibujados en una textura: cada texto distinto, una celda. */
class LabelAtlas {
  static readonly columns = 16;
  static readonly rows = 16;
  private readonly cells = new Map<string, readonly [number, number]>();
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly cellWidth: number;
  private readonly cellHeight: number;
  dirty = true;

  constructor(cellWidth: number, cellHeight: number) {
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;
    this.canvas = document.createElement('canvas');
    this.canvas.width = cellWidth * LabelAtlas.columns;
    this.canvas.height = cellHeight * LabelAtlas.rows;
    this.context = this.canvas.getContext('2d', { willReadFrequently: false });
  }

  get image(): HTMLCanvasElement {
    return this.canvas;
  }

  /** La tipografía puede llegar después que el mapa: entonces se vuelve a dibujar todo. */
  reset(): void {
    this.cells.clear();
    this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.dirty = true;
  }

  cell(text: string): readonly [number, number] | null {
    const known = this.cells.get(text);
    if (known !== undefined) return known;
    const index = this.cells.size;
    if (this.context === null || index >= LabelAtlas.columns * LabelAtlas.rows) return null;
    const cell = [index % LabelAtlas.columns, Math.floor(index / LabelAtlas.columns)] as const;
    const c = this.context;
    const x = (cell[0] + 0.5) * this.cellWidth;
    const y = (cell[1] + 0.5) * this.cellHeight;
    const size = this.cellHeight * 0.62;
    c.font = `700 ${String(size)}px "Archivo Variable", sans-serif`;
    c.fontStretch = 'semi-condensed';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    // Verde, el halo; rojo, la cifra: el color lo pone el shader según la luz.
    c.strokeStyle = '#0f0';
    c.lineWidth = size * 0.3;
    c.strokeText(text, x, y + size * 0.04);
    c.fillStyle = '#f00';
    c.fillText(text, x, y + size * 0.04);
    this.cells.set(text, cell);
    this.dirty = true;
    return cell;
  }
}

export interface ColumnsLight {
  /** De 0 (día) a 1 (noche). */
  night: number;
  /** Altura y rumbo del sol, en grados. */
  altitude: number;
  azimuth: number;
  /** Color del suelo de la maqueta, para lo atenuado y el interior de los anillos. */
  ground: readonly [number, number, number];
  ink: string;
  halo: string;
}

interface Programs {
  prism: WebGLProgram;
  flat: WebGLProgram;
  label: WebGLProgram;
}

interface Screen {
  x: number;
  y: number;
  topX: number;
  topY: number;
  /** Distancia a la cámara: entre dos columnas bajo el dedo, gana la de delante. */
  depth: number;
}

const DARK = hexToRgb('#0b1a3a');
const WHITE = [1, 1, 1] as const;

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class ColumnsLayer implements CustomLayerInterface {
  readonly id = 'bp-columns';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private programs: Programs | null = null;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();
  private prismVao: WebGLVertexArrayObject | null = null;
  private flatVao: WebGLVertexArrayObject | null = null;
  private labelVao: WebGLVertexArrayObject | null = null;
  private instances: WebGLBuffer | null = null;
  private labels: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private atlas: LabelAtlas | null = null;

  private bars: readonly Bar[] = [];
  private index = new Map<number, number>();
  private readonly origin = MercatorCoordinate.fromLngLat([2.17, 41.4]);
  private data = new Float32Array(0);
  private labelData = new Float32Array(0);
  private labelCount = 0;
  private startedAt = 0;
  private duration = TRANSITION_MS;
  private ease: (t: number) => number = smooth;
  private progress = 1;
  private dataDirty = true;
  private labelsDirty = true;
  private light: ColumnsLight = {
    night: 0,
    altitude: 40,
    azimuth: 120,
    ground: [0.93, 0.95, 0.97],
    ink: '#0b1a3a',
    halo: '#ffffff',
  };
  private matrix = new Float64Array(16);
  private reducedMotion = false;
  private selected: number | null = null;
  private hovered: number | null = null;

  /**
   * Lo que se ve desde ahora. Transita desde lo que hubiera en pantalla en ese momento; con `steady`,
   * a velocidad constante: al reproducir, un paso sigue a otro sin frenar entre medias.
   */
  setBars(bars: readonly Bar[], durationMs = TRANSITION_MS, steady = false): void {
    const t = this.ease(this.currentProgress());
    const next = new Float32Array(bars.length * STRIDE);
    const nextIndex = new Map<number, number>();
    bars.forEach((bar, i) => {
      nextIndex.set(bar.id, i);
      const at = MercatorCoordinate.fromLngLat([bar.longitude, bar.latitude]);
      const o = i * STRIDE;
      next[o] = at.x - this.origin.x;
      next[o + 1] = at.y - this.origin.y;
      this.writeTarget(next, o + 10, bar);
      const old = this.index.get(bar.id);
      if (old === undefined) {
        // Una estación nueva crece desde el suelo.
        next.copyWithin(o + 2, o + 10, o + 18);
        next[o + 2] = 0;
        return;
      }
      const p = old * STRIDE;
      for (let k = 0; k < 8; k++) {
        next[o + 2 + k] = lerp(this.data[p + 2 + k] ?? 0, this.data[p + 10 + k] ?? 0, t);
      }
      next[o + 9] = this.data[p + 17] ?? 0;
    });
    this.data = next;
    this.index = nextIndex;
    this.bars = bars;
    this.dataDirty = true;
    this.labelsDirty = true;
    this.startedAt = performance.now();
    this.duration = this.reducedMotion ? 0 : durationMs;
    this.ease = steady ? (x) => x : smooth;
    this.progress = this.duration === 0 ? 1 : 0;
    this.map?.triggerRepaint();
  }

  setMarked(selected: number | null, hovered: number | null): void {
    if (selected === this.selected && hovered === this.hovered) return;
    this.selected = selected;
    this.hovered = hovered;
    this.map?.triggerRepaint();
  }

  setLight(light: ColumnsLight): void {
    const flip = light.night > 0.5 !== this.light.night > 0.5;
    if (light.ink !== this.light.ink) this.labelsDirty = true;
    this.light = light;
    // Los colores tienen su paso de día y de noche: al cruzar, se escriben los del otro.
    if (flip) this.setBars(this.bars, 500);
    this.map?.triggerRepaint();
  }

  private writeTarget(out: Float32Array, o: number, bar: Bar): void {
    const [r, g, b] = hexToRgb(this.light.night > 0.5 ? bar.night : bar.day);
    out[o] = bar.height;
    out[o + 1] = bar.lid ? 1 : 0;
    out[o + 2] = bar.hollow ? 1 : 0;
    out[o + 3] = bar.dim ? 1 : 0;
    out[o + 4] = r;
    out[o + 5] = g;
    out[o + 6] = b;
    out[o + 7] = groundIndex(bar.ground);
  }

  private currentProgress(): number {
    if (this.duration === 0) return 1;
    return Math.min((performance.now() - this.startedAt) / this.duration, 1);
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.programs = {
      prism: compile(gl, PRISM_VERTEX, PRISM_FRAGMENT),
      flat: compile(gl, FLAT_VERTEX, FLAT_FRAGMENT),
      label: compile(gl, LABEL_VERTEX, LABEL_FRAGMENT),
    };
    this.instances = gl.createBuffer();
    this.labels = gl.createBuffer();

    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    const vertex = (data: Float32Array) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    };
    const instanced = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      for (const [location, size, offset] of [
        [2, 2, 0],
        [3, 4, 2],
        [4, 4, 6],
        [5, 4, 10],
        [6, 4, 14],
      ] as const) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
        gl.vertexAttribDivisor(location, 1);
      }
    };

    this.prismVao = gl.createVertexArray();
    gl.bindVertexArray(this.prismVao);
    vertex(prism());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    instanced();

    this.flatVao = gl.createVertexArray();
    gl.bindVertexArray(this.flatVao);
    vertex(quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    instanced();

    this.labelVao = gl.createVertexArray();
    gl.bindVertexArray(this.labelVao);
    vertex(quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.labels);
    for (const [location, size, offset] of [
      [1, 2, 0],
      [2, 1, 2],
      [3, 2, 3],
      [4, 3, 5],
      [5, 3, 8],
    ] as const) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, LABEL_STRIDE * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    const scale = Math.min(Math.max(window.devicePixelRatio, 1), 2);
    this.atlas = new LabelAtlas(Math.round(40 * scale), Math.round(24 * scale));
    this.texture = gl.createTexture();
    // Si Archivo aún no ha llegado, los números se vuelven a dibujar cuando llegue.
    void document.fonts.load('700 16px "Archivo Variable"', '0').then(() => {
      this.atlas?.reset();
      this.labelsDirty = true;
      this.map?.triggerRepaint();
    });
    this.dataDirty = true;
    this.labelsDirty = true;
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    if (this.programs !== null) {
      for (const program of Object.values(this.programs) as WebGLProgram[])
        gl.deleteProgram(program);
    }
    gl.deleteBuffer(this.instances);
    gl.deleteBuffer(this.labels);
    gl.deleteTexture(this.texture);
    for (const vao of [this.prismVao, this.flatVao, this.labelVao]) gl.deleteVertexArray(vao);
    this.locations.clear();
    this.programs = null;
    this.map = null;
    this.gl = null;
  }

  private uniform(
    program: WebGLProgram,
    prefix: string,
    name: string,
  ): WebGLUniformLocation | null {
    const key = `${prefix}.${name}`;
    let location = this.locations.get(key);
    if (location === undefined) {
      location = this.gl?.getUniformLocation(program, name) ?? null;
      this.locations.set(key, location);
    }
    return location;
  }

  render(gl: WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    const { map, programs } = this;
    if (map === null || programs === null || this.bars.length === 0) return;

    this.progress = this.currentProgress();
    const t = this.ease(this.progress);
    const zoom = map.getZoom();
    const world = 512 * 2 ** zoom;
    const radius = radiusPx(zoom) / world;
    const unit = unitPx(zoom) / world;

    // Las posiciones van relativas a un origen cercano: en coordenadas del mundo, un flotante de 32
    // bits da saltos de más de un metro a escala de calle.
    const m = input.defaultProjectionData.mainMatrix;
    const { x: ox, y: oy } = this.origin;
    const matrix = this.matrix;
    for (let i = 0; i < 16; i++) matrix[i] = Number(m[i]);
    for (let row = 0; row < 4; row++) {
      matrix[12 + row] = Number(m[row]) * ox + Number(m[4 + row]) * oy + Number(m[12 + row]);
    }
    const matrix32 = new Float32Array(matrix);

    if (this.dataDirty) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
      this.dataDirty = false;
    }

    const { altitude, azimuth, ground, night } = this.light;
    const direction = (azimuth * Math.PI) / 180;
    // En el plano del mapa la y crece hacia el sur.
    const toSun = [Math.sin(direction), -Math.cos(direction)] as const;

    const [ir, ig, ib] = hexToRgb(this.light.ink);
    const flat = (mode: number, strength: number, only = -1) => {
      const p = programs.flat;
      const u = (name: string) => this.uniform(p, 'flat', name);
      gl.uniformMatrix4fv(u('u_matrix'), false, matrix32);
      gl.uniform1f(u('u_t'), t);
      gl.uniform1f(u('u_radius'), radius);
      gl.uniform1f(u('u_unit'), unit);
      gl.uniform1f(u('u_night'), night);
      gl.uniform1f(u('u_mode'), mode);
      gl.uniform1f(u('u_strength'), strength);
      gl.uniform3f(u('u_ground'), ground[0], ground[1], ground[2]);
      gl.uniform1i(u('u_only'), only);
      gl.uniform1f(u('u_open'), 1 + 0.6 * labelOpacity(zoom));
      gl.uniform3f(u('u_ink'), ir, ig, ib);
      gl.uniform3f(u('u_shade'), 0.05, 0.1, 0.3);
      const length = Math.min(1 / Math.tan((Math.max(altitude, 6) * Math.PI) / 180), 3.2);
      gl.uniform3f(u('u_shadow'), -toSun[0], -toSun[1], length);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.bars.length);
    };

    // Lo del suelo, sin mirar la profundidad: va pintado sobre el mapa.
    gl.useProgram(programs.flat);
    gl.bindVertexArray(this.flatVao);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const sunlight = Math.min(Math.max((altitude + 1) / 12, 0), 1);
    if (sunlight > 0) flat(1, 0.26 * sunlight);
    if (night > 0) flat(2, 0.62 * night);
    flat(0, 1);
    const selected = this.selected === null ? undefined : this.index.get(this.selected);
    const hovered = this.hovered === null ? undefined : this.index.get(this.hovered);
    if (selected !== undefined) flat(3, 1, selected);
    if (hovered !== undefined && hovered !== selected) flat(3, 0.45, hovered);

    // Las columnas: primero lo que tapan los edificios, tenue; después, lo demás.
    gl.useProgram(programs.prism);
    gl.bindVertexArray(this.prismVao);
    const p = programs.prism;
    const u = (name: string) => this.uniform(p, 'prism', name);
    gl.uniformMatrix4fv(u('u_matrix'), false, matrix32);
    gl.uniform1f(u('u_t'), t);
    gl.uniform1f(u('u_radius'), radius);
    gl.uniform1f(u('u_unit'), unit);
    gl.uniform3f(u('u_sun'), toSun[0], toSun[1], Math.max(altitude, 0) / 90);
    gl.uniform3f(u('u_ground'), ground[0], ground[1], ground[2]);
    gl.uniform1f(u('u_night'), night);
    gl.uniform1f(u('u_marks'), Math.min(Math.max((zoom - 13) / 1.2, 0), 1));
    const draw = (lid: number, alpha: number) => {
      gl.uniform1f(u('u_lid'), lid);
      gl.uniform1f(u('u_alpha'), alpha);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, PRISM_VERTICES, this.bars.length);
    };
    gl.enable(gl.DEPTH_TEST);
    if (zoom > 13.4) {
      gl.depthFunc(gl.GREATER);
      draw(0, 0.3);
    }
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    draw(0, 1);
    draw(1, 1);

    this.drawLabels(gl, programs.label, matrix32, map.getCenter(), zoom, unit);

    gl.bindVertexArray(null);
    if (this.progress < 1) map.triggerRepaint();
  }

  private drawLabels(
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    matrix: Float32Array,
    center: LngLat,
    zoom: number,
    unit: number,
  ): void {
    const alpha = labelOpacity(zoom);
    if (alpha === 0 || this.atlas === null) return;
    if (this.labelsDirty) {
      this.writeLabels(this.atlas);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.labels);
      gl.bufferData(gl.ARRAY_BUFFER, this.labelData, gl.DYNAMIC_DRAW);
      this.labelsDirty = false;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.atlas.dirty) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.atlas.dirty = false;
    }
    gl.useProgram(program);
    gl.bindVertexArray(this.labelVao);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const u = (name: string) => this.uniform(program, 'label', name);
    const { clientWidth, clientHeight } = gl.canvas as HTMLCanvasElement;
    const size = Math.min(1 + Math.max(zoom - 14, 0) * 0.18, 1.5);
    gl.uniformMatrix4fv(u('u_matrix'), false, matrix);
    gl.uniform2f(u('u_viewport'), clientWidth, clientHeight);
    gl.uniform2f(u('u_size'), 40 * size, 24 * size);
    gl.uniform2f(u('u_grid'), LabelAtlas.columns, LabelAtlas.rows);
    gl.uniform1f(u('u_unit'), unit);
    // La distancia al centro de la pantalla: lo que está a esa profundidad va a tamaño natural.
    const at = MercatorCoordinate.fromLngLat(center);
    const [cx, cy] = [at.x - this.origin.x, at.y - this.origin.y];
    gl.uniform1f(u('u_depth'), (matrix[3] ?? 0) * cx + (matrix[7] ?? 0) * cy + (matrix[15] ?? 1));
    gl.uniform1i(u('u_atlas'), 0);
    gl.uniform1f(u('u_alpha'), alpha);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.labelCount);
  }

  private writeLabels(atlas: LabelAtlas): void {
    const out = new Float32Array(this.bars.length * LABEL_STRIDE);
    const night = this.light.night > 0.5;
    const ink = hexToRgb(this.light.ink);
    const ground = hexToRgb(this.light.halo);
    let n = 0;
    this.bars.forEach((bar, i) => {
      if (bar.label === '' || bar.dim) return;
      const cell = atlas.cell(bar.label);
      if (cell === null) return;
      const o = n * LABEL_STRIDE;
      out[o] = this.data[i * STRIDE] ?? 0;
      out[o + 1] = this.data[i * STRIDE + 1] ?? 0;
      out[o + 2] = bar.height;
      out[o + 3] = cell[0];
      out[o + 4] = cell[1];
      // Sobre la tapa, el borde de la cifra es del color de la columna; en el suelo, del suelo.
      const solid = bar.height > 0 && !bar.hollow;
      const color = hexToRgb(night ? bar.night : bar.day);
      const light = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2] > 0.5;
      out.set(solid ? (light ? DARK : WHITE) : ink, o + 5);
      out.set(solid ? color : ground, o + 8);
      n++;
    });
    this.labelData = out.subarray(0, n * LABEL_STRIDE);
    this.labelCount = n;
  }

  /** Dónde cae una columna en la pantalla (píxeles del mapa): la base y la punta. */
  screenOf(id: number): Screen | null {
    const i = this.index.get(id);
    const { map } = this;
    if (i === undefined || map === null) return null;
    return this.project(i, map);
  }

  private project(i: number, map: MapLibreMap): Screen {
    const m = this.matrix;
    const { clientWidth: width, clientHeight: height } = map.getCanvas();
    const o = i * STRIDE;
    const x = this.data[o] ?? 0;
    const y = this.data[o + 1] ?? 0;
    const zoom = map.getZoom();
    const top =
      (lerp(this.data[o + 2] ?? 0, this.data[o + 10] ?? 0, this.ease(this.progress)) *
        unitPx(zoom)) /
      (512 * 2 ** zoom);
    const at = (z: number): [number, number, number] => {
      const k = (row: number) =>
        (m[row] ?? 0) * x + (m[4 + row] ?? 0) * y + (m[8 + row] ?? 0) * z + (m[12 + row] ?? 0);
      const w = k(3);
      return [((k(0) / w) * 0.5 + 0.5) * width, (0.5 - (k(1) / w) * 0.5) * height, w];
    };
    const [bx, by, depth] = at(0);
    const [tx, ty] = at(top);
    return { x: bx, y: by, topX: tx, topY: ty, depth };
  }

  /** La estación bajo un punto de la pantalla, con `reach` píxeles de margen; null si no hay. */
  pick(x: number, y: number, reach: number): number | null {
    const { map } = this;
    if (map === null) return null;
    const limit = radiusPx(map.getZoom()) + reach;
    let best: { id: number; score: number } | null = null;
    this.bars.forEach((bar, i) => {
      if (bar.dim && bar.height === 0) return;
      const s = this.project(i, map);
      const dx = s.topX - s.x;
      const dy = s.topY - s.y;
      const length2 = dx * dx + dy * dy;
      const along =
        length2 === 0 ? 0 : Math.min(Math.max(((x - s.x) * dx + (y - s.y) * dy) / length2, 0), 1);
      const distance = Math.hypot(x - s.x - along * dx, y - s.y - along * dy);
      if (distance > limit) return;
      // Dentro de la columna manda la de delante; en el margen, la más cercana al puntero.
      const outside = Math.max(distance - limit + reach, 0);
      const score = outside * 1000 + s.depth;
      if (best === null || score < best.score) best = { id: bar.id, score };
    });
    return (best as { id: number } | null)?.id ?? null;
  }
}
