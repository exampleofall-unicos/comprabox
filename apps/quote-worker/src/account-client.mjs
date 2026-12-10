// Served by the existing App Proxy, so the panel and its code belong to this app.
export function accountClient() {
  const root = document.querySelector('[data-cbx-account]');
  if (!root || root.dataset.ready || !root.dataset.customer) return;
  root.dataset.ready = 'true';
  const $ = selector => root.querySelector(selector);
  const base = root.dataset.endpoint;
  const money = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(value / 100);
  const date = value => new Date(value).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
  const create = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; return element; };
  let profile, before = null, loading = false, proposal, selected, saving = false;
  const sessionKey = id => `comprabox.requote:${location.host}:${root.dataset.customer}:${id}`;
  const saveSession = (id, value) => sessionStorage.setItem(sessionKey(id), JSON.stringify(value));
  const status = (message, error = false) => { const node = $('[data-account-status]'); node.textContent = message; node.className = error ? 'cbx-account__status cbx-account__notice' : 'cbx-account__status'; };
  async function api(path, body) {
    const response = await fetch(`${base}/${path}`, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {}, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(45000) });
    let result;
    try { result = await response.json(); } catch { throw new Error('No pudimos conectar. Actualizá la página o volvé a iniciar sesión.'); }
    if (!response.ok) { const error = new Error(result.message || 'No pudimos completar la operación.'); error.safeToRetry = result.safeToRetry; error.status = response.status; throw error; }
    return result;
  }
  function tab() {
    const selected = location.hash === '#perfil' ? 'perfil' : 'pedidos';
    root.querySelectorAll('[data-account-section]').forEach(node => { node.hidden = node.dataset.accountSection !== selected; });
    root.querySelectorAll('[data-account-tab]').forEach(node => { if (node.dataset.accountTab === selected) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); });
  }
  function showProfile(value) {
    profile = value;
    $('[data-account-greeting]').textContent = value.firstName ? `Hola, ${value.firstName}` : 'Tu espacio en Comprabox';
    const list = $('[data-account-profile]'); list.replaceChildren();
    for (const [label, text] of [['Nombre', [value.firstName, value.lastName].filter(Boolean).join(' ')], ['Correo electrónico', value.email], ['Empresa / Negocio', value.company], ['CUIT', value.cuit], ['Provincia', value.province], ['WhatsApp', value.phone]]) {
      const group = create('div'); group.append(create('dt', label), create('dd', text || 'Sin completar')); list.append(group);
    }
    $('[data-account-edit]').disabled = false;
  }
  async function loadProfile() { showProfile((await api('profile')).profile); }
  const editor = $('[data-account-editor]'), form = $('[data-account-profile-form]');
  $('[data-account-edit]').addEventListener('click', () => {
    for (const name of ['firstName', 'lastName', 'email', 'company', 'cuit', 'province', 'phone']) form.elements.namedItem(name).value = profile[name] || '';
    $('[data-account-profile-error]').hidden = true; editor.showModal();
  });
  root.querySelectorAll('[data-account-cancel]').forEach(button => button.addEventListener('click', () => { if (!saving) editor.close(); }));
  editor.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (saving || !form.reportValidity()) return;
    saving = true; const controls = [...form.elements]; const body = Object.fromEntries(new FormData(form));
    controls.forEach(node => { node.disabled = true; });
    const error = $('[data-account-profile-error]'); error.hidden = true;
    try {
      const result = await api('profile', { ...body, version: profile.version, csrf: profile.csrf }); showProfile(result.profile); editor.close(); status(result.message);
    } catch (failure) {
      error.textContent = failure.message; error.hidden = false;
      if ([403, 409].includes(failure.status)) {
        try { await loadProfile(); error.textContent += ' Cerrá el editor y volvé a abrirlo para revisar los datos actuales.'; } catch { /* Keep the original error visible. */ }
      }
    } finally { saving = false; controls.forEach(node => { node.disabled = false; }); }
  });
  function button(label, action, primary = false) {
    const node = create('button', label, `cbx-account__button${primary ? ' cbx-account__button--primary' : ''}`); node.type = 'button';
    node.addEventListener('click', async () => { node.disabled = true; try { await action(); } catch (error) { status(error.message, true); } finally { node.disabled = false; } }); return node;
  }
  function productList(lines) { const list = create('ul', undefined, 'cbx-account__products'); (lines || []).forEach(line => list.append(create('li', `${line.quantity} × ${line.title}`))); return list; }
  function renderCard(quote) {
    const card = create('article', undefined, 'cbx-account__card');
    card.dataset.confirmed = String(quote.commercialState === 'agreed' && !['closed', 'cancelled'].includes(quote.state));
    const header = create('div', undefined, 'cbx-account__bar'); header.append(create('h3', quote.name));
    const labels = { unissued: 'En revisión', issued: 'Presupuesto disponible', expired: 'Pago vencido', reviewing: 'En revisión', closed: 'Seguimiento finalizado', cancelled: 'Cancelado', paid: 'Pago registrado', partially_paid: 'Revisión con asesor', unavailable: 'Solicitud no disponible', issuing: 'Publicando presupuesto', uncertain: 'Verificando publicación', failed: 'Pendiente de revisión' };
    header.append(create('span', quote.state === 'unissued' && card.dataset.confirmed === 'true' ? 'Pendiente de publicación' : labels[quote.state] || 'En revisión', `cbx-account__badge cbx-account__badge--${quote.state}`)); card.append(header);
    if (card.dataset.confirmed === 'true') header.append(create('span', 'Confirmado comercialmente', 'cbx-account__badge cbx-account__badge--issued'));
    if (quote.total !== undefined) card.append(create('p', `${money(quote.total, quote.currency || 'USD')} ${quote.currency || 'USD'}`, 'cbx-account__amount'));
    if (quote.linkedOrder?.state === 'confirmed') card.append(create('p', `Pedido ${quote.linkedOrder.name}: ${money(quote.linkedOrder.total, 'ARS')} ARS`, 'cbx-account__muted'));
    if (['rejected', 'creating', 'uncertain', 'ready'].includes(quote.linkedOrder?.state)) card.append(create('p', 'Tu solicitud en USD está registrada. La creación del pedido en ARS está pendiente de verificación por Comprabox.', 'cbx-account__notice'));
    if (quote.snapshot) {
      card.append(create('p', `${quote.state === 'expired' ? 'Cotización vencida' : quote.state === 'reviewing' ? 'Última cotización emitida' : 'Cotización'}: ${money(quote.snapshot.totalArs, 'ARS')} ARS`));
      card.append(create('p', `Dólar blue vendedor: ${quote.snapshot.rate} · ${quote.snapshot.dueAt ? `Vencimiento: ${date(quote.snapshot.dueAt)}` : 'Plazo a coordinar según el envío'}`, 'cbx-account__muted'));
    } else card.append(create('p', quote.commercialState === 'agreed' ? 'Solicitud confirmada por Comprabox. Coordiná los detalles con tu asesor.' : 'Comprabox revisará tu solicitud y publicará el presupuesto.', 'cbx-account__muted'));
    if (quote.paymentMethod) card.append(create('p', `Medio de pago elegido: ${quote.paymentMethod}`, 'cbx-account__muted'));
    if (quote.paymentMethod === 'Transferencia en USDT') card.append(create('p', 'Se toma 1 USDT por cada USD del presupuesto.', 'cbx-account__muted'));
    if (card.dataset.confirmed === 'true') card.append(create('p', 'La confirmación comercial no acredita un pago.', 'cbx-account__notice'));
    const items = productList(quote.lines); card.append(items);
    const actions = create('div', undefined, 'cbx-account__actions');
    if (quote.hasMoreLines) actions.append(button('Ver todos los productos', async () => {
      const { quote: details } = await api(`quote?id=${encodeURIComponent(quote.id)}`); card.replaceWith(renderCard(details)); applyFilter();
    }));
    if (quote.whatsapp) { const link = create('a', 'Hablar con asesor', 'cbx-account__button cbx-account__button--primary'); const url = new URL(quote.whatsapp); if (url.origin === 'https://wa.me') { link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; actions.append(link); } }
    if (quote.canRequote) actions.append(button('Recotizar', () => prepareRequote(quote)));
    card.append(actions); return card;
  }
  function applyFilter() {
    const selected = $('[data-account-filter]').value;
    const cards = [...root.querySelectorAll('[data-account-quotes] article')];
    cards.forEach(card => { card.hidden = selected === 'confirmed' ? card.dataset.confirmed !== 'true' : selected === 'pending' ? card.dataset.confirmed === 'true' : false; });
    $('[data-account-filter-empty]').hidden = selected === 'all' || !cards.length || cards.some(card => !card.hidden);
  }
  async function loadQuotes(more = false) {
    if (loading) return; loading = true; $('[data-account-refresh]').disabled = true; $('[data-account-more]').disabled = true;
    const list = $('[data-account-quotes]'); list.setAttribute('aria-busy', 'true');
    try {
      const result = await api(`quotes${more && before ? `?before=${encodeURIComponent(before)}` : ''}`);
      if (!more) list.replaceChildren();
      result.quotes.forEach(quote => list.append(renderCard(quote)));
      if (!result.quotes.length && !more) { const empty = create('div', undefined, 'cbx-account__card'); empty.append(create('h3', 'Tu próxima solicitud empieza en el catálogo'), create('p', 'Los presupuestos que solicites aparecerán aquí.')); list.append(empty); }
      before = result.before; $('[data-account-more]').hidden = !before;
      applyFilter();
    } catch (error) { status(error.message, true); if (list.textContent === 'Cargando tus solicitudes…') list.textContent = 'No pudimos cargar las solicitudes. Usá Actualizar para reintentar.'; }
    finally { loading = false; list.removeAttribute('aria-busy'); $('[data-account-refresh]').disabled = false; $('[data-account-more]').disabled = false; }
  }
  const dialog = $('[data-account-requote]');
  function showProposal(result) {
    proposal = result; const target = $('[data-account-proposal]'); target.replaceChildren();
    target.append(create('p', `${money(result.summary.total, 'USD')} USD`, 'cbx-account__amount'), create('p', `Referencia en pesos: ${money(result.summary.totalArs, 'ARS')} ARS`), productList(result.summary.lines), create('p', 'Comprabox revisará esta nueva solicitud. La coordinación del pago se realiza por WhatsApp.', 'cbx-account__muted'));
    if (result.summary.noStock) target.append(create('p', 'Ten en cuenta que algunos de los productos seleccionados no tienen stock, la cotización final puede ser modificada.', 'cbx-account__notice'));
    $('[data-account-requote-error]').hidden = true; if (!dialog.open) dialog.showModal();
  }
  async function prepareRequote(quote) {
    selected = quote.id;
    let pending = JSON.parse(sessionStorage.getItem(sessionKey(selected)) || 'null');
    let result;
    if (pending) {
      result = await api('status', { requestId: pending.requestId });
      if (result.state === 'not_found') { sessionStorage.removeItem(sessionKey(selected)); pending = null; }
    }
    if (!pending) {
      pending = { requestId: crypto.randomUUID() }; saveSession(selected, pending);
      try { result = await api('prepare', { requestId: pending.requestId, sourceId: selected }); }
      catch (error) { if (error.safeToRetry) sessionStorage.removeItem(sessionKey(selected)); throw error; }
    }
    await requoteResult(result);
  }
  async function requoteResult(result) {
    if (result.requestId) saveSession(selected, { requestId: result.requestId });
    if (result.state === 'ready') showProposal(result);
    else if (result.state === 'confirmed') { sessionStorage.removeItem(sessionKey(selected)); if (dialog.open) dialog.close(); status(result.message || `Nueva solicitud ${result.name} creada correctamente.`, !!result.warning); await loadQuotes(); }
    else status(result.message || 'Estamos verificando la solicitud. Volvé a pulsar Recotizar para consultar su estado.', true);
  }
  $('[data-account-confirm-requote]').addEventListener('click', async event => {
    const node = event.currentTarget; if (!proposal || node.disabled) return; node.disabled = true;
    try { await requoteResult(await api('submit', { requestId: proposal.requestId, token: proposal.token })); }
    catch (failure) { const error = $('[data-account-requote-error]'); error.textContent = failure.message; error.hidden = false; if (failure.safeToRetry) sessionStorage.removeItem(sessionKey(selected)); }
    finally { node.disabled = false; }
  });
  $('[data-account-close-requote]').addEventListener('click', () => { if (!$('[data-account-confirm-requote]').disabled) dialog.close(); });
  dialog.addEventListener('cancel', event => { if ($('[data-account-confirm-requote]').disabled) event.preventDefault(); });
  $('[data-account-refresh]').addEventListener('click', () => {
    status('');
    loadProfile().catch(error => status(error.message, true));
    loadQuotes();
  });
  $('[data-account-more]').addEventListener('click', () => loadQuotes(true));
  $('[data-account-filter]').addEventListener('change', applyFilter);
  root.querySelectorAll('[data-account-tab]').forEach(link => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    history.replaceState(null, '', `#${link.dataset.accountTab}`);
    tab();
  }));
  window.addEventListener('hashchange', tab); tab();
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  loadProfile().catch(error => status(error.message, true)); loadQuotes();
  const refresh = setInterval(() => { if (!document.hidden && !dialog.open && !editor.open) loadQuotes(); }, 60000);
  window.addEventListener('pagehide', () => clearInterval(refresh), { once: true });
}
