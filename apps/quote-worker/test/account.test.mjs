import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createWorker } from './helpers/bundled-worker.mjs';
const { JSDOM } = createRequire(new URL('../../quote-service/package.json', import.meta.url))('jsdom');

const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'local-secret', QUOTE_ENABLED: 'true' };
const input = { firstName: 'Franco', lastName: 'Vega', company: '', cuit: '', province: 'Buenos Aires', phone: '+5491112345678' };
function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0002_quote_orders.sql', '0003_draft_requests.sql', '0004_account_profile.sql']) sqlite.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql) { let values = []; const statement = {
    bind(...args) { values = args; return statement; }, async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; }, async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  }; return statement; } };
  let native = { id: 'gid://shopify/Customer/42', firstName: 'Cliente', lastName: 'Anterior', updatedAt: '2026-11-30T12:00:00Z', defaultEmailAddress: { emailAddress: 'cliente@example.com' }, quoteProfile: null };
  const draft = { id: 'gid://shopify/DraftOrder/1', name: '#D1', customer: { id: native.id, displayName: 'Cliente Anterior' }, visibleToCustomer: false,
    totalPriceSet: { presentmentMoney: { amount: '36.00', currencyCode: 'USD' } }, customAttributes: [{ key: 'Medio de pago elegido', value: 'Efectivo en pesos' }],
    lineItems: { nodes: [{ title: 'Producto solicitado', quantity: 3 }], pageInfo: { hasNextPage: false } } };
  const calls = [], api = { graphql: async (query, variables) => {
    calls.push({ query, variables });
    if (query.includes('query CompraboxDraft(')) { assert.equal(variables.id, draft.id); return { draftOrder: structuredClone(draft) }; }
    if (query.includes('CompraboxSaveAccountProfile')) { native = { ...native, firstName: variables.input.firstName, lastName: variables.input.lastName, quoteProfile: { id: 'gid://shopify/Metafield/1', value: variables.input.metafields[0].value, compareDigest: crypto.randomUUID() } }; return { customerUpdate: { customer: structuredClone(native), userErrors: [] } }; }
    assert.equal(variables.id, 'gid://shopify/Customer/42'); return { customer: structuredClone(native) };
  } };
  const worker = createWorker(() => api);
  function call(suffix = '', body, customer = '42', parameters = {}) {
    const url = new URL(`https://worker.example/proxy/account${suffix}`);
    for (const [key, value] of Object.entries({ shop: env.SHOPIFY_SHOP, logged_in_customer_id: customer, path_prefix: '/apps/comprabox-quotes', timestamp: String(Math.floor(Date.now() / 1000)), ...parameters })) url.searchParams.set(key, value);
    url.searchParams.set('signature', createHmac('sha256', env.SHOPIFY_API_SECRET).update([...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('')).digest('hex'));
    return worker.fetch(new Request(url, { method: body ? 'POST' : 'GET', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }), { ...env, DB });
  }
  return { call, calls, sqlite, api, draft, native: () => native, change: value => { native = { ...native, ...value }; }, close: () => sqlite.close() };
}

test('compiled panel loads a native customer and draft through signed APIs, saves profile and refreshes merchant edits', async () => {
  const f = fixture(); let dom;
  const waitFor = async check => {
    for (let attempt = 0; attempt < 100; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
    assert.fail('Panel did not finish the requested action');
  };
  try {
    f.sqlite.prepare("INSERT INTO draft_requests(id,customer,payload_hash,state,draft_id,draft_name,created) VALUES(?,?,?,'confirmed',?,?,?)")
      .run('b33f316e-3ffa-4b08-bcbb-d862858e6688', '42', 'test', f.draft.id, f.draft.name, Date.now());
    dom = new JSDOM(await (await f.call()).text(), { url: 'https://comprabox.com.ar/apps/comprabox-quotes/account', runScripts: 'outside-only' });
    const w = dom.window, $ = selector => w.document.querySelector(selector);
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.fetch = (url, options) => f.call(new URL(url, w.location).pathname.split('/account')[1] + new URL(url, w.location).search, options.body ? JSON.parse(options.body) : undefined);
    w.eval(await (await f.call('/client.js')).text());
    await waitFor(() => $('[data-account-greeting]').textContent === 'Hola, Cliente' && $('[data-account-quotes]').textContent.includes('#D1'));
    assert.match($('[data-account-quotes]').textContent, /3 × Producto solicitado/);
    assert.match($('[data-account-quotes]').textContent, /36,00/);
    assert.equal($('[data-account-quotes] a').hostname, 'wa.me');
    w.location.hash = '#perfil'; await waitFor(() => !$('[data-account-section="perfil"]').hidden);
    $('[data-account-edit]').click();
    for (const [key, value] of Object.entries(input)) $(`[name="${key}"]`).value = value;
    $('[data-account-profile-form]').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => !$('[data-account-editor]').open);
    assert.equal(f.native().firstName, 'Franco');
    assert.equal(JSON.parse(f.native().quoteProfile.value).phone, input.phone);
    f.draft.totalPriceSet.presentmentMoney.amount = '48.00'; f.draft.lineItems.nodes[0].quantity = 4;
    $('[data-account-refresh]').click();
    await waitFor(() => $('[data-account-quotes]').textContent.includes('4 × Producto solicitado'));
    assert.match($('[data-account-quotes]').textContent, /48,00/);
    assert.equal($('[name="checkout"]'), null);
  } finally { dom?.window.close(); f.close(); }
});

