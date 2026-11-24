import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { authenticate, validate, Shopify, createWorker } from '../src/worker.mjs';

const id = 'b33f316e-3ffa-4b08-bcbb-d862858e6688';
const payload = { requestId: id, lines: [{ id: '123', quantity: 50000 }], contact: { name: 'Cliente', phone: '+5491112345678' } };
const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'test-secret', QUOTE_ENABLED: 'true' };
const profile = { id: 'gid://shopify/Customer/42', firstName: 'Cliente', lastName: 'Registrado', defaultEmailAddress: { emailAddress: 'cliente@example.com' }, defaultPhoneNumber: { phoneNumber: '+5491112345678' } };
function signed(path, customer = '42') {
  const url = new URL(`https://worker.example/proxy/${path}`);
  url.searchParams.set('shop', env.SHOPIFY_SHOP);
  url.searchParams.set('timestamp', String(Math.floor(Date.now() / 1000)));
  url.searchParams.set('logged_in_customer_id', customer);
  const message = [...url.searchParams].map(([k, v]) => `${k}=${v}`).sort().join('');
  url.searchParams.set('signature', createHmac('sha256', env.SHOPIFY_API_SECRET).update(message).digest('hex'));
  return url;
}
function db() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_quotes.sql', import.meta.url), 'utf8'));
  return { prepare(sql) { return { bind(...params) { return {
    async first() { return sqlite.prepare(sql).get(...params) || null; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) } }; }
  }; } }; }, close: () => sqlite.close() };
}
function fixture(overrides = {}) {
  const database = db(); let creates = 0;
  const api = { prepare: async () => ({ input: { purchasingEntity: { customerId: 'gid://shopify/Customer/42' } }, summary: { total: 100 } }),
    create: async () => { creates++; return { draftOrder: { id: 'gid://shopify/DraftOrder/1', name: '#D1' }, userErrors: [] }; },
    reconcile: async () => null, ...overrides };
  const worker = createWorker(() => api);
  return { database, api, creates: () => creates,
    call: (path, body = payload, customer = '42') => worker.fetch(new Request(signed(path, customer), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), { ...env, DB: database }) };
}
test('signed identity required; rejects guests, stale signatures and forged identity', async () => {
  assert.equal(await authenticate(signed('prepare'), env), '42');
  await assert.rejects(authenticate(signed('prepare', ''), env));
  const forged = signed('prepare'); forged.searchParams.set('logged_in_customer_id', '99');
  await assert.rejects(authenticate(forged, env));
  await assert.rejects(authenticate(signed('prepare'), env, Date.now() + 400000));
  const duplicate = signed('prepare'); duplicate.searchParams.append('logged_in_customer_id', '42');
  await assert.rejects(authenticate(duplicate, env));
});
test('connection check verifies signed customer, D1 and Shopify without creating a draft', async () => {
  const database = db(); let calls = 0;
  const worker = createWorker(() => ({ graphql: async () => { calls++; return { shop: { myshopifyDomain: env.SHOPIFY_SHOP } }; }, create: () => assert.fail('Must not create a draft') }));
  try {
    const ok = await worker.fetch(new Request(signed('status')), { ...env, DB: database });
    assert.deepEqual(await ok.json(), { ok: true, customerAuthenticated: true, database: true, shopify: true, enabled: true, ordersReady: false });
    const guest = await worker.fetch(new Request(signed('status', '')), { ...env, DB: database });
    assert.equal(guest.status, 401); assert.equal(calls, 1);
  } finally { database.close(); }
});
test('large requested quantities accepted without inventory; invalid quantities rejected', () => {
  assert.equal(validate(payload).lines[0].quantity, 50000);
  for (const quantity of [0, -1, 1.5, 2147483648, '3']) assert.throws(() => validate({ ...payload, lines: [{ id: '123', quantity }] }));
});
test('prepare, create, retry produce exactly one draft and remove stored contact input', async () => {
  const f = fixture();
  try {
    assert.equal((await f.call('prepare')).status, 200);
    assert.equal((await (await f.call('submit')).json()).name, '#D1');
    assert.equal((await (await f.call('submit')).json()).name, '#D1');
    assert.equal(f.creates(), 1);
    assert.equal((await f.database.prepare('SELECT * FROM quotes WHERE id=?').bind(id).first()).input_json, null);
  } finally { f.database.close(); }
});
test('other customer cannot read or submit another customer request', async () => {
  const f = fixture(); try {
    await f.call('prepare'); assert.equal((await f.call('submit', payload, '99')).status, 404);
    assert.equal(f.creates(), 0);
  } finally { f.database.close(); }
});
test('changed payload cannot reuse identifier', async () => {
  const f = fixture(); try {
    await f.call('prepare');
    assert.equal((await f.call('prepare', { ...payload, lines: [{ id: '123', quantity: 3 }] })).status, 409);
  } finally { f.database.close(); }
});
test('ambiguous Shopify timeout is reconciled, never blindly retried', async () => {
  let attempts = 0;
  const f = fixture({ create: async () => { attempts++; throw new Error('timeout'); } });
  try {
    await f.call('prepare'); assert.equal((await f.call('submit')).status, 202);
    assert.equal((await f.call('submit')).status, 202);
    f.api.reconcile = async () => ({ name: '#D2' });
    assert.equal((await (await f.call('submit')).json()).name, '#D2');
    assert.equal(attempts, 1);
  } finally { f.database.close(); }
});
test('concurrent submits create only one draft', async () => {
  const f = fixture(); try {
    await f.call('prepare'); await Promise.all([f.call('submit'), f.call('submit')]);
    assert.equal(f.creates(), 1);
  } finally { f.database.close(); }
});
test('expired quotes cannot be submitted', async () => {
  const f = fixture(); try {
    await f.call('prepare'); await f.database.prepare('UPDATE quotes SET created=? WHERE id=?').bind(Date.now() - 1000000, id).run();
    assert.equal((await f.call('submit')).status, 409); assert.equal(f.creates(), 0);
  } finally { f.database.close(); }
});
test('rate limit is persistent in D1', async () => {
  const f = fixture(); try {
    for (let i = 0; i < 20; i++) await f.database.prepare('INSERT INTO quotes(id,customer,payload_hash,created) VALUES(?,?,?,?)').bind(String(i), '42', 'hash', Date.now()).run();
    assert.equal((await f.call('prepare')).status, 429);
  } finally { f.database.close(); }
});
test('server derives tier price and customer association, ignoring browser price and customer', async () => {
  const shopify = new Shopify(env, async () => Response.json({ blue: { value_sell: 1500 } }));
  shopify.graphql = async () => ({ customer: profile, shop: { currencyCode: 'USD' }, nodes: [{ id: 'gid://shopify/ProductVariant/123', title: 'Default Title', price: '10', product: { title: 'Termo', status: 'ACTIVE', publishedOnPublication: true, box: { value: '12' }, quarter: { value: '2' }, half: { value: '1' } } }] });
  const result = await shopify.prepare(validate({ ...payload, customerId: '999', price: 0, lines: [{ id: '123', quantity: 3 }] }), '42', 'CBX-test');
  assert.equal(result.input.lineItems[0].priceOverride.amount, '18000.00');
  assert.equal(result.input.presentmentCurrencyCode, 'ARS');
  assert.equal(result.input.purchasingEntity.customerId, 'gid://shopify/Customer/42');
  assert.equal(result.summary.total, 5400000);
  assert.equal(result.input.reserveInventoryUntil, undefined);
  assert.equal(result.input.paymentTerms, undefined);
});
test('unpublished products cannot be submitted', async () => {
  const shopify = new Shopify(env);
  shopify.graphql = async () => ({ customer: profile, shop: { currencyCode: 'USD' }, nodes: [null] });
  await assert.rejects(shopify.prepare(validate(payload), '42', 'CBX-test'));
});

