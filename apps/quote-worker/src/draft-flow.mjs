import { InputError, PAYMENT_METHODS, bodyOf, creationFailure, hash, json, paymentDeadline, pendingOrderInput, uuid } from './quote-domain.mjs';
import { dollarRate, findDraft, hideDraft, loadDraft, resourceId, saveBudget, sendNativeNotice, setTerms } from './draft-shopify.mjs';
import { reviewedOrder } from './reviewed-order.mjs';

const WINDOW = 5 * 60 * 1000;
const receipt = row => json({ state: 'confirmed', requestId: row.id, artifactId: row.draft_id,
  ...(row.draft_id.includes('/Order/') ? { orderId: row.draft_id } : { draftId: row.draft_id }), name: row.draft_name });
const pending = row => json({ state: 'pending', requestId: row.id, message: `Estamos verificando la solicitud CBX-${row.id}. Consultá su estado sin volver a enviarla.` }, 202);
const getRequest = (db, id) => db.prepare('SELECT * FROM draft_requests WHERE id=?').bind(id).first();
const getPublication = (db, id) => db.prepare('SELECT * FROM quote_publications WHERE artifact_id=?').bind(id).first();
const resultRows = result => result.results || [];
function sourceLines(source) {
  if (!source.lines.length || source.lines.length > 100) throw new InputError('Este presupuesto necesita revisión de Comprabox por la cantidad de productos.');
  return source.lines.map(line => {
    if (!line.variant?.id) throw new InputError('Un producto del presupuesto ya no está disponible. Contactá a Comprabox.');
    return { id: line.variant.id.split('/').pop(), quantity: line.quantity, properties: line.customAttributes.map(value => value.value).join(' — ') };
  });
}

function normalize(body) {
  if (!body || typeof body !== 'object') throw new InputError('Contenido inválido.', 400);
  uuid(body.requestId);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) throw new InputError('Elegí entre 1 y 100 variantes.');
  const lines = body.lines.map(line => {
    if (!line || !/^[1-9]\d{0,19}$/.test(line.id) || typeof line.id !== 'string' || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 2147483647) throw new InputError('Revisá los productos y las cantidades.');
    if (typeof (line.properties || '') !== 'string' || (line.properties || '').length > 1000) throw new InputError('Detalle de producto inválido.');
    return { id: line.id, quantity: line.quantity, properties: line.properties || '' };
  });
  const contact = {};
  for (const field of ['name', 'email', 'phone', 'company', 'cuit', 'province', 'personalization', 'notes', 'paymentMethod']) {
    const value = body.contact?.[field] || '';
    if (typeof value !== 'string' || value.length > (field === 'notes' ? 3000 : 200) || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new InputError('Revisá los datos del formulario.');
    contact[field] = value.trim();
  }
  if (!PAYMENT_METHODS.includes(contact.paymentMethod)) throw new InputError('Elegí el medio de pago preferido.');
  let observed = null;
  if (body.observed) {
    if (!Array.isArray(body.observed.totals) || body.observed.totals.length > 3) throw new InputError('La estimación del carrito es inválida.');
    observed = { totals: body.observed.totals.map(value => {
      if (!['USD', 'ARS'].includes(value.currency) || !Number.isSafeInteger(value.total) || value.total < 0) throw new InputError('La estimación del carrito es inválida.');
      return { currency: value.currency, total: value.total };
    }), capturedAt: String(body.observed.capturedAt || '').slice(0, 40) };
    if (body.observed.lines) {
      if (!Array.isArray(body.observed.lines) || body.observed.lines.length !== lines.length) throw new InputError('La estimación del carrito es inválida.');
      observed.lines = body.observed.lines.map((line, index) => {
        if (line.id !== lines[index].id || line.quantity !== lines[index].quantity || !Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0 || !['USD', 'ARS'].includes(line.currency)) throw new InputError('La estimación del carrito es inválida.');
        return { id: line.id, quantity: line.quantity, unitPrice: line.unitPrice, currency: line.currency };
      });
    }
  }
  return { lines, contact, observed };
}

