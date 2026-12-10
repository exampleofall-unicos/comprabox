import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { createWorker } from './helpers/bundled-worker.mjs';
const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'local-secret' };
async function asset(suffix = '') {
  const url = new URL(`https://worker.example/proxy/account${suffix}`);
  for (const [key, value] of Object.entries({ shop: env.SHOPIFY_SHOP, logged_in_customer_id: '42', path_prefix: '/apps/comprabox-quotes', timestamp: String(Math.floor(Date.now() / 1000)) })) url.searchParams.set(key, value);
  url.searchParams.set('signature', createHmac('sha256', env.SHOPIFY_API_SECRET).update([...url.searchParams].map(([key, value]) => `${key}=${value}`).sort().join('')).digest('hex'));
  const response = await createWorker().fetch(new Request(url), env);
  assert.equal(response.status, 200);
  return response.text();
}
const html = await asset();
const clientScript = await asset('/client.js');
assert.match(html, /client\.js\?v=[a-f0-9]{16}/, 'every client build must invalidate the previous browser URL');
const { JSDOM } = createRequire(new URL('../../quote-service/package.json', import.meta.url))('jsdom');
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const native = { customer: '42', firstName: 'Franco', lastName: 'Vega', email: 'cliente@example.com', company: '', cuit: '', province: 'Buenos Aires', phone: '+5491112345678', version: 'original', csrf: 'proof' };
const quote = { id: 'gid://shopify/DraftOrder/1', name: '#D1', state: 'expired', total: 3600, snapshot: { totalArs: 5400000, rate: 1500, dueAt: '2026-11-29T15:00:00Z' }, paymentMethod: 'Transferencia en USDT', canRequote: true, lines: [{ title: '<img src=x onerror=alert(1)>', quantity: 3 }], whatsapp: 'https://wa.me/5491140294853?text=hola' };
function browser(handler, saved) {
  const dom = new JSDOM(html, { url: 'https://comprabox.com.ar/apps/comprabox-quotes/account', runScripts: 'outside-only' });
  const w = dom.window, calls = [];
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.fetch = async (url, options) => {
    const path = url.split('/account/')[1], body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, body });
    const result = await handler?.(path, body, calls);
    return result || Response.json(path === 'profile' ? { profile: native } : { quotes: [quote], before: null });
  };
  if (saved) w.sessionStorage.setItem(`comprabox.requote:comprabox.com.ar:42:${quote.id}`, saved);
  w.eval(clientScript);
  return { dom, w, calls, $: selector => w.document.querySelector(selector), saved: () => w.sessionStorage.getItem(`comprabox.requote:comprabox.com.ar:42:${quote.id}`), close: () => w.close() };
}

test('panel has working Orders/Profile navigation, renders stored data safely and uses advisor links without checkout', async () => {
  const b = browser(); try {
    await tick(); assert.equal(b.$('[data-account-greeting]').textContent, 'Hola, Franco');
    assert.match(b.$('[data-account-quotes]').textContent, /Pago vencido|5\.400/);
    assert.equal(b.$('img'), null); assert.equal(b.$('[data-account-quotes] a').hostname, 'wa.me');
    assert.equal(b.$('[name="checkout"]'), null);
    b.w.document.addEventListener('click', event => event.preventDefault());
    b.$('[data-account-tab="perfil"]').click(); await tick();
    assert.equal(b.w.location.hash, '#perfil'); assert.equal(b.$('[data-account-section="perfil"]').hidden, false); assert.equal(b.$('[data-account-section="pedidos"]').hidden, true);
    b.$('[data-account-edit]').click(); assert.equal(b.$('[data-account-editor]').open, true);
    assert.equal(b.$('input[name="email"]').readOnly, true); assert.equal(b.$('input[name="company"]').required, false);
    assert.equal(b.$('input[name="firstName"]').value, 'Franco');
    b.$('[data-account-cancel]').click(); b.$('[data-account-tab="pedidos"]').click();
    assert.equal(b.w.location.hash, '#pedidos'); assert.equal(b.$('[data-account-section="pedidos"]').hidden, false);
  } finally { b.close(); }
});