function productResult(customer = profile, price = '10.123') {
  return { customer, shop: { currencyCode: 'USD' }, nodes: [{ id: 'gid://shopify/ProductVariant/123', title: 'Default Title', price,
    product: { title: 'Termo', status: 'ACTIVE', publishedOnPublication: true, box: { value: '12' }, quarter: { value: '2.345' }, half: { value: '1.235' } } }] };
}

test('signed customer profile supplies hidden contact fields and overrides forged browser details', async () => {
  const shopify = new Shopify(env, async () => Response.json({ blue: { value_sell: 1234.56 } }));
  shopify.graphql = async (_, variables) => {
    assert.equal(variables.customer, profile.id);
    return productResult();
  };
  for (const contact of [{}, { name: 'Falso', phone: '000', email: 'otro@example.com' }]) {
    const prepared = await shopify.prepare(validate({ ...payload, contact }), '42', 'CBX-test');
    const attributes = Object.fromEntries(prepared.input.customAttributes.map(x => [x.key, x.value]));
    assert.equal(attributes.name, 'Cliente Registrado');
    assert.equal(attributes.email, 'cliente@example.com');
    assert.equal(attributes.phone, '+5491112345678');
    assert.equal(prepared.input.purchasingEntity.customerId, profile.id);
  }
});

test('missing profile values require form data; address phone is used as a fallback', async () => {
  const shopify = new Shopify(env, async () => Response.json({ blue: { value_sell: 1234.56 } }));
  let customer = { id: profile.id, defaultAddress: { phone: '+5491199999999' } };
  shopify.graphql = async () => productResult(customer);
  const missing = validate({ ...payload, contact: {} });
  await assert.rejects(shopify.prepare(missing, '42', 'CBX-test'), /Completá nombre, email y teléfono/);
  const supplied = validate({ ...payload, contact: { name: 'Cliente', email: 'cliente@example.com' } });
  const prepared = await shopify.prepare(supplied, '42', 'CBX-test');
  assert.equal(prepared.input.customAttributes.find(x => x.key === 'phone').value, '+5491199999999');
  customer = null;
  await assert.rejects(shopify.prepare(supplied, '42', 'CBX-test'), /perfil/);
});

test('server preserves fractional cents and existing quarter, half and full box pricing thresholds', async () => {
  const shopify = new Shopify(env, async () => Response.json({ blue: { value_sell: 1234.56 } }));
  shopify.graphql = async () => productResult();
  for (const [quantity, charge] of [[3, 2.345], [5, 2.345], [6, 1.235], [11, 1.235], [12, 0], [50000, 0]]) {
    const prepared = await shopify.prepare(validate({ ...payload, lines: [{ id: '123', quantity }] }), '42', 'CBX-test');
    const cents = Math.round((10.123 + charge) * 1234.56 * 100);
    assert.equal(prepared.summary.lines[0].unitPrice, cents);
    assert.equal(prepared.summary.total, cents * quantity);
    assert.equal(prepared.input.lineItems[0].priceOverride.amount, (cents / 100).toFixed(2));
  }
});