async function prepare(shopify, payload, customer, id, kind = 'draft', arsOnSubmit = false) {
  const prepared = await shopify.prepare(payload, customer, `CBX-${id}`, { usd: true });
  const phone = prepared.contact.phone.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new InputError('Ingresá un WhatsApp con + y código de país.');
  const { input, summary } = prepared;
  input.visibleToCustomer = false;
  input.phone = phone;
  input.email = prepared.contact.email;
  input.customAttributes.push({ key: 'Medio de pago elegido', value: payload.contact.paymentMethod });
  input.metafields = [{ namespace: 'comprabox', key: 'request_estimate', type: 'json', value: JSON.stringify({ ...summary, observed: payload.observed }) }];
  // Native checkout links remain disabled for these drafts. The account extension displays the same records.
  summary.paymentMethod = payload.contact.paymentMethod;
  if (arsOnSubmit) summary.createOrderOnSubmit = true;
  if (kind === 'order' && !prepared.orderScope) throw new InputError('La app necesita el permiso write_orders para registrar el pedido.', 503);
  summary.changed = !!payload.observed && (payload.observed.lines
    ? payload.observed.lines.some((line, index) => line.unitPrice !== (line.currency === 'USD' ? summary.lines[index].unitPrice : Math.round(summary.lines[index].unitPrice * summary.rate)))
    : payload.observed.totals.some(value => value.total !== (value.currency === 'USD' ? summary.total : summary.totalArs)));
  const summaryHash = await hash({ rate: summary.rate, total: summary.total, totalArs: summary.totalArs, noStock: !!summary.noStock,
    lines: summary.lines.map(({ id, quantity, unitPrice }) => ({ id, quantity, unitPrice })) });
  return { input: kind === 'order' ? pendingOrderInput(input, summary, prepared.contact, `CBX-${id}`) : input, summary, summaryHash };
}

async function submittedReceipt(env, shopify, row) {
  const summary = JSON.parse(row.summary_json || '{}');
  if (!summary.createOrderOnSubmit || !row.draft_id.includes('/DraftOrder/')) return receipt(row);
  let order;
  try {
    const draft = await loadDraft(shopify, row.draft_id);
    if (draft.customer?.id !== `gid://shopify/Customer/${row.customer}`) throw new InputError('El cliente de la solicitud cambió. Contactá a Comprabox.', 409);
    const changed = draft.total !== summary.total || draft.lines.length !== summary.lines.length || draft.lines.some((line, index) => line.quantity !== summary.lines[index].quantity || line.variant?.id?.split('/').pop() !== summary.lines[index].id || Math.round(Number(line.originalUnitPriceSet?.presentmentMoney?.amount) * 100) !== summary.lines[index].unitPrice);
    if (changed) throw new InputError('El borrador en USD fue modificado. Comprabox debe revisar el pedido en ARS antes de crearlo.');
    const snapshot = { currency: 'USD', total: summary.total, totalArs: Math.round(summary.total * summary.rate), rate: summary.rate, draftId: draft.id, paymentMethod: summary.paymentMethod, capturedAt: summary.capturedAt };
    order = await reviewedOrder(env.DB, shopify, draft, snapshot, {
      retryRejected: false,
      createOrder: input => {
        if (input.customer?.toAssociate?.id !== `gid://shopify/Customer/${row.customer}`) throw new InputError('El pedido no corresponde a tu cuenta.', 403);
        if (env.ORDER_REQUESTS_ENABLED !== 'true') throw new InputError('La creación del pedido en ARS está deshabilitada.');
        return shopify.createOrder(input);
      },
    });
  } catch (error) { order = { state: 'blocked', message: error instanceof InputError ? error.message : 'La creación en ARS se está verificando. No vuelvas a enviar la solicitud.' }; }
  const base = await (await receipt(row)).json();
  return json({ ...base, order, warning: order.state !== 'confirmed' || order.stale,
    message: order.state === 'confirmed' ? `Borrador ${row.draft_name} en USD y pedido ${order.name} en ARS creados.` : `Borrador ${row.draft_name} en USD creado. El pedido en ARS quedó pendiente. ${order.message || ''}` });
}

async function confirmRequest(db, row, draft, env, shopify) {
  await db.prepare("UPDATE draft_requests SET state='confirmed',draft_id=?,draft_name=?,input_json=NULL WHERE id=?")
    .bind(draft.id, draft.name, row.id).run();
  return submittedReceipt(env, shopify, { ...row, draft_id: draft.id, draft_name: draft.name });
}

async function recover(db, shopify, row, env) {
  if (row.state === 'confirmed') return submittedReceipt(env, shopify, row);
  if (['creating', 'uncertain'].includes(row.state)) {
    const kind = JSON.parse(row.input_json || '{}').kind || 'draft';
    const found = kind === 'order' ? await shopify.reconcileOrder(`CBX-${row.id}`, row.customer) : await shopify.reconcile(`CBX-${row.id}`);
    if (found) {
      const draft = await loadDraft(shopify, found.id);
      if (draft.customer?.id !== `gid://shopify/Customer/${row.customer}`) throw new InputError('La referencia no corresponde a tu cuenta.', 409);
      return confirmRequest(db, row, draft, env, shopify);
    }
    return pending(row);
  }
  return null;
}