test('signed guest gets an email login returning to the storefront panel; private data is not fetched', async () => {
  const f = fixture(); try {
    const response = await f.call('', null, ''); const html = await response.text();
    assert.match(response.headers.get('content-type'), /application\/liquid/); assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(html, /customer_authentication\/login\?return_to=%2Fapps%2Fcomprabox-quotes%2Faccount/);
    assert.doesNotMatch(html, /data-account-profile-form|cliente@example.com|name="checkout"/); assert.equal(f.calls.length, 0);
    assert.equal((await f.call('/profile', null, '')).status, 401);
    assert.equal((await f.call('/quotes', null, '')).status, 401);
  } finally { f.close(); }
});

test('page and static resources require genuine proxy signatures and reject injected Liquid paths', async () => {
  const f = fixture(); try {
    assert.equal((await createWorker().fetch(new Request('https://worker.example/proxy/account'), env)).status, 401);
    assert.equal((await f.call('', null, '42', { path_prefix: '/apps/{{customer.email}}' })).status, 400);
    const script = await f.call('/client.js', null, ''); assert.equal(script.status, 200); assert.match(script.headers.get('content-type'), /javascript/);
    const html = await (await f.call()).text(); assert.match(html, /data-account-profile-form/); assert.doesNotMatch(html, /cliente@example.com/);
  } finally { f.close(); }
});

test('profile saves native names and optional company together, deriving the owner from the signed identity', async () => {
  const f = fixture(); try {
    const { profile } = await (await f.call('/profile')).json();
    const response = await f.call('/profile', { ...input, version: profile.version, csrf: profile.csrf, id: 'gid://shopify/Customer/99' });
    assert.equal(response.status, 200); const result = await response.json(); assert.equal(result.profile.firstName, input.firstName); assert.equal(result.profile.company, '');
    const saved = f.calls.find(call => call.query.includes('CompraboxSaveAccountProfile')).variables.input;
    assert.equal(saved.id, 'gid://shopify/Customer/42'); assert.equal(saved.email, undefined); assert.equal(saved.phone, undefined);
    assert.deepEqual(JSON.parse(saved.metafields[0].value), { company: '', cuit: '', province: input.province, phone: input.phone });
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM account_profile_locks').get().count, 0);
  } finally { f.close(); }
});

test('profile rejects forged or cross-customer tokens, stale data and unverified email changes before writing', async () => {
  const f = fixture(); try {
    const { profile } = await (await f.call('/profile')).json();
    assert.equal((await f.call('/profile', { ...input, version: profile.version, csrf: 'wrong' })).status, 403);
    assert.equal((await f.call('/profile', { ...input, version: profile.version, csrf: profile.csrf }, '99')).status, 403);
    assert.equal((await f.call('/profile', { ...input, version: profile.version, csrf: profile.csrf, email: 'other@example.com' })).status, 422);
    f.change({ firstName: 'Cambio simultáneo' });
    assert.equal((await f.call('/profile', { ...input, version: profile.version, csrf: profile.csrf })).status, 409);
    assert.equal(f.calls.filter(call => call.query.includes('CompraboxSaveAccountProfile')).length, 0);
  } finally { f.close(); }
});

test('simultaneous profile saves cannot overwrite each other; existing request list works through signed proxy', async () => {
  const f = fixture(); try {
    const { profile } = await (await f.call('/profile')).json();
    const results = await Promise.all([f.call('/profile', { ...input, version: profile.version, csrf: profile.csrf }), f.call('/profile', { ...input, firstName: 'Otra ventana', version: profile.version, csrf: profile.csrf })]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(f.calls.filter(call => call.query.includes('CompraboxSaveAccountProfile')).length, 1);
    const list = await f.call('/quotes'); assert.equal(list.status, 200); assert.deepEqual(await list.json(), { quotes: [], before: null });
  } finally { f.close(); }
});
