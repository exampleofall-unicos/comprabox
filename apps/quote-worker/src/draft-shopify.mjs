import { InputError, cents } from './quote-domain.mjs';

const termsFields = 'id paymentTermsType dueInDays paymentSchedules(first:50){nodes{id dueAt issuedAt completedAt balanceDue{amount currencyCode}}}';
const lineFields = 'id title sku quantity customAttributes{key value} variant{id} originalUnitPriceSet{presentmentMoney{amount currencyCode}}';
export const resourceId = value => {
  if (!/^gid:\/\/shopify\/(?:DraftOrder|Order)\/[1-9]\d*$/.test(value || '')) throw new InputError('Referencia de pedido inválida.');
  return value;
};
export function userErrors(result) {
  if (result?.userErrors?.length) throw new InputError(result.userErrors.map(error => error.message).join(' '));
  return result;
}
export async function loadDraft(shopify, id, { fullLines = true } = {}) {
  resourceId(id);
  if (id.includes('/Order/')) return loadOrder(shopify, id, { fullLines });
  const data = await shopify.graphql(`query CompraboxDraft($id:ID!,$after:String){draftOrder(id:$id){
    id name status currencyCode presentmentCurrencyCode updatedAt invoiceSentAt visibleToCustomer customAttributes{key value}
    customer{id displayName} totalPriceSet{presentmentMoney{amount currencyCode}}
    paymentTerms{${termsFields}} lineItems(first:${fullLines ? 100 : 5},after:$after){nodes{${lineFields}} pageInfo{hasNextPage endCursor}}
    order{id name fullyPaid cancelledAt displayFinancialStatus customer{id displayName} customAttributes{key value} totalOutstandingSet{presentmentMoney{amount currencyCode}} paymentTerms{${termsFields}}
      currentTotalPriceSet{presentmentMoney{amount currencyCode}}}
    quote:metafield(namespace:"comprabox",key:"budget"){value}
    commercial:metafield(namespace:"comprabox",key:"commercial_status"){value}
  }}`, { id, after: null });
  const draft = data.draftOrder;
  if (!draft) throw new InputError('El borrador ya no está disponible.', 404);
  let lines = [...draft.lineItems.nodes];
  let page = draft.lineItems.pageInfo;
  while (fullLines && page?.hasNextPage) {
    const more = await shopify.graphql(`query CompraboxDraftLines($id:ID!,$after:String!){draftOrder(id:$id){lineItems(first:250,after:$after){nodes{${lineFields}} pageInfo{hasNextPage endCursor}}}}`, { id, after: page.endCursor });
    if (!more.draftOrder) throw new InputError('El borrador cambió. Volvé a consultarlo.', 409);
    lines.push(...more.draftOrder.lineItems.nodes);
    page = more.draftOrder.lineItems.pageInfo;
  }
  if (draft.order?.id) {
    lines = [];
    let after = null;
    do {
      const result = await shopify.graphql(`query CompraboxCurrentOrderLines($id:ID!,$after:String){order(id:$id){lineItems(first:${fullLines ? 100 : 5},after:$after){nodes{id title quantity currentQuantity customAttributes{key value} variant{id}} pageInfo{hasNextPage endCursor}}}}`, { id: draft.order.id, after });
      if (!result.order) throw new InputError('El pedido ya no está disponible.', 404);
      lines.push(...result.order.lineItems.nodes.filter(line => line.currentQuantity > 0).map(line => ({ ...line, quantity: line.currentQuantity })));
      page = result.order.lineItems.pageInfo;
      after = page.endCursor;
    } while (fullLines && page.hasNextPage);
  }
  const money = draft.order?.currentTotalPriceSet?.presentmentMoney || draft.totalPriceSet.presentmentMoney;
  let commercialState = 'open';
  try { const status = JSON.parse(draft.commercial?.value || '{}').state; if (['open', 'agreed', 'closed', 'cancelled'].includes(status)) commercialState = status; } catch { /* Unknown values never imply payment. */ }
  if (money.currencyCode !== 'USD') throw new InputError('Este presupuesto debe estar expresado en USD. Revisá la moneda en Shopify.', 409);
  return { ...draft, commercialState, customer: draft.order?.customer || draft.customer, customAttributes: draft.order?.customAttributes || draft.customAttributes,
    lines, hasMoreLines: !fullLines && !!page?.hasNextPage, total: cents(money.amount), terms: draft.order ? draft.order.paymentTerms : draft.paymentTerms,
    paid: draft.order?.fullyPaid === true, partiallyPaid: draft.order?.displayFinancialStatus === 'PARTIALLY_PAID', cancelled: !!draft.order?.cancelledAt,
    artifactId: draft.order?.id || draft.id, reference: draft.order?.name || draft.name };
}
async function loadOrder(shopify, id, { fullLines }) {
  const data = await shopify.graphql(`query CompraboxStandaloneOrder($id:ID!,$after:String){order(id:$id){
    id name updatedAt currencyCode presentmentCurrencyCode fullyPaid cancelledAt displayFinancialStatus customer{id displayName}
    customAttributes{key value} currentTotalPriceSet{presentmentMoney{amount currencyCode}} paymentTerms{${termsFields}}
    lineItems(first:${fullLines ? 100 : 5},after:$after){nodes{${lineFields} currentQuantity} pageInfo{hasNextPage endCursor}}
    quote:metafield(namespace:"comprabox",key:"budget"){value} commercial:metafield(namespace:"comprabox",key:"commercial_status"){value}
  }}`, { id, after: null });
  const order = data.order;
  if (!order) throw new InputError('El pedido ya no está disponible.', 404);
  let lines = [...order.lineItems.nodes], page = order.lineItems.pageInfo;
  while (fullLines && page?.hasNextPage) {
    const more = await shopify.graphql(`query CompraboxStandaloneOrderLines($id:ID!,$after:String!){order(id:$id){lineItems(first:250,after:$after){nodes{${lineFields} currentQuantity} pageInfo{hasNextPage endCursor}}}}`, { id, after: page.endCursor });
    if (!more.order) throw new InputError('El pedido cambió. Volvé a consultarlo.', 409);
    lines.push(...more.order.lineItems.nodes); page = more.order.lineItems.pageInfo;
  }
  let commercialState = 'open';
  try { const state = JSON.parse(order.commercial?.value || '{}').state; if (['open', 'agreed', 'closed', 'cancelled'].includes(state)) commercialState = state; } catch { /* Keep unknown commercial states open. */ }
  const money = order.currentTotalPriceSet.presentmentMoney;
  return { ...order, order, commercialState, artifactId: order.id, reference: order.name,
    total: cents(money.amount), currencyCode: money.currencyCode, terms: order.paymentTerms,
    lines: lines.filter(line => line.currentQuantity > 0).map(line => ({ ...line, quantity: line.currentQuantity })), hasMoreLines: !fullLines && !!page?.hasNextPage,
    paid: order.fullyPaid === true, partiallyPaid: order.displayFinancialStatus === 'PARTIALLY_PAID', cancelled: !!order.cancelledAt };
}
export async function findDraft(shopify, db, artifact) {
  resourceId(artifact);
  if (artifact.includes('/DraftOrder/')) {
    const row = await db.prepare("SELECT draft_id FROM draft_requests WHERE draft_id=? AND state='confirmed'").bind(artifact).first();
    if (!row) throw new InputError('Este borrador no corresponde a una solicitud de la web de Comprabox.', 404);
    return loadDraft(shopify, artifact);
  }
  const registered = await db.prepare("SELECT draft_id AS artifact_id FROM draft_requests WHERE draft_id=? AND state='confirmed' UNION ALL SELECT order_id AS artifact_id FROM quote_orders WHERE order_id=? AND state='confirmed' LIMIT 1").bind(artifact, artifact).first();
  if (registered) return loadDraft(shopify, artifact);
  const data = await shopify.graphql('query CompraboxOrderSource($id:ID!){order(id:$id){id tags}}', { id: artifact });
  const ids = (data.order?.tags || []).filter(tag => /^CBX-[a-f0-9-]{36}$/.test(tag)).map(tag => tag.slice(4));
  for (const id of ids) {
    const row = await db.prepare('SELECT draft_id FROM draft_requests WHERE id=?').bind(id).first();
    if (row?.draft_id) {
      const draft = await loadDraft(shopify, row.draft_id);
      if (draft.order?.id === artifact) return draft;
    }
  }
  throw new InputError('Este pedido no tiene un borrador de cotización asociado.', 404);
}
export async function dollarRate(shopify) {
  const response = await shopify.fetch('https://api.bluelytics.com.ar/v2/latest', { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new InputError('No pudimos consultar el dólar blue. Intentá nuevamente.', 503);
  const rate = Number((await response.json()).blue?.value_sell);
  if (!Number.isFinite(rate) || rate <= 0) throw new InputError('La cotización del dólar no está disponible.', 503);
  return rate;
}
export async function saveBudget(shopify, draft, snapshot) {
  const owners = [...new Set([draft.id, ...(draft.order ? [draft.order.id] : [])])];
  userErrors((await shopify.graphql(`mutation CompraboxBudget($metafields:[MetafieldsSetInput!]!){metafieldsSet(metafields:$metafields){metafields{id} userErrors{field message}}}`,
    { metafields: owners.map(ownerId => ({ ownerId, namespace: 'comprabox', key: 'budget', type: 'json', value: JSON.stringify(snapshot) })) })).metafieldsSet);
}
export async function hideDraft(shopify, draft) {
  if (draft.order || draft.visibleToCustomer !== true) return;
  userErrors((await shopify.graphql('mutation CompraboxHideDraft($id:ID!,$input:DraftOrderInput!){draftOrderUpdate(id:$id,input:$input){draftOrder{id visibleToCustomer} userErrors{field message}}}',
    { id: draft.id, input: { visibleToCustomer: false } })).draftOrderUpdate);
}
export async function setTerms(shopify, draft, templateId, issuedAt, dueAt, type) {
  const paymentTerms = { paymentTermsTemplateId: templateId,
    ...(type === 'FULFILLMENT' ? {} : { paymentSchedules: [{ issuedAt, ...(dueAt ? { dueAt } : {}) }] }) };
  if (!draft.order) {
    userErrors((await shopify.graphql(`mutation CompraboxDraftTerms($id:ID!,$input:DraftOrderInput!){draftOrderUpdate(id:$id,input:$input){draftOrder{id} userErrors{field message}}}`,
      { id: draft.id, input: { paymentTerms, visibleToCustomer: false } })).draftOrderUpdate);
    return;
  }
  if (draft.terms?.id) {
    userErrors((await shopify.graphql(`mutation CompraboxOrderTermsUpdate($input:PaymentTermsUpdateInput!){paymentTermsUpdate(input:$input){paymentTerms{id} userErrors{field message}}}`,
      { input: { paymentTermsId: draft.terms.id, paymentTermsAttributes: paymentTerms } })).paymentTermsUpdate);
  } else {
    userErrors((await shopify.graphql(`mutation CompraboxOrderTermsCreate($id:ID!,$terms:PaymentTermsCreateInput!){paymentTermsCreate(referenceId:$id,paymentTermsAttributes:$terms){paymentTerms{id} userErrors{field message}}}`,
      { id: draft.order.id, terms: paymentTerms })).paymentTermsCreate);
  }
}
export async function sendNativeNotice(shopify, draft, snapshot, expired = false) {
  const format = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(value / 100);
  const title = expired ? 'Pago vencido' : 'Presupuesto revisado';
  const due = snapshot.dueAt ? new Date(snapshot.dueAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false }) : 'Al momento del envío';
  const message = `${title} ${draft.reference}\nPrecio real: ${format(snapshot.total, 'USD')} USD\nCotización: ${format(snapshot.totalArs, 'ARS')} ARS\nDólar blue vendedor: ${snapshot.rate}\nVencimiento: ${due}\nMedio de pago elegido: ${snapshot.paymentMethod}\n${expired ? 'Ingresá a Pedidos en tu cuenta y elegí Recotizar para solicitar un nuevo presupuesto.' : 'Para avanzar, coordiná el pago con Comprabox por WhatsApp.'}\nhttps://comprabox.com.ar/apps/comprabox-quotes/account`;
  const customMessage = message.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]);
  const email = { subject: `${title} ${draft.reference} — Comprabox`, customMessage };
  if (draft.order) {
    userErrors((await shopify.graphql(`mutation CompraboxOrderNotice($id:ID!,$email:EmailInput!){orderInvoiceSend(id:$id,email:$email){order{id} userErrors{field message}}}`, { id: draft.order.id, email })).orderInvoiceSend);
  } else {
    const result = userErrors((await shopify.graphql(`mutation CompraboxDraftNotice($id:ID!,$email:EmailInput!){draftOrderInvoiceSend(id:$id,email:$email){draftOrder{id invoiceSentAt visibleToCustomer} userErrors{field message}}}`, { id: draft.id, email })).draftOrderInvoiceSend);
    await hideDraft(shopify, result.draftOrder);
  }
}
