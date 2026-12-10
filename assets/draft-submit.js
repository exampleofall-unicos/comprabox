(() => {
  if (window.compraboxDraftSubmit) return;
  window.compraboxDraftSubmit = true;
  const key = form => `comprabox.quote-draft:${location.host}:${form.dataset.quoteCustomer}`;
  const read = form => JSON.parse(sessionStorage.getItem(key(form)) || 'null');
  const write = (form, state) => sessionStorage.setItem(key(form), JSON.stringify(state));
  const button = form => form.querySelector('[type="submit"]');
  const field = (form, name) => form.elements.namedItem(`contact[${name}]`)?.value || '';
  const fingerprint = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))), byte => byte.toString(16).padStart(2, '0')).join('');
  const show = (form, text) => {
    const result = form.querySelector('[data-quote-result]');
    result.textContent = text;
    result.focus();
  };

  async function api(form, path, body) {
    const response = await fetch(`${form.dataset.quoteEndpoint}/drafts/${path}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
    });
    const destination = new URL(response.url || location.href, location.origin);
    if (destination.pathname === '/password') throw new Error('Ingresá la contraseña de la tienda y volvé a consultar el estado.');
    let result;
    try { result = await response.json(); } catch { throw new Error('No pudimos obtener la respuesta de Shopify. Consultá el estado sin repetir la solicitud.'); }
    if (!response.ok) {
      const error = new Error(result.message || 'No pudimos registrar la solicitud.');
      error.safeToRetry = result.safeToRetry === true;
      throw error;
    }
    return result;
  }

  function acceptPrices(summary) {
    const dialog = document.querySelector('[data-draft-price-dialog]');
    if (!dialog) throw new Error('Actualizá la página para revisar los precios antes de continuar.');
    const money = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(value / 100);
    dialog.querySelector('[data-draft-price-total]').textContent = `${money(summary.total, 'USD')} USD · Referencia ${money(summary.totalArs, 'ARS')} ARS`;
    return new Promise(resolve => {
      const accept = dialog.querySelector('[data-draft-price-accept]');
      const cancel = dialog.querySelector('[data-draft-price-cancel]');
      const finish = value => {
        accept.removeEventListener('click', yes);
        cancel.removeEventListener('click', no);
        dialog.removeEventListener('cancel', no);
        dialog.close();
        resolve(value);
      };
      const yes = () => finish(true);
      const no = () => finish(false);
      accept.addEventListener('click', yes);
      cancel.addEventListener('click', no);
      dialog.addEventListener('cancel', no);
      dialog.showModal();
    });
  }

  function acceptStock() {
    const dialog = document.querySelector('[data-draft-stock-dialog]');
    if (!dialog) throw new Error('Actualizá la página para revisar la disponibilidad.');
    return new Promise(resolve => {
      const accept = dialog.querySelector('[data-draft-stock-accept]');
      const cancel = dialog.querySelector('[data-draft-stock-cancel]');
      const finish = value => {
        accept.removeEventListener('click', yes); cancel.removeEventListener('click', no); dialog.removeEventListener('cancel', no);
        dialog.close(); resolve(value);
      };
      const yes = () => finish(true), no = () => finish(false);
      accept.addEventListener('click', yes); cancel.addEventListener('click', no); dialog.addEventListener('cancel', no); dialog.showModal();
    });
  }

  async function clearCart(state) {
    const storageKey = `comprabox.cart-request.v1:${location.host}`;
    const snapshot = state.cartSnapshot || [];
    const products = JSON.parse(localStorage.getItem(`${storageKey}:products`) || '[]');
    localStorage.setItem(`${storageKey}:products`, JSON.stringify(products.filter(item =>
      !snapshot.some(sent => sent.key === item.key && sent.quantity === item.quantity))));
    const quantities = JSON.parse(localStorage.getItem(storageKey) || '{}');
    snapshot.forEach(sent => { if (Number(quantities[sent.key]) === sent.quantity) delete quantities[sent.key]; });
    localStorage.setItem(storageKey, JSON.stringify(quantities));
    const note = localStorage.getItem(`${storageKey}:note`) || '';
    if (state.noteHash && await fingerprint(note) === state.noteHash) localStorage.removeItem(`${storageKey}:note`);
    const native = snapshot.filter(item => !item.key.startsWith('product:'));
    if (!native.length) return;
    const root = window.Shopify?.routes?.root || '/';
    const cartResponse = await fetch(`${root}cart.js`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!cartResponse.ok) throw new Error('La solicitud se creó. Revisá el carrito antes de enviar otra solicitud.');
    const cart = await cartResponse.json();
    const updates = {};
    native.forEach(sent => {
      const current = cart.items.find(item => item.key === sent.key);
      if (current && current.quantity === sent.cartQuantity) updates[sent.key] = 0;
    });
    if (Object.keys(updates).length) {
      const response = await fetch(`${root}cart/update.js`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates }), signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('La solicitud se creó. Revisá el carrito antes de enviar otra solicitud.');
    }
  }

  async function confirmed(form, state) {
    form.dataset.quoteDone = 'true';
    button(form).disabled = true;
    let cleanupError = '';
    if (!state.cleared) {
      try { await clearCart(state); state.cleared = true; write(form, state); }
      catch (error) { cleanupError = error.message; }
    }
    const template = document.querySelector('[data-draft-success]');
    if (!template) { show(form, `Solicitud ${state.name} creada. Consultala en Pedidos.`); return; }
    const content = template.content.cloneNode(true);
    content.querySelector('[data-draft-name]').textContent = `Referencia ${state.name}${state.orderName ? ` · Pedido ${state.orderName} en ARS` : ''}`;
    content.querySelector('[data-draft-cleanup]').textContent = [cleanupError, state.orderWarning].filter(Boolean).join(' ');
    content.querySelector('[data-draft-redirect]').hidden = !state.cleared;
    content.querySelector('[data-draft-account]').href = form.dataset.quoteAccount;
    const home = form.dataset.quoteHome;
    const container = form.closest('[data-quote-review-content]') || form;
    container.replaceChildren(content);
    container.querySelector('.quote-draft-success').focus();
    if (state.cleared) {
      sessionStorage.removeItem(key(form));
      setTimeout(() => location.replace(home || '/'), 3000);
    }
  }

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-quote-submit][data-quote-flow="drafts"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (form.dataset.quoteBusy === 'true' || form.dataset.quoteDone === 'true') return;
    form.dataset.quoteBusy = 'true';
    button(form).disabled = true;
    let state;
    try {
      state = read(form);
      if (state?.phase === 'confirmed') { await confirmed(form, state); return; }
      let data;
      if (!state || state.phase === 'retry' || state.phase === 'review') {
        form.noValidate = false;
        if (!form.reportValidity()) return;
        const selection = window.compraboxQuoteSelection();
        data = { lines: selection.lines, observed: selection.observed, contact: {
          name: field(form, 'name'), email: field(form, 'email'), phone: field(form, 'phone'), company: field(form, 'Empresa'),
          cuit: field(form, 'CUIT'), province: field(form, 'Provincia'), personalization: field(form, 'Personalizacion'),
          paymentMethod: field(form, 'MedioPago'), notes: [selection.note, field(form, 'body')].filter(Boolean).join('\n'),
        } };
        const dataHash = await fingerprint({ ...data, observed: { totals: data.observed?.totals, lines: data.observed?.lines } });
        const same = state?.fingerprint === dataHash;
        state = { requestId: same ? state.requestId : crypto.randomUUID(), fingerprint: dataHash, phase: 'preparing',
          cartSnapshot: selection.cartSnapshot, noteHash: await fingerprint(selection.note || '') };
        write(form, state);
      }
      show(form, 'Verificando productos y cotización…');
      let result = await api(form, data ? 'prepare' : 'status', { requestId: state.requestId, ...(data || {}) });
      let stockAccepted = false;
      for (let attempts = 0; result.state === 'ready' && attempts < 3; attempts++) {
        if (!result.summary || !result.token) throw new Error('La revisión está en proceso. Volvé a consultar el estado.');
        state.requestId = result.requestId;
        state.phase = 'review';
        write(form, state);
        if (result.summary.changed && !await acceptPrices(result.summary)) { show(form, 'Podés revisar el carrito antes de confirmar la cotización.'); return; }
        if (result.summary.noStock && !stockAccepted) {
          stockAccepted = await acceptStock();
          if (!stockAccepted) { show(form, 'Podés revisar los productos antes de continuar.'); return; }
        }
        state.phase = 'submitting';
        write(form, state);
        result = await api(form, 'submit', { requestId: state.requestId, token: result.token, stockAccepted });
      }
      const artifactId = result.artifactId || result.orderId || result.draftId;
      if (result.state === 'confirmed' && artifactId && result.name) {
        state = { requestId: result.requestId, phase: 'confirmed', artifactId, name: result.name,
          orderName: result.order?.name || '', orderWarning: result.warning ? result.message : '',
          cartSnapshot: state.cartSnapshot, noteHash: state.noteHash };
        write(form, state);
        await confirmed(form, state);
      } else if (result.state === 'not_found') {
        state.phase = 'retry'; write(form, state); form.noValidate = false;
        show(form, result.message); button(form).textContent = 'Reintentar cotización';
      } else {
        if (result.requestId) state.requestId = result.requestId;
        state.phase = 'submitting'; write(form, state); form.noValidate = true;
        show(form, result.message || 'La solicitud está en proceso. Consultá su estado sin repetirla.');
        button(form).textContent = 'Consultar estado de la solicitud';
      }
    } catch (error) {
      if (error.safeToRetry) { sessionStorage.removeItem(key(form)); form.noValidate = false; }
      else if (state) { form.noValidate = true; button(form).textContent = 'Consultar estado de la solicitud'; }
      show(form, error.message || 'No pudimos conectar. Tu selección se conserva.');
    } finally {
      form.dataset.quoteBusy = 'false';
      if (form.isConnected && button(form)) button(form).disabled = form.dataset.quoteDone === 'true';
    }
  }, true);

  document.querySelectorAll('[data-quote-flow="drafts"]').forEach(form => {
    try {
      const legacy = JSON.parse(sessionStorage.getItem(`comprabox.quote-order:${location.host}:${form.dataset.quoteCustomer}`) || 'null');
      if (legacy?.phase === 'submitting') {
        form.dataset.quoteFlow = 'legacy'; form.noValidate = true;
        show(form, 'Hay un pedido anterior pendiente de verificar. Consultá su estado antes de crear otra solicitud.');
        button(form).textContent = 'Consultar estado del pedido anterior';
        return;
      }
      const state = read(form);
      if (state?.phase === 'confirmed') confirmed(form, state);
      else if (state && !['review', 'retry'].includes(state.phase)) { form.noValidate = true; button(form).textContent = 'Consultar estado de la solicitud'; }
    } catch { /* Storage errors are reported when submitting. */ }
  });
})();
