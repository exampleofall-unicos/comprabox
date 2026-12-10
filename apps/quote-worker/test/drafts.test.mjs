import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createWorker, Shopify } from '../src/worker.mjs';
import { paymentDeadline, sessionIdentity, DAY } from '../src/quote-domain.mjs';
import { handleDraftRequest, expireQuotes } from '../src/draft-flow.mjs';
import { reviewedOrderInput } from '../src/reviewed-order.mjs';

const id = 'b33f316e-3ffa-4b08-bcbb-d862858e6688';
const other = 'c33f316e-3ffa-4b08-bcbb-d862858e6688';
const draftId = 'gid://shopify/DraftOrder/1';
const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'test-secret', SHOPIFY_CLIENT_ID: 'test-client', QUOTE_ENABLED: 'true', DRAFT_REQUESTS_ENABLED: 'true', QUOTE_EMAILS_READY: 'true' };
const payload = { requestId: id, lines: [{ id: '123', quantity: 3 }], contact: { name: 'Cliente', email: 'cliente@example.com', phone: '+5491112345678', paymentMethod: 'Transferencia en USDT' } };
const jwt = (claims, secret = env.SHOPIFY_API_SECRET) => {
  const data = [Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'), Buffer.from(JSON.stringify({ aud: env.SHOPIFY_CLIENT_ID, dest: `https://${env.SHOPIFY_SHOP}`, iss: `https://${env.SHOPIFY_SHOP}/admin`, nbf: Math.floor(Date.now() / 1000) - 5, exp: Math.floor(Date.now() / 1000) + 60, ...claims })).toString('base64url')].join('.');
  return `${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
};
function fixture(config = {}) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0002_quote_orders.sql', '0003_draft_requests.sql', '0005_reviewed_orders.sql']) sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql) { let values = []; const statement = {
    bind(...args) { values = args; return statement; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  }; return statement; } };
  const native = { id: draftId, name: '#D1', status: 'OPEN', customAttributes: [{ key: 'Medio de pago elegido', value: payload.contact.paymentMethod }], customer: { id: 'gid://shopify/Customer/42', displayName: 'Cliente' }, totalPriceSet: { presentmentMoney: { amount: '36', currencyCode: 'USD' } }, lineItems: { nodes: [{ title: 'Termo', quantity: 3, variant: { id: 'gid://shopify/ProductVariant/123' }, customAttributes: [] }], pageInfo: { hasNextPage: false } }, paymentTerms: null, order: null };
  native.currencyCode = 'USD';
  native.lineItems.nodes[0].originalUnitPriceSet = { presentmentMoney: { amount: '12.00', currencyCode: 'USD' } };
  const order = { ...structuredClone(native), id: 'gid://shopify/Order/1', name: '#1001', fullyPaid: false, displayFinancialStatus: 'PENDING', currentTotalPriceSet: structuredClone(native.totalPriceSet) };
  delete order.order; order.lineItems.nodes[0].currentQuantity = 3;
  let creates = 0, notices = 0, rate = 1500, price = 1200, orderCreates = 0;
  const api = {
    fetch: async () => Response.json({ blue: { value_sell: rate } }),
    prepare: async (p, customer, reference, options) => {
      assert.deepEqual(options, { usd: true });
      return { orderScope: true, contact: { ...p.contact, phone: payload.contact.phone, email: payload.contact.email },
        input: { purchasingEntity: { customerId: `gid://shopify/Customer/${customer}` }, customAttributes: [], tags: [reference], lineItems: p.lines.map(line => ({ variantId: `gid://shopify/ProductVariant/${line.id}`, quantity: line.quantity, priceOverride: { amount: (price / 100).toFixed(2), currencyCode: 'USD' }, customAttributes: [] })) },
        summary: { currency: 'USD', rate, total: price * p.lines[0].quantity, totalArs: price * rate * p.lines[0].quantity, lines: p.lines.map(line => ({ ...line, title: 'Termo', unitPrice: price })) } };
    },
    create: async input => { creates++; assert.equal(input.visibleToCustomer, false); assert.equal(input.transactions, undefined); return { draftOrder: { id: draftId, name: '#D1' } }; },
    reconcile: async () => null,
    createOrder: async input => { orderCreates++; assert.equal(input.financialStatus, 'PENDING'); assert.equal(input.transactions, undefined); order.currentTotalPriceSet.presentmentMoney.amount = String(input.lineItems.reduce((total, line) => total + Number(line.priceSet.presentmentMoney.amount) * line.quantity, 0) - Number(input.discountCode?.itemFixedDiscountCode?.amountSet.presentmentMoney.amount || 0)); order.currentTotalPriceSet.presentmentMoney.currencyCode = input.currency; return { order: { id: order.id, name: order.name } }; },
    createReviewedOrder: input => api.createOrder(input),
    reconcileOrder: async () => null,
    graphql: async (query, variables) => {
      if (query.includes('CompraboxCommercialStatus')) { native.commercial = { value: variables.metafields[0].value }; return { metafieldsSet: { userErrors: [] } }; }
      if (query.includes('CompraboxStatusTagAdd')) return { tagsAdd: { userErrors: [] } };
      if (query.includes('CompraboxStatusTagRemove')) return { tagsRemove: { userErrors: [] } };
      if (query.includes('query CompraboxDraft(')) return { draftOrder: structuredClone(native) };
      if (query.includes('query CompraboxStandaloneOrder(')) return { order: structuredClone(order) };
      if (query.includes('CompraboxTerms')) return { paymentTermsTemplates: [{ id: 'gid://shopify/PaymentTermsTemplate/1', paymentTermsType: 'FIXED' }, { id: 'gid://shopify/PaymentTermsTemplate/2', paymentTermsType: 'FULFILLMENT' }] };
      if (query.includes('CompraboxDraftTerms')) {
        native.paymentTerms = { paymentTermsType: variables.input.paymentTerms.paymentSchedules ? 'FIXED' : 'FULFILLMENT', paymentSchedules: { nodes: variables.input.paymentTerms.paymentSchedules || [] } };
        return { draftOrderUpdate: { draftOrder: { id: draftId }, userErrors: [] } };
      }
      if (query.includes('CompraboxBudget')) return { metafieldsSet: { userErrors: [] } };
      if (query.includes('CompraboxDraftNotice')) { notices++; native.invoiceSentAt = new Date().toISOString(); return { draftOrderInvoiceSend: { draftOrder: { id: draftId }, userErrors: [] } }; }
      throw new Error(`Unexpected query ${query}`);
    },
  };
  const settings = { ...env, ...config, DB };
  const call = (path, body, customer = '42') => handleDraftRequest(new Request(`https://worker.example/api/customer/${path}`, { method: body ? 'POST' : 'GET', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }), settings, api, { customer });
  const issue = body => handleDraftRequest(new Request('https://worker.example/api/admin/issue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: other, id: draftId, ...body }) }), settings, api, { admin: true });
  const publish = () => {
    const due = new Date(Date.now() - DAY).toISOString();
    sqlite.prepare("INSERT INTO quote_publications(artifact_id,draft_id,customer,issue_id,state,snapshot_json,due_at,updated) VALUES(?,?,?,?,'issued',?,?,?)").run(draftId, draftId, '42', other, JSON.stringify({ total: 3600, totalArs: 5400000, rate: 1500, dueAt: due, paymentMethod: payload.contact.paymentMethod }), due, Date.now());
  };
  return { sqlite, api, native, order, settings, call, issue, publish, creates: () => creates, orderCreates: () => orderCreates, notices: () => notices, price: value => { price = value; }, rate: value => { rate = value; }, close: () => sqlite.close() };
}

const ordersConfig = { QUOTE_REQUEST_KIND: 'order', ORDER_REQUESTS_ENABLED: 'true', QUOTE_COMMERCIAL_ONLY: 'true', QUOTE_EMAILS_READY: 'false' };
const pairedConfig = { ...ordersConfig, QUOTE_REQUEST_KIND: 'draft', QUOTE_ARS_ON_PUBLISH: 'true' };
const simultaneousConfig = { ...pairedConfig, QUOTE_ARS_ON_SUBMIT: 'true' };

test('commercial confirmation updates native metadata and only managed tags, without completing, charging or creating orders', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const calls = [], original = f.api.graphql;
    f.api.graphql = (query, variables) => { calls.push({ query, variables }); assert.doesNotMatch(query, /draftOrderComplete|orderMarkAsPaid|orderCreate|InvoiceSend|paymentTermsCreate/); return original(query, variables); };
    const result = await handleDraftRequest(new Request('https://worker.example/api/admin/commercial-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: draftId, state: 'agreed' }) }), f.settings, f.api, { admin: true });
    const saved = await result.json(); assert.equal(saved.state, 'agreed'); assert.equal(saved.warning, false); assert.equal(saved.tag, 'CBX_CONFIRMADO');
    assert.deepEqual(calls.find(call => call.query.includes('StatusTagAdd')).variables.tags, ['CBX_CONFIRMADO']);
    assert.deepEqual(calls.find(call => call.query.includes('StatusTagRemove')).variables.tags.sort(), ['CBX_CANCELADO', 'CBX_EN_REVISION', 'CBX_FINALIZADO'].sort());
    assert.equal(JSON.parse(f.native.commercial.value).state, 'agreed'); assert.equal(f.orderCreates(), 0); assert.equal(f.notices(), 0);
    assert.equal((await (await f.call('quotes')).json()).quotes[0].commercialState, 'agreed');
  } finally { f.close(); }
});

test('commercial confirmation does not tag a draft when saving the native state was rejected', async () => {
  const f = fixture();
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const original = f.api.graphql;
    f.api.graphql = (query, variables) => {
      assert.doesNotMatch(query, /StatusTag/);
      return query.includes('CompraboxCommercialStatus') ? { metafieldsSet: { userErrors: [{ message: 'Denied' }] } } : original(query, variables);
    };
    await assert.rejects(handleDraftRequest(new Request('https://worker.example/api/admin/commercial-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: draftId, state: 'agreed' }) }), f.settings, f.api, { admin: true }), /No se pudo actualizar/);
  } finally { f.close(); }
});

test('a tag failure is reported as partial synchronization without undoing the saved commercial confirmation', async () => {
  const f = fixture();
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const original = f.api.graphql;
    f.api.graphql = (query, variables) => query.includes('StatusTagAdd') ? { tagsAdd: { userErrors: [{ message: 'Denied' }] } } : original(query, variables);
    const response = await handleDraftRequest(new Request('https://worker.example/api/admin/commercial-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: draftId, state: 'agreed' }) }), f.settings, f.api, { admin: true });
    const result = await response.json(); assert.equal(result.warning, true); assert.equal(result.state, 'agreed'); assert.match(result.message, /no se pudieron sincronizar/);
  } finally { f.close(); }
});

test('one accepted submission creates a USD draft and a linked ARS order, with retry and publication creating neither again', async () => {
  const f = fixture(simultaneousConfig);
  try {
    const create = f.api.createOrder;
    f.api.createOrder = input => { assert.equal(input.currency, 'ARS'); assert.equal(input.financialStatus, 'PENDING'); assert.equal(input.lineItems[0].priceSet.presentmentMoney.amount, '18000.00'); return create(input); };
    const ready = await (await f.call('prepare', payload)).json();
    assert.equal(f.creates(), 0); assert.equal(f.orderCreates(), 0);
    const result = await (await f.call('submit', { requestId: id, token: ready.token })).json();
    assert.equal(result.draftId, draftId); assert.equal(result.order.name, '#1001'); assert.equal(result.order.currency, 'ARS'); assert.equal(result.warning, false);
    await f.call('submit', { requestId: id, token: ready.token }); await f.call('status', { requestId: id });
    const publication = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(publication.order.name, '#1001'); assert.equal(f.creates(), 1); assert.equal(f.orderCreates(), 1);
    assert.equal((await (await f.call('quotes')).json()).quotes.length, 1);
  } finally { f.close(); }
});

test('simultaneous accepted submissions create only one record in each native collection', async () => {
  const f = fixture(simultaneousConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json();
    await Promise.all([f.call('submit', { requestId: id, token: ready.token }), f.call('submit', { requestId: id, token: ready.token })]);
    await Promise.all([f.call('status', { requestId: id }), f.call('status', { requestId: id })]);
    assert.equal(f.creates(), 1); assert.equal(f.orderCreates(), 1);
  } finally { f.close(); }
});

test('a rejected ARS order preserves the USD draft and status reads do not repeat the rejection', async () => {
  const f = fixture(simultaneousConfig); let attempts = 0;
  try {
    f.api.createOrder = async () => { attempts++; return { order: null, userErrors: [{ message: "Can't create orders for a dormant shop." }] }; };
    const ready = await (await f.call('prepare', payload)).json();
    const result = await (await f.call('submit', { requestId: id, token: ready.token })).json();
    assert.equal(result.state, 'confirmed'); assert.equal(result.draftId, draftId); assert.equal(result.warning, true); assert.equal(result.order.code, 'SHOP_DORMANT');
    await f.call('status', { requestId: id }); await f.call('submit', { requestId: id, token: ready.token });
    assert.equal(attempts, 1); assert.equal(f.creates(), 1);
    await assert.rejects(f.call('status', { requestId: id }, '99'), error => error.status === 404);
  } finally { f.close(); }
});

test('lost ARS creation response reconciles the existing order without creating a second draft or order', async () => {
  const f = fixture(simultaneousConfig);
  try {
    const create = f.api.createOrder; f.api.createOrder = async input => { await create(input); throw new Error('lost response'); };
    const ready = await (await f.call('prepare', payload)).json();
    const first = await (await f.call('submit', { requestId: id, token: ready.token })).json();
    assert.equal(first.order.state, 'pending'); assert.equal(first.draftId, draftId);
    f.api.reconcileOrder = async () => ({ id: f.order.id, name: f.order.name });
    const recovered = await (await f.call('status', { requestId: id })).json();
    assert.equal(recovered.order.state, 'confirmed'); assert.equal(f.orderCreates(), 1); assert.equal(f.creates(), 1);
  } finally { f.close(); }
});

test('an older completed USD draft is not automatically turned into an ARS order on lookup', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    Object.assign(f.settings, simultaneousConfig);
    const old = await (await f.call('status', { requestId: id })).json();
    assert.equal(old.order, undefined); assert.equal(f.orderCreates(), 0);
  } finally { f.close(); }
});

test('USD draft is created on submission; only merchant publication creates one linked pending ARS order from reviewed prices', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); const receipt = await (await f.call('submit', { requestId: id, token: ready.token })).json();
    assert.equal(receipt.draftId, draftId); assert.equal(f.orderCreates(), 0);
    f.native.lineItems.nodes[0].quantity = 6; f.native.lineItems.nodes[0].originalUnitPriceSet.presentmentMoney.amount = '9.50';
    f.native.totalPriceSet.presentmentMoney.amount = '57.00'; f.price(3000);
    const create = f.api.createReviewedOrder;
    f.api.createReviewedOrder = input => { assert.equal(input.currency, 'ARS'); assert.equal(input.customer.toAssociate.id, f.native.customer.id); assert.equal(input.lineItems[0].quantity, 6); assert.equal(input.lineItems[0].priceSet.presentmentMoney.amount, '14250.00'); assert.equal(input.metafields[0].key, 'budget'); return create(input); };
    const issued = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(issued.state, 'issued'); assert.equal(issued.order.state, 'confirmed'); assert.equal(issued.snapshot.total, 5700); assert.equal(issued.snapshot.totalArs, 8550000);
    assert.equal(f.native.currencyCode, 'USD'); assert.equal(f.creates(), 1); assert.equal(f.orderCreates(), 1); assert.equal(f.notices(), 0);
    await f.issue({ delivery: 'panel' }); assert.equal(f.orderCreates(), 1);
    const list = (await (await f.call('quotes')).json()).quotes;
    assert.equal(list.length, 1); assert.equal(list[0].currency, 'USD'); assert.equal(list[0].linkedOrder.currency, 'ARS'); assert.equal(list[0].linkedOrder.name, '#1001');
    f.order.fullyPaid = true;
    assert.equal((await (await f.call('quotes')).json()).quotes[0].state, 'paid');
  } finally { f.close(); }
});

