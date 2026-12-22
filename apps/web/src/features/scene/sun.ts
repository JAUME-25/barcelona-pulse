/**
 * Dónde está el sol en Barcelona en un instante. Es astronomía, no un dato de la fuente: con ella se
 * ilumina la maqueta. Aproximación de la NOAA (declinación y ecuación del tiempo): el error es de
 * décimas de grado, de sobra para una luz.
 */

const BARCELONA = { longitude: 2.17, latitude: 41.39 } as const;

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

export interface SunPosition {
  /** Grados sobre el horizonte; negativo, de noche. */
  altitude: number;
  /** Grados desde el norte, en el sentido del reloj. */
  azimuth: number;
  /** Antes del mediodía solar: el sol sube. */
  rising: boolean;
}

export function sunPosition(ms: number): SunPosition {
  const days = ms / DAY_MS - 10_957.5; // desde el 1 de enero de 2000 a mediodía (J2000)
  const meanLongitude = (280.46 + 0.9856474 * days) * RAD;
  const anomaly = (357.528 + 0.9856003 * days) * RAD;
  const ecliptic = meanLongitude + (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * days) * RAD;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(ecliptic));
  const ascension = Math.atan2(Math.cos(obliquity) * Math.sin(ecliptic), Math.cos(ecliptic));
  const sidereal = (280.46061837 + 360.98564736629 * days + BARCELONA.longitude) * RAD;
  const hourAngle = Math.atan2(Math.sin(sidereal - ascension), Math.cos(sidereal - ascension));

  const lat = BARCELONA.latitude * RAD;
  const altitude = Math.asin(
    Math.sin(lat) * Math.sin(declination) +
      Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle),
  );
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(hourAngle),
  );
  return {
    altitude: altitude / RAD,
    azimuth: (azimuth / RAD + 360) % 360,
    rising: hourAngle < 0,
  };
}
