'use client';

// Detalle / editor de una tasación: junta la info de la propiedad y los
// comparables para armar la ficha. El valor lo define el tasador a mano.

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import useSWR from 'swr';
import Icon from '@/components/admin/Icon';
import AdminSelect from '@/components/admin/AdminSelect';
import AdminStepper from '@/components/admin/AdminStepper';
import styles from '@/components/admin/admin.module.css';
import { supabase } from '@/lib/supabase';
import { nonNegativeProps } from '@/lib/numberInput';
import { fetchTasacion } from '@/lib/admin-fetchers';
import { normalizeLink, detectPortal, pricePerM2, summarize, MAX_COMPARABLES_FICHA } from '@/lib/comparables';
import {
  PRECIOS_ZONA, TIPOS, ESTADOS_CONSERVACION, AMENITIES,
  ESTADO_TASACION, formatUSD,
} from '@/lib/tasacion-engine';

const DESC_MAX = 600;

export default function TasacionDetalle() {
  const { id } = useParams();
  const router = useRouter();
  const { data, isLoading, mutate } = useSWR(id ? `tasacion-${id}` : null, () => fetchTasacion(id));

  const [form, setForm] = useState(null);
  const [token, setToken] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [amenityDraft, setAmenityDraft] = useState(''); // alta de amenitie custom

  // Borrador local anti-pérdida: autoguarda en localStorage mientras edita.
  const DRAFT_KEY = id ? `tasacion-draft-${id}` : null;
  const baselineRef = useRef('');          // snapshot del form guardado (para detectar cambios)
  const [draftInfo, setDraftInfo] = useState(null); // { savedAt, form } si hay borrador restaurable

  // Comparables: el tasador pega el link y carga precio + m² a mano (sin lectura de portales).
  const [linkDraft, setLinkDraft] = useState('');
  const [linkMsg, setLinkMsg] = useState('');

  useEffect(() => {
    if (!data || form) return;
    const initial = {
      full_name: data.full_name || '', email: data.email || '', phone: data.phone || '',
      direccion: data.direccion || '', barrio: data.barrio || '',
      tipo_propiedad: data.tipo_propiedad || 'Departamento',
      zona: PRECIOS_ZONA[data.zona] ? data.zona : 'CABA - Otros',
      superficie_cubierta: data.superficie_cubierta ?? '', superficie_total: data.superficie_total ?? '',
      ambientes: data.ambientes ?? '', banos: data.banos ?? '',
      cochera: !!data.cochera,
      // Baulera: columna propia; en tasaciones viejas venía como amenitie.
      baulera: data.baulera ?? (Array.isArray(data.amenities) && data.amenities.includes('Baulera')),
      antiguedad: data.antiguedad ?? '',
      estado_conservacion: ESTADOS_CONSERVACION.includes(data.estado_conservacion) ? data.estado_conservacion : 'Bueno',
      amenities: Array.isArray(data.amenities) ? data.amenities.filter(a => a !== 'Baulera') : [],
      valor_estimado_usd: data.valor_estimado_usd ?? '',
      valor_min_usd: data.valor_min_usd ?? '',
      valor_max_usd: data.valor_max_usd ?? '',
      observaciones: data.observaciones || '',
      estado: data.estado || 'solicitada',
      comparables: Array.isArray(data.comparables) ? data.comparables : [],
    };
    // Si hay un borrador local más nuevo que lo guardado en la base, ofrecer restaurarlo.
    let draft = null;
    try {
      const raw = DRAFT_KEY && localStorage.getItem(DRAFT_KEY);
      if (raw) draft = JSON.parse(raw);
    } catch { /* localStorage no disponible */ }
    const dataTime = data.updated_at ? Date.parse(data.updated_at) : 0;
    if (draft && draft.form && draft.savedAt > dataTime) {
      setDraftInfo({ savedAt: draft.savedAt, form: draft.form });
    }
    setToken(data.public_token || null);
    setForm(initial);
    baselineRef.current = JSON.stringify(initial);
  }, [data, form, DRAFT_KEY]);

  // Autoguardado del borrador (debounce 1s) cuando hay cambios sin guardar.
  useEffect(() => {
    if (!form || !DRAFT_KEY) return;
    if (JSON.stringify(form) === baselineRef.current) return; // sin cambios
    const t = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), form })); } catch { /* sin storage */ }
    }, 1000);
    return () => clearTimeout(t);
  }, [form, DRAFT_KEY]);

  // Aviso del navegador al cerrar/recargar con cambios sin guardar.
  useEffect(() => {
    const handler = (e) => {
      if (form && JSON.stringify(form) !== baselineRef.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [form]);

  if (isLoading || !form) {
    return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--gray-500)' }}>Cargando tasación…</div>;
  }
  if (!data) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--gray-500)' }}>
        Tasación no encontrada. <Link href="/admin/tasaciones" style={{ color: 'var(--admin-gold)' }}>Volver</Link>
      </div>
    );
  }

  const setField = (k, v) => setForm(prev => ({ ...prev, [k]: v }));

  const restoreDraft = () => { if (draftInfo) { setForm(draftInfo.form); setDraftInfo(null); } };
  const discardDraft = () => {
    try { DRAFT_KEY && localStorage.removeItem(DRAFT_KEY); } catch { /* sin storage */ }
    setDraftInfo(null);
  };
  // Volver avisando si hay cambios sin guardar. El borrador queda igual, por las dudas.
  const goBack = () => {
    const dirty = form && JSON.stringify(form) !== baselineRef.current;
    if (dirty && !window.confirm('Tenés cambios sin guardar. ¿Salir igual? El borrador queda guardado por las dudas.')) return;
    router.push('/admin/tasaciones');
  };
  const toggleAmenity = (a) => setForm(prev => ({
    ...prev,
    amenities: prev.amenities.includes(a) ? prev.amenities.filter(x => x !== a) : [...prev.amenities, a],
  }));
  const removeAmenity = (a) => setForm(prev => ({
    ...prev, amenities: prev.amenities.filter(x => x !== a),
  }));
  const addCustomAmenity = () => {
    const a = amenityDraft.trim();
    if (!a) return;
    setAmenityDraft('');
    setForm(prev => {
      // evita duplicados (contra presets y los ya cargados, sin distinguir mayúsculas)
      const exists = [...Object.keys(AMENITIES), ...prev.amenities]
        .some(x => x.toLowerCase() === a.toLowerCase());
      return exists ? prev : { ...prev, amenities: [...prev.amenities, a] };
    });
  };

  const addComp = (link) => {
    const c = { link: link || '', portal: link ? detectPortal(link).id : 'referencia', titulo: '', precio: null, m2: null, ambientes: null, nota: '', foto: '' };
    setForm(prev => ({ ...prev, comparables: [...prev.comparables, c] }));
  };
  const addFromLink = () => {
    const raw = linkDraft.trim();
    if (!raw) return;
    const link = normalizeLink(raw);
    if (!link) { setLinkMsg('Ese link no parece válido. Pegá la dirección completa de la publicación.'); return; }
    if (form.comparables.some(c => c.link === link)) { setLinkMsg('Ese link ya está cargado.'); return; }
    addComp(link);
    setLinkDraft(''); setLinkMsg('');
  };
  const removeComp = (i) => setForm(prev => ({ ...prev, comparables: prev.comparables.filter((_, idx) => idx !== i) }));
  const updateComp = (i, patch) => setForm(prev => ({
    ...prev,
    comparables: prev.comparables.map((c, idx) => (idx === i ? { ...c, ...patch } : c)),
  }));
  // Al editar el link a mano: se normaliza al salir del campo y se re-detecta el portal.
  const commitLink = (i, raw) => {
    const link = raw.trim() ? normalizeLink(raw) : '';
    if (raw.trim() && !link) return; // inválido: se deja el texto para que lo corrija
    updateComp(i, { link: link || '', portal: link ? detectPortal(link).id : 'referencia' });
  };

  const save = async (overrideEstado) => {
    setSaving(true);
    let tk = token;
    if (!tk) { tk = crypto.randomUUID(); setToken(tk); }
    const estadoNext = overrideEstado
      || (['solicitada', 'en_proceso'].includes(form.estado) ? 'tasada' : form.estado);

    const payload = {
      full_name: form.full_name || null, email: form.email || null, phone: form.phone || null,
      direccion: form.direccion || null, barrio: form.barrio || null,
      tipo_propiedad: form.tipo_propiedad, zona: form.zona,
      superficie_cubierta: parseFloat(form.superficie_cubierta) || null,
      superficie_total: parseFloat(form.superficie_total) || null,
      ambientes: parseInt(form.ambientes, 10) || null,
      banos: parseInt(form.banos, 10) || null,
      cochera: !!form.cochera,
      baulera: !!form.baulera,
      antiguedad: parseInt(form.antiguedad, 10) || null,
      estado_conservacion: form.estado_conservacion,
      amenities: form.amenities,
      observaciones: form.observaciones || null,
      comparables: form.comparables,
      valor_estimado_usd: parseFloat(form.valor_estimado_usd) || null,
      valor_min_usd: parseFloat(form.valor_min_usd) || null,
      valor_max_usd: parseFloat(form.valor_max_usd) || null,
      estado: estadoNext,
      public_token: tk,
      updated_at: new Date().toISOString(),
      ...(overrideEstado === 'enviada' ? { sent_at: new Date().toISOString() } : {}),
    };

    let { error } = await supabase.from('tasaciones').update(payload).eq('id', id);
    // Si la columna `baulera` todavía no existe en la base (falta correr la migración), guardamos el resto igual.
    let sinBaulera = false;
    if (error && /baulera/i.test(error.message || '')) {
      const { baulera: _omit, ...resto } = payload;
      ({ error } = await supabase.from('tasaciones').update(resto).eq('id', id));
      sinBaulera = !error;
    }
    setSaving(false);
    if (error) { setToast('Error al guardar: ' + error.message); return; }
    setForm(prev => ({ ...prev, estado: estadoNext }));
    // Guardado OK: la base ya es la fuente de verdad, se descarta el borrador local.
    baselineRef.current = JSON.stringify({ ...form, estado: estadoNext });
    try { DRAFT_KEY && localStorage.removeItem(DRAFT_KEY); } catch { /* sin storage */ }
    setDraftInfo(null);
    mutate();
    setToast(sinBaulera
      ? 'Guardada, pero Baulera no se guardó: falta correr la migración migration_tasaciones_baulera.sql'
      : overrideEstado === 'enviada' ? 'Marcada como enviada ✓' : 'Tasación guardada ✓');
    setTimeout(() => setToast(''), sinBaulera ? 8000 : 3000);
  };

  const publicUrl = token && typeof window !== 'undefined' ? `${window.location.origin}/tasacion/${token}` : '';
  const copyLink = () => { if (publicUrl) { navigator.clipboard?.writeText(publicUrl); setToast('Link copiado ✓'); setTimeout(() => setToast(''), 2500); } };
  const waText = encodeURIComponent(`Hola ${form.full_name || ''}, te comparto la tasación de tu propiedad: ${publicUrl}`);
  const waPhone = (form.phone || '').replace(/[^\d]/g, '');
  const mailSubject = encodeURIComponent('Tu tasación — Cardoso Propiedades');
  const mailBody = encodeURIComponent(`Hola ${form.full_name || ''},\n\nTe compartimos la ficha de tasación de tu propiedad:\n${publicUrl}\n\nSaludos,\nCardoso Propiedades`);

  const estadoMeta = ESTADO_TASACION[form.estado] || ESTADO_TASACION.solicitada;

  return (
    <>
      <div className={styles.pageHeader} style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button type="button" onClick={goBack} className={styles.btnIcon} title="Volver" style={{ fontSize: '1.1rem', lineHeight: 1, cursor: 'pointer' }}>←</button>
          <div>
            <h2 className={styles.pageTitle}>Tasación</h2>
            <p className={styles.pageSubtitle}>
              {form.full_name || 'Sin solicitante'} · <span className={`${styles.badge} ${styles[`badge${estadoMeta.color}`]}`}>{estadoMeta.label}</span>
            </p>
          </div>
        </div>
      </div>

      {toast && (
        <div style={{ position: 'fixed', top: 72, right: 24, zIndex: 50, background: 'var(--navy, #0d1b30)', color: '#fff', border: '1px solid var(--admin-gold-40)', padding: '0.7rem 1.1rem', borderRadius: 8, fontSize: '0.85rem', boxShadow: '0 8px 30px rgba(0,0,0,.35)' }}>{toast}</div>
      )}

      {draftInfo && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', background: 'var(--admin-gold-10, rgba(201,162,77,0.12))', border: '1px solid var(--admin-gold-40)', color: 'var(--white)', padding: '0.7rem 1rem', borderRadius: 8, fontSize: '0.85rem', marginBottom: '1.25rem' }}>
          <span style={{ flex: 1, minWidth: 220 }}>
            Hay un borrador sin guardar de esta tasación (último cambio: {new Date(draftInfo.savedAt).toLocaleString('es-AR')}). ¿Lo recuperás?
          </span>
          <button type="button" className={styles.btnPrimary} onClick={restoreDraft}>Restaurar</button>
          <button type="button" className={styles.btnSecondary} onClick={discardDraft}>Descartar</button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '1.5rem', alignItems: 'start' }}>
        {/* ── Columna izquierda: datos ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Solicitante */}
          <div className={styles.card}>
            <h3 style={{ color: 'var(--white)', fontSize: '1rem', marginBottom: '1rem' }}>Solicitante</h3>
            <div className={styles.formGrid}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Nombre</label>
                <input className={styles.formInput} value={form.full_name} onChange={e => setField('full_name', e.target.value)} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Teléfono</label>
                <input className={styles.formInput} value={form.phone} onChange={e => setField('phone', e.target.value)} />
              </div>
              <div className={`${styles.formGroup} ${styles.formGridFull}`}>
                <label className={styles.formLabel}>Email</label>
                <input className={styles.formInput} value={form.email} onChange={e => setField('email', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Propiedad */}
          <div className={styles.card}>
            <h3 style={{ color: 'var(--white)', fontSize: '1rem', marginBottom: '1rem' }}>Propiedad</h3>
            <div className={styles.formGrid}>
              <div className={`${styles.formGroup} ${styles.formGridFull}`}>
                <label className={styles.formLabel}>Dirección</label>
                <input className={styles.formInput} value={form.direccion} onChange={e => setField('direccion', e.target.value)} placeholder="Calle y número" />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Barrio (del cliente)</label>
                <input className={styles.formInput} value={form.barrio} onChange={e => setField('barrio', e.target.value)} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Zona (referencia)</label>
                <AdminSelect value={form.zona} onChange={v => setField('zona', v)} options={Object.keys(PRECIOS_ZONA).map(z => ({ value: z, label: z }))} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Tipo</label>
                <AdminSelect value={form.tipo_propiedad} onChange={v => setField('tipo_propiedad', v)} options={TIPOS.map(t => ({ value: t, label: t }))} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Estado de conservación</label>
                <AdminSelect value={form.estado_conservacion} onChange={v => setField('estado_conservacion', v)} options={ESTADOS_CONSERVACION.map(e => ({ value: e, label: e }))} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Superficie cubierta (m²)</label>
                <input className={styles.formInput} type="number" {...nonNegativeProps} value={form.superficie_cubierta} onChange={e => setField('superficie_cubierta', e.target.value)} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Superficie total (m²)</label>
                <input className={styles.formInput} type="number" {...nonNegativeProps} value={form.superficie_total} onChange={e => setField('superficie_total', e.target.value)} />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Ambientes</label>
                <AdminStepper value={form.ambientes} onChange={v => setField('ambientes', v)} min={0} ariaLabel="Ambientes" />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Baños</label>
                <AdminStepper value={form.banos} onChange={v => setField('banos', v)} min={0} ariaLabel="Baños" />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Antigüedad (años)</label>
                <AdminStepper value={form.antiguedad} onChange={v => setField('antiguedad', v)} ariaLabel="Antigüedad" />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Cochera</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: 38 }}>
                  <input type="checkbox" checked={form.cochera} onChange={e => setField('cochera', e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--admin-gold)' }} />
                  <span style={{ fontSize: '0.85rem', color: 'var(--gray-300)' }}>{form.cochera ? 'Sí' : 'No'}</span>
                </div>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Baulera</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: 38 }}>
                  <input type="checkbox" checked={form.baulera} onChange={e => setField('baulera', e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--admin-gold)' }} />
                  <span style={{ fontSize: '0.85rem', color: 'var(--gray-300)' }}>{form.baulera ? 'Sí' : 'No'}</span>
                </div>
              </div>
            </div>

            <label className={styles.formLabel} style={{ marginTop: '1rem', display: 'block' }}>Amenities</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.4rem' }}>
              {/* Presets: se seleccionan/deseleccionan con un click */}
              {Object.keys(AMENITIES).map(a => {
                const on = form.amenities.includes(a);
                return (
                  <button key={a} type="button" onClick={() => toggleAmenity(a)}
                    style={{
                      padding: '0.4rem 0.7rem', borderRadius: 999, fontSize: '0.78rem', cursor: 'pointer',
                      border: `1px solid ${on ? 'var(--admin-gold)' : 'var(--admin-gold-20)'}`,
                      background: on ? 'var(--admin-gold)' : 'transparent',
                      color: on ? '#0a1628' : 'var(--gray-300)', fontWeight: on ? 700 : 500,
                    }}>
                    {a}
                  </button>
                );
              })}
              {/* Custom: exclusivos de esta tasación, siempre activos, con ✕ para quitar */}
              {form.amenities.filter(a => !AMENITIES[a]).map(a => (
                <span key={a} title={a}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.35rem', maxWidth: '100%',
                    padding: '0.4rem 0.4rem 0.4rem 0.7rem', borderRadius: 999, fontSize: '0.78rem',
                    border: '1px solid var(--admin-gold)', background: 'var(--admin-gold)',
                    color: '#0a1628', fontWeight: 700,
                  }}>
                  {/* Recorta textos largos (ej: un link pegado por error) para no empujar la ✕ fuera de vista */}
                  <span style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a}</span>
                  <button type="button" onClick={() => removeAmenity(a)} aria-label={`Quitar ${a}`}
                    style={{
                      flexShrink: 0,
                      display: 'grid', placeItems: 'center', width: 16, height: 16, borderRadius: 999,
                      border: 'none', background: 'rgba(10,22,40,0.18)', color: '#0a1628', cursor: 'pointer',
                      fontSize: '0.7rem', lineHeight: 1, padding: 0,
                    }}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
            {/* Alta de amenitie exclusivo de esta propiedad */}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
              <input
                className={styles.formInput}
                value={amenityDraft}
                onChange={e => setAmenityDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustomAmenity(); } }}
                placeholder="Agregar amenitie exclusivo (ej: Cava de vinos, Rooftop…)"
                style={{ flex: 1 }}
              />
              <button type="button" className={styles.btnSecondary} onClick={addCustomAmenity}
                disabled={!amenityDraft.trim()} style={{ flexShrink: 0 }}>
                <Icon name="plus" size={14} /> Agregar
              </button>
            </div>
          </div>

          {/* Comparables */}
          <div className={styles.card}>
            <h3 style={{ color: 'var(--white)', fontSize: '1rem', margin: 0 }}>Comparables de mercado</h3>
            <p style={{ fontSize: '0.72rem', color: 'var(--gray-500)', margin: '0.25rem 0 0.6rem' }}>
              Pegá el link de la publicación (cualquier portal) y cargá precio y m². El cliente verá una tarjeta con el link directo al aviso.
            </p>
            <div style={{ fontSize: '0.72rem', color: form.comparables.length >= 3 ? 'var(--admin-gold)' : 'var(--gray-500)', marginBottom: '0.9rem' }}>
              {form.comparables.length} cargado{form.comparables.length === 1 ? '' : 's'}
              {form.comparables.length >= 3 ? ' · suficiente para la ficha' : ' · recomendado: 3'}
              {form.comparables.length > MAX_COMPARABLES_FICHA ? ` · en la ficha se muestran los primeros ${MAX_COMPARABLES_FICHA}` : ''}
            </div>

            {/* Alta: un solo campo */}
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                className={styles.formInput}
                value={linkDraft}
                onChange={e => { setLinkDraft(e.target.value); setLinkMsg(''); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addFromLink(); } }}
                placeholder="Pegá el link de la publicación…"
              />
              <button className={styles.btnSecondary} onClick={addFromLink} disabled={!linkDraft.trim()} style={{ flexShrink: 0 }}>
                <Icon name="plus" size={14} /> Agregar
              </button>
            </div>
            {linkMsg && <div style={{ fontSize: '0.72rem', marginTop: '0.4rem', color: '#f87171' }}>{linkMsg}</div>}
            <button
              type="button"
              onClick={() => addComp('')}
              style={{ background: 'none', border: 'none', color: 'var(--gray-500)', fontSize: '0.72rem', cursor: 'pointer', padding: '0.4rem 0 0', fontFamily: 'inherit' }}
            >
              o agregar una referencia sin link
            </button>

            {form.comparables.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '1rem' }}>
                {form.comparables.map((c, i) => {
                  const ppm = pricePerM2(c);
                  const incompleto = !ppm;
                  const portal = c.link ? detectPortal(c.link) : { label: 'Referencia' };
                  return (
                    <div
                      key={i}
                      title={incompleto ? 'Completá precio y m² para incluirlo en el resumen' : undefined}
                      style={{
                        padding: '0.7rem 0.8rem', background: 'rgba(255,255,255,0.03)', borderRadius: 8,
                        border: `1px solid ${incompleto ? 'var(--admin-gold-20)' : 'rgba(255,255,255,0.06)'}`,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                        <span style={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase', color: 'var(--admin-gold)', background: 'var(--admin-gold-12)', padding: '2px 8px', borderRadius: 99, flexShrink: 0 }}>
                          {portal.label}
                        </span>
                        <input
                          defaultValue={c.link || ''}
                          key={c.link || `sin-link-${i}`}
                          onBlur={e => commitLink(i, e.target.value)}
                         
                          style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', color: 'var(--gray-300)', fontSize: '0.74rem', fontFamily: 'inherit', outline: 'none' }}
                        />
                        {c.link && (
                          <a href={c.link} target="_blank" rel="noopener noreferrer" title="Abrir publicación" style={{ color: 'var(--admin-gold)', display: 'inline-flex' }}>
                            <Icon name="external-link" size={14} />
                          </a>
                        )}
                        <button className={styles.btnIcon} onClick={() => removeComp(i)} title="Quitar"><Icon name="x" size={13} /></button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem' }}>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>Precio USD *</label>
                          <input className={styles.formInput} type="number" {...nonNegativeProps} value={c.precio ?? ''} onChange={e => updateComp(i, { precio: e.target.value === '' ? null : Number(e.target.value) })} />
                        </div>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>m² *</label>
                          <input className={styles.formInput} type="number" {...nonNegativeProps} value={c.m2 ?? ''} onChange={e => updateComp(i, { m2: e.target.value === '' ? null : Number(e.target.value) })} />
                        </div>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>Ambientes</label>
                          <input className={styles.formInput} type="number" {...nonNegativeProps} value={c.ambientes ?? ''} onChange={e => updateComp(i, { ambientes: e.target.value === '' ? null : Number(e.target.value) })} />
                        </div>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>USD / m²</label>
                          <div style={{ padding: '0.55rem 0.7rem', color: ppm ? 'var(--admin-gold)' : 'var(--gray-600)', fontWeight: 700, fontSize: '0.9rem' }}>
                            {ppm ? formatUSD(ppm) : '—'}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.4rem' }}>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>Título o zona (opcional)</label>
                          <input className={styles.formInput} value={c.titulo || ''} onChange={e => updateComp(i, { titulo: e.target.value })} />
                        </div>
                        <div className={styles.formGroup}>
                          <label className={styles.formLabel}>Nota (opcional)</label>
                          <input className={styles.formInput} value={c.nota || ''} onChange={e => updateComp(i, { nota: e.target.value })} />
                        </div>
                        <div className={`${styles.formGroup} ${styles.formGridFull}`} style={{ gridColumn: '1 / -1' }}>
                          <label className={styles.formLabel}>Foto (URL, opcional)</label>
                          <input className={styles.formInput} value={c.foto || ''} onChange={e => updateComp(i, { foto: e.target.value })} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(() => {
              const sm = summarize(form.comparables);
              if (!sm) return null;
              return (
                <div style={{ marginTop: '1rem', padding: '0.75rem 0.9rem', background: 'var(--admin-gold-03)', border: '1px solid var(--admin-gold-20)', borderRadius: 8, fontSize: '0.8rem', color: 'var(--gray-300)' }}>
                  <b style={{ color: 'var(--admin-gold)' }}>Resumen de mercado</b>
                  {sm.count > 1
                    ? <> · promedio {formatUSD(sm.avg)}/m² · rango {formatUSD(sm.min)} – {formatUSD(sm.max)}/m² ({sm.count} comparables)</>
                    : <> · {formatUSD(sm.avg)}/m² (1 comparable)</>}
                </div>
              );
            })()}
          </div>
        </div>

        {/* ── Columna derecha: valor (manual) + acciones ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', position: 'sticky', top: 16 }}>
          {/* Valor — lo define el tasador */}
          <div style={{ background: 'linear-gradient(135deg, var(--admin-gold-12), var(--admin-gold-03))', border: '1px solid var(--admin-gold-20)', borderRadius: '0.75rem', padding: '1.5rem' }}>
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '2px', color: 'var(--admin-gold)', fontWeight: 700, textAlign: 'center', marginBottom: '0.9rem' }}>Valor de la tasación</div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>Valor estimado (USD) *</label>
              <input className={styles.formInput} type="number" {...nonNegativeProps} value={form.valor_estimado_usd} onChange={e => setField('valor_estimado_usd', e.target.value)} placeholder="Ej: 130000" style={{ fontSize: '1.15rem', fontWeight: 700 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', marginTop: '0.75rem' }}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Mínimo (USD)</label>
                <input className={styles.formInput} type="number" {...nonNegativeProps} value={form.valor_min_usd} onChange={e => setField('valor_min_usd', e.target.value)} placeholder="Opcional" />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Máximo (USD)</label>
                <input className={styles.formInput} type="number" {...nonNegativeProps} value={form.valor_max_usd} onChange={e => setField('valor_max_usd', e.target.value)} placeholder="Opcional" />
              </div>
            </div>
            <p style={{ fontSize: '0.7rem', color: 'var(--gray-500)', marginTop: '0.6rem', textAlign: 'center' }}>
              El valor lo definís vos según tu criterio profesional. El rango es opcional.
            </p>
          </div>

          {/* Descripción / fundamento de la tasación */}
          <div className={styles.card}>
            <label className={styles.formLabel}>Descripción de la tasación</label>
            <p style={{ fontSize: '0.7rem', color: 'var(--gray-500)', margin: '0.2rem 0 0.5rem' }}>
              Fundamentá el valor: qué aspectos viste (ubicación, estado, luz, orientación, mejoras, comparables) que justifican el número. Se muestra en la ficha del cliente.
            </p>
            <textarea
              className={styles.formInput}
              rows={5}
              maxLength={DESC_MAX}
              value={form.observaciones}
              onChange={e => setField('observaciones', e.target.value.slice(0, DESC_MAX))}
              style={{ resize: 'vertical' }}
              placeholder="El valor se fundamenta en la excelente ubicación sobre…"
            />
            <div style={{ fontSize: '0.7rem', color: (form.observaciones?.length || 0) >= DESC_MAX ? 'var(--admin-gold)' : 'var(--gray-500)', textAlign: 'right', marginTop: '0.3rem' }}>
              {form.observaciones?.length || 0} / {DESC_MAX}
            </div>
          </div>

          {/* Estado */}
          <div className={styles.card}>
            <label className={styles.formLabel}>Estado</label>
            <AdminSelect value={form.estado} onChange={v => setField('estado', v)}
              options={Object.entries(ESTADO_TASACION).map(([value, m]) => ({ value, label: m.label }))} />
          </div>

          {/* Guardar + acciones */}
          <button className={styles.btnPrimary} onClick={() => save()} disabled={saving} style={{ justifyContent: 'center' }}>
            <Icon name="save" size={15} /> {saving ? 'Guardando…' : 'Guardar tasación'}
          </button>

          {token && form.valor_estimado_usd && (
            <div className={styles.card}>
              <h3 style={{ color: 'var(--white)', fontSize: '0.95rem', marginBottom: '0.75rem' }}>Ficha para el cliente</h3>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <input className={styles.formInput} readOnly value={publicUrl} style={{ fontSize: '0.75rem' }} />
                <button className={styles.btnSecondary} onClick={copyLink} title="Copiar"><Icon name="copy" size={14} /></button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <a className={styles.btnSecondary} href={publicUrl} target="_blank" rel="noreferrer" style={{ justifyContent: 'center' }}><Icon name="eye" size={14} /> Ver ficha</a>
                <a className={styles.btnSecondary} href={waPhone ? `https://wa.me/${waPhone}?text=${waText}` : `https://wa.me/?text=${waText}`} target="_blank" rel="noreferrer" style={{ justifyContent: 'center' }}><Icon name="whatsapp" size={14} /> WhatsApp</a>
                <a className={styles.btnSecondary} href={`mailto:${form.email || ''}?subject=${mailSubject}&body=${mailBody}`} style={{ justifyContent: 'center' }}><Icon name="message" size={14} /> Mail</a>
                <button className={styles.btnPrimary} onClick={() => save('enviada')} disabled={saving} style={{ justifyContent: 'center' }}><Icon name="check" size={14} /> Marcar enviada</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