test('publication preserves the USD draft when ARS creation is blocked and explicit retry does not restart the deadline', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const create = f.api.createReviewedOrder;
    f.api.createReviewedOrder = async () => ({ order: null, userErrors: [{ message: "Can't create orders for a dormant shop." }] });
    const first = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(first.state, 'issued'); assert.equal(first.warning, true); assert.equal(first.order.code, 'SHOP_DORMANT');
    assert.equal(f.sqlite.prepare('SELECT draft_id FROM draft_requests WHERE id=?').get(id).draft_id, draftId);
    assert.equal((await (await f.call('quotes')).json()).quotes[0].state, 'issued');
    f.api.createReviewedOrder = create;
    const retry = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(retry.order.state, 'confirmed'); assert.equal(retry.snapshot.dueAt, first.snapshot.dueAt); assert.equal(f.creates(), 1); assert.equal(f.orderCreates(), 1);
  } finally { f.close(); }
});

test('ambiguous ARS creation reconciles by reference and cannot create the order twice', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const create = f.api.createReviewedOrder; f.api.createReviewedOrder = async input => { await create(input); throw new Error('lost response'); };
    const first = await (await f.issue({ delivery: 'panel' })).json(); assert.equal(first.order.state, 'pending');
    assert.equal((await (await f.issue({ delivery: 'panel' })).json()).order.state, 'pending'); assert.equal(f.orderCreates(), 1);
    f.api.reconcileOrder = async () => ({ id: f.order.id, name: f.order.name });
    assert.equal((await (await f.issue({ delivery: 'panel' })).json()).order.state, 'confirmed'); assert.equal(f.orderCreates(), 1);
  } finally { f.close(); }
});

