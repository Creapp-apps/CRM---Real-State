/**
 * MercadoLibre API Service
 * Centraliza OAuth2 (Authorization Code + PKCE), el refresh de tokens
 * y la lectura/normalización de publicaciones al formato interno de CMPROP.
 *
 * Los tokens se persisten en Supabase (tabla meli_tokens) vía service_role.
 * Secretos: solo server-side (process.env sin prefijo NEXT_PUBLIC_).
 */

import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { DEFAULT_PRICE_PERIOD, periodSuffix, withPricePeriod } from './pricePeriod';

const CLIENT_ID = process.env.MELI_CLIENT_ID;
const CLIENT_SECRET = process.env.MELI_CLIENT_SECRET;
const REDIRECT_URI = process.env.MELI_REDIRECT_URI;

// Dominio de autorización para Argentina (MLA).
const AUTH_BASE = 'https://auth.mercadolibre.com.ar/authorization';
const API_BASE = 'https://api.mercadolibre.com';
const TOKEN_URL = `${API_BASE}/oauth/token`;

// Cliente Supabase admin (service_role). Mismo patrón que app/api/portal/route.js.
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

/* ──────────────────────────────  PKCE  ────────────────────────────── */

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generatePkce() {
  const codeVerifier = base64url(crypto.randomBytes(32));
  const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function generateState() {
  return base64url(crypto.randomBytes(16));
}

/**
 * Construye la URL de autorización de MercadoLibre.
 */
export function buildAuthUrl({ codeChallenge, state }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTH_BASE}?${params.toString()}`;
}

/* ─────────────────────────  Token exchange  ───────────────────────── */

/**
 * Intercambia el authorization code por tokens y los guarda en Supabase.
 */
export async function exchangeCodeForToken({ code, codeVerifier }) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI token exchange] HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  await saveTokens(data);
  return data;
}

/**
 * Renueva el access_token usando el refresh_token (single-use: MELI devuelve uno nuevo).
 */
async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: refreshToken,
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI token refresh] HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  await saveTokens(data);
  return data;
}

/**
 * Persiste (upsert) los tokens en Supabase. Guarda SIEMPRE el último refresh_token.
 */
async function saveTokens(tokenData) {
  const expiresAt = new Date(Date.now() + (tokenData.expires_in || 21600) * 1000).toISOString();

  const row = {
    meli_user_id: tokenData.user_id,
    access_token: tokenData.access_token,
    refresh_token: tokenData.refresh_token,
    expires_at: expiresAt,
    scope: tokenData.scope || null,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabaseAdmin
    .from('meli_tokens')
    .upsert(row, { onConflict: 'meli_user_id' });

  if (error) {
    throw new Error(`[MELI saveTokens] Supabase: ${error.message}`);
  }
}

/**
 * Devuelve un access_token válido. Refresca automáticamente si está por vencer.
 * Single-tenant: toma la fila más reciente de meli_tokens.
 */
export async function getValidToken() {
  const { data: rows, error } = await supabaseAdmin
    .from('meli_tokens')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) throw new Error(`[MELI getValidToken] Supabase: ${error.message}`);
  if (!rows || rows.length === 0) {
    throw new Error('MELI no conectado. Visitá /api/meli/auth para autorizar la cuenta.');
  }

  const token = rows[0];
  const expiresAt = new Date(token.expires_at).getTime();
  // Margen de 5 min para evitar usar un token que vence durante el request.
  const isExpiring = Date.now() > expiresAt - 5 * 60 * 1000;

  if (isExpiring) {
    const refreshed = await refreshAccessToken(token.refresh_token);
    return { accessToken: refreshed.access_token, userId: refreshed.user_id };
  }

  return { accessToken: token.access_token, userId: token.meli_user_id };
}

/**
 * Indica si la cuenta MELI ya está conectada (hay tokens guardados).
 */
export async function isMeliConnected() {
  const { data, error } = await supabaseAdmin
    .from('meli_tokens')
    .select('meli_user_id')
    .limit(1);
  if (error) return false;
  return Array.isArray(data) && data.length > 0;
}

/* ──────────────────────────  API requests  ───────────────────────── */

async function meliFetch(path, { params, fresh = false } = {}) {
  const { accessToken } = await getValidToken();
  const url = new URL(`${API_BASE}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, v);
    });
  }

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    // cache 5 min, igual que Tokko. fresh: sin cache (editor del admin).
    ...(fresh ? { cache: 'no-store' } : { next: { revalidate: 300 } }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI API] ${path} HTTP ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * IDs de las publicaciones del seller. status: active | paused | closed | all.
 */
