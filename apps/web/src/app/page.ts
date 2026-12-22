/**
 * Lo que solo dice la dirección de la ciudad. Los enlaces de antes de que hubiera portada no llevan
 * `modo`, pero sí alguno de estos: siguen abriendo lo que abrían.
 */
const CITY_PARAMS = [
  'modo',
  'estacion',
  'vista',
  'dia',
  'hora',
  'desde',
  'buscar',
  'ocultar',
  'distrito',
  'orden',
  'numero',
  'lista',
  'area',
  'radio',
  'nuevas',
  'movidas',
  'quitadas',
  'trasladadas',
  'retiradas',
];

export type Page = 'trip' | 'city';

export function pageOf(search: string, hash: string): Page {
  const params = new URLSearchParams(search);
  return CITY_PARAMS.some((name) => params.has(name)) || hash.startsWith('#mapa=')
    ? 'city'
    : 'trip';
}
