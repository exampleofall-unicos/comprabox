import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { loadProfile, saveProfile, PROVINCES } from './profile-api.mjs';

export default async () => { render(<Profile />, document.body); };

function Profile() {
  const [current, setCurrent] = useState(null);
  const [draft, setDraft] = useState({ company: '', cuit: '', province: '', phone: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const modal = useRef();
  async function load() {
    setLoading(true); setError('');
    try { const result = await loadProfile(); setCurrent(result); setDraft(result.profile); }
    catch (error) { setError(error.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  function edit() { setDraft({ ...current.profile }); setError(''); setSaved(false); }
  async function save(event) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError('');
    try { const result = await saveProfile(current, draft); setCurrent(result); setSaved(true); modal.current?.hideOverlay(); }
    catch (error) { setError(error.message); }
    finally { setSaving(false); }
  }
  const change = key => event => setDraft(value => ({ ...value, [key]: event.currentTarget.value }));
  return <s-section heading="Datos para cotizar">
    <s-stack gap="base">
      <s-paragraph>Guardá tus datos para completar tus próximos pedidos automáticamente.</s-paragraph>
      {loading && <s-text>Cargando tus datos…</s-text>}
      {!current && error && <><s-banner tone="critical">{error}</s-banner><s-button onClick={load}>Reintentar</s-button></>}
      {saved && <s-banner tone="success">Tus datos se guardaron correctamente.</s-banner>}
      {current && <>
        <s-stack direction="inline" justifyContent="space-between">
          <s-text>{current.profile.company || 'Empresa / Negocio sin completar'}</s-text>
          <s-button command="--show" commandFor="quote-profile-editor" onClick={edit} accessibilityLabel="Editar datos para cotizar">Editar</s-button>
        </s-stack>
        <s-text>CUIT: {current.profile.cuit || 'Sin completar (opcional)'}</s-text>
        <s-text>Provincia: {current.profile.province || 'Sin completar'}</s-text>
        <s-text>WhatsApp: {current.profile.phone || 'Sin completar'}</s-text>
        <s-modal id="quote-profile-editor" ref={modal} heading="Editar datos para cotizar">
          <s-form onSubmit={save}>
            <s-stack gap="base">
              {error && <s-banner tone="critical">{error}</s-banner>}
              <s-text-field label="Empresa / Negocio" value={draft.company} onInput={change('company')} disabled={saving} />
              <s-text-field label="CUIT (opcional)" value={draft.cuit} onInput={change('cuit')} disabled={saving} />
              <s-select label="Provincia" value={draft.province} onChange={change('province')} required disabled={saving}>
                <s-option value="">Seleccioná tu provincia</s-option>
                {PROVINCES.map(province => <s-option key={province} value={province}>{province}</s-option>)}
              </s-select>
              <s-text-field label="WhatsApp" value={draft.phone} onInput={change('phone')} required disabled={saving} details="Incluí + y código de país. Ejemplo: +5491112345678." />
              <s-stack direction="inline" gap="base" justifyContent="end">
                <s-button onClick={() => modal.current?.hideOverlay()} disabled={saving}>Cancelar</s-button>
                <s-button type="submit" variant="primary" loading={saving} disabled={saving}>Guardar</s-button>
              </s-stack>
            </s-stack>
          </s-form>
        </s-modal>
      </>}
    </s-stack>
  </s-section>;
}
