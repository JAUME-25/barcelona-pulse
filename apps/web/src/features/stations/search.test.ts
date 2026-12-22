import { describe, expect, it } from 'vitest';
import { stationFixture } from '../../test/fixtures';
import { AVAILABILITY_ORDER, filterStations } from './availability';
import { stationName } from './names';
import { missingNumber } from './search';

const every = new Set(AVAILABILITY_ORDER);
// Nombres tal como los publica Bicing.
const stations = [
  ['C/ ROSSELLÓ, 108-110', 'la Nova Esquerra de l’Eixample'],
  ['C/ ROSSELLÓ, 261', 'la Dreta de l’Eixample'],
  ['C/ ROSSELLÓ, 354', 'la Sagrada Família'],
  ['C/ ROCAFORT, 214 | C/ ROSSELLÓ', 'la Nova Esquerra de l’Eixample'],
  ['AV. MERIDIANA, 47 (D)', 'el Fort Pienc'],
  ['PL. CATALUNYA, 7', 'la Dreta de l’Eixample'],
  ['RBLA. CATALUNYA, 47', 'la Dreta de l’Eixample'],
  ["C/ DEL COMTE D'URGELL 75 B", 'l’Antiga Esquerra de l’Eixample'],
  ['LA RAMBLA, 75', 'el Raval'],
  ['PG. DE SANT JOAN, 95', 'la Dreta de l’Eixample'],
  ['C/ MARINA, 199', 'el Poblenou'],
  ['C/ PROVENÇA, 322', 'la Dreta de l’Eixample'],
  ['PG. DE GRÀCIA, 61', 'la Dreta de l’Eixample'],
  ['C/ TORRENT DE LES FLORS, 104', 'la Vila de Gràcia'],
].map(([name = '', neighbourhood = ''], i) =>
  stationFixture({ id: i + 1, name, sourceStationId: String(900 + i), neighbourhood }),
);
const find = (query: string) => filterStations(stations, query, every).map((s) => stationName(s));

describe('buscar como se habla', () => {
  it('el tipo de vía vale entero, abreviado, en catalán o en castellano', () => {
    for (const query of ['avenida meridiana', 'Avinguda Meridiana', 'av meridiana', 'meridiana']) {
      expect(find(query)).toEqual(['Av. Meridiana, 47 (D)']);
    }
    expect(find('calle del conde de urgel')).toEqual(['C/ del Comte d’Urgell 75 B']);
    expect(find('carrer urgell')).toEqual(['C/ del Comte d’Urgell 75 B']);
    expect(find('paseo de san juan 100')).toEqual(['Pg. de Sant Joan, 95']);
  });

  it('con número de portal, primero las más próximas de esa calle', () => {
    expect(find('Rosselló 230')).toEqual([
      'C/ Rosselló, 261',
      'C/ Rosselló, 108-110',
      'C/ Rosselló, 354',
      'C/ Rocafort, 214 | C/ Rosselló', // el 214 es de Rocafort
    ]);
    expect(find('calle rossello, 109')[0]).toBe('C/ Rosselló, 108-110');
    expect(find('la rambla 75')).toEqual(['La Rambla, 75', 'Rbla. Catalunya, 47']);
  });

  it('el tipo ordena, pero no esconde la misma calle con otro nombre', () => {
    expect(find('plaza cataluña 7')).toEqual(['Pl. Catalunya, 7', 'Rbla. Catalunya, 47']);
  });

  it('en castellano, y también a medio escribir', () => {
    for (const query of ['provenza 320', 'provenz', 'Provença', 'prov']) {
      expect(find(query)).toEqual(['C/ Provença, 322']);
    }
  });

  it('quien busca una calle no quiere el barrio entero; quien busca el barrio, sí', () => {
    expect(find('paseo de gracia')).toEqual(['Pg. de Gràcia, 61']);
    expect(find('gracia')).toEqual(['Pg. de Gràcia, 61', 'C/ Torrent de les Flors, 104']);
    // Si no hay calle que se llame así, el barrio es mejor que nada.
    expect(find('plaza poblenou')).toEqual(['C/ Marina, 199']);
  });

  it('calle y barrio a la vez', () => {
    expect(find('marina poblenou')).toEqual(['C/ Marina, 199']);
    expect(find('marina raval')).toEqual([]);
  });

  it('dice qué portal no tiene estación, y calla si lo tiene o no se busca ninguno', () => {
    const missing = (query: string) =>
      missingNumber(filterStations(stations, query, every)[0], query);
    expect(missing('rosselló 230')).toBe(230);
    expect(missing('rosselló 261')).toBeNull();
    expect(missing('rosselló 109')).toBeNull();
    expect(missing('rosselló')).toBeNull();
    expect(missing('no existe 12')).toBeNull();
  });
});
