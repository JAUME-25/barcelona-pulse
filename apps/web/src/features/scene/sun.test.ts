import { describe, expect, it } from 'vitest';
import { localClock, localMidnight } from '../history/time';
import { sunPosition } from './sun';

/** El sol toca el horizonte: medio disco más la refracción. */
const HORIZON = -0.833;

/**
 * Salida y puesta entre dos instantes (un día de Barcelona), al minuto. En estas latitudes hay una
 * de cada todos los días del año.
 */
function sunTimes(from: number, to: number): { rise: number; set: number } {
  const crossing = (rising: boolean): number => {
    let best = from;
    let previous = sunPosition(from).altitude;
    for (let ms = from + 600_000; ms <= to; ms += 600_000) {
      const { altitude } = sunPosition(ms);
      if (
        rising
          ? previous < HORIZON && altitude >= HORIZON
          : previous >= HORIZON && altitude < HORIZON
      ) {
        // Lineal dentro de los diez minutos: la altura del sol casi lo es.
        best = ms - 600_000 * ((altitude - HORIZON) / (altitude - previous));
      }
      previous = altitude;
    }
    return best;
  };
  return { rise: crossing(true), set: crossing(false) };
}

const minutes = (clock: string) => {
  const [h = 0, m = 0] = clock.split(':').map(Number);
  return h * 60 + m;
};

describe('el sol en Barcelona', () => {
  // Horas de api.sunrise-sunset.org para 41,39 N 2,17 E, consultadas el 22-12-2026.
  it.each([
    ['2026-06-21', '2026-06-22', '06:17', '21:28'],
    ['2026-12-21', '2026-12-22', '08:13', '17:24'],
    ['2026-03-20', '2026-03-21', '06:54', '19:03'],
  ])('sale y se pone cuando toca el %s', (day, next, rise, set) => {
    const times = sunTimes(localMidnight(day), localMidnight(next));
    const clock = (ms: number) => minutes(localClock(new Date(ms).toISOString()));
    expect(Math.abs(clock(times.rise) - minutes(rise))).toBeLessThanOrEqual(2);
    expect(Math.abs(clock(times.set) - minutes(set))).toBeLessThanOrEqual(2);
  });

  it('al mediodía solar de junio está al sur y a unos 72° de altura', () => {
    const noon = sunPosition(Date.parse('2026-06-21T11:53:00Z'));
    expect(noon.altitude).toBeCloseTo(72, 0);
    expect(Math.abs(noon.azimuth - 180)).toBeLessThan(2);
  });

  it('por la mañana sube por el este y por la tarde baja por el oeste', () => {
    const morning = sunPosition(Date.parse('2026-05-13T06:30:00Z'));
    const evening = sunPosition(Date.parse('2026-05-13T17:30:00Z'));
    expect(morning.rising).toBe(true);
    expect(morning.azimuth).toBeLessThan(120);
    expect(evening.rising).toBe(false);
    expect(evening.azimuth).toBeGreaterThan(240);
  });

  it('de madrugada está bajo el horizonte', () => {
    expect(sunPosition(Date.parse('2026-05-13T01:00:00Z')).altitude).toBeLessThan(-18);
  });
});