test('a linked ARS order appears in the same USD request card', async () => {
  const b = browser(async path => path === 'quotes' ? Response.json({ quotes: [{ ...quote, linkedOrder: { state: 'confirmed', name: '#1001', total: 5400000, currency: 'ARS' } }], before: null }) : null);
  try {
    await tick(); assert.equal(b.w.document.querySelectorAll('[data-account-quotes] article').length, 1);
    assert.match(b.$('[data-account-quotes]').textContent, /USD/); assert.match(b.$('[data-account-quotes]').textContent, /Pedido #1001/); assert.match(b.$('[data-account-quotes]').textContent, /ARS/);
  } finally { b.close(); }
});

test('commercial confirmation has its own badge and filter without hiding quote expiry or claiming a payment', async () => {
  const b = browser(async path => path === 'quotes' ? Response.json({ quotes: [{ ...quote, commercialState: 'agreed' }, { ...quote, id: 'gid://shopify/DraftOrder/2', name: '#D2', commercialState: 'open' }], before: null }) : null);
  try {
    await tick(); const filter = b.$('[data-account-filter]');
    filter.value = 'confirmed'; filter.dispatchEvent(new b.w.Event('change'));
    const cards = [...b.w.document.querySelectorAll('[data-account-quotes] article')];
    assert.equal(cards[0].hidden, false); assert.equal(cards[1].hidden, true);
    assert.match(cards[0].textContent, /Confirmado comercialmente/); assert.match(cards[0].textContent, /Pago vencido/); assert.match(cards[0].textContent, /no acredita un pago/);
    filter.value = 'pending'; filter.dispatchEvent(new b.w.Event('change'));
    assert.equal(cards[0].hidden, true); assert.equal(cards[1].hidden, false);
  } finally { b.close(); }
});

test('one unified profile submission saves all fields once and updates the visible profile', async () => {
  const b = browser(async (path, body) => path === 'profile' && body ? Response.json({ profile: { ...native, ...body, firstName: 'Nombre nuevo' }, message: 'Guardado' }) : null);
  try {
    await tick(); b.$('[data-account-edit]').click(); b.$('input[name="firstName"]').value = 'Nombre nuevo';
    const form = b.$('[data-account-profile-form]');
    form.dispatchEvent(new b.w.Event('submit', { bubbles: true, cancelable: true })); form.dispatchEvent(new b.w.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); const posts = b.calls.filter(call => call.body);
    assert.equal(posts.length, 1); assert.equal(posts[0].body.csrf, 'proof'); assert.equal(posts[0].body.phone, native.phone); assert.equal(posts[0].body.version, 'original');
    assert.match(b.$('[data-account-profile]').textContent, /Nombre nuevo/); assert.equal(b.$('[data-account-editor]').open, false);
  } finally { b.close(); }
});

test('failed loads show a useful error and Actualizar retries both profile and orders', async () => {
  let unavailable = true;
  const b = browser(async () => unavailable ? Response.json({ message: 'Servicio temporalmente no disponible.' }, { status: 503 }) : null);
  try {
    await tick();
    assert.match(b.$('[data-account-quotes]').textContent, /No pudimos cargar/);
    assert.match(b.$('[data-account-status]').textContent, /Servicio temporalmente/);
    assert.equal(b.$('[data-account-refresh]').disabled, false);
    unavailable = false; b.$('[data-account-refresh]').click(); await tick();
    assert.equal(b.$('[data-account-greeting]').textContent, 'Hola, Franco');
    assert.equal(b.$('[data-account-edit]').disabled, false);
    assert.match(b.$('[data-account-quotes]').textContent, /Pago vencido/);
    assert.equal(b.calls.filter(call => call.path === 'profile').length, 2);
    assert.equal(b.$('[data-account-status]').textContent, '');
  } finally { b.close(); }
});

test('requote accepts current quantities and totals and requires a new confirmation when prices change again', async () => {
  let submissions = 0;
  const proposal = { state: 'ready', requestId: 'b33f316e-3ffa-4b08-bcbb-d862858e6688', token: 'first', summary: { total: 4200, totalArs: 6300000, noStock: true, lines: [{ title: 'Producto revisado', quantity: 6 }] } };
  const b = browser(async (path, body) => {
    if (path === 'prepare') return Response.json(proposal);
    if (path === 'submit') { submissions++; return Response.json(submissions === 1 ? { ...proposal, token: 'second', summary: { ...proposal.summary, total: 4800 } } : { state: 'confirmed', requestId: proposal.requestId, name: '#D2' }); }
  });
  try {
    await tick(); [...b.w.document.querySelectorAll('button')].find(node => node.textContent === 'Recotizar').click(); await tick();
    assert.equal(b.$('[data-account-requote]').open, true); assert.match(b.$('[data-account-proposal]').textContent, /6 × Producto revisado/); assert.match(b.$('[data-account-proposal]').textContent, /no tienen stock/);
    b.$('[data-account-confirm-requote]').click(); await tick(); assert.equal(b.$('[data-account-requote]').open, true); assert.equal(submissions, 1);
    b.$('[data-account-confirm-requote]').click(); await tick(); assert.equal(submissions, 2); assert.equal(b.$('[data-account-requote]').open, false); assert.equal(b.saved(), null);
    assert.equal(b.calls.filter(call => call.path === 'submit')[1].body.token, 'second');
  } finally { b.close(); }
});

test('reload after an ambiguous requote only checks its saved request instead of creating another', async () => {
  const b = browser(async path => { if (path === 'prepare') throw new Error('network'); }); let saved;
  try { await tick(); [...b.w.document.querySelectorAll('button')].find(node => node.textContent === 'Recotizar').click(); await tick(); saved = b.saved(); assert.ok(saved); }
  finally { b.close(); }
  const c = browser(async path => path === 'status' ? Response.json({ state: 'pending', requestId: JSON.parse(saved).requestId, message: 'Verificando' }, { status: 202 }) : null, saved);
  try {
    await tick(); [...c.w.document.querySelectorAll('button')].find(node => node.textContent === 'Recotizar').click(); await tick();
    assert.equal(c.calls.filter(call => call.path === 'prepare').length, 0); assert.equal(c.calls.filter(call => call.path === 'status').length, 1);
  } finally { c.close(); }
});
