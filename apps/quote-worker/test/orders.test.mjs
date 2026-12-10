import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createWorker, Shopify, validate, InputError } from '../src/worker.mjs';

const id = 'b33f316e-3ffa-4b08-bcbb-d862858e6688';
const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'test-secret', QUOTE_ENABLED: 'true', ORDER_REQUESTS_ENABLED: 'true' };
const payload = { requestId: id, lines: [{ id: '123', quantity: 50000 }], contact: { name: 'Cliente', email: 'cliente@example.com', phone: '+5491112345678', province: 'Buenos Aires' } };
function signed(path, customer) {
  const url = new URL(`https://worker.example/proxy/${path}`);
  for (const [key, value] of Object.entries({ shop: env.SHOPIFY_SHOP, timestamp: String(Math.floor(Date.now() / 1000)), logged_in_customer_id: customer })) url.searchParams.set(key, value);
  url.searchParams.set('signature', createHmac('sha256', env.SHOPIFY_API_SECRET).update([...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('')).digest('hex'));
  return url;
}
function fixture(overrides = {}, config = {}) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0001_quotes.sql', '0002_quote_orders.sql']) sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql) { return { bind(...values) { return {
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  }; } }; } };
  let creates = 0;
  const api = { prepareOrder: async () => ({ input: { financialStatus: 'PENDING' } }),
    createOrder: async () => { creates++; return { order: { id: 'gid://shopify/Order/1', name: '#1001' }, userErrors: [] }; },
    reconcileOrder: async () => null, ...overrides };
  const worker = createWorker(() => api);
  return { api, sqlite, creates: () => creates, close: () => sqlite.close(),
    call: (path = 'orders', body = payload, customer = '42') => worker.fetch(new Request(signed(path, customer), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), { ...env, ...config, DB }) };
}

test('new legacy submissions cannot skip the merchant review stage', async () => {
  const f = fixture({}, { QUOTE_ARS_ON_PUBLISH: 'true' });
  try { const response = await f.call(); assert.equal(response.status, 409); assert.match((await response.json()).message, /revisión de Comprabox/); assert.equal(f.creates(), 0); }
  finally { f.close(); }
});

test('legacy creation reports the same dormant shop error without registering a successful order', async () => {
  const f = fixture({ createOrder: async () => ({ order: null, userErrors: [{ message: "Can't create orders for a dormant shop." }] }) });
  try {
    const response = await f.call(); const result = await response.json();
    assert.equal(response.status, 422); assert.equal(result.code, 'SHOP_DORMANT'); assert.match(result.message, /tienda inactiva/);
    assert.equal(f.sqlite.prepare('SELECT state FROM quote_orders WHERE id=?').get(id).state, 'failed');
  } finally { f.close(); }
});

test('a single request creates an unpaid order, retries return it, and stored contact input is removed', async () => {
  const f = fixture(); try {
    const result = await (await f.call()).json();
    assert.equal(result.name, '#1001'); assert.equal(result.orderId, 'gid://shopify/Order/1');
    assert.deepEqual(await (await f.call()).json(), result);
    assert.deepEqual(await (await f.call('orders/status', { requestId: id })).json(), result);
    assert.equal(f.creates(), 1);
    assert.equal(f.sqlite.prepare('SELECT input_json FROM quote_orders WHERE id=?').get(id).input_json, null);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM quotes').get().count, 0);
  } finally { f.close(); }
});

test('simultaneous double clicks and identical payloads with different UUIDs create only one order', async () => {
  const f = fixture(); try {
    const responses = await Promise.all([f.call(), f.call(), f.call('orders', { ...payload, requestId: 'c33f316e-3ffa-4b08-bcbb-d862858e6688' })]);
    const values = await Promise.all(responses.map(r => r.json()));
    assert.equal(f.creates(), 1);
    assert.equal(new Set(values.map(x => x.requestId)).size, 1);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM quote_orders').get().count, 1);
  } finally { f.close(); }
});