async function getUserItemIds({ status = 'active', limit = 50, offset = 0 } = {}) {
  const { userId } = await getValidToken();
  const data = await meliFetch(`/users/${userId}/items/search`, {
    params: { status: status === 'all' ? undefined : status, limit, offset },
  });
  return { ids: data.results || [], total: data.paging ? data.paging.total : 0 };
}

/**
 * Multiget de items (máx 20 por llamada).
 */
async function getItemsByIds(ids) {
  if (!ids.length) return [];
  const batches = [];
  for (let i = 0; i < ids.length; i += 20) batches.push(ids.slice(i, i + 20));

  const results = [];
  for (const batch of batches) {
    const data = await meliFetch('/items/bulk', { params: { ids: batch.join(',') } });
    // /items/bulk devuelve [{ id, status_code, body }]. El viejo /items?ids= responde 403 ResourceDeprecated.
    for (const entry of data) {
      if (entry.status_code === 200 && entry.body) results.push(entry.body);
    }
  }
  return results;
}

/* ──────────────────────────  Normalización  ──────────────────────── */

/**
 * Extrae un mapa { attributeId: value_name } de los atributos de un item MELI.
 */
function attrMap(item) {
  const map = {};
  (item.attributes || []).forEach((a) => {
    if (a.id) map[a.id] = a.value_name ?? (a.values && a.values[0] ? a.values[0].name : null);
  });
  return map;
}