test('republishing edited USD prices warns about an existing ARS order without duplicating it', async () => {
  const f = fixture(pairedConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    await f.issue({ delivery: 'panel' });
    f.native.totalPriceSet.presentmentMoney.amount = '39.00'; f.native.lineItems.nodes[0].originalUnitPriceSet.presentmentMoney.amount = '13.00';
    const result = await (await f.issue({ delivery: 'panel', requestId: id })).json();
    assert.equal(result.order.stale, true); assert.equal(result.warning, true); assert.equal(f.orderCreates(), 1);
    assert.equal((await (await f.call('quotes')).json()).quotes[0].state, 'reviewing');
  } finally { f.close(); }
});

test('ARS order preserves the exact approved total with rounding, discounts and extra budget charges', () => {
  const draft = { id: draftId, name: '#D1', currencyCode: 'USD', customer: { id: 'gid://shopify/Customer/42' }, total: 100, customAttributes: [], lines: [{ title: 'Producto', variant: { id: 'gid://shopify/ProductVariant/123' }, quantity: 3, originalUnitPriceSet: { presentmentMoney: { amount: '0.33', currencyCode: 'USD' } }, customAttributes: [] }] };
  const input = reviewedOrderInput(draft, { total: 100, totalArs: 150001, rate: 1500.01 }, 'reference');
  const sum = input.lineItems.reduce((value, line) => value + Math.round(Number(line.priceSet.presentmentMoney.amount) * 100) * line.quantity, 0);
  assert.equal(sum, 150001); assert.equal(input.lineItems[1].title, 'Cargos y ajustes del presupuesto');
  draft.total = 90;
  const discounted = reviewedOrderInput(draft, { total: 90, totalArs: 135001, rate: 1500.01 }, 'reference');
  const discount = Math.round(Number(discounted.discountCode.itemFixedDiscountCode.amountSet.presentmentMoney.amount) * 100);
  assert.equal(discounted.lineItems.reduce((value, line) => value + Math.round(Number(line.priceSet.presentmentMoney.amount) * 100) * line.quantity, 0) - discount, 135001);
  assert.equal(discounted.transactions, undefined); assert.equal(discounted.financialStatus, 'PENDING');
});

