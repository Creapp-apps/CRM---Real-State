# Comparables de mercado — rediseño (links curados + CMA ligero)

Fecha: 2026-12-18 · Estado: spec para aprobación

## Contexto y problema

Hoy el tasador pega un link de MercadoLibre y el servidor intenta "traer" foto, precio y datos
(`/api/meli/comparable`). No es confiable:

- La API de ML devuelve 403 en `/items` para avisos de otros vendedores (verificado 18-12-2026 con
  token de la app y token de la cuenta Cardoso; solo `/items/{id}/description` responde).
- El scraping de la página pública funciona desde una IP residencial pero, desde Vercel (`gru1`),
  ML responde 200 con la página `suspicious-traffic-frontend` (sin og:title/precio/foto).
  Resultado: "No se pudo leer la publicación" para **cualquier** link.

Decisión: dejar de leer datos de portales. El comparable es **evidencia curada por el tasador**:
un link + los datos que él mismo carga. Estándar de la industria (CMA — Comparative Market Analysis).

## Alcance

### Incluye
1. Alta de comparable = **link** + **precio USD** + **m²** (obligatorios para entrar al cálculo) + campos opcionales.
2. Detección del portal por dominio (solo etiqueta/logo; no se hace ningún fetch al link).
3. **USD/m²** calculado por comparable; **resumen de mercado** (promedio, mínimo, máximo, mediana opcional).
4. Ficha pública: tarjetas modernas con "Ver publicación ↗" + resumen de mercado + posición del valor tasado.
5. Hasta **6** comparables en la ficha (hoy 3).

### Elimina
- `app/api/meli/comparable/route.js` (scraping + lectura por API).
- UI "Traer desde un link de MercadoLibre" y estados `meliUrl`, `meliLoading`, `meliMsg`, `addFromMeliLink`.
- "Sugerir desde el portfolio" (`suggestFromPortfolio`, `suggests`, `loadingSug`, `sugError`). Decidido 18-12-2026:
  no aporta valor (elige los 8 primeros sin criterio de cercanía y sin link público).
- Dependencia de `isMeliConnected` / `getMeliPropertyById` desde esta pantalla.

### No incluye (fuera de alcance)
- Agrupado "en venta / vendidos" (descartado: no aporta valor).
- Mapa con pines (posible fase 2).
- Ajustes porcentuales por comparable visibles al cliente (el tasador no los carga en esta fase).
- Cualquier lectura automática de portales.

## Modelo de datos

`tasaciones.comparables` ya es `JSONB DEFAULT '[]'` → **no hay migración SQL**.

Forma nueva de cada elemento (todos los campos opcionales salvo lo indicado en validación):

```json
{
  "link": "https://departamento.mercadolibre.com.ar/MLA-...",
  "portal": "mercadolibre",
  "titulo": "Torres Cardón II, Tigre centro",
  "precio": 115000,
  "m2": 43,
  "ambientes": 2,
  "nota": "Mismo edificio, piso más alto",
  "foto": ""
}
```

Compatibilidad hacia atrás: fichas ya emitidas tienen `{direccion, tipo, m2, ambientes, precio, foto, fuente, link}`.
El renderer mapea `titulo ← titulo || direccion`, `portal ← portal || detectado(link) || fuente`. No se reescriben datos viejos.
`/api/tasacion/public` ya whitelistea `comparables`; no cambia.

## Reglas de negocio

- **Portal por dominio** (`lib/comparables.js`, función pura `detectPortal(url)`):
  `mercadolibre.*` → MercadoLibre · `zonaprop.com.ar` → Zonaprop · `argenprop.com` → Argenprop ·
  `remax.com.ar` → RE/MAX · `properati.com.ar` → Properati · otro host → el hostname sin `www.` · sin link → "Referencia".
- **Validación del link**: debe ser `http(s)://`. Si el tasador pega sin protocolo, se antepone `https://`. Se guarda sin `#fragment` ni query de tracking (`?` se conserva solo si el portal lo necesita; por defecto se recorta todo lo posterior a `#`).
- **USD/m²** = `round(precio / m2)` solo si `precio > 0` y `m2 > 0`; si falta alguno, la tarjeta no muestra USD/m² y el comparable **no entra** al resumen.
- **Resumen** (en panel y ficha): con ≥ 2 comparables válidos muestra promedio, mín y máx de USD/m². Con 1, muestra solo su USD/m². Con 0, no hay resumen.
- **Posición del valor tasado**: `valor_final / superficie` (la superficie que ya usa el motor de la tasación) comparado contra el rango; texto neutro tipo "Tu propiedad: US$ 2.650 / m² · dentro del rango de comparables". Si no hay superficie o valor, se omite.
- **Orden**: el que define el tasador (sin reordenar automático). Máximo 6 en ficha; el panel avisa si carga más de 6 ("solo se muestran los primeros 6").
- Precio siempre en USD. Se elimina el aviso de "publicación en pesos".