function toNumber(val) {
  if (val === null || val === undefined) return 0;
  const n = parseFloat(String(val).replace(/[^\d.,]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Decodifica las entidades HTML más comunes que trae MELI en los títulos (ej. &amp;).
 */
function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/**
 * Normaliza un item de MercadoLibre al formato interno de CMPROP
 * (mismo shape que normalizeTokkoProperty en lib/tokko.js).
 */
export function normalizeMeliItem(item, description = null) {
  if (!item) return null;

  const attrs = attrMap(item);

  const operationRaw = attrs.OPERATION || '';
  const titleStr = decodeEntities(item.title);
  const isTemporary = /temporar|temporal/i.test(operationRaw) || /temporar/i.test(titleStr);
  const isRent = isTemporary || /alquiler|renta/i.test(operationRaw) || (/alquiler/i.test(titleStr) && !/venta/i.test(titleStr));
  const operationLabel = isTemporary ? 'Alquiler temporario' : isRent ? 'Alquiler' : 'Venta';
  const operationType = isRent ? 'alquiler' : 'venta';
  const pricePeriod = isTemporary ? DEFAULT_PRICE_PERIOD : null;
  const priceLabel = isTemporary ? periodSuffix(pricePeriod) : isRent ? '/mes' : '';

  const typeLabel = attrs.PROPERTY_TYPE || 'Propiedad';

  const loc = item.location || {};
  const neighborhood = loc.neighborhood?.name || attrs.NEIGHBORHOOD || '';
  const city = loc.city?.name || attrs.CITY || '';
  const state = loc.state?.name || attrs.STATE || '';
  const addressLine = loc.address_line || attrs.FULL_ADDRESS || '';
  const locationName = [neighborhood, city, state].filter(Boolean).join(', ') || 'Argentina';

  const rawPictures = Array.isArray(item.pictures) ? item.pictures : [];
  const images = rawPictures.length
    ? rawPictures.map((p) => p.secure_url || p.url).filter(Boolean)
    : ['/images/hero-bg.jpg'];
  const pictureIds = rawPictures.map((p) => ({ id: p.id, url: p.secure_url || p.url })).filter((p) => p.id);

  // Amenities: atributos booleanos en "Sí" (curado liviano).
  const amenities = (item.attributes || [])
    .filter((a) => /^(Sí|Si|Yes)$/i.test(a.value_name || ''))
    .map((a) => a.name)
    .filter(Boolean);

  const currency = item.currency_id === 'USD' ? 'USD' : '$';

  return {
    id: String(item.id),
    meliId: item.id,
    referenceCode: item.id,
    title: titleStr || `${typeLabel} en ${operationLabel} en ${locationName}`,
    slug: String(item.id),
    operation: operationLabel,
    operationType,
    type: typeLabel,
    price: Number(item.price) || 0,
    currency,
    priceLabel,
    pricePeriod,
    location: locationName,
    address: addressLine || locationName,
    neighborhood,
    // UI muestra "bedrooms" como "Ambientes" => mapeamos ROOMS (ambientes).
    bedrooms: toNumber(attrs.ROOMS || attrs.BEDROOMS),
    bathrooms: toNumber(attrs.FULL_BATHROOMS || attrs.BATHROOMS),
    garages: toNumber(attrs.PARKING_LOTS),
    totalArea: toNumber(attrs.TOTAL_AREA),
    coveredArea: toNumber(attrs.COVERED_AREA),
    // Dormitorios (separado de ambientes) y datos extra, si MELI los trae.
    bedroomsOnly: toNumber(attrs.BEDROOMS),
    maintenanceFee: attrs.MAINTENANCE_FEE || null,
    age: attrs.PROPERTY_AGE || attrs.AGE || null,
    orientation: attrs.ORIENTATION || null,
    disposition: attrs.FACING || attrs.DISPOSITION || null,
    description: description || item.subtitle || 'Sin descripción disponible.',
    images,
    pictureIds,
    videoId: item.video_id || null,
    featured: false,
    lat: loc.latitude ? Number(loc.latitude) : null,
    lng: loc.longitude ? Number(loc.longitude) : null,
    amenities,
    producer: null,
    publicUrl: item.permalink || null,
    status: item.status || null,
    createdAt: item.date_created || new Date().toISOString(),
  };
}

/* ────────────────────  Período de precio (temporarios)  ─────────────── */

const PERIOD_TABLE = 'publicacion_periodo_precio';

// Si la lectura falla, las publicaciones salen igual, con el período por defecto.
async function applyPricePeriods(properties) {
  const ids = properties.filter((p) => p.pricePeriod).map((p) => p.id);
  if (!ids.length) return properties;

  const { data, error } = await supabaseAdmin
    .from(PERIOD_TABLE)
    .select('meli_item_id, periodo')
    .in('meli_item_id', ids);

  if (error) {
    console.error('[MELI applyPricePeriods]:', error.message);
    return properties;
  }
  const byId = new Map(data.map((row) => [row.meli_item_id, row.periodo]));
  return properties.map((p) => withPricePeriod(p, byId.get(p.id)));
}

export async function setPricePeriod(meliItemId, periodo) {
  const { error } = await supabaseAdmin
    .from(PERIOD_TABLE)
    .upsert({ meli_item_id: meliItemId, periodo, updated_at: new Date().toISOString() });
  if (error) throw new Error(`No se pudo guardar el período del precio: ${error.message}`);
}

/* ──────────────────────────  Public API  ─────────────────────────── */

/**
 * Lista las publicaciones del seller normalizadas (sin descripción larga).
 */
export async function getMeliProperties({ status = 'active', limit = 50, offset = 0 } = {}) {
  try {
    const { ids, total } = await getUserItemIds({ status, limit, offset });
    const items = await getItemsByIds(ids);
    const properties = items.map((it) => normalizeMeliItem(it)).filter(Boolean);
    return { properties: await applyPricePeriods(properties), total };
  } catch (error) {
    console.error('[MELI getMeliProperties]:', error.message);
    return { properties: [], total: 0, error: error.message };
  }
}

/**
 * Obtiene una publicación por ID con su descripción completa (para la ficha).
 */
export async function getMeliPropertyById(id, { fresh = false } = {}) {
  try {
    const item = await meliFetch(`/items/${id}`, { fresh });
    let description = null;
    try {
      const desc = await meliFetch(`/items/${id}/description`, { fresh });
      description = desc.plain_text || desc.text || null;
    } catch {
      // La descripción puede no existir; seguimos sin ella.
    }
    const [property] = await applyPricePeriods([normalizeMeliItem(item, description)]);
    return property;
  } catch (error) {
    console.error('[MELI getMeliPropertyById]:', error.message);
    return null;
  }
}

async function meliPut(path, body) {
  const { accessToken } = await getValidToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI PUT] ${path} HTTP ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * Actualiza campos editables de una publicación MELI.
 * payload: { title?, price?, currency_id?, status?, attributes? }
 */
export async function updateMeliItem(id, payload) {
  return meliPut(`/items/${id}`, payload);
}

/**
 * Actualiza la descripción de una publicación MELI.
 */
export async function updateMeliDescription(id, plainText) {
  return meliPut(`/items/${id}/description?api_version=2`, { plain_text: plainText });
}

/**
 * Sube una imagen a MELI y devuelve el picture_id resultante.
 * formData debe contener un campo "file" con el archivo.
 */
export async function uploadMeliPicture(formData) {
  const { accessToken } = await getValidToken();
  const res = await fetch(`${API_BASE}/pictures/items/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI uploadPicture] HTTP ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * Obtiene el ítem raw de MELI (sin normalizar) para el formulario de edición.
 */
export async function getMeliRawItem(id) {
  try {
    const [item, descData] = await Promise.all([
      meliFetch(`/items/${id}`),
      meliFetch(`/items/${id}/description`).catch(() => null),
    ]);
    return { item, description: descData?.plain_text || descData?.text || '' };
  } catch (error) {
    console.error('[MELI getMeliRawItem]:', error.message);
    return null;
  }
}

// Visitas de un item en una ventana de tiempo (últimos N días)
export async function getMeliItemVisits(id, days = 7) {
  try {
    const { userId } = await getValidToken();
    const ending = new Date().toISOString().split('T')[0];
    const data = await meliFetch(`/users/${userId}/items/visits/time_window`, {
      params: { ids: id, last: days, unit: 'day', ending_date_to: ending },
    });
    // Responde: [{ item_id, date_from, date_to, total_visits, visits: [{date, total}] }]
    const entry = Array.isArray(data) ? data[0] : null;
    return {
      total: entry?.total_visits || 0,
      days: entry?.visits || [],
    };
  } catch (error) {
    console.error('[MELI getMeliItemVisits]:', error.message);
    return { total: 0, days: [] };
  }
}

async function meliPost(path, body) {
  const { accessToken } = await getValidToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[MELI POST] ${path} HTTP ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * Crea una publicación nueva en MercadoLibre.
 * payload: { title, category_id, price, currency_id, listing_type_id,
 *            location, attributes, pictures, description? }
 * Devuelve el item creado (con su id MLA...).
 */
export async function createMeliItem(payload) {
  const { description, ...itemPayload } = payload;

  // Teléfono de contacto del aviso. Si no lo mandamos, ML completa con los
  // datos de la cuenta (y su form de alta a veces pierde el código de área),
  // así que lo forzamos acá. Override por env; fallback a Cardoso.
  // area_code = característica sin el país ni el 9 (ej. "11"); phone = local.
  const sellerContact = itemPayload.seller_contact ?? {
    contact: process.env.MELI_SELLER_CONTACT || 'M.CARDOSO PROPIEDADES',
    area_code: process.env.MELI_SELLER_AREA_CODE || '11',
    phone: process.env.MELI_SELLER_PHONE || '6609-2461',
  };

  const item = await meliPost('/items', {
    condition: 'not_specified',
    buying_mode: 'classified',
    available_quantity: 1,
    ...itemPayload,
    seller_contact: sellerContact,
  });

  if (description && item.id) {
    try {
      await meliPost(`/items/${item.id}/description`, { plain_text: description });
    } catch (e) {
      console.error('[MELI createMeliItem description]:', e.message);
    }
  }

  return item;
}

/* ───────────────────  Preguntas (interesados)  ───────────────────
 * Las preguntas que los compradores hacen en las publicaciones son la
 * fuente de "interesados" para el CRM. Las traemos, respondemos y
 * volcamos al pipeline. (Los leads con teléfono/WhatsApp — /vis/.../leads —
 * requieren certificación de partner de MELI; hoy devuelven 403.)
 */

// Preguntas recibidas del vendedor, más nuevas primero.
export async function getMeliQuestions({ limit = 50, offset = 0 } = {}) {
  const { userId } = await getValidToken();
  const data = await meliFetch('/questions/search', {
    params: {
      seller_id: userId,
      api_version: 4,
      sort_fields: 'date_created',
      sort_types: 'DESC',
      limit,
      offset,
    },
  });
  return { total: data.total || 0, questions: data.questions || [] };
}

// Una pregunta puntual por id (la usa el webhook al recibir la notificación).
export async function getMeliQuestion(id) {
  return meliFetch(`/questions/${id}`, { params: { api_version: 4 } });
}

// Responde una pregunta (POST /answers). Requiere scope de comunicación write.
export async function answerMeliQuestion(questionId, text) {
  return meliPost('/answers', { question_id: Number(questionId), text });
}

// Datos breves de un item para mostrar el interesado (título, link, operación).
export async function getMeliItemBrief(id) {
  try {
    const item = await meliFetch(`/items/${id}`, { params: { attributes: 'id,title,permalink,attributes' } });
    const opAttr = (item.attributes || []).find(a => a.id === 'OPERATION');
    const opName = (opAttr?.value_name || '').toLowerCase();
    let operation = null;
    if (opName.includes('venta')) operation = 'venta';
    else if (opName.includes('temporario') || opName.includes('temporal')) operation = 'temporario';
    else if (opName.includes('alquiler')) operation = 'alquiler';
    return { title: decodeEntities(item.title) || null, permalink: item.permalink || null, operation };
  } catch { return { title: null, permalink: null, operation: null }; }
}

// Status actual de una publicación ('active' | 'paused' | 'closed') o null. Llamada liviana.
export async function getMeliItemStatus(id) {
  try {
    const item = await meliFetch(`/items/${id}`, { params: { attributes: 'id,status' } });
    return item?.status || null;
  } catch { return null; }
}

// Nickname del comprador (puede fallar / no ser público; no es crítico).
export async function getMeliUserNickname(id) {
  try { const u = await meliFetch(`/users/${id}`); return u.nickname || null; }
  catch { return null; }
}
