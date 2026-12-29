// Período del precio en alquileres temporarios. MercadoLibre no nos da este dato:
// se guarda aparte (tabla publicacion_periodo_precio). Sin fila = 'noche'.

export const DEFAULT_PRICE_PERIOD = 'noche';

export const PRICE_PERIODS = [
  { value: 'noche', label: 'Noche' },
  { value: 'semana', label: 'Semana' },
  { value: 'quincena', label: 'Quincena' },
  { value: 'mes', label: 'Mes' },
];

export const isPricePeriod = (value) => PRICE_PERIODS.some((p) => p.value === value);

export const periodSuffix = (value) => `/${isPricePeriod(value) ? value : DEFAULT_PRICE_PERIOD}`;

/** Devuelve la propiedad con el período aplicado. Solo afecta a los temporarios. */
export function withPricePeriod(property, period) {
  if (!property?.pricePeriod) return property;
  const pricePeriod = isPricePeriod(period) ? period : DEFAULT_PRICE_PERIOD;
  return { ...property, pricePeriod, priceLabel: periodSuffix(pricePeriod) };
}