test('staff without order permission cannot use offline order creation', async () => {
  const client = new Shopify(env, () => assert.fail('No offline request is permitted'));
  client.staffScopes = new Set(['write_draft_orders']);
  await assert.rejects(client.createReviewedOrder({}), error => error.status === 403);
});

test('a staff order creation uses offline access only after validating the online order scope', async () => {
  let calls = 0;
  const client = new Shopify({ ...env, SHOPIFY_ADMIN_ACCESS_TOKEN: 'offline-test-token' }, async (url, options) => {
    calls++; assert.equal(options.headers['X-Shopify-Access-Token'], 'offline-test-token');
    const body = JSON.parse(options.body); assert.match(body.query, /CreateQuoteOrder/);
    return Response.json({ data: { orderCreate: { order: { id: 'gid://shopify/Order/1', name: '#1001' }, userErrors: [] } } });
  });
  client.token = 'online-test-token'; client.staffScopes = new Set(['write_orders']);
  assert.equal((await client.createReviewedOrder({ financialStatus: 'PENDING' })).order.name, '#1001'); assert.equal(calls, 1);
});

test('new requests create one pending USD order after accepting current prices; never create a draft or payment', async () => {
  const f = fixture(ordersConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json();
    assert.equal(f.orderCreates(), 0); f.price(1400);
    const changed = await (await f.call('submit', { requestId: id, token: ready.token })).json();
    assert.equal(changed.state, 'ready'); assert.equal(changed.summary.total, 4200); assert.equal(f.orderCreates(), 0);
    const results = await Promise.all([f.call('submit', { requestId: id, token: changed.token }), f.call('submit', { requestId: id, token: changed.token })]);
    assert.ok((await Promise.all(results.map(response => response.json()))).some(result => result.orderId === f.order.id));
    const receipt = await (await f.call('status', { requestId: id })).json();
    assert.equal(receipt.artifactId, f.order.id); assert.equal(receipt.orderId, f.order.id); assert.equal(receipt.draftId, undefined);
    assert.equal(f.orderCreates(), 1); assert.equal(f.creates(), 0); assert.equal(f.notices(), 0);
    const list = await (await f.call('quotes')).json();
    assert.equal(list.quotes[0].id, f.order.id); assert.equal(list.quotes[0].total, 4200); assert.equal(list.quotes[0].currency, 'USD');
    assert.equal(list.quotes[0].orderName, null); assert.equal(new URL(list.quotes[0].whatsapp).hostname, 'wa.me');
    assert.equal(f.sqlite.prepare('SELECT input_json FROM draft_requests WHERE id=?').get(id).input_json, null);
  } finally { f.close(); }
});

