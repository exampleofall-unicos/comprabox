const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { webcrypto } = require('node:crypto');
const { createRequire } = require('node:module');
const { JSDOM } = createRequire(resolve(__dirname, '../apps/quote-service/package.json'))('jsdom');
const source = readFileSync(resolve(__dirname, '../assets/quote-submit.js'), 'utf8');
const confirmation = readFileSync(resolve(__dirname, '../snippets/quote-order-confirmation.liquid'), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const order = { state: 'confirmed', requestId: 'b33f316e-3ffa-4b08-bcbb-d862858e6688', orderId: 'gid://shopify/Order/123', name: '#1001' };
function browser(fetcher, saved) {
  const dom = new JSDOM(`<header>Tienda</header><form data-quote-submit data-quote-customer="42" data-quote-endpoint="/apps/comprabox-quotes"><input name="contact[name]" value="Cliente"><input name="contact[phone]" value="+5491112345678"><input name="contact[email]" value="cliente@example.com"><input name="contact[Provincia]" value="Buenos Aires" required><div data-quote-result tabindex="-1"></div><button type="submit">Cotizar pedido</button></form><footer>Pie</footer>${confirmation}`, { url: 'https://example.com/cart?view=preview-co', runScripts: 'outside-only' });
  const w = dom.window, form = w.document.querySelector('form');
  Object.defineProperty(w.crypto, 'subtle', { value: webcrypto.subtle });
  w.TextEncoder = TextEncoder; w.scrollTo = () => {};
  form.requestSubmit = () => assert.fail('Order notifications must be sent by Shopify, not a contact form');
  w.fetch = fetcher;
  w.compraboxQuoteSelection = () => ({ lines: [{ id: '123', quantity: 50000 }], note: '' });
  if (saved) w.sessionStorage.setItem('comprabox.quote-order:example.com:42', saved);
  w.eval(source);
  return { dom, w, form, submit: () => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })), saved: () => w.sessionStorage.getItem('comprabox.quote-order:example.com:42') };
}

test('one click creates the order; double clicks do not duplicate and success replaces the storefront', async () => {
  const calls = [];
  const b = browser(async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return Response.json({ ...order, name: '<img onerror=alert(1)>' }); });
  try {
    b.submit(); b.submit(); await tick();
    assert.equal(calls.length, 1); assert.equal(calls[0].url, '/apps/comprabox-quotes/orders');
    assert.equal(calls[0].body.lines[0].quantity, 50000);
    assert.equal(b.w.document.querySelector('header,footer,form,img'), null);
    assert.match(b.w.document.body.textContent, /Tu pedido ha sido creado con éxito/);
    assert.equal(b.w.document.querySelector('[data-quote-order-name]').textContent, '<img onerror=alert(1)>');
    const state = JSON.parse(b.saved()); assert.equal(state.phase, 'confirmed');
    assert.equal(state.contact, undefined); assert.equal(state.fingerprint, undefined);
  } finally { b.dom.window.close(); }
});

test('lost response survives reload and only queries the original request status', async () => {
  const b = browser(async () => { throw new Error('timeout'); }); let saved;
  try { b.submit(); await tick(); saved = b.saved(); assert.equal(JSON.parse(saved).phase, 'submitting'); }
  finally { b.dom.window.close(); }
  const calls = [];
  const c = browser(async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return Response.json(order); }, saved);
  try {
    c.form.elements.namedItem('contact[Provincia]').value = '';
    c.w.compraboxQuoteSelection = () => assert.fail('Pending orders must not read a changed cart');
    c.submit(); await tick();
    assert.equal(calls[0].url, '/apps/comprabox-quotes/orders/status');
    assert.deepEqual(calls[0].body, { requestId: JSON.parse(saved).requestId });
    assert.equal(c.w.document.querySelector('form'), null);
  } finally { c.dom.window.close(); }
});

test('a confirmed order reload shows the same success without another API request', async () => {
  const b = browser(() => assert.fail('Reload must not create another order'), JSON.stringify({ ...order, phase: 'confirmed' }));
  try { assert.match(b.w.document.body.textContent, /#1001/); assert.equal(b.w.document.querySelector('form'), null); }
  finally { b.dom.window.close(); }
});

test('pending responses preserve a canonical identifier from a concurrent duplicate', async () => {
  const canonical = 'f33f316e-3ffa-4b08-bcbb-d862858e6688';
  const b = browser(async () => Response.json({ state: 'pending', requestId: canonical, message: 'Verificando tu pedido' }, { status: 202 }));
  try { b.submit(); await tick(); assert.equal(JSON.parse(b.saved()).requestId, canonical); assert.match(b.form.textContent, /Consultar estado/); }
  finally { b.dom.window.close(); }
});

test('HTML and password responses do not show a false success or discard the pending identifier', async () => {
  for (const response of [new Response('<html>There was an error in the third-party application.</html>', { status: 500 }), { url: 'https://example.com/password', ok: true }]) {
    const b = browser(async () => response);
    try { b.submit(); await tick(); assert.equal(JSON.parse(b.saved()).phase, 'submitting'); assert.ok(b.w.document.querySelector('form')); assert.match(b.form.textContent, /App Proxy|contraseña/); }
    finally { b.dom.window.close(); }
  }
});

test('a definitive rejection permits correction; an ambiguous failure retains the original identifier', async () => {
  const b = browser(async () => Response.json({ message: 'Revisá el WhatsApp', safeToRetry: true }, { status: 422 }));
  try { b.submit(); await tick(); assert.equal(b.saved(), null); assert.match(b.form.textContent, /Revisá el WhatsApp/); assert.equal(b.form.querySelector('button').textContent, 'Cotizar pedido'); }
  finally { b.dom.window.close(); }
});

test('a request not received by the server is retried with the same UUID', async () => {
  let attempt = 0; const calls = [];
  const b = browser(async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) }); attempt++;
    if (attempt === 1) throw new Error('network');
    return Response.json(attempt === 2 ? { state: 'not_found', message: 'Reintentá' } : order);
  });
  try {
    b.submit(); await tick(); b.submit(); await tick(); b.submit(); await tick();
    assert.deepEqual(calls.map(x => x.url), ['/apps/comprabox-quotes/orders', '/apps/comprabox-quotes/orders/status', '/apps/comprabox-quotes/orders']);
    assert.equal(new Set(calls.map(x => x.body.requestId)).size, 1);
  } finally { b.dom.window.close(); }
});

test('the removed connection button and listener are absent from the quote section', () => {
  const body = readFileSync(resolve(__dirname, '../snippets/contact-quote-form-body.liquid'), 'utf8');
  assert.doesNotMatch(body + source, /Comprobar conexión|data-quote-check/);
  assert.match(body, /Cotizar pedido/);
});