async function draftSubmission(path, body, customer, env, shopify) {
  const db = env.DB;
  const id = uuid(body.requestId);
  let row = await getRequest(db, id);
  if (row && row.customer !== customer) throw new InputError('Solicitud no encontrada.', 404);
  if (row) {
    const recovered = await recover(db, shopify, row, env);
    if (recovered) return recovered;
  }
  if (path.endsWith('/status')) {
    if (!row) return json({ state: 'not_found', message: 'La solicitud no llegó. Podés reintentar con el mismo identificador.' });
    if (row.state === 'ready') return json({ state: 'ready', requestId: row.id, summary: JSON.parse(row.summary_json), token: row.summary_hash });
    if (row.state === 'failed') return json({ state: 'failed', message: 'Revisá la solicitud antes de volver a enviarla.', safeToRetry: true }, 422);
    return pending(row);
  }
  if (env.DRAFT_REQUESTS_ENABLED !== 'true') throw new InputError('Las solicitudes están temporalmente deshabilitadas.', 503);
  if (!path.endsWith('/prepare') && !path.endsWith('/submit')) throw new InputError('Ruta no encontrada.', 404);

  if (path.endsWith('/prepare')) {
    let payload;
    let sourceId = null;
    if (body.sourceId) {
      const source = await loadDraft(shopify, resourceId(body.sourceId));
      if (source.customer?.id !== `gid://shopify/Customer/${customer}`) throw new InputError('Presupuesto no encontrado.', 404);
      const publication = await syncPublication(db, shopify, source, env.QUOTE_ARS_ON_PUBLISH === 'true');
      if (publication.state !== 'expired' || source.paid || source.partiallyPaid || source.cancelled) throw new InputError('Este presupuesto no está vencido o ya tiene un pago registrado.', 409);
      sourceId = source.id;
      const contact = Object.fromEntries(source.customAttributes.map(({ key, value }) => [key, value]));
      const paymentMethod = contact['Medio de pago elegido'] || contact.paymentMethod;
      payload = normalize({ requestId: id, lines: sourceLines(source), contact: { ...contact, paymentMethod } });
    } else payload = normalize(body);
    const payloadHash = await hash({ ...payload, observed: payload.observed ? { totals: payload.observed.totals, lines: payload.observed.lines || null } : null });
    if (row && row.payload_hash !== payloadHash) throw new InputError('La solicitud cambió. Conservá su identificador y revisá el estado.', 409);
    if (row?.state === 'failed') return json({ state: 'failed', message: 'Revisá los datos antes de volver a enviar.', safeToRetry: true }, 422);
    if (!row) {
      const now = Date.now();
      const insert = await db.prepare(`INSERT OR IGNORE INTO draft_requests(id,customer,payload_hash,source_id,created)
        SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM draft_requests WHERE customer=? AND created>?)<20
        AND NOT EXISTS(SELECT 1 FROM draft_requests WHERE customer=? AND payload_hash=? AND created>? AND state!='failed')`)
        .bind(id, customer, payloadHash, sourceId, now, customer, now - 3600000, customer, payloadHash, now - 600000).run();
      if (!insert.meta.changes) {
        const duplicate = sourceId
          ? await db.prepare("SELECT * FROM draft_requests WHERE customer=? AND source_id=? AND state!='failed'").bind(customer, sourceId).first()
          : await db.prepare("SELECT * FROM draft_requests WHERE customer=? AND payload_hash=? AND created>? AND state!='failed' ORDER BY created DESC LIMIT 1").bind(customer, payloadHash, now - 600000).first();
        if (duplicate) return await recover(db, shopify, duplicate, env) || (duplicate.state === 'ready'
          ? json({ state: 'ready', requestId: duplicate.id, summary: JSON.parse(duplicate.summary_json), token: duplicate.summary_hash }) : pending(duplicate));
        const collision = await getRequest(db, id);
        if (collision) throw new InputError('Identificador en uso. Consultá el estado de la solicitud.', 409);
        throw new InputError('Esperá unos minutos antes de enviar más solicitudes.', 429);
      }
      try {
        const kind = !sourceId && env.QUOTE_REQUEST_KIND === 'order' ? 'order' : 'draft';
        if (kind === 'order' && env.ORDER_REQUESTS_ENABLED !== 'true') throw new InputError('La creación de pedidos está temporalmente deshabilitada.', 503);
        const arsOnSubmit = kind === 'draft' && env.QUOTE_ARS_ON_SUBMIT === 'true';
        const prepared = await prepare(shopify, payload, customer, id, kind, arsOnSubmit);
        await db.prepare("UPDATE draft_requests SET state='ready',input_json=?,summary_json=?,summary_hash=?,prepared_until=? WHERE id=? AND state='preparing'")
          .bind(JSON.stringify({ kind, arsOnSubmit, payload, input: prepared.input }), JSON.stringify(prepared.summary), prepared.summaryHash, now + WINDOW, id).run();
      } catch (error) {
        await db.prepare("UPDATE draft_requests SET state='failed',input_json=NULL WHERE id=? AND state='preparing'").bind(id).run();
        if (error instanceof InputError) return json({ state: 'failed', message: error.message, safeToRetry: true }, error.status);
        throw error;
      }
      row = await getRequest(db, id);
    }
    if (row.state !== 'ready') return pending(row);
    return json({ state: 'ready', requestId: row.id, summary: JSON.parse(row.summary_json), token: row.summary_hash });
  }

  if (!row || row.state !== 'ready') throw new InputError('Primero revisá la cotización actual.', 409);
  const stored = JSON.parse(row.input_json);
  if (row.source_id) {
    const source = await loadDraft(shopify, row.source_id);
    const publication = await syncPublication(db, shopify, source, env.QUOTE_ARS_ON_PUBLISH === 'true');
    if (publication.state !== 'expired' || source.paid || source.partiallyPaid || source.cancelled) throw new InputError('El presupuesto anterior cambió o tiene un pago registrado. Volvé a consultarlo.', 409);
    stored.payload.lines = sourceLines(source);
  }
  const kind = stored.kind || 'draft';
  if (kind === 'order' && env.QUOTE_ARS_ON_PUBLISH === 'true') {
    await db.prepare("UPDATE draft_requests SET state='failed',input_json=NULL WHERE id=? AND state='ready'").bind(row.id).run();
    return json({ state: 'failed', safeToRetry: true, message: 'Actualizamos el proceso de cotización. Volvé a enviar la solicitud para crear el borrador en USD; Comprabox revisará el presupuesto antes de crear el pedido en ARS.' }, 409);
  }
  if (kind === 'order' && env.ORDER_REQUESTS_ENABLED !== 'true') throw new InputError('La creación de pedidos está temporalmente deshabilitada.', 503);
  const latest = await prepare(shopify, stored.payload, customer, row.id, kind, stored.arsOnSubmit === true);
  if (body.token !== row.summary_hash || latest.summaryHash !== row.summary_hash || Date.now() > row.prepared_until) {
    latest.summary.changed = true;
    await db.prepare("UPDATE draft_requests SET input_json=?,summary_json=?,summary_hash=?,prepared_until=? WHERE id=? AND state='ready'")
      .bind(JSON.stringify({ kind, arsOnSubmit: stored.arsOnSubmit === true, payload: stored.payload, input: latest.input }), JSON.stringify(latest.summary), latest.summaryHash, Date.now() + WINDOW, row.id).run();
    return json({ state: 'ready', requestId: row.id, summary: latest.summary, token: latest.summaryHash });
  }
  const claim = await db.prepare("UPDATE draft_requests SET state='creating' WHERE id=? AND state='ready' AND summary_hash=?")
    .bind(row.id, body.token).run();
  if (!claim.meta.changes) return pending(row);
  try {
    const result = kind === 'order' ? await shopify.createOrder(latest.input) : await shopify.create(latest.input);
    const artifact = kind === 'order' ? result.order : result.draftOrder;
    if (!artifact && result.userErrors?.length) {
      await db.prepare("UPDATE draft_requests SET state='failed',input_json=NULL WHERE id=?").bind(row.id).run();
      return json(creationFailure(result.userErrors, kind === 'order' ? 'pedido' : 'borrador'), 422);
    }
    if (!artifact?.id || !artifact.name) throw new Error('Ambiguous request creation');
    return confirmRequest(db, row, artifact, env, shopify);
  } catch {
    await db.prepare("UPDATE draft_requests SET state='uncertain' WHERE id=? AND state='creating'").bind(row.id).run();
    return pending(row);
  }
}

