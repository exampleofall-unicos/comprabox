const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { webcrypto } = require('node:crypto');
const { createRequire } = require('node:module');
const { JSDOM } = createRequire(resolve(__dirname, '../apps/quote-service/package.json'))('jsdom');
const source = readFileSync(resolve(__dirname, '../assets/draft-submit.js'), 'utf8');
const template = readFileSync(resolve(__dirname, '../snippets/draft-confirmation.liquid'), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const receipt = { state: 'confirmed', requestId: 'b33f316e-3ffa-4b08-bcbb-d862858e6688', draftId: 'gid://shopify/DraftOrder/1', name: '#D1' };
const ready = { state: 'ready', requestId: receipt.requestId, token: 'price-token', summary: { currency: 'USD', total: 3600, totalArs: 5400000, changed: false } };
function browser(fetcher, saved) {
  const dom = new JSDOM(`<div data-quote-review-content><form data-quote-submit data-quote-flow="drafts" data-quote-customer="42" data-quote-endpoint="/apps/comprabox-quotes" data-quote-home="/" data-quote-account="/account/orders"><input name="contact[name]" value="Cliente"><input name="contact[phone]" value="+5491112345678"><input name="contact[email]" value="cliente@example.com"><select name="contact[MedioPago]" required><option>Transferencia en USDT</option></select><div data-quote-result tabindex="-1"></div><button type="submit">Cotizar pedido</button></form></div>${template}`, { url: 'https://example.com/cart?view=preview-co', runScripts: 'outside-only' });
  const w = dom.window, form = w.document.querySelector('form');
  Object.defineProperty(w.crypto, 'subtle', { value: webcrypto.subtle });
  w.TextEncoder = TextEncoder;
  const delays = [];
  w.setTimeout = (fn, delay) => { delays.push(delay); return 1; };
  w.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
  w.HTMLDialogElement.prototype.close = function() { this.open = false; };
  w.fetch = fetcher;
  w.compraboxQuoteSelection = () => ({ lines: [{ id: '123', quantity: 3 }], note: '', observed: { totals: [{ currency: 'USD', total: 3600 }] }, cartSnapshot: [{ key: 'product:123', quantity: 3 }] });
  w.localStorage.setItem('comprabox.cart-request.v1:example.com:products', JSON.stringify([{ key: 'product:123', quantity: 3 }]));
  if (saved) w.sessionStorage.setItem('comprabox.quote-draft:example.com:42', JSON.stringify(saved));
  w.eval(source);
  return { dom, w, form, delays, submit: () => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })), saved: () => JSON.parse(w.sessionStorage.getItem('comprabox.quote-draft:example.com:42')) };
}

test('double click creates once, success clears sent selections and schedules home in 3 seconds', async () => {
  const calls = [];
  const b = browser(async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return Response.json(url.endsWith('/prepare') ? ready : receipt); });
  try {
    b.submit(); b.submit(); await tick();
    assert.deepEqual(calls.map(c => c.url.split('/').pop()), ['prepare', 'submit']);
    assert.equal(calls[0].body.contact.paymentMethod, 'Transferencia en USDT');
    assert.equal(b.w.document.querySelector('form'), null);
    assert.match(b.w.document.querySelector('[data-draft-name]').textContent, /#D1/);
    assert.deepEqual(JSON.parse(b.w.localStorage.getItem('comprabox.cart-request.v1:example.com:products')), []);
    assert.deepEqual(b.delays.filter(delay => delay === 3000), [3000]); assert.equal(b.saved(), null);
  } finally { b.dom.window.close(); }
});

