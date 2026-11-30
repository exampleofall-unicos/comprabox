import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

const HOST = 'https://comprabox-cotizaciones.facucomprabox.workers.dev';
const money = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(value / 100);
const date = value => new Date(value).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
async function api(path, body) {
  const token = await shopify.sessionToken.get();
  const response = await fetch(`${HOST}/api/customer/${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'No pudimos consultar las cotizaciones.');
  return result;
}
export default async () => render(<Orders />, document.body);

function Orders() {
  const [quotes, setQuotes] = useState([]);
  const [before, setBefore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  async function load(more = false) {
    setLoading(true);
    setError('');
    try {
      const result = await api(`quotes${more && before ? `?before=${encodeURIComponent(before)}` : ''}`);
      setQuotes(previous => more ? [...previous, ...result.quotes] : result.quotes);
      setBefore(result.before);
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    load();
    const clock = setInterval(() => setNow(Date.now()), 30000);
    const refresh = setInterval(() => load(), 60000);
    return () => { clearInterval(clock); clearInterval(refresh); };
  }, []);
  return <s-section heading="Solicitudes de cotización">
    <s-stack gap="base">
      {error && <s-banner tone="critical">{error}</s-banner>}
      {loading && <s-spinner accessibilityLabel="Consultando cotizaciones" />}
      {!loading && !quotes.length && <s-text>Tus nuevas solicitudes de cotización aparecerán aquí.</s-text>}
      {quotes.map(quote => <Quote key={quote.id} quote={quote} now={now} refresh={() => load()} />)}
      <s-stack direction="inline" gap="base">
        <s-button onClick={() => load()} disabled={loading}>Actualizar</s-button>
        {before && <s-button onClick={() => load(true)} disabled={loading}>Ver más solicitudes</s-button>}
      </s-stack>
    </s-stack>
  </s-section>;
}

function Quote({ quote: initial, now, refresh }) {
  const [quote, setQuote] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [proposal, setProposal] = useState(null);
  useEffect(() => setQuote(initial), [initial]);
  const expired = quote.state === 'expired' || (quote.state === 'issued' && quote.snapshot?.dueAt && Date.parse(quote.snapshot.dueAt) <= now);
  const labels = { unissued: 'En revisión', issued: 'Presupuesto disponible', expired: 'Pago vencido', paid: 'Pagado', partially_paid: 'Pago parcial registrado', cancelled: 'Cancelado', reviewing: 'En revisión', unavailable: 'Borrador no disponible', issuing: 'Enviando presupuesto', uncertain: 'Verificando el envío', failed: 'Pendiente de revisión' };
  async function details() {
    setBusy(true);
    try { setQuote((await api(`quote?id=${encodeURIComponent(quote.id)}`)).quote); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function requote(accept = false) {
    setBusy(true); setError('');
    try {
      let current = pending;
      if (!current) {
        const requestId = crypto.randomUUID();
        current = { requestId, phase: 'preparing' };
        setPending(current);
        const result = await api('prepare', { requestId, sourceId: quote.id });
        current = { ...current, ...result };
        setPending(current);
        setProposal(result.summary);
        if (result.state === 'confirmed') { setPending(null); setProposal(null); await refresh(); }
        return;
      }
      const result = accept && current.token
        ? await api('submit', { requestId: current.requestId, token: current.token })
        : await api('status', { requestId: current.requestId });
      if (result.state === 'confirmed') {
        setPending(null); setProposal(null); await refresh();
      } else if (result.state === 'ready') {
        setPending({ ...current, ...result }); setProposal(result.summary);
      } else if (result.state === 'not_found') {
        setPending(null); setError('La solicitud no llegó. Podés volver a recotizar.');
      } else setError(result.message || 'Verificando la solicitud. Consultá el estado sin volver a enviarla.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <s-section heading={`${quote.name}${quote.orderName ? ` · ${quote.orderName}` : ''}`}>
    <s-stack gap="base">
      <s-badge tone={expired ? 'critical' : quote.state === 'paid' ? 'success' : 'info'}>{expired ? 'Pago vencido' : labels[quote.state] || 'En revisión'}</s-badge>
      {quote.total !== undefined && <s-text>Precio real {money(quote.total, 'USD')} USD</s-text>}
      {quote.snapshot && <>
        <s-text>{quote.state === 'reviewing' ? 'Última cotización emitida' : expired ? 'Cotización vencida' : 'Cotización'} {money(quote.snapshot.totalArs, 'ARS')} ARS · Dólar blue vendedor {quote.snapshot.rate}</s-text>
        <s-text>{quote.snapshot.dueAt ? `Vencimiento ${date(quote.snapshot.dueAt)}` : 'A pagar al momento del envío'}</s-text>
      </>}
      {quote.paymentMethod && <s-text>Medio de pago elegido {quote.paymentMethod}</s-text>}
      {quote.paymentMethod === 'Transferencia en USDT' && <s-text>Se toma 1 USDT por cada USD del presupuesto.</s-text>}
      {quote.lines?.map((line, index) => <s-text key={index}>{line.quantity} × {line.title}</s-text>)}
      {quote.hasMoreLines && <s-button onClick={details} disabled={busy}>Ver todos los productos</s-button>}
      {error && <s-banner tone="critical">{error}</s-banner>}
      {proposal && <s-section heading="Nueva solicitud de cotización">
        <s-stack gap="base">
          <s-text>{money(proposal.total, 'USD')} USD · Referencia {money(proposal.totalArs, 'ARS')} ARS</s-text>
          <s-text>Se conservaron los productos y cantidades. Comprabox revisará el nuevo presupuesto.</s-text>
          {proposal.noStock && <s-banner tone="warning">Ten en cuenta que algunos de los productos seleccionados no tienen stock, la cotización final puede ser modificada.</s-banner>}
          <s-button variant="primary" onClick={() => requote(true)} loading={busy} disabled={busy}>Confirmar nueva solicitud</s-button>
        </s-stack>
      </s-section>}
      <s-stack direction="inline" gap="base">
        {quote.whatsapp && <s-button href={quote.whatsapp} target="_blank">Consultar con asesor</s-button>}
        {expired && !proposal && <s-button onClick={() => requote()} loading={busy} disabled={busy}>{pending ? 'Consultar recotización' : 'Recotizar'}</s-button>}
      </s-stack>
    </s-stack>
  </s-section>;
}
