import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

const HOST = 'https://comprabox-cotizaciones.facucomprabox.workers.dev';
const TERMS = [
  ['HOURS_24', '24 horas desde el envío del presupuesto'], ['RECEIPT', 'A pagar al momento de la recepción'],
  ['FULFILLMENT', 'A pagar al momento del envío'], ['NET_7', 'En un plazo de 7 días'],
  ['NET_15', 'En un plazo de 15 días'], ['NET_30', 'En un plazo de 30 días'], ['FIXED', 'Fecha fija'],
];
async function api(path, body) {
  const token = await shopify.auth.idToken();
  if (!token) throw new Error('Volvé a abrir la acción desde Shopify para verificar tu sesión.');
  const response = await fetch(`${HOST}/api/admin/${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'No pudimos consultar el presupuesto.');
  return result;
}
export default async () => render(<Issue />, document.body);

function Issue() {
  const [quote, setQuote] = useState(null);
  const [terms, setTerms] = useState('HOURS_24');
  const [fixedDate, setFixedDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [result, setResult] = useState(null);
  const [delivery, setDelivery] = useState('panel');
  const [emailReady, setEmailReady] = useState(false);
  const [commercialState, setCommercialState] = useState('open');
  const [requestId] = useState(() => crypto.randomUUID());
  const id = shopify.data.selected[0]?.id;
  async function load() {
    setBusy(true); setError('');
    try {
      const data = await api(`quote?id=${encodeURIComponent(id)}`);
      setQuote(data.quote);
      setEmailReady(data.capabilities?.emailReady === true);
      setCommercialState(data.quote.commercialState || 'open');
      const current = data.quote.terms;
      if (current) setTerms(data.quote.snapshot?.termsSource === 'commercial' ? data.quote.snapshot.terms : current.type === 'NET' ? `NET_${current.days}` : data.quote.snapshot?.terms === 'HOURS_24' && current.type === 'FIXED' ? 'HOURS_24' : current.type);
      if (data.quote.snapshot?.dueAt) setFixedDate(new Date(data.quote.snapshot.dueAt).toLocaleString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).replace(' ', 'T').slice(0, 16));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);
  async function issue() {
    setBusy(true); setError('');
    try {
      const response = await api('issue', { id, requestId, terms, delivery, ...(terms === 'FIXED' ? { fixedDate: `${fixedDate}:00-03:00` } : {}) });
      setResult(response);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function saveStatus() {
    setBusy(true); setError('');
    try { const response = await api('commercial-status', { id, state: commercialState }); setResult(response); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function confirmWithoutPayment() {
    setBusy(true); setError('');
    try { const response = await api('commercial-status', { id, state: 'agreed' }); setCommercialState('agreed'); setQuote(value => ({ ...value, commercialState: 'agreed' })); setResult(response); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <s-admin-action heading="Gestionar presupuesto Comprabox">
    <s-stack gap="base">
      {error && <s-banner tone="critical">{error}</s-banner>}
      {quote && <>
        <s-text>{quote.name}{quote.orderName ? ` · ${quote.orderName}` : ''}</s-text>
        <s-text>Total revisado {(quote.total / 100).toFixed(2)} USD</s-text>
        <s-button onClick={confirmWithoutPayment} disabled={busy}>Confirmar cotización sin cobrar</s-button>
        <s-text>Registra una confirmación comercial y etiqueta el borrador en Shopify. No registra pagos ni lo convierte en un pedido nativo.</s-text>
        {quote.linkedOrder?.name && <s-text>Pedido vinculado en ARS: {quote.linkedOrder.name}</s-text>}
        <s-select label="Condiciones de la cotización" value={terms} disabled={busy} onChange={event => setTerms(event.currentTarget.value)}>
          {TERMS.map(([value, label]) => <s-option key={value} value={value}>{label}</s-option>)}
        </s-select>
        {terms === 'FIXED' && <s-text-field label="Fecha y hora de vencimiento (Argentina)" value={fixedDate} placeholder="2026-12-15T18:00" disabled={busy} onInput={event => setFixedDate(event.currentTarget.value)} />}
        <s-select label="Publicación" value={delivery} disabled={busy} onChange={event => setDelivery(event.currentTarget.value)}>
          <s-option value="panel">Publicar en el panel y coordinar por WhatsApp</s-option>
          <s-option value="email" disabled={!emailReady}>Publicar y enviar correo nativo</s-option>
        </s-select>
        {!emailReady && <s-text>Los correos estarán disponibles después de validar sus plantillas. La publicación en el panel ya puede usarse.</s-text>}
        <s-text>Se tomará el dólar blue vendedor vigente al enviar. El presupuesto y su equivalente en pesos quedarán registrados en Shopify.</s-text>
        <s-text>La solicitud crea el borrador USD y solicita su pedido pendiente en ARS. Al publicar se verifica el vínculo; no se duplica un pedido existente.</s-text>
        <s-select label="Seguimiento comercial" value={commercialState} disabled={busy} onChange={event => setCommercialState(event.currentTarget.value)}>
          <s-option value="open">En gestión</s-option><s-option value="agreed">Confirmado comercialmente</s-option><s-option value="closed">Seguimiento finalizado</s-option><s-option value="cancelled">Cancelado</s-option>
        </s-select>
        <s-button onClick={saveStatus} disabled={busy}>Guardar seguimiento</s-button>
        <s-text>El seguimiento no cobra ni registra pagos y conserva el borrador.</s-text>
      </>}
      {result && <s-banner tone={result.warning || result.state === 'pending' ? 'warning' : 'success'}>{result.message || (result.state === 'issued' ? 'Presupuesto publicado correctamente.' : 'El envío se está verificando.')}</s-banner>}
    </s-stack>
    <s-button slot="secondary-actions" onClick={load} disabled={busy}>Actualizar</s-button>
    <s-button slot="primary-action" variant="primary" onClick={issue} loading={busy} disabled={busy || !quote || (result?.state === 'issued' && (!result.order || result.order.state === 'confirmed'))}>{result?.order && result.order.state !== 'confirmed' ? 'Reintentar pedido en ARS' : 'Publicar presupuesto'}</s-button>
  </s-admin-action>;
}
