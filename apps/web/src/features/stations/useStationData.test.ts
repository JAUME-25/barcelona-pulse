import { describe, expect, it } from 'vitest';
import { demoSource, observedSource } from '../../test/fixtures';
import { pickDefaultSource } from './useStationData';

describe('la fuente por defecto', () => {
  it('prefiere los datos observados a la demo y nunca las mezcla', () => {
    expect(pickDefaultSource([demoSource, observedSource])?.id).toBe('bicing-bcn');
    expect(pickDefaultSource([demoSource])?.id).toBe('demo');
    expect(pickDefaultSource([{ ...observedSource, period: null }, demoSource])?.id).toBe('demo');
  });
});
