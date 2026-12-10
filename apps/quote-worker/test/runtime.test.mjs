import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import * as miniflare from 'miniflare';
const sourceModules=()=>readdirSync(new URL('../src/',import.meta.url),{recursive:true}).filter(name=>name.endsWith('.mjs')).sort((a,b)=>a==='worker.mjs'?-1:b==='worker.mjs'?1:a.localeCompare(b)).map(name=>({type:'ESModule',path:name.replaceAll('\\','/'),contents:readFileSync(new URL(`../src/${name.replaceAll('\\','/')}`,import.meta.url),'utf8')}));

for (const kind of ['draft', 'order']) {
test(`Workers runtime creates one USD ${kind} through signed proxy and D1, even when stock is zero`, async () => {
  let creates = 0;
  const options = {
    modules: sourceModules(),
    compatibilityDate: '2026-11-24', d1Databases: ['DB'],
    bindings: { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'local-test-secret', SHOPIFY_CLIENT_ID: 'local-test-client', QUOTE_ENABLED: 'true', DRAFT_REQUESTS_ENABLED: 'true', ORDER_REQUESTS_ENABLED: 'true', QUOTE_REQUEST_KIND: kind },
    outboundService: async request => {
      const url = new URL(request.url);
      if (url.hostname === 'api.bluelytics.com.ar') return Response.json({ blue: { value_sell: 1500 } });
      assert.equal(url.hostname, 'test.myshopify.com');
      if (url.pathname === '/admin/oauth/access_token') return Response.json({ access_token: 'local-test-token' });
      const body = await request.json();
      if (body.query.includes('QuoteProducts')) return Response.json({ data: {
        customer: { id: 'gid://shopify/Customer/42', firstName: 'Cliente', defaultEmailAddress: { emailAddress: 'test@example.com' }, defaultPhoneNumber: { phoneNumber: '+5491112345678' } },
        currentAppInstallation: { accessScopes: [{ handle: 'write_orders' }] }, shop: { currencyCode: 'USD' }, nodes: [{ id: 'gid://shopify/ProductVariant/123', title: 'Default Title', price: '10.00', inventoryQuantity: 0,
          product: { title: 'Producto', status: 'ACTIVE', publishedOnPublication: true, box: { value: '12' }, quarter: { value: '2' }, half: { value: '1' } } }],
      } });
      if (kind === 'order') {
        creates++; assert.match(body.query, /CreateQuoteOrder\(/);
        const input = body.variables.order;
        assert.equal(input.customer.toAssociate.id, 'gid://shopify/Customer/42');
        assert.equal(input.financialStatus, 'PENDING'); assert.equal(input.currency, 'USD');
        assert.equal(input.transactions, undefined); assert.equal(input.fulfillmentStatus, undefined);
        assert.equal(input.lineItems[0].quantity, 3); assert.equal(input.lineItems[0].priceSet.presentmentMoney.amount, '12.00');
        assert.equal(input.metafields[0].key, 'request_estimate');
        assert.deepEqual(body.variables.options, { inventoryBehaviour: 'BYPASS', sendReceipt: false, sendFulfillmentReceipt: false });
        return Response.json({ data: { orderCreate: { order: { id: 'gid://shopify/Order/1', name: '#1001' }, userErrors: [] } } });
      }
      assert.match(body.query, /CreateQuote\(/); creates++;
      assert.equal(body.variables.input.purchasingEntity.customerId, 'gid://shopify/Customer/42');
      assert.equal(body.variables.input.presentmentCurrencyCode, 'USD');
      assert.equal(body.variables.input.visibleToCustomer, false);
      assert.equal(body.variables.input.lineItems[0].priceOverride.amount, '12.00');
      assert.equal(body.variables.input.lineItems[0].quantity, 3);
      assert.equal(body.variables.input.reserveInventoryUntil, undefined);
      assert.equal(body.variables.input.transactions, undefined);
      return Response.json({ data: { draftOrderCreate: { draftOrder: { id: 'gid://shopify/DraftOrder/1', name: '#D1' }, userErrors: [] } } });
    },
  };
  const runtime = new miniflare.Miniflare(miniflare.convertV4MiniflareOptions ? miniflare.convertV4MiniflareOptions(options) : options);
  try {
    const database = await runtime.getD1Database('DB');
    for (const statement of readFileSync(new URL('../migrations/0003_draft_requests.sql', import.meta.url), 'utf8').split(';').filter(x => x.trim())) await database.prepare(statement).run();
    const send = async (path, body) => {
      const url = new URL(`https://worker.example/proxy/drafts/${path}`);
      for (const [key, value] of Object.entries({ shop: 'test.myshopify.com', logged_in_customer_id: '42', timestamp: String(Math.floor(Date.now() / 1000)) })) url.searchParams.set(key, value);
      url.searchParams.set('signature', createHmac('sha256', 'local-test-secret').update([...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('')).digest('hex'));
      const response = await runtime.dispatchFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal(response.status, 200);
      return response.json();
    };
    const requestId = 'b33f316e-3ffa-4b08-bcbb-d862858e6688';
    const prepared = await send('prepare', { requestId, lines: [{ id: '123', quantity: 3 }], contact: { paymentMethod: 'Transferencia en USDT' } });
    assert.equal(prepared.summary.noStock, true); assert.equal(prepared.summary.total, 3600); assert.equal(prepared.summary.totalArs, 5400000);
    assert.equal(creates, 0);
    for (let attempt = 0; attempt < 2; attempt++) assert.equal((await send('submit', { requestId, token: prepared.token })).name, kind === 'order' ? '#1001' : '#D1');
    assert.equal(creates, 1);
  } finally { await runtime.dispose(); }
});
}

test('real Workers runtime authenticates and calls Shopify using native fetch', async () => {
  const calls = [];
  const options = {
    modules: sourceModules(),
    compatibilityDate: '2026-11-24',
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

test('real Workers runtime creates one pending order through D1 without sending native receipts', async () => {
  let creates = 0;
  const options = {
    modules: sourceModules(), compatibilityDate: '2026-11-24',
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
      assert.deepEqual(body.variables.options, { inventoryBehaviour: 'BYPASS', sendReceipt: false, sendFulfillmentReceipt: false });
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