test('lost Shopify response is reconciled by reference without retrying orderCreate or its email', async () => {
  let attempts = 0;
  const f = fixture({ createOrder: async () => { attempts++; throw new Error('response lost'); } });
  try {
    assert.equal((await f.call()).status, 202);
    assert.equal((await f.call('orders/status', { requestId: id })).status, 202);
    f.api.reconcileOrder = async () => ({ id: 'gid://shopify/Order/2', name: '#1002' });
    assert.equal((await (await f.call('orders/status', { requestId: id })).json()).name, '#1002');
    assert.equal(attempts, 1);
  } finally { f.close(); }
});

test('another customer cannot query or create using the original UUID', async () => {
  const f = fixture(); try {
    await f.call();
    assert.equal((await f.call('orders/status', { requestId: id }, '99')).status, 404);
    assert.equal((await f.call('orders', payload, '99')).status, 404);
    assert.equal(f.creates(), 1);
  } finally { f.close(); }
});

test('an unknown status never creates an order and disabling new orders preserves status lookup', async () => {
  const f = fixture({}, { ORDER_REQUESTS_ENABLED: 'false' }); try {
    assert.equal((await (await f.call('orders/status', { requestId: id })).json()).state, 'not_found');
    assert.equal((await f.call()).status, 503); assert.equal(f.creates(), 0);
  } finally { f.close(); }
});

test('invalid contact data and definitive Shopify rejection permit correction without a success response', async () => {
  const f = fixture({ prepareOrder: async () => { throw new InputError('Revisá el WhatsApp'); } });
  try { const r = await f.call(); assert.equal(r.status, 422); assert.equal((await r.json()).safeToRetry, true); assert.equal(f.creates(), 0); }
  finally { f.close(); }
  const g = fixture({ createOrder: async () => ({ order: null, userErrors: [{ message: 'Invalid input' }] }) });
  try { const r = await g.call(); assert.equal(r.status, 422); assert.equal((await r.json()).safeToRetry, true); assert.equal(g.sqlite.prepare('SELECT input_json FROM quote_orders').get().input_json, null); }
  finally { g.close(); }
});

test('order input preserves tier prices and profile without emails, payment or inventory changes', async () => {
  const shopify = new Shopify(env, async () => Response.json({ blue: { value_sell: 1500 } }));
  const profile = { company: 'Comprador', cuit: '20-12345678-9', province: 'Buenos Aires', phone: '+5491112345678' };
  shopify.graphql = async () => ({ customer: { id: 'gid://shopify/Customer/42', firstName: 'Cliente', defaultEmailAddress: { emailAddress: 'cliente@example.com' }, quoteProfile: { value: JSON.stringify(profile) } },
    currentAppInstallation: { accessScopes: [{ handle: 'write_orders' }] }, shop: { currencyCode: 'USD' }, nodes: [{ id: 'gid://shopify/ProductVariant/123', title: 'Default Title', price: '10', product: { title: 'Termo', status: 'ACTIVE', publishedOnPublication: true, box: { value: '12' }, quarter: { value: '2' }, half: { value: '1' } } }] });
  const prepared = await shopify.prepareOrder(validate({ ...payload, lines: [{ id: '123', quantity: 3 }], contact: { ...payload.contact, phone: '+11111111111', company: 'Falsa' } }), '42', `CBX-${id}`);
  assert.equal(prepared.input.financialStatus, 'PENDING'); assert.equal(prepared.input.transactions, undefined);
  assert.equal(prepared.input.customer.toAssociate.id, 'gid://shopify/Customer/42');
  assert.equal(prepared.input.lineItems[0].priceSet.shopMoney.amount, '18000.00');
  assert.equal(prepared.input.currency, 'ARS'); assert.equal(prepared.input.presentmentCurrency, 'ARS');
  assert.equal(prepared.input.phone, profile.phone);
  assert.equal(prepared.input.customAttributes.find(x => x.key === 'company').value, profile.company);
  shopify.graphql = async (query, variables) => {
    assert.match(query, /orderCreate/);
    assert.deepEqual(variables.options, { inventoryBehaviour: 'BYPASS', sendReceipt: false, sendFulfillmentReceipt: false });
    assert.equal(variables.order.transactions, undefined);
    return { orderCreate: { order: { id: 'gid://shopify/Order/1', name: '#1001' }, userErrors: [] } };
  };
  assert.equal((await shopify.createOrder(prepared.input)).order.name, '#1001');
});