export async function syncPublication(db, shopify, draft, paired = false) {
  if (paired && draft.id.includes('/DraftOrder/')) {
    const link = await db.prepare('SELECT * FROM reviewed_orders WHERE draft_id=?').bind(draft.id).first();
    if (link && link.customer === draft.customer?.id?.split('/').pop()) {
      draft.linkedOrder = { state: link.state, id: link.order_id, name: link.order_name, currency: 'ARS', total: link.ars_total };
      if (link.state === 'confirmed') {
        const order = await loadDraft(shopify, link.order_id, { fullLines: false });
        if (order.customer?.id !== draft.customer?.id) throw new InputError('El cliente del pedido vinculado cambió. Contactá a Comprabox.', 409);
        draft.paid ||= order.paid; draft.partiallyPaid ||= order.partiallyPaid; draft.cancelled ||= order.cancelled;
        draft.linkedOrder.total = order.total;
      }
    }
  }
  const row = await getPublication(db, draft.id);
  if (!row) return { state: draft.paid ? 'paid' : draft.cancelled ? 'cancelled' : ['closed', 'cancelled'].includes(draft.commercialState) ? draft.commercialState : draft.partiallyPaid ? 'partially_paid' : 'unissued', snapshot: null };
  await hideDraft(shopify, draft);
  const snapshot = row.snapshot_json ? JSON.parse(row.snapshot_json) : null;
  let state = row.state;
  const schedules = draft.terms?.paymentSchedules?.nodes || [];
  const dates = schedules.filter(schedule => !schedule.completedAt && schedule.dueAt && (!schedule.balanceDue || Number(schedule.balanceDue.amount) > 0)).map(schedule => schedule.dueAt).sort();
  const dueAt = snapshot?.termsSource === 'commercial' ? row.due_at : dates[0] || (draft.terms ? null : row.due_at);
  if (draft.paid) state = 'paid';
  else if (draft.cancelled) state = 'cancelled';
  else if (['closed', 'cancelled'].includes(draft.commercialState)) state = draft.commercialState;
  else if (draft.partiallyPaid) state = 'partially_paid';
  else if (['closed', 'cancelled'].includes(state)) state = snapshot ? 'issued' : 'unissued';
  else if (['issuing', 'uncertain'].includes(state)) {
    if (draft.invoiceSentAt && new Date(draft.invoiceSentAt).getTime() > Number(row.invoice_before || 0)) state = 'issued';
  }
  if (['issued', 'expired', 'reviewing'].includes(state)) {
    state = snapshot?.total !== draft.total || (draft.linkedOrder?.state === 'confirmed' && draft.linkedOrder.total !== snapshot?.totalArs) ? 'reviewing' : dueAt && Date.parse(dueAt) <= Date.now() ? 'expired' : 'issued';
  }
  await db.prepare("UPDATE quote_publications SET state=?,due_at=?,updated=?,notice_state=CASE WHEN COALESCE(due_at,'')!=COALESCE(?,'') AND notice_state='sent' THEN 'pending' ELSE notice_state END WHERE artifact_id=?")
    .bind(state, dueAt, Date.now(), dueAt, draft.id).run();
  return { state, snapshot: snapshot ? { ...snapshot, dueAt } : null, row: { ...row, state, due_at: dueAt } };
}

