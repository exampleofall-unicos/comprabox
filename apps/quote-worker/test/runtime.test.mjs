import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import * as miniflare from 'miniflare';

test('real Workers runtime authenticates and calls Shopify using native fetch', async () => {
  const calls = [];
  const options = {
    modules: true,
    compatibilityDate: '2026-11-24',
    script: readFileSync(new URL('../src/worker.mjs', import.meta.url), 'utf8'),
    bindings: { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'local-test-secret', SHOPIFY_CLIENT_ID: 'local-test-client', QUOTE_ENABLED: 'true' },
    d1Databases: ['DB'],
    outboundService: async request => {
      const url = new URL(request.url);
      assert.equal(url.hostname, 'test.myshopify.com');
      calls.push(url.pathname);
      if (url.pathname === '/admin/oauth/access_token') return Response.json({ access_token: 'local-test-token' });
      assert.equal(url.pathname, '/admin/api/2026-10/graphql.json');
      assert.equal(request.headers.get('X-Shopify-Access-Token'), 'local-test-token');
      return Response.json({ data: { shop: { myshopifyDomain: 'test.myshopify.com' } } });
    },
  };
  const runtime = new miniflare.Miniflare(miniflare.convertV4MiniflareOptions ? miniflare.convertV4MiniflareOptions(options) : options);
  try {
    const database = await runtime.getD1Database('DB');
    const migration = readFileSync(new URL('../migrations/0001_quotes.sql', import.meta.url), 'utf8');
    for (const statement of migration.split(';').filter(x => x.trim())) await database.prepare(statement).run();
    const url = new URL('https://worker.example/proxy/status');
    url.searchParams.set('shop', 'test.myshopify.com');
    url.searchParams.set('logged_in_customer_id', '42');
    url.searchParams.set('timestamp', String(Math.floor(Date.now() / 1000)));
    const message = [...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('');
    url.searchParams.set('signature', createHmac('sha256', 'local-test-secret').update(message).digest('hex'));
    const response = await runtime.dispatchFetch(url);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, customerAuthenticated: true, database: true, shopify: true, enabled: true, ordersReady: false });
    assert.deepEqual(calls, ['/admin/oauth/access_token', '/admin/api/2026-10/graphql.json']);
  } finally { await runtime.dispose(); }
});

test('real Workers runtime creates one pending order through D1 and requests one native receipt', async () => {
  let creates = 0;
  const options = {
    modules: true, compatibilityDate: '2026-11-24',
    script: readFileSync(new URL('../src/worker.mjs', import.meta.url), 'utf8'),
    bindings: { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'local-test-secret', SHOPIFY_CLIENT_ID: 'local-test-client', QUOTE_ENABLED: 'true', ORDER_REQUESTS_ENABLED: 'true' },
    d1Databases: ['DB'],
    outboundService: async request => {
      const url = new URL(request.url);
      assert.equal(url.hostname, 'test.myshopify.com');
      if (url.pathname === '/admin/oauth/access_token') return Response.json({ access_token: 'local-test-token' });
      const body = await request.json();
      if (body.query.includes('QuoteProducts')) return Response.json({ data: {
        customer: { id: 'gid://shopify/Customer/42', firstName: 'Cliente', defaultEmailAddress: { emailAddress: 'test@example.com' }, defaultPhoneNumber: { phoneNumber: '+5491112345678' } },
        currentAppInstallation: { accessScopes: [{ handle: 'write_orders' }] }, shop: { currencyCode: 'ARS' },
        nodes: [{ id: 'gid://shopify/ProductVariant/123', title: 'Default Title', price: '123.45', product: { title: 'Producto', status: 'ACTIVE', publishedOnPublication: true } }],
      } });
      assert.match(body.query, /CreateQuoteOrder/); creates++;
      assert.equal(body.variables.order.financialStatus, 'PENDING');
      assert.equal(body.variables.order.transactions, undefined);
      assert.equal(body.variables.order.lineItems[0].quantity, 50000);
      assert.equal(body.variables.order.lineItems[0].priceSet.shopMoney.amount, '123.45');
      assert.deepEqual(body.variables.options, { inventoryBehaviour: 'BYPASS', sendReceipt: true, sendFulfillmentReceipt: false });
      return Response.json({ data: { orderCreate: { order: { id: 'gid://shopify/Order/1001', name: '#1001' }, userErrors: [] } } });
    },
  };
  const runtime = new miniflare.Miniflare(miniflare.convertV4MiniflareOptions ? miniflare.convertV4MiniflareOptions(options) : options);
  try {
    const database = await runtime.getD1Database('DB');
    for (const file of ['0001_quotes.sql', '0002_quote_orders.sql']) {
      for (const statement of readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8').split(';').filter(x => x.trim())) await database.prepare(statement).run();
    }
    const url = new URL('https://worker.example/proxy/orders');
    for (const [key, value] of Object.entries({ shop: 'test.myshopify.com', logged_in_customer_id: '42', timestamp: String(Math.floor(Date.now() / 1000)) })) url.searchParams.set(key, value);
    url.searchParams.set('signature', createHmac('sha256', 'local-test-secret').update([...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('')).digest('hex'));
    const body = JSON.stringify({ requestId: 'b33f316e-3ffa-4b08-bcbb-d862858e6688', lines: [{ id: '123', quantity: 50000 }], contact: { province: 'Buenos Aires' } });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await runtime.dispatchFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      assert.equal(response.status, 200); assert.equal((await response.json()).name, '#1001');
    }
    assert.equal(creates, 1);
  } finally { await runtime.dispose(); }
});