test('lost order response is reconciled through orders and never retries creation', async () => {
  const f = fixture(ordersConfig);
  try {
    const create = f.api.createOrder; f.api.createOrder = async input => { await create(input); throw new Error('lost response'); };
    f.api.reconcile = () => assert.fail('Must reconcile orders, not drafts');
    const ready = await (await f.call('prepare', payload)).json();
    assert.equal((await (await f.call('submit', { requestId: id, token: ready.token })).json()).state, 'pending');
    assert.equal((await (await f.call('status', { requestId: id })).json()).state, 'pending');
    f.api.reconcileOrder = async (reference, customer) => { assert.equal(customer, '42'); assert.equal(reference, `CBX-${id}`); return { id: f.order.id, name: f.order.name }; };
    assert.equal((await (await f.call('status', { requestId: id })).json()).orderId, f.order.id);
    assert.equal(f.orderCreates(), 1);
    await assert.rejects(f.call('status', { requestId: id }, '99'), error => error.status === 404);
  } finally { f.close(); }
});

test('old prepared direct orders are invalidated safely when switching to review before ARS creation', async () => {
  const f = fixture(ordersConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); Object.assign(f.settings, pairedConfig);
    const result = await f.call('submit', { requestId: id, token: ready.token });
    assert.equal(result.status, 409); assert.equal((await result.json()).safeToRetry, true); assert.equal(f.orderCreates(), 0);
  } finally { f.close(); }
});

test('requests prepared as drafts stay drafts after changing the active creation mode', async () => {
  const f = fixture();
  try {
    const ready = await (await f.call('prepare', payload)).json(); Object.assign(f.settings, ordersConfig);
    assert.equal((await (await f.call('submit', { requestId: id, token: ready.token })).json()).draftId, draftId);
    assert.equal(f.orderCreates(), 0); assert.equal(f.creates(), 1);
  } finally { f.close(); }
});