function publicQuote(draft, publication) {
  const paymentMethod = draft.customAttributes.find(value => value.key === 'Medio de pago elegido')?.value || '';
  const currency = draft.currencyCode || 'USD';
  const relatedOrder = draft.order && draft.order.id !== draft.id ? draft.order : null;
  const message = `Hola! Quiero consultar mi presupuesto ${draft.name}${relatedOrder ? ` / ${relatedOrder.name}` : ''} a nombre de ${draft.customer?.displayName || ''}, por un total de ${(draft.total / 100).toFixed(2)} ${currency}. Medio de pago elegido: ${paymentMethod}. Muchas gracias!`;
  return { id: draft.id, name: draft.name, currency, orderName: relatedOrder?.name || null, linkedOrder: draft.linkedOrder || null, state: publication.state, total: draft.total,
    snapshot: publication.snapshot, commercialState: draft.commercialState || 'open', paymentMethod, canRequote: publication.state === 'expired' && !draft.paid && !draft.partiallyPaid && !draft.cancelled,
    whatsapp: `https://wa.me/5491140294853?text=${encodeURIComponent(message)}`,
    terms: publication.snapshot?.termsSource === 'commercial' ? { type: publication.snapshot.terms, days: null } : draft.terms ? { type: draft.terms.paymentTermsType, days: draft.terms.dueInDays } : null,
    hasMoreLines: draft.hasMoreLines, lines: draft.lines.map(line => ({ title: line.title, quantity: line.quantity })) };
}

