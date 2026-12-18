'use client';

// Ficha de tasación pública (branded) — se comparte con el cliente por link.
// Tema claro, imprimible A4 (window.print). Lee por token vía /api/tasacion/public.

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { formatUSD } from '@/lib/tasacion-engine';
import { normalizeComparable, pricePerM2, summarize, positionVsRange, MAX_COMPARABLES_FICHA } from '@/lib/comparables';

const fmtDate = (d) => d ? new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const num = (n) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export default function FichaTasacionPublica() {
  const { token } = useParams();
  const [tas, setTas] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | error
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/tasacion/public?token=${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) { setMsg(data.error || 'No se pudo cargar la tasación.'); setState('error'); return; }
        setTas(data.tasacion); setState('ready');
      } catch {
        setMsg('No se pudo cargar la tasación.'); setState('error');
      }
    })();
  }, [token]);

  if (state === 'loading') return <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7686', fontFamily: 'Inter,system-ui,sans-serif' }}>Cargando ficha…</div>;
  if (state === 'error') return <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7686', fontFamily: 'Inter,system-ui,sans-serif', textAlign: 'center', padding: '2rem' }}>{msg}</div>;

  const t = tas;
  const amenities = (Array.isArray(t.amenities) ? t.amenities : []).filter(a => a !== 'Baulera');
  const baulera = t.baulera ?? (Array.isArray(t.amenities) && t.amenities.includes('Baulera'));
  const comparables = (Array.isArray(t.comparables) ? t.comparables : []).map(normalizeComparable).slice(0, MAX_COMPARABLES_FICHA);
  const resumen = summarize(comparables);
  const posicion = positionVsRange(t.valor_estimado_usd, t.superficie_cubierta || t.superficie_total, resumen);
  const hasRange = t.valor_min_usd != null && t.valor_max_usd != null;
  const car = [
    ['Tipo', t.tipo_propiedad],
    ['Superficie cubierta', t.superficie_cubierta ? `${num(t.superficie_cubierta)} m²` : null],
    ['Ambientes', t.ambientes],
    ['Superficie total', t.superficie_total ? `${num(t.superficie_total)} m²` : null],
    ['Baños', t.banos],
    ['Antigüedad', t.antiguedad != null ? `${t.antiguedad} años` : null],
    ['Cochera', t.cochera ? 'Sí' : 'No'],
    ['Baulera', baulera ? 'Sí' : 'No'],
    ['Estado', t.estado_conservacion],
  ].filter(([, v]) => v != null && v !== '');

  return (
    <>
      <style>{`
        :root{--navy:#002655;--navy-2:#0a3b74;--gold:#c9a96e;--gold-ink:#8a6d2f;--ink:#1c2430;--muted:#6b7686;--line:#e7e9ee;--paper:#fff;--bg:#aeb4be}
        .tf-wrap{background:var(--bg);min-height:100vh;font-family:Inter,system-ui,sans-serif;color:var(--ink);padding:28px 16px 60px}
        .tf-bar{max-width:794px;margin:0 auto 14px;display:flex;justify-content:flex-end;gap:10px}
        .tf-print{background:var(--gold);color:#1a1a1a;font-weight:700;border:none;border-radius:8px;padding:9px 18px;cursor:pointer;font:700 14px Inter,system-ui}
        .tf-sheet{width:794px;max-width:100%;margin:0 auto;background:var(--paper);box-shadow:0 18px 50px rgba(10,22,40,.28);border-radius:4px;overflow:hidden}
        .tf-head{background:var(--navy);color:#fff;padding:30px 44px 26px;position:relative}
        .tf-head:after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;background:linear-gradient(90deg,var(--gold),transparent 70%)}
        .tf-brand{display:flex;align-items:center;gap:16px}
        .tf-logo{width:58px;height:58px;border-radius:7px;background:#fff;display:flex;align-items:center;justify-content:center;padding:7px;flex-shrink:0}
        .tf-logo img{width:100%;height:100%;object-fit:contain;display:block}
        .tf-brand h1{font-family:Fraunces,Georgia,serif;font-weight:600;font-size:1.35rem;margin:0;line-height:1.05;color:#fff}
        .tf-brand .sub{font-size:.62rem;letter-spacing:4px;text-transform:uppercase;color:#fff;opacity:.72;margin-top:4px}
        .tf-meta{display:flex;justify-content:space-between;align-items:flex-end;margin-top:22px}
        .tf-title{font-family:Fraunces,Georgia,serif;font-size:1.9rem;font-weight:600}
        .tf-nums{text-align:right;font-size:.72rem;color:#aeb8c9;line-height:1.7}
        .tf-nums b{color:#fff;font-weight:600}
        .tf-body{padding:30px 44px 10px}
        .tf-label{font-size:.66rem;letter-spacing:2.2px;text-transform:uppercase;color:var(--gold-ink);font-weight:700;margin:0 0 12px;display:flex;align-items:center;gap:10px}
        .tf-label:after{content:"";height:1px;flex:1;background:var(--line)}
        .tf-prop{display:grid;grid-template-columns:1fr 1fr;gap:4px 28px;margin-bottom:28px}
        .tf-addr{font-family:Fraunces,Georgia,serif;font-size:1.25rem;font-weight:600;grid-column:1/-1;margin-bottom:6px}
        .tf-kv{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:.86rem}
        .tf-kv span:first-child{color:var(--muted)}
        .tf-kv span:last-child{font-weight:600}
        .tf-value{background:linear-gradient(135deg,var(--navy),var(--navy-2));border-radius:12px;color:#fff;padding:26px 30px;margin-bottom:28px}
        .tf-value .tag{font-size:.64rem;letter-spacing:2.5px;text-transform:uppercase;color:var(--gold)}
        .tf-big{font-family:Fraunces,Georgia,serif;font-size:2.9rem;font-weight:700;margin:6px 0 2px}
        .tf-big small{font-size:1.1rem;color:var(--gold);font-weight:600;vertical-align:super;margin-left:4px}
        .tf-vsub{font-size:.8rem;color:#aeb8c9}
        .tf-range{margin-top:20px}
        .tf-ends{display:flex;justify-content:space-between;font-size:.74rem;color:#aeb8c9}
        .tf-ends b{color:#fff}
        .tf-bar2{height:8px;border-radius:999px;background:rgba(255,255,255,.12);position:relative;margin:10px 0 6px}
        .tf-fill{position:absolute;left:18%;right:18%;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,var(--gold),#e7cd97)}
        .tf-dot{position:absolute;left:50%;top:50%;width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid var(--gold);transform:translate(-50%,-50%)}
        .tf-factors{display:grid;grid-template-columns:1fr 1fr;gap:10px 22px;margin-bottom:28px}
        .tf-factor{display:flex;justify-content:space-between;align-items:center;padding:11px 14px;background:#f7f8fa;border:1px solid var(--line);border-radius:8px;font-size:.84rem}
        .tf-factor .lbl{color:var(--muted)}
        .tf-factor .val{font-weight:700}
        .tf-factor .val.up{color:#1f8a4c}.tf-factor .val.down{color:#c0453b}
        .tf-comps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:10px}
        .tf-comp{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff;display:block;color:inherit;text-decoration:none;transition:box-shadow .15s,border-color .15s}
        a.tf-comp:hover{border-color:var(--navy);box-shadow:0 6px 18px rgba(0,38,85,.14)}
        .tf-comp .ph{height:64px;background:linear-gradient(135deg,var(--navy),#0b3a73);position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center}
        .tf-comp .ph img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
        .tf-comp .ph .pt{position:absolute;left:10px;top:10px;font-size:.6rem;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:#fff;background:rgba(0,38,85,.82);padding:3px 9px;border-radius:99px}
        .tf-comp .cb{padding:12px 14px 14px}
        .tf-comp h4{margin:0 0 2px;font-size:.84rem;overflow-wrap:anywhere;word-break:break-word}
        .tf-comp .cm{font-size:.72rem;color:var(--muted);margin-bottom:8px;min-height:1em}
        .tf-comp .cp{font-weight:700;font-size:1rem}
        .tf-comp .cmm{font-size:.74rem;color:var(--gold-ink);font-weight:700}
        .tf-comp .cn{font-size:.7rem;color:var(--muted);font-style:italic;margin-top:6px;line-height:1.4}
        .tf-comp .cta{margin-top:10px;padding-top:9px;border-top:1px solid var(--line);font-size:.74rem;font-weight:700;color:var(--navy);display:flex;align-items:center;gap:4px}
        .tf-comp .cta .host{display:none;margin-left:auto;font-weight:500;color:var(--muted)}
        a.tf-comp:hover .cta{color:var(--gold-ink)}
        .tf-sum{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:6px 0 8px}
        .tf-sum>div{background:#f7f8fa;border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}
        .tf-sum .k{font-size:.64rem;text-transform:uppercase;letter-spacing:.8px;color:var(--muted);font-weight:600}
        .tf-sum b{font-family:Fraunces,Georgia,serif;font-size:1.1rem;color:var(--navy)}
        .tf-sum .r{font-size:.72rem;color:var(--muted)}
        .tf-asof{font-size:.66rem;color:var(--muted);margin-bottom:6px}
        @media(max-width:720px){.tf-comps,.tf-sum{grid-template-columns:1fr}}
        .tf-desc{font-size:.9rem;line-height:1.7;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;margin:0 0 28px}
        .tf-note{font-size:.72rem;color:var(--muted);line-height:1.6;background:#f7f8fa;border-left:3px solid var(--gold);padding:12px 16px;border-radius:0 8px 8px 0;margin:22px 0 4px}
        .tf-foot{background:var(--navy);color:#fff;margin-top:26px;padding:22px 44px;display:flex;justify-content:space-between;align-items:center;font-size:.76rem}
        .tf-foot .who b{display:block;font-family:Fraunces,Georgia,serif;font-size:.95rem;font-weight:600}
        .tf-foot .who span{color:#aeb8c9}
        .tf-foot .ct{text-align:right;color:#aeb8c9;line-height:1.7}
        .tf-foot .ct b{color:var(--gold);font-weight:600}
        @media print{
          .tf-wrap{background:#fff;padding:0}
          .tf-bar{display:none}
          .tf-comp .cta .host{display:inline}.tf-comp .cta .ar{display:none}
          .tf-comp{break-inside:avoid}
          .tf-sheet{box-shadow:none;max-width:none;width:auto;border-radius:0}
          @page{size:A4;margin:0}
        }
      `}</style>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />

      <div className="tf-wrap">
        <div className="tf-bar">
          <button className="tf-print" onClick={() => window.print()}>Descargar PDF</button>
        </div>

        <div className="tf-sheet">
          <div className="tf-head">
            <div className="tf-brand">
              <div className="tf-logo"><img src="/mc-monograma.png" alt="Mónica Cardoso Propiedades" /></div>
              <div>
                <h1>Mónica Cardoso</h1>
                <div className="sub">Propiedades</div>
              </div>
            </div>
            <div className="tf-meta">
              <div className="tf-title">Informe de Tasación</div>
              <div className="tf-nums">
                Fecha: <b>{fmtDate(t.created_at)}</b>
              </div>
            </div>
          </div>

          <div className="tf-body">
            <div className="tf-label">Propiedad evaluada</div>
            <div className="tf-prop">
              <div className="tf-addr">{[t.direccion, t.barrio].filter(Boolean).join(' · ') || 'Propiedad'}</div>
              {car.map(([k, v]) => (
                <div className="tf-kv" key={k}><span>{k}</span><span>{v}</span></div>
              ))}
            </div>

            <div className="tf-label">Valor de mercado estimado</div>
            <div className="tf-value">
              <div className="tag">Valor estimado</div>
              <div className="tf-big">{formatUSD(t.valor_estimado_usd)} <small>aprox.</small></div>
              {hasRange && (
                <div className="tf-range">
                  <div className="tf-ends">
                    <span>Mínimo <b>{formatUSD(t.valor_min_usd)}</b></span>
                    <span>Máximo <b>{formatUSD(t.valor_max_usd)}</b></span>
                  </div>
                  <div className="tf-bar2"><div className="tf-fill" /><div className="tf-dot" /></div>
                  <div className="tf-vsub">Rango de negociación sugerido según el mercado actual de la zona.</div>
                </div>
              )}
            </div>

            {t.observaciones && (
              <>
                <div className="tf-label">Fundamento de la tasación</div>
                <p className="tf-desc">{t.observaciones}</p>
              </>
            )}

            {comparables.length > 0 && (
              <>
                <div className="tf-label">Comparables de mercado</div>
                <div className="tf-comps">
                  {comparables.map((c, i) => {
                    const Card = c.link ? 'a' : 'div';
                    const linkProps = c.link ? { href: c.link, target: '_blank', rel: 'noopener noreferrer' } : {};
                    const ppm = pricePerM2(c);
                    return (
                      <Card className="tf-comp" key={i} {...linkProps}>
                        <div className="ph">
                          {c.foto && <img src={c.foto} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                          <span className="pt">{c.portal.label}</span>
                        </div>
                        <div className="cb">
                          <h4>{c.titulo || `Publicación en ${c.portal.label}`}</h4>
                          <div className="cm">{[c.m2 ? `${num(c.m2)} m²` : null, c.ambientes ? `${c.ambientes} amb.` : null].filter(Boolean).join(' · ') || ' '}</div>
                          {c.precio ? <div className="cp">{formatUSD(c.precio)}</div> : null}
                          {ppm ? <div className="cmm">{formatUSD(ppm)} / m²</div> : null}
                          {c.nota ? <div className="cn">{c.nota}</div> : null}
                          {c.link ? <div className="cta">Ver publicación <span className="ar">↗</span><span className="host">{hostOf(c.link)}</span></div> : null}
                        </div>
                      </Card>
                    );
                  })}
                </div>
                {resumen && (
                  <div className="tf-sum">
                    <div>
                      <span className="k">USD/m² de los comparables</span>
                      <b>{resumen.count > 1 ? `${formatUSD(resumen.avg)} promedio` : formatUSD(resumen.avg)}</b>
                      {resumen.count > 1 && <span className="r">Rango {formatUSD(resumen.min)} – {formatUSD(resumen.max)}</span>}
                    </div>
                    {posicion && (
                      <div>
                        <span className="k">Esta propiedad</span>
                        <b>{formatUSD(posicion.perM2)} / m²</b>
                        <span className="r">
                          {posicion.where === 'dentro' ? 'Dentro del rango de comparables' : posicion.where === 'debajo' ? 'Por debajo del rango de comparables' : 'Por encima del rango de comparables'}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                <div className="tf-asof">Datos de los comparables al {fmtDate(t.created_at)}. Los avisos pueden modificarse o darse de baja.</div>
              </>
            )}

            <div className="tf-note">
              <b>Metodología.</b> Esta tasación surge del análisis profesional de la propiedad —su ubicación, estado, antigüedad,
              superficie{amenities.length ? ` y amenities (${amenities.join(', ')})` : ''}— y de comparables del mercado
              de Mónica Cardoso Propiedades, con el criterio del tasador responsable. Es una estimación orientativa sujeta a
              inspección y a las condiciones del mercado al momento de la operación.
            </div>
          </div>

          <div className="tf-foot">
            <div className="who">
              <b>{t.tasador || 'Mónica Cardoso Propiedades'}</b>
              <span>Tasador responsable</span>
            </div>
            <div className="ct">
              <b>cardosopropiedades.com.ar</b>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
