/* A single click creates an unpaid quote order. Pending IDs survive reloads. */
(() => {
  if (window.compraboxQuoteSubmit) return;
  window.compraboxQuoteSubmit = true;
  const key = form => `comprabox.quote-order:${location.host}:${form.dataset.quoteCustomer}`;
  const read = form => JSON.parse(sessionStorage.getItem(key(form)) || 'null');
  const write = (form, state) => sessionStorage.setItem(key(form), JSON.stringify(state));
  const button = form => form.querySelector('[type="submit"]');
  const show = (form, message) => {
    const node = form.querySelector('[data-quote-result]');
    node.textContent = message; node.focus();
  };
  const field = (form, name) => form.elements.namedItem(`contact[${name}]`)?.value || '';
  const payload = form => {
    const selection = window.compraboxQuoteSelection();
    return { lines: selection.lines, contact: {
      name: field(form, 'name'), email: field(form, 'email'), phone: field(form, 'phone'), company: field(form, 'Empresa'),
      cuit: field(form, 'CUIT'), province: field(form, 'Provincia'), personalization: field(form, 'Personalizacion'),
      notes: [selection.note, field(form, 'body')].filter(Boolean).join('\n'),
    } };
  };
  const fingerprint = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))), x => x.toString(16).padStart(2, '0')).join('');
  async function api(form, path, body) {
    const response = await fetch(`${form.dataset.quoteEndpoint}/${path}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
    });
    const destination = new URL(response.url || location.href, location.origin);
    if (destination.pathname === '/password') throw new Error('Ingresá la contraseña de acceso de la tienda y volvé al carrito. Tu selección se conserva.');
    if (/\/(account|authentication|customer_authentication)(\/|$)/.test(destination.pathname)) throw new Error('Volvé a iniciar sesión para cotizar tu pedido.');
    let result;
    try { result = await response.json(); } catch { throw new Error('No pudimos obtener una respuesta del App Proxy. Tu selección se conserva; volvé a consultar el estado sin repetir el pedido.'); }
    if (!response.ok) {
      const error = new Error(result.message || 'No pudimos cotizar el pedido.');
      error.safeToRetry = result.safeToRetry === true; throw error;
    }
    return result;
  }
  function confirmed(form, state) {
    form.dataset.quoteDone = 'true';
    const template = document.querySelector('[data-quote-confirmation]');
    if (!template) { show(form, 'Tu pedido ha sido creado con éxito. En breve recibirás la confirmación.'); return; }
    const content = template.content.cloneNode(true);
    const reference = content.querySelector('[data-quote-order-name]');
    if (reference) reference.textContent = state.name;
    content.querySelector('[data-quote-new]')?.addEventListener('click', () => sessionStorage.removeItem(key(form)));
    document.body.replaceChildren(content);
    document.title = 'Pedido creado — Comprabox';
    document.querySelector('[data-quote-success-title]')?.focus();
    window.scrollTo(0, 0);
  }
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-quote-submit]') || form.dataset.quoteFlow === 'drafts') return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (form.dataset.quoteBusy === 'true' || form.dataset.quoteDone === 'true') return;
    form.dataset.quoteBusy = 'true'; button(form).disabled = true;
    let state;
    try {
      state = read(form);
      if (state?.phase === 'confirmed') { confirmed(form, state); return; }
      const legacy = JSON.parse(sessionStorage.getItem(`comprabox.quote-submit:${location.host}:${form.dataset.quoteCustomer}`) || 'null');
      if (legacy?.phase === 'submitting') throw new Error(`Hay una solicitud anterior pendiente (CBX-${legacy.requestId}). Contactanos para verificarla antes de crear otro pedido.`);
      let data;
      if (!state || state.phase === 'retry') {
        form.noValidate = false;
        if (!form.reportValidity()) return;
        data = payload(form);
        const hash = await fingerprint(data);
        if (state && state.fingerprint !== hash) throw new Error(`La selección cambió respecto del pedido pendiente CBX-${state.requestId}. Contactanos antes de enviar otra solicitud.`);
        state = { requestId: state?.requestId || crypto.randomUUID(), fingerprint: hash, phase: 'submitting' };
        write(form, state);
      }
      show(form, 'Creando tu pedido de cotización…');
      const result = await api(form, data ? 'orders' : 'orders/status', { requestId: state.requestId, ...(data || {}) });
      if (result.state === 'confirmed' && result.orderId && result.name) {
        state = { requestId: result.requestId || state.requestId, phase: 'confirmed', orderId: result.orderId, name: result.name };
        write(form, state); confirmed(form, state);
      } else if (result.state === 'not_found') {
        state.phase = 'retry'; write(form, state); form.noValidate = false;
        show(form, result.message); button(form).textContent = 'Reintentar cotización';
      } else if (result.state === 'pending') {
        if (result.requestId) { state.requestId = result.requestId; write(form, state); }
        form.noValidate = true; show(form, result.message); button(form).textContent = 'Consultar estado del pedido';
      } else throw new Error('La integración no confirmó la creación. Consultá el estado del pedido antes de reintentar.');
    } catch (error) {
      if (error.safeToRetry) {
        sessionStorage.removeItem(key(form)); form.noValidate = false; button(form).textContent = 'Cotizar pedido';
      } else if (state?.phase === 'submitting') { form.noValidate = true; button(form).textContent = 'Consultar estado del pedido'; }
      show(form, error.name === 'TimeoutError' || error.name === 'AbortError' ? 'La respuesta está tardando. Tu selección se conserva; consultá el estado sin repetir el pedido.' : error.message || 'No pudimos conectar. Tu selección se conserva.');
    } finally {
      form.dataset.quoteBusy = 'false'; button(form).disabled = form.dataset.quoteDone === 'true';
    }
  }, true);
  function initialize(root = document) {
    root.querySelectorAll('[data-quote-submit]').forEach(form => {
      if (form.dataset.quoteFlow === 'drafts') return;
      try {
        const state = read(form);
        if (state?.phase === 'confirmed') confirmed(form, state);
        else if (state?.phase === 'submitting') { form.noValidate = true; button(form).textContent = 'Consultar estado del pedido'; }
      } catch { /* Storage errors are reported when the customer submits. */ }
    });
  }
  initialize();
  document.addEventListener('shopify:section:load', event => initialize(event.target));
})();