## UX — panel admin (`app/admin/tasaciones/[id]/page.js`)

Sección "Comparables de mercado":
1. **Campo único de alta**: input "Pegá el link de la publicación" + Enter/botón "Agregar". Al agregar crea la fila con el link y foco en precio.
2. **Fila editable** por comparable: chip del portal (detectado), link (editable, abre en pestaña nueva), `US$` precio, `m²`, `USD/m²` (calculado, solo lectura), nota opcional, título opcional, foto opcional (URL o subida con el uploader existente si lo hay), botón quitar.
3. **Barra de resumen** debajo de la lista (promedio / rango) y contador: "N cargados · suficiente (≥3)" (se mantiene el criterio actual).
4. Fila incompleta (sin precio o m²) se marca con borde dorado y tooltip "Completá precio y m² para incluirlo en el resumen".
5. Estilos: CSS Modules + tokens `--admin-gold`; íconos con el módulo `Icon`. Sin Tailwind. Mantiene el autoguardado de borrador existente.
6. **Alta manual sin link** (propiedad de referencia propia o dato de campo): el campo de alta acepta también "Agregar sin link" (crea fila vacía; portal = "Referencia").

## UX — ficha pública (`app/tasacion/[token]/page.js`)

- Bloque "Comparables de mercado": grilla de tarjetas (3 columnas desktop / 1 en mobile / A4 print 3 col).
- Tarjeta: chip del portal arriba, título (o "Publicación en {portal}"), `US$ precio` grande, `m² · amb.`, **USD/m²** destacado, nota en cursiva, y botón/CTA **"Ver publicación ↗"** (toda la tarjeta es `<a target=_blank rel=noopener noreferrer>`).
- Sin foto: se renderiza una cabecera tipográfica con el logo/inicial del portal sobre fondo navy (no el placeholder gris actual). Con foto: se muestra la foto (con fallback al mismo bloque tipográfico en `onError`).
- Debajo: **Resumen de mercado** con USD/m² promedio, rango y la posición del valor tasado.
- Impresión (A4): los links no son clickeables en papel → en `@media print` se muestra el host junto a "Ver publicación" y se oculta el ícono ↗.
- Se actualiza el texto de metodología: "y de comparables del mercado y del portfolio" → "y de comparables del mercado".

## Archivos a tocar

| Archivo | Cambio |
|---|---|
| `lib/comparables.js` (nuevo) | `detectPortal`, `normalizeLink`, `pricePerM2`, `summarize` (puras, testeables) |
| `app/admin/tasaciones/[id]/page.js` | Reemplazar bloque de comparables; quitar estados/handlers de ML y portfolio |
| `app/tasacion/[token]/page.js` | Nuevas tarjetas + resumen + CSS + print |
| `app/api/meli/comparable/route.js` | **Eliminar** |
| `public/comparable-ph.svg` | Se mantiene solo si algo más lo usa; si no, eliminar |
| `docs/superpowers/specs/2026-10-30-tasaciones-design.md` | Nota de actualización apuntando a este spec |

## Criterios de aceptación

1. Pegar un link de cualquier portal crea el comparable sin ninguna llamada de red del servidor.
2. Cargar precio y m² muestra USD/m² al instante en el panel.
3. La ficha pública de `ejemplo` con 3+ comparables muestra tarjetas con link funcional que abre la publicación en pestaña nueva.
4. Comparables viejos (formato anterior) se siguen viendo bien en fichas ya emitidas.
5. `grep -r "meli/comparable"` no devuelve resultados; el build pasa.
6. Impresión A4 de la ficha sin cortes feos en la grilla.

## Riesgos

- Sin foto automática las tarjetas son más sobrias → mitigado con cabecera tipográfica y foto opcional.
- Más carga manual por comparable → mitigado: solo 2 campos obligatorios y USD/m² automático.
- Links que mueren (aviso dado de baja): la ficha guarda precio y m² cargados, así que la evidencia sobrevive aunque el link caduque. Se aclara en el pie: "Datos al {fecha de la tasación}".