test('a native pending order receipt clears the sent cart and links the customer panel', async () => {
  const orderReceipt = { state: 'confirmed', requestId: receipt.requestId, orderId: 'gid://shopify/Order/1001', artifactId: 'gid://shopify/Order/1001', name: '#1001' };
  const b = browser(async url => Response.json(url.endsWith('/prepare') ? ready : orderReceipt));
  try {
    b.submit(); await tick();
    assert.match(b.w.document.querySelector('[data-draft-name]').textContent, /#1001/);
    assert.deepEqual(JSON.parse(b.w.localStorage.getItem('comprabox.cart-request.v1:example.com:products')), []);
    assert.deepEqual(b.delays.filter(delay => delay === 3000), [3000]); assert.equal(b.saved(), null);
  } finally { b.dom.window.close(); }
});

test('partial confirmation shows the saved USD draft and ARS failure without claiming both were created', async () => {
  const b = browser(async url => Response.json(url.endsWith('/prepare') ? ready : { ...receipt, warning: true, order: { state: 'blocked', code: 'SHOP_DORMANT' }, message: 'Borrador #D1 en USD creado. El pedido en ARS quedó pendiente.' }));
  try {
    b.submit(); await tick();
    assert.match(b.w.document.querySelector('[data-draft-name]').textContent, /#D1/);
    assert.match(b.w.document.querySelector('[data-draft-cleanup]').textContent, /ARS quedó pendiente/);
    assert.equal(b.w.document.querySelector('[data-draft-name]').textContent.includes('Pedido #'), false);
  } finally { b.dom.window.close(); }
});

test('changed prices and exactly-zero stock need acceptance before submitting', async () => {
  const calls = [];
  const b = browser(async url => { calls.push(url); return Response.json(url.endsWith('/prepare') ? { ...ready, summary: { ...ready.summary, changed: true, noStock: true } } : receipt); });
  try {
    b.submit(); await tick();
    assert.equal(calls.length, 1); assert.equal(b.w.document.querySelector('[data-draft-price-dialog]').open, true);
    b.w.document.querySelector('[data-draft-price-accept]').click(); await tick();
    assert.equal(calls.length, 1); assert.equal(b.w.document.querySelector('[data-draft-stock-dialog]').open, true);
    b.w.document.querySelector('[data-draft-stock-accept]').click(); await tick();
    assert.equal(calls.length, 2); assert.match(b.w.document.body.textContent, /#D1/);
  } finally { b.dom.window.close(); }
});

test('a lost response retains the identifier and cart; reload consults status without rereading selection', async () => {
  const b = browser(async () => { throw new Error('network'); }); let saved;
  try { b.submit(); await tick(); saved = b.saved(); assert.equal(saved.phase, 'preparing'); assert.ok(b.w.localStorage.getItem('comprabox.cart-request.v1:example.com:products').includes('123')); }
  finally { b.dom.window.close(); }
  const calls = [];
  const c = browser(async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return Response.json(receipt); }, saved);
  try {
    c.w.compraboxQuoteSelection = () => assert.fail('Recovery must not reread a changed cart');
    c.submit(); await tick(); assert.ok(calls[0].url.endsWith('/status'));
    assert.equal(calls[0].body.requestId, saved.requestId); assert.equal(calls.length, 1);
  } finally { c.dom.window.close(); }
});

test('cart changes made while submitting are preserved after confirmation', async () => {
  let finish;
  const b = browser(async url => url.endsWith('/prepare') ? Response.json(ready) : new Promise(resolve => { finish = () => resolve(Response.json(receipt)); }));
  try {
    b.submit(); await tick();
    b.w.localStorage.setItem('comprabox.cart-request.v1:example.com:products', JSON.stringify([{ key: 'product:123', quantity: 5 }, { key: 'product:456', quantity: 2 }]));
    finish(); await tick();
    const items = JSON.parse(b.w.localStorage.getItem('comprabox.cart-request.v1:example.com:products'));
    assert.equal(items.length, 2); assert.equal(items[0].quantity, 5);
  } finally { b.dom.window.close(); }
});

test('native cart is cleared only after receipt and only for unchanged sent lines', async () => {
  const calls = [];
  const b = browser(async (url, options) => {
    calls.push({ url, body: options?.body && JSON.parse(options.body) });
    if (url.endsWith('/prepare')) return Response.json(ready);
    if (url.endsWith('/submit')) return Response.json(receipt);
    if (url === '/cart.js') return Response.json({ items: [{ key: 'native:1', quantity: 2 }, { key: 'native:2', quantity: 5 }] });
    return Response.json({});
  });
  try {
    b.w.compraboxQuoteSelection = () => ({ lines: [{ id: '123', quantity: 3 }], note: '', cartSnapshot: [{ key: 'native:1', quantity: 3, cartQuantity: 2 }, { key: 'native:2', quantity: 3, cartQuantity: 2 }] });
    b.submit(); await tick();
    assert.deepEqual(calls.map(c => c.url), ['/apps/comprabox-quotes/drafts/prepare', '/apps/comprabox-quotes/drafts/submit', '/cart.js', '/cart/update.js']);
    assert.deepEqual(calls[3].body.updates, { 'native:1': 0 });
  } finally { b.dom.window.close(); }
});