async function customerQuotes(request, env, shopify, customer) {
  const url = new URL(request.url);
  const cursor = url.searchParams.get('before');
  const [timestamp, cursorId = 'ffffffff-ffff-4fff-bfff-ffffffffffff'] = (cursor || String(Number.MAX_SAFE_INTEGER)).split(':');
  const before = Number(timestamp);
  if (!Number.isSafeInteger(before) || before < 1) throw new InputError('Paginación inválida.');
  uuid(cursorId);
  const rows = resultRows(await env.DB.prepare(`SELECT * FROM (
    SELECT id,customer,draft_id,draft_name,created FROM draft_requests WHERE customer=? AND state='confirmed'
    UNION ALL
    SELECT id,customer,order_id AS draft_id,order_name AS draft_name,created FROM quote_orders WHERE customer=? AND state='confirmed'
      AND NOT EXISTS(SELECT 1 FROM draft_requests WHERE draft_id=quote_orders.order_id)
  ) WHERE (created<? OR (created=? AND id<?)) ORDER BY created DESC,id DESC LIMIT 6`).bind(customer, customer, before, before, cursorId).all());
  const quotes = [];
  for (const row of rows.slice(0, 5)) {
    try {
      const draft = await loadDraft(shopify, row.draft_id, { fullLines: false });
      if (draft.customer?.id !== `gid://shopify/Customer/${customer}`) continue;
      quotes.push(publicQuote(draft, await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true')));
    } catch (error) {
      if (error instanceof InputError && error.status === 404) quotes.push({ id: row.draft_id, name: row.draft_name, state: 'unavailable', canRequote: false });
      else throw error;
    }
  }
  return json({ quotes, before: rows.length > 5 ? `${rows[4].created}:${rows[4].id}` : null });
}

async function findRequest(env, shopify, id) {
  if (env.QUOTE_ARS_ON_PUBLISH === 'true' && id.includes('/Order/')) {
    const link = await env.DB.prepare('SELECT draft_id FROM reviewed_orders WHERE order_id=?').bind(id).first();
    if (link) return loadDraft(shopify, link.draft_id);
  }
  return findDraft(shopify, env.DB, id);
}

const reviewedFingerprint = draft => hash(draft.lines.map(line => ({ variant: line.variant?.id || null, title: line.title, quantity: line.quantity, price: line.originalUnitPriceSet, attributes: line.customAttributes })));
async function publicationReceipt(env, shopify, draft, snapshot) {
  let order;
  if (env.QUOTE_ARS_ON_PUBLISH === 'true' && !draft.order && draft.id.includes('/DraftOrder/')) {
    try {
      if (snapshot.dueAt && Date.parse(snapshot.dueAt) <= Date.now()) throw new InputError('El presupuesto venció. Recotizalo antes de crear el pedido en ARS.');
      if (snapshot.reviewedHash && snapshot.reviewedHash !== await reviewedFingerprint(draft)) throw new InputError('El borrador cambió. Revisá y publicá de nuevo el presupuesto.');
      order = await reviewedOrder(env.DB, shopify, draft, snapshot);
    } catch (error) { order = { state: 'blocked', message: error instanceof InputError ? error.message : 'No pudimos verificar la creación en ARS. Conservamos el borrador en USD.' }; }
  }
  const warning = !!order && (order.state !== 'confirmed' || order.stale);
  const message = order?.stale ? 'El pedido en ARS ya existe con otra cotización. Revisalo en Shopify; no se creó otro pedido.'
    : order?.state === 'confirmed' ? `Presupuesto publicado. Borrador ${draft.name} en USD y pedido ${order.name} en ARS vinculados.`
    : order ? `Presupuesto publicado; el borrador ${draft.name} en USD se conserva. ${order.message || 'La creación del pedido en ARS está pendiente.'}`
    : 'Presupuesto publicado en el panel. Coordiná con el cliente por WhatsApp.';
  return json({ state: 'issued', snapshot, order, warning, message });
}

async function issueBudget(body, env, shopify) {
  const id = uuid(body.requestId);
  const draft = await findRequest(env, shopify, resourceId(body.id));
  if (draft.currencyCode !== 'USD') throw new InputError('Este pedido histórico está expresado en otra moneda. Creá una nueva solicitud en USD para publicar un presupuesto.', 409);
  if (!draft.customer?.id || draft.paid || draft.partiallyPaid || draft.cancelled) throw new InputError('El presupuesto necesita un cliente y debe estar pendiente de pago, sin pagos registrados.');
  const delivery = body.delivery || 'email';
  if (!['email', 'panel'].includes(delivery)) throw new InputError('Modo de publicación inválido.');
  if (delivery === 'email' && env.QUOTE_EMAILS_READY !== 'true') throw new InputError('Falta activar las plantillas de correo sin enlaces de checkout en Shopify. Podés publicar el presupuesto en el panel.', 503);
  if (['closed', 'cancelled'].includes(draft.commercialState)) throw new InputError('Esta solicitud está finalizada o cancelada.');
  const existing = await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true');
  if (draft.paid || draft.partiallyPaid || draft.cancelled) throw new InputError('El pedido vinculado tiene un pago registrado o está cancelado. Revisalo antes de publicar.', 409);
  if (existing.row?.issue_id === id && existing.state === 'issued') return publicationReceipt(env, shopify, draft, existing.snapshot);
  if (['issuing', 'uncertain'].includes(existing.state)) return json({ state: 'pending', message: 'Se está verificando el envío anterior. Volvé a consultar sin repetirlo.' }, 202);
  const issuedAt = new Date().toISOString();
  const dueAt = paymentDeadline(body.terms || 'HOURS_24', issuedAt, body.fixedDate);
  const commercialOnly = env.QUOTE_COMMERCIAL_ONLY === 'true';
  const templates = commercialOnly ? [] : (await shopify.graphql('query CompraboxTerms{paymentTermsTemplates{id paymentTermsType dueInDays}}', {})).paymentTermsTemplates;
  const type = { HOURS_24: 'FIXED', FIXED: 'FIXED', RECEIPT: 'RECEIPT', FULFILLMENT: 'FULFILLMENT', NET_7: 'NET', NET_15: 'NET', NET_30: 'NET' }[body.terms || 'HOURS_24'];
  const days = Number((body.terms || '').split('_')[1]);
  const template = templates.find(value => value.paymentTermsType === type && (type !== 'NET' || value.dueInDays === days));
  if (!commercialOnly && !template) throw new InputError('La condición de pago no está disponible en Shopify.', 409);
  const rate = await dollarRate(shopify);
  const snapshot = { issuedAt, dueAt, terms: body.terms || 'HOURS_24', total: draft.total, totalArs: Math.round(draft.total * rate), rate,
    paymentMethod: draft.customAttributes.find(value => value.key === 'Medio de pago elegido')?.value || 'Coordinar con Comprabox',
    currency: 'USD', draftId: draft.id, artifactId: draft.artifactId, delivery, termsSource: commercialOnly ? 'commercial' : 'native' };
  if (env.QUOTE_ARS_ON_PUBLISH === 'true') snapshot.reviewedHash = await reviewedFingerprint(draft);
  if (!Number.isSafeInteger(snapshot.totalArs)) throw new InputError('El importe supera el límite permitido.');
  await env.DB.prepare('INSERT OR IGNORE INTO quote_publications(artifact_id,draft_id,customer,updated) VALUES(?,?,?,?)')
    .bind(draft.id, draft.id, draft.customer.id.split('/').pop(), Date.now()).run();
  const claim = await env.DB.prepare("UPDATE quote_publications SET state='issuing',issue_id=?,snapshot_json=?,due_at=?,notice_state='pending',invoice_before=?,updated=? WHERE artifact_id=? AND state NOT IN ('issuing','uncertain')")
    .bind(id, JSON.stringify(snapshot), dueAt, String(draft.invoiceSentAt ? Date.parse(draft.invoiceSentAt) : 0), Date.now(), draft.id).run();
  if (!claim.meta.changes) return json({ state: 'pending', message: 'El presupuesto se está enviando.' }, 202);
  let mailing = false;
  try {
    if (!commercialOnly) await setTerms(shopify, draft, template.id, issuedAt, dueAt, type);
    await saveBudget(shopify, draft, snapshot);
    const latest = await loadDraft(shopify, draft.id, { fullLines: env.QUOTE_ARS_ON_PUBLISH === 'true' });
    if (latest.total !== draft.total || latest.paid || latest.partiallyPaid || latest.cancelled || latest.customer?.id !== draft.customer.id) throw new InputError('El pedido cambió durante la revisión. Volvé a consultarlo antes de enviar.', 409);
    if (snapshot.reviewedHash && snapshot.reviewedHash !== await reviewedFingerprint(latest)) throw new InputError('Los productos o cantidades cambiaron durante la publicación. Revisá el presupuesto.', 409);
    if (delivery === 'email') { mailing = true; await sendNativeNotice(shopify, draft, snapshot); }
    await env.DB.prepare("UPDATE quote_publications SET state='issued',updated=? WHERE artifact_id=? AND issue_id=?")
      .bind(Date.now(), draft.id, id).run();
    return await publicationReceipt(env, shopify, draft, snapshot);
  } catch (error) {
    const state = mailing && !(error instanceof InputError) ? 'uncertain' : 'failed';
    await env.DB.prepare('UPDATE quote_publications SET state=?,updated=? WHERE artifact_id=? AND issue_id=?').bind(state, Date.now(), draft.id, id).run();
    if (state === 'uncertain') return json({ state: 'pending', message: 'Shopify puede haber enviado el correo. Estamos verificándolo antes de repetirlo.' }, 202);
    throw error;
  }
}

export async function expireQuotes(env, shopify) {
  if (!env.DB) return;
  const rows = resultRows(await env.DB.prepare("SELECT * FROM quote_publications WHERE state IN ('issued','expired','uncertain','issuing') ORDER BY CASE WHEN notice_state='pending' AND due_at<=? THEN 0 ELSE 1 END,updated ASC LIMIT 10").bind(new Date().toISOString()).all());
  for (const row of rows) {
    try {
      let draft = await loadDraft(shopify, row.draft_id);
      let publication = await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true');
      if (publication.state !== 'expired' || row.notice_state !== 'pending') continue;
      await saveBudget(shopify, draft, { ...publication.snapshot, status: 'expired' });
      if (publication.snapshot?.delivery === 'panel') {
        await env.DB.prepare("UPDATE quote_publications SET notice_state='sent' WHERE artifact_id=? AND issue_id=?").bind(row.artifact_id, row.issue_id).run();
        continue;
      }
      if (env.QUOTE_EMAILS_READY !== 'true') continue;
      const claim = await env.DB.prepare("UPDATE quote_publications SET notice_state='sending' WHERE artifact_id=? AND issue_id=? AND state='expired' AND notice_state='pending'")
        .bind(row.artifact_id, row.issue_id).run();
      if (!claim.meta.changes) continue;
      try {
        draft = await loadDraft(shopify, row.draft_id);
        publication = await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true');
        if (publication.state !== 'expired') {
          await env.DB.prepare("UPDATE quote_publications SET notice_state='pending' WHERE artifact_id=?").bind(row.artifact_id).run();
          continue;
        }
        await sendNativeNotice(shopify, draft, publication.snapshot, true);
        await env.DB.prepare("UPDATE quote_publications SET notice_state='sent' WHERE artifact_id=? AND issue_id=?").bind(row.artifact_id, row.issue_id).run();
      } catch (error) {
        await env.DB.prepare('UPDATE quote_publications SET notice_state=? WHERE artifact_id=? AND issue_id=?')
          .bind(error instanceof InputError ? 'pending' : 'uncertain', row.artifact_id, row.issue_id).run();
      }
    } catch {
      console.error(JSON.stringify({ event: 'quote_expiry_check_failed', code: 'RETRY_NEXT_SCHEDULE' }));
    }
  }
}

export async function handleDraftRequest(request, env, shopify, identity) {
  const url = new URL(request.url);
  if (identity.admin) {
    if (url.pathname === '/api/admin/quote' && request.method === 'GET') {
      const draft = await findRequest(env, shopify, resourceId(url.searchParams.get('id')));
      return json({ quote: publicQuote(draft, await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true')), capabilities: { emailReady: env.QUOTE_EMAILS_READY === 'true', commercialOnly: env.QUOTE_COMMERCIAL_ONLY === 'true' } });
    }
    if (url.pathname === '/api/admin/issue' && request.method === 'POST') return issueBudget(await bodyOf(request), env, shopify);
    if (url.pathname === '/api/admin/commercial-status' && request.method === 'POST') {
      const body = await bodyOf(request);
      if (!['open', 'agreed', 'closed', 'cancelled'].includes(body.state)) throw new InputError('Estado inválido.');
      const draft = await findRequest(env, shopify, resourceId(body.id));
      await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true');
      const result = (await shopify.graphql('mutation CompraboxCommercialStatus($metafields:[MetafieldsSetInput!]!){metafieldsSet(metafields:$metafields){metafields{id} userErrors{field message}}}', {
        metafields: [{ ownerId: draft.id, namespace: 'comprabox', key: 'commercial_status', type: 'json', value: JSON.stringify({ state: body.state, updatedAt: new Date().toISOString() }) }],
      })).metafieldsSet;
      if (result.userErrors?.length) throw new InputError('No se pudo actualizar el seguimiento.');
      const tags = { open: 'CBX_EN_REVISION', agreed: 'CBX_CONFIRMADO', closed: 'CBX_FINALIZADO', cancelled: 'CBX_CANCELADO' };
      const currentTag = tags[body.state];
      const owners = [...new Set([draft.id, ...(draft.order ? [draft.order.id] : []), ...(draft.linkedOrder?.id ? [draft.linkedOrder.id] : [])])];
      let warning = false;
      try {
        for (const owner of owners) {
          const added = (await shopify.graphql('mutation CompraboxStatusTagAdd($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{field message}}}', { id: owner, tags: [currentTag] })).tagsAdd;
          if (added.userErrors?.length) throw new Error('TAG_ADD_FAILED');
          const removed = (await shopify.graphql('mutation CompraboxStatusTagRemove($id:ID!,$tags:[String!]!){tagsRemove(id:$id,tags:$tags){userErrors{field message}}}', { id: owner, tags: Object.values(tags).filter(tag => tag !== currentTag) })).tagsRemove;
          if (removed.userErrors?.length) throw new Error('TAG_REMOVE_FAILED');
        }
      } catch { warning = true; }
      return json({ state: body.state, warning, tag: currentTag, message: warning
        ? 'El estado comercial quedó guardado, pero no se pudieron sincronizar todas las etiquetas de Shopify. Volvé a guardar para reintentar. No se registró ningún pago.'
        : body.state === 'agreed' ? 'Cotización confirmada comercialmente, sin cobrar. Figura en el panel y con la etiqueta CBX_CONFIRMADO en Shopify.'
        : 'Seguimiento y etiquetas actualizados. No se registró ningún pago.' });
    }
    throw new InputError('Ruta no encontrada.', 404);
  }
  if (request.method === 'GET' && /\/(?:quotes|list)$/.test(url.pathname)) return customerQuotes(request, env, shopify, identity.customer);
  if (request.method === 'GET' && url.pathname === '/api/customer/quote') {
    const draft = await loadDraft(shopify, resourceId(url.searchParams.get('id')));
    if (draft.customer?.id !== `gid://shopify/Customer/${identity.customer}`) throw new InputError('Presupuesto no encontrado.', 404);
    return json({ quote: publicQuote(draft, await syncPublication(env.DB, shopify, draft, env.QUOTE_ARS_ON_PUBLISH === 'true')) });
  }
  if (request.method !== 'POST') throw new InputError('Método no permitido.', 405);
  if (env.QUOTE_ENABLED !== 'true' && !url.pathname.endsWith('/status')) throw new InputError('Las solicitudes están temporalmente deshabilitadas.', 503);
  return draftSubmission(url.pathname, await bodyOf(request), identity.customer, env, shopify);
}
