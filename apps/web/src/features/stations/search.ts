import type { StationItem } from '../../api/client';
import { stationName } from './names';

// Buscar una estación como la buscaría cualquiera: «calle Rosselló 200», «avenida Meridiana»,
// «plaza Cataluña» no están escritas así en la fuente («C/ ROSSELLÓ, 210», «AV. MERIDIANA, 47 (D)»).

/** Sin acentos ni mayúsculas, y sin los signos que se escriben de varias formas: «paral·lel»,
 *  «paral.lel» y «parallel» son lo mismo, y «d’Urgell» y «d'Urgell» también. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[·.'’`´]/g, '')
    .toLowerCase();
}

/** Cómo se escribe cada tipo de vía, en catalán, en castellano y abreviado. */
const STREET_TYPES: Readonly<Record<string, readonly string[]>> = {
  c: ['c', 'cl', 'carrer', 'calle'],
  av: ['av', 'avda', 'avd', 'avinguda', 'avenida'],
  pg: ['pg', 'passeig', 'paseo'],
  pl: ['pl', 'pla', 'placa', 'plaza', 'pza'],
  rbla: ['rbla', 'rambla', 'rambles', 'ramblas'],
  rda: ['rda', 'ronda'],
  trav: ['trav', 'travessera', 'travesera'],
  ptge: ['ptge', 'passatge', 'pasaje'],
  ctra: ['ctra', 'crta', 'carretera'],
};
const TYPE_OF = new Map(
  Object.entries(STREET_TYPES).flatMap(([type, ways]) => ways.map((way) => [way, type] as const)),
);

/** Palabras que no ayudan a encontrar nada: están en la mitad de las calles o sobran. */
const FILLERS = new Set('de del dels la les el els los las d l i y a al n num numero'.split(' '));

/** Formas castellanas o abreviadas de palabras que la fuente escribe en catalán. */
const SAME_WORD: Readonly<Record<string, string>> = {
  cataluna: 'catalunya',
  san: 'sant',
  santo: 'sant',
  st: 'sant',
  sta: 'santa',
  alejandro: 'alexandre',
  alfonso: 'alfons',
  andres: 'andreu',
  antonio: 'antoni',
  carlos: 'carles',
  eduardo: 'eduard',
  enrique: 'enric',
  esteban: 'esteve',
  felipe: 'felip',
  francisco: 'francesc',
  gervasio: 'gervasi',
  jaime: 'jaume',
  jorge: 'jordi',
  jose: 'josep',
  juan: 'joan',
  luis: 'lluis',
  miguel: 'miquel',
  pablo: 'pau',
  pedro: 'pere',
  vicente: 'vicenc',
  alicante: 'alacant',
  aragon: 'arago',
  cerdena: 'sardenya',
  corcega: 'corsega',
  gerona: 'girona',
  lepanto: 'lepant',
  lerida: 'lleida',
  marruecos: 'marroc',
  mejico: 'mexic',
  mexico: 'mexic',
  napoles: 'napols',
  provenza: 'provenca',
  rosellon: 'rossello',
  almirante: 'almirall',
  almogavares: 'almogavers',
  bruch: 'bruc',
  capitan: 'capita',
  conde: 'comte',
  enamorados: 'enamorats',
  paralelo: 'parallel',
  pujadas: 'pujades',
  rey: 'rei',
  virrey: 'virrei',
  bajada: 'baixada',
  caminos: 'camins',
  catalanas: 'catalanes',
  ciento: 'cent',
  ciudadela: 'ciutadella',
  concepcion: 'concepcio',
  consejo: 'consell',
  constitucion: 'constitucio',
  cortes: 'corts',
  diputacion: 'diputacio',
  espana: 'espanya',
  estacion: 'estacio',
  estadio: 'estadi',
  exposicion: 'exposicio',
  jardines: 'jardins',
  mayo: 'maig',
  norte: 'nord',
  nueva: 'nova',
  once: 'onze',
  parque: 'parc',
  puerto: 'port',
  septiembre: 'setembre',
  teleferico: 'teleferic',
  trinidad: 'trinitat',
  triunfo: 'triomf',
  universidad: 'universitat',
};
/** Lo que puede estar escribiéndose: «provenz» va camino de «provenza», que es «provença». */
const formsOf = (word: string): readonly string[] =>
  word.length < 4
    ? [word]
    : [
        word,
        ...Object.entries(SAME_WORD).flatMap(([way, ours]) => (way.startsWith(word) ? [ours] : [])),
      ];

