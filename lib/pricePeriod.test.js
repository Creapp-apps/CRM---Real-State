import { describe, it, expect } from 'vitest';
import { periodSuffix, withPricePeriod } from './pricePeriod';

const temporario = { pricePeriod: 'noche', priceLabel: '/noche' };

describe('pricePeriod', () => {
  it('arma el sufijo y cae en noche si el valor no es válido', () => {
    expect(periodSuffix('mes')).toBe('/mes');
    expect(periodSuffix('quincena')).toBe('/quincena');
    expect(periodSuffix('anio')).toBe('/noche');
    expect(periodSuffix(undefined)).toBe('/noche');
  });

  it('aplica el período guardado a un temporario', () => {
    expect(withPricePeriod(temporario, 'mes')).toEqual({ pricePeriod: 'mes', priceLabel: '/mes' });
    expect(withPricePeriod(temporario, undefined)).toEqual(temporario);
  });

  it('no toca ventas ni alquileres comunes', () => {
    const alquiler = { pricePeriod: null, priceLabel: '/mes' };
    expect(withPricePeriod(alquiler, 'semana')).toBe(alquiler);
  });
});