test('a native order supports commercial publication, expiry and requote as a draft using latest quantities', async () => {
  const f = fixture(ordersConfig);
  try {
    const ready = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: ready.token });
    const graphql = f.api.graphql;
    f.api.graphql = (query, variables) => {
      assert.doesNotMatch(query, /InvoiceSend|CompraboxTerms|TermsUpdate|DraftTerms/);
      if (query.includes('CompraboxBudget')) { assert.equal(variables.metafields.length, 1); assert.equal(variables.metafields[0].ownerId, f.order.id); }
      return graphql(query, variables);
    };
    const issued = await (await f.issue({ id: f.order.id, delivery: 'panel' })).json();
    assert.equal(issued.state, 'issued'); assert.equal(issued.snapshot.total, 3600); assert.equal(f.notices(), 0);
    f.sqlite.prepare('UPDATE quote_publications SET due_at=? WHERE artifact_id=?').run(new Date(Date.now() - 1000).toISOString(), f.order.id);
    await expireQuotes(f.settings, f.api);
    const quote = (await (await f.call('quotes')).json()).quotes[0];
    assert.equal(quote.state, 'expired'); assert.equal(quote.canRequote, true);
    f.order.lineItems.nodes[0].currentQuantity = 6; f.price(1400);
    const proposal = await (await f.call('prepare', { requestId: other, sourceId: f.order.id })).json();
    assert.equal(proposal.summary.lines[0].quantity, 6); assert.equal(proposal.summary.total, 8400);
    const replacement = await (await f.call('submit', { requestId: other, token: proposal.token })).json();
    assert.equal(replacement.draftId, draftId); assert.equal(f.orderCreates(), 1); assert.equal(f.creates(), 1);
    f.order.fullyPaid = true;
    assert.equal((await (await f.call('quotes')).json()).quotes.find(item => item.id === f.order.id).canRequote, false);
  } finally { f.close(); }
});