/** El apóstrofo separa: «d’Urgell» se busca por «Urgell». */
const spaced = (text: string) => normalizeForSearch(text.replace(/['’`´]/g, ' '));
const wordsOf = (text: string) =>
  spaced(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => SAME_WORD[w] ?? w);

interface Query {
  /** Tal cual, para cuando ya coincide. */
  text: string;
  /** Cada palabra, con las formas en que puede estar en la fuente. */
  words: readonly (readonly string[])[];
  /** «av» si se ha escrito «avenida»: ordena, no descarta. */
  type: string | null;
  /** El número de portal, si lo último que se escribe es uno detrás de una calle. */
  number: number | null;
}

let parsed: { query: string; result: Query } | null = null;

/** La misma búsqueda se mira en cada estación: se descompone una vez. */
function parse(query: string): Query {
  if (parsed?.query !== query) parsed = { query, result: read(query) };
  return parsed.result;
}

function read(query: string): Query {
  const all = wordsOf(query);
  const last = all.at(-1);
  const number =
    all.length > 1 && last !== undefined && /^\d{1,4}$/.test(last) ? Number(last) : null;
  const rest = number === null ? all : all.slice(0, -1);
  const type = rest.map((w) => TYPE_OF.get(w)).find((x) => x !== undefined) ?? null;
  const words = rest.filter((w) => !FILLERS.has(w) && !TYPE_OF.has(w)).map(formsOf);
  return { text: normalizeForSearch(query.trim()), words, type, number };
}

interface Indexed {
  name: string;
  raw: string;
  /** El nombre con los apóstrofos separados, para encontrar el número que sigue a la calle. */
  line: string;
  words: readonly string[];
  types: ReadonlySet<string>;
  neighbourhood: string;
  district: string;
  place: readonly string[];
}

// Al reproducir con una búsqueda puesta, se filtra en cada paso: los nombres no cambian.
const INDEX = new Map<string, Indexed>();
const MAX_INDEXED = 5000;

function indexOf(station: StationItem): Indexed {
  const shown = stationName(station);
  const key = [shown, station.name, station.neighbourhood, station.district].join('\u0000');
  const known = INDEX.get(key);
  if (known !== undefined) return known;
  const words = wordsOf(shown);
  const indexed: Indexed = {
    name: normalizeForSearch(shown),
    raw: normalizeForSearch(station.name),
    line: spaced(shown),
    words,
    types: new Set(words.flatMap((w) => TYPE_OF.get(w) ?? [])),
    neighbourhood: normalizeForSearch(station.neighbourhood ?? ''),
    district: normalizeForSearch(station.district ?? ''),
    place: wordsOf(`${station.neighbourhood ?? ''} ${station.district ?? ''}`),
  };
  if (INDEX.size >= MAX_INDEXED) INDEX.clear();
  INDEX.set(key, indexed);
  return indexed;
}

const FAR = 400;

/** Portales de diferencia con el que se busca. «60-64» son los tres; sin número, lejos de todo. */
function numberGap(station: Indexed, query: Query): number {
  if (query.number === null) return 0;
  // El número que va detrás de la calle buscada: en un cruce, la otra tiene el suyo.
  const at = (query.words.at(-1) ?? []).map((w) => station.line.indexOf(w)).find((i) => i >= 0);
  const after = station.line.slice(at ?? 0);
  const match = /(\d+)(?:\s*-\s*(\d+))?/.exec(after);
  if (match === null) return FAR;
  const from = Number(match[1]);
  const to = match[2] === undefined ? from : Number(match[2]);
  if (query.number >= from && query.number <= to) return 0;
  return Math.min(Math.abs(query.number - from), Math.abs(query.number - to), FAR);
}

/**
 * Por dónde casa una estación con la búsqueda, de más a menos: su número, su nombre, su barrio o su
 * distrito; null si no casa. «Gràcia» es antes la Vila de Gràcia que Vallcarca, que solo comparte
 * distrito, y «Rosselló 200» es antes el 210 que el 354.
 */
export function searchRank(station: StationItem, query: string): number | null {
  const q = parse(query);
  if (q.text === '') return 1;
  if (normalizeForSearch(station.sourceStationId) === q.text) return 0;
  const s = indexOf(station);
  if (s.name.includes(q.text) || s.raw.includes(q.text)) return 1;
  const among = (words: readonly string[]) => (forms: readonly string[]) =>
    words.some((x) => forms.some((w) => x.startsWith(w)));
  const inName = among(s.words);
  const inPlace = among(s.place);
  // Solo el tipo («la Rambla 75»): entonces sí que descarta.
  const named =
    q.words.length === 0
      ? q.type !== null && s.types.has(q.type)
      : q.words.some(inName) && q.words.every((w) => inName(w) || inPlace(w));
  if (named) {
    const otherType = q.type !== null && !s.types.has(q.type);
    return 1 + numberGap(s, q) / 1000 + (otherType ? 0.5 : 0);
  }
  if (s.neighbourhood.includes(q.text)) return 2;
  if (s.district.includes(q.text)) return 3;
  // El identificador a medias («demo-04»), lo último: casi nadie lo busca.
  if (normalizeForSearch(station.sourceStationId).includes(q.text)) return 4;
  return q.words.length > 0 && q.words.every(inPlace) ? 3 : null;
}

/** Desde aquí, lo que casa es el barrio, el distrito o el identificador, y no el nombre. */
const BY_PLACE = 2;

/**
 * Las que casan, de más a menos. Quien escribe «paseo de Gracia» busca una calle: si la hay, sobran las
 * del distrito de Gràcia. Con «Gràcia» a secas, no.
 */
export function rankStations(
  stations: readonly StationItem[],
  query: string,
): { station: StationItem; rank: number }[] {
  const q = parse(query);
  const found = stations.flatMap((station) => {
    const rank = searchRank(station, query);
    return rank === null ? [] : [{ station, rank }];
  });
  const street = q.type !== null || q.number !== null;
  return street && found.some(({ rank }) => rank < BY_PLACE)
    ? found.filter(({ rank }) => rank < BY_PLACE)
    : found;
}

/** El portal que se busca, si en esa calle ninguna estación lo tiene: se enseñan las más próximas. */
export function missingNumber(best: StationItem | undefined, query: string): number | null {
  const q = parse(query);
  if (best === undefined || q.number === null) return null;
  const s = indexOf(best);
  if (s.name.includes(q.text) || normalizeForSearch(best.sourceStationId) === q.text) return null;
  const gap = numberGap(s, q);
  return gap === 0 || gap === FAR ? null : q.number;
}
