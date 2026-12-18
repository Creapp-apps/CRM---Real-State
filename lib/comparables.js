// Comparables de mercado: helpers puros (sin red). El tasador carga link + precio + m²;
// acá se detecta el portal por dominio, se calcula USD/m² y se arma el resumen.

export const MAX_COMPARABLES_FICHA = 6;

const PORTALES = [
  { re: /(^|\.)mercadolibre\.|(^|\.)mercadolivre\./i, id: 'mercadolibre', label: 'MercadoLibre' },
  { re: /(^|\.)zonaprop\.com\.ar$/i, id: 'zonaprop', label: 'Zonaprop' },
  { re: /(^|\.)argenprop\.com$/i, id: 'argenprop', label: 'Argenprop' },
  { re: /(^|\.)remax\.com\.ar$/i, id: 'remax', label: 'RE/MAX' },
  { re: /(^|\.)properati\.com\.ar$/i, id: 'properati', label: 'Properati' },
  { re: /(^|\.)inmuebles24\.com$/i, id: 'inmuebles24', label: 'Inmuebles24' },
];

// Agrega https:// si falta, descarta el #fragment y valida. Devuelve null si no es un link usable.
export function normalizeLink(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  s = s.split('#')[0];
  try {
    const u = new URL(s);
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch { return ''; }
}

// { id, label } del portal según el dominio. Sin link → "Referencia".
export function detectPortal(url) {
  const host = hostOf(url);
  if (!host) return { id: 'referencia', label: 'Referencia' };
  const hit = PORTALES.find(p => p.re.test(host));
  return hit ? { id: hit.id, label: hit.label } : { id: 'otro', label: host };
}

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Normaliza un comparable (formato nuevo o el anterior {direccion, fuente, ...}).
export function normalizeComparable(c = {}) {
  const link = c.link || (/^https?:\/\//i.test(String(c.direccion || '')) ? c.direccion : '') || '';
  const portal = link ? detectPortal(link) : (c.fuente ? { id: 'otro', label: c.fuente } : detectPortal(''));
  const titleRaw = c.titulo || c.direccion || '';
  return {
    link,
    portal,
    titulo: /^https?:\/\//i.test(titleRaw) ? '' : titleRaw,
    precio: toNum(c.precio),
    m2: toNum(c.m2),
    ambientes: toNum(c.ambientes),
    nota: c.nota || '',
    foto: c.foto || '',
  };
}

export function pricePerM2(c) {
  const precio = toNum(c?.precio);
  const m2 = toNum(c?.m2);
  return precio && m2 ? Math.round(precio / m2) : null;
}

// Resumen de USD/m² sobre los comparables con precio y m² válidos.
export function summarize(comparables = []) {
  const vals = comparables.map(pricePerM2).filter(Boolean);
  if (!vals.length) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return {
    count: vals.length,
    avg: Math.round(sum / vals.length),
    min: Math.min(...vals),
    max: Math.max(...vals),
  };
}

// USD/m² de la propiedad tasada y cómo se ubica contra el rango. null si falta algún dato.
export function positionVsRange(valor, superficie, summary) {
  const v = toNum(valor);
  const s = toNum(superficie);
  if (!v || !s || !summary) return null;
  const perM2 = Math.round(v / s);
  let where = 'dentro';
  if (summary.count > 1) {
    if (perM2 < summary.min) where = 'debajo';
    else if (perM2 > summary.max) where = 'encima';
  }
  return { perM2, where };
}