test('a definitive Shopify plan rejection remains an error and never falls back to draft completion or payment', async () => {
  const f = fixture(ordersConfig);
  try {
    f.api.createOrder = async () => ({ order: null, userErrors: [{ message: 'Order creation is not available on this plan' }] });
    const ready = await (await f.call('prepare', payload)).json();
    const response = await f.call('submit', { requestId: id, token: ready.token });
    const result = await response.json(); assert.equal(response.status, 422); assert.equal(result.safeToRetry, true);
    assert.match(result.message, /not available on this plan/); assert.equal(f.creates(), 0); assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('dormant shop rejection is explained in Spanish and does not confirm or replace the failed request', async () => {
  const f = fixture(ordersConfig);
  try {
    f.api.createOrder = async () => ({ order: null, userErrors: [{ field: null, message: "Can't create orders for a dormant shop." }] });
    const ready = await (await f.call('prepare', payload)).json();
    const response = await f.call('submit', { requestId: id, token: ready.token });
    const result = await response.json(); assert.equal(response.status, 422); assert.equal(result.code, 'SHOP_DORMANT');
    assert.match(result.message, /tienda inactiva/); assert.match(result.message, /selección se conserva/);
    assert.equal(f.creates(), 0); assert.equal(f.notices(), 0);
    const row = f.sqlite.prepare('SELECT state,draft_id,input_json FROM draft_requests WHERE id=?').get(id);
    assert.equal(row.state, 'failed'); assert.equal(row.draft_id, null); assert.equal(row.input_json, null);
  } finally { f.close(); }
});

test('legacy app orders appear only for their owner, keep ARS totals and cannot publish a mislabeled USD quote', async () => {
  const f = fixture(ordersConfig);
  try {
    f.sqlite.prepare("INSERT INTO quote_orders(id,customer,payload_hash,state,order_id,order_name,created) VALUES(?,?,?,'confirmed',?,?,?)").run(id, '42', 'old', f.order.id, '#1001', Date.now());
    f.order.currentTotalPriceSet.presentmentMoney = { amount: '415275.00', currencyCode: 'ARS' };
    const list = await (await f.call('quotes')).json();
    assert.equal(list.quotes[0].currency, 'ARS'); assert.equal(list.quotes[0].total, 41527500);
    assert.equal((await (await f.call('quotes', undefined, '99')).json()).quotes.length, 0);
    await assert.rejects(f.call(`quote?id=${encodeURIComponent(f.order.id)}`, undefined, '99'), error => error.status === 404);
    await assert.rejects(f.issue({ id: f.order.id, delivery: 'panel' }), /otra moneda/);
  } finally { f.close(); }
});

test('default payment term is exactly 24 continuous hours; all alternatives have explicit deadlines', () => {
  const sent = '2026-11-30T15:23:45.000Z';
  assert.equal(paymentDeadline('HOURS_24', sent), '2026-12-01T15:23:45.000Z');
  for (const days of [7, 15, 30]) assert.equal(Date.parse(paymentDeadline(`NET_${days}`, sent)) - Date.parse(sent), days * DAY);
  assert.equal(paymentDeadline('RECEIPT', sent), sent);
  assert.equal(paymentDeadline('FULFILLMENT', sent), null);
  assert.throws(() => paymentDeadline('FIXED', sent, '2026-11-29'), /futura/);
});

test('JWT separates customer and staff identities, rejects tampering, expiry, wrong shop and audience', async () => {
  const request = token => new Request('https://worker.example', { headers: { authorization: `Bearer ${token}` } });
  assert.deepEqual(await sessionIdentity(request(jwt({ sub: 'gid://shopify/Customer/42' })), env, 'customer'), { customer: '42' });
  assert.deepEqual(await sessionIdentity(request(jwt({ sub: '42' })), env, 'admin'), { admin: true });
  for (const claims of [{ sub: '42' }, { sub: 'gid://shopify/Customer/42', exp: 1 }, { sub: 'gid://shopify/Customer/42', aud: 'other' }, { sub: 'gid://shopify/Customer/42', dest: 'https://other.myshopify.com' }]) await assert.rejects(sessionIdentity(request(jwt(claims)), env, 'customer'), /sesión/);
  await assert.rejects(sessionIdentity(request(jwt({ sub: '42' }, 'wrong')), env, 'admin'), /sesión/);
  await assert.rejects(sessionIdentity(request(jwt({ sub: 'gid://shopify/Customer/42' })), env, 'admin'), /sesión/);
});

test('preparation creates nothing; acceptance creates one hidden native draft and retries return its receipt', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    assert.equal(prepared.summary.total, 3600); assert.equal(f.creates(), 0);
    const results = await Promise.all([f.call('submit', { requestId: id, token: prepared.token }), f.call('submit', { requestId: id, token: prepared.token })]);
    assert.equal(f.creates(), 1);
    assert.ok((await Promise.all(results.map(r => r.json()))).some(r => r.draftId === draftId));
    const receipt = await (await f.call('status', { requestId: id })).json();
    assert.equal(receipt.draftId, draftId);
    assert.equal(f.sqlite.prepare('SELECT input_json FROM draft_requests').get().input_json, null);
    assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('price or FX drift requires fresh acceptance before Shopify receives a creation call', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    f.price(1300); f.rate(1600);
    const changed = await (await f.call('submit', { requestId: id, token: prepared.token })).json();
    assert.equal(changed.state, 'ready'); assert.equal(changed.summary.changed, true); assert.equal(changed.summary.total, 3900); assert.equal(f.creates(), 0);
    assert.equal((await (await f.call('submit', { requestId: id, token: changed.token })).json()).state, 'confirmed');
    assert.equal(f.creates(), 1);
  } finally { f.close(); }
});

test('lost mutation response reconciles by native reference and never creates the draft twice', async () => {
  const f = fixture(); let attempts = 0;
  try {
    f.api.create = async () => { attempts++; throw new Error('timeout'); };
    const prepared = await (await f.call('prepare', payload)).json();
    assert.equal((await f.call('submit', { requestId: id, token: prepared.token })).status, 202);
    f.api.reconcile = async () => ({ id: draftId, name: '#D1' });
    assert.equal((await (await f.call('status', { requestId: id })).json()).draftId, draftId);
    assert.equal(attempts, 1);
  } finally { f.close(); }
});

test('ownership is checked on status and source; disabling submissions retains status recovery', async () => {
  const f = fixture(); try {
    await f.call('prepare', payload);
    await assert.rejects(f.call('status', { requestId: id }, '99'), e => e.status === 404);
    await assert.rejects(f.call('prepare', { requestId: other, sourceId: draftId }, '99'), e => e.status === 404);
    f.settings.QUOTE_ENABLED = 'false'; f.settings.DRAFT_REQUESTS_ENABLED = 'false';
    assert.equal((await (await f.call('status', { requestId: id })).json()).state, 'ready');
    await assert.rejects(f.call('prepare', payload), e => e.status === 503);
  } finally { f.close(); }
});

test('expired unpaid quotation creates a new draft request with the same products and quantities, never mutates the source', async () => {
  const f = fixture(); try {
    f.publish();
    const prepared = await (await f.call('prepare', { requestId: id, sourceId: draftId })).json();
    assert.deepEqual(prepared.summary.lines.map(({ id, quantity }) => ({ id, quantity })), payload.lines);
    assert.equal(f.sqlite.prepare('SELECT source_id FROM draft_requests').get().source_id, draftId);
    const duplicate = await (await f.call('prepare', { requestId: other, sourceId: draftId })).json();
    assert.equal(duplicate.requestId, id);
    f.native.order = { fullyPaid: true };
    await assert.rejects(f.call('submit', { requestId: id, token: prepared.token }), e => e.status === 409);
    assert.equal(f.creates(), 0);
  } finally { f.close(); }
});

test('requote revalidates the latest quantities and current product prices before accepting', async () => {
  const f = fixture(); try {
    f.publish();
    const prepared = await (await f.call('prepare', { requestId: id, sourceId: draftId })).json();
    f.native.lineItems.nodes[0].quantity = 6; f.price(1800);
    const result = await (await f.call('submit', { requestId: id, token: prepared.token })).json();
    assert.equal(result.state, 'ready'); assert.equal(result.summary.changed, true);
    assert.equal(result.summary.lines[0].quantity, 6); assert.equal(result.summary.total, 10800);
    assert.equal(f.creates(), 0);
  } finally { f.close(); }
});

test('editing native terms postpones expiry without changing the snapshotted exchange rate', async () => {
  const f = fixture(); try {
    f.publish();
    const due = new Date(Date.now() + 7 * DAY).toISOString();
    f.native.paymentTerms = { paymentTermsType: 'NET', dueInDays: 7, paymentSchedules: { nodes: [{ dueAt: due, completedAt: null, balanceDue: { amount: '36' } }] } };
    await expireQuotes(f.settings, f.api);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'issued'); assert.equal(quote.snapshot.dueAt, due); assert.equal(quote.snapshot.rate, 1500); assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('only issued unpaid quotes expire; paid, partial and cancelled do not expose Recotizar or send an expiry email', async () => {
  for (const order of [{ fullyPaid: true }, { displayFinancialStatus: 'PARTIALLY_PAID' }, { cancelledAt: new Date().toISOString() }]) {
    const f = fixture(); try {
      f.publish(); f.native.order = order;
      await expireQuotes(f.settings, f.api);
      assert.equal(f.notices(), 0);
      const quote = await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json();
      assert.equal(quote.quote.canRequote, false); assert.notEqual(quote.quote.state, 'expired');
    } finally { f.close(); }
  }
  const f = fixture(); try {
    const quote = await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json();
    assert.equal(quote.quote.state, 'unissued');
    await expireQuotes(f.settings, f.api); assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('expiry sends one native notification; repeated schedule does not reprice or send again', async () => {
  const f = fixture(); try {
    f.publish(); await expireQuotes(f.settings, f.api); f.rate(2000); await expireQuotes(f.settings, f.api);
    assert.equal(f.notices(), 1);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'expired'); assert.equal(quote.snapshot.rate, 1500); assert.equal(quote.snapshot.totalArs, 5400000);
  } finally { f.close(); }
});

test('issuing a reviewed budget snapshots USD/ARS and starts 24 hours once, with native terms', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    await f.call('submit', { requestId: id, token: prepared.token });
    const before = Date.now();
    const result = await (await f.issue()).json();
    assert.equal(result.state, 'issued'); assert.equal(Date.parse(result.snapshot.dueAt) - Date.parse(result.snapshot.issuedAt), DAY);
    assert.ok(Date.parse(result.snapshot.issuedAt) >= before);
    assert.equal(result.snapshot.total, 3600); assert.equal(result.snapshot.totalArs, 5400000);
    await f.issue(); assert.equal(f.notices(), 1);
    assert.equal(f.native.paymentTerms.paymentTermsType, 'FIXED');
  } finally { f.close(); }
});

test('staff authorization exchanges the ID token for online access; no fallback to app-wide privileges', async () => {
  const client = new Shopify(env, async (url, options) => {
    assert.equal(options.body.get('requested_token_type'), 'urn:shopify:params:oauth:token-type:online-access-token');
    return Response.json({ access_token: 'staff-token', associated_user: { id: 42 } });
  });
  await client.authorizeStaff(new Request('https://worker.example', { headers: { authorization: 'Bearer token' } }));
  assert.equal(client.token, 'staff-token');
  const denied = new Shopify(env, async () => new Response(null, { status: 403 }));
  await assert.rejects(denied.authorizeStaff(new Request('https://worker.example', { headers: { authorization: 'Bearer token' } })), e => e.status === 403);
  assert.equal(denied.token, undefined);
});

test('public endpoints reject unsigned and customer-as-admin requests before Shopify is called', async () => {
  const worker = createWorker(() => assert.fail('Must authenticate first'));
  const response = await worker.fetch(new Request('https://worker.example/api/admin/quote?id=1', { headers: { authorization: `Bearer ${jwt({ sub: 'gid://shopify/Customer/42' })}` } }), env);
  assert.equal(response.status, 401);
  assert.equal((await worker.fetch(new Request('https://worker.example/proxy/drafts/status', { method: 'POST' }), env)).status, 401);
});

test('commercial publication works without invoice or native payment terms and expires only in the panel', async () => {
  const f = fixture({ QUOTE_COMMERCIAL_ONLY: 'true', QUOTE_EMAILS_READY: 'false' });
  try {
    const prepared = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: prepared.token });
    const original = f.api.graphql;
    f.api.graphql = async (query, variables) => {
      assert.doesNotMatch(query, /InvoiceSend|CompraboxTerms|CompraboxDraftTerms|paymentTermsUpdate/);
      return original(query, variables);
    };
    const result = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(result.state, 'issued'); assert.equal(result.snapshot.termsSource, 'commercial'); assert.equal(f.notices(), 0);
    const due = new Date(Date.now() - DAY).toISOString();
    f.sqlite.prepare('UPDATE quote_publications SET due_at=?').run(due);
    await expireQuotes(f.settings, f.api);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'expired'); assert.equal(quote.canRequote, true); assert.equal(f.notices(), 0);
    f.native.commercial = { value: JSON.stringify({ state: 'closed' }) };
    const closed = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(closed.state, 'closed'); assert.equal(closed.canRequote, false);
  } finally { f.close(); }
});
